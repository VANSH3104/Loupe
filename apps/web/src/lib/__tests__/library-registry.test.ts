import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LIBRARY_KINDS,
  listLibrary,
  resolveCameraMotionPreset,
  searchLibrary,
  subscribeLibrary,
} from "../library/library-registry";
import { registerCustomVideoEffect } from "../video-effects-registry";
import { clearCustomMotionPresets, registerCustomMotionPreset } from "../motion-engine";
import { registerCustomTextEffect } from "../text-effect-runner";

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

function installBrowserShims() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    },
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: new EventTarget(),
  });
}

function restore(name: string, desc: PropertyDescriptor | undefined) {
  if (desc) Object.defineProperty(globalThis, name, desc);
  else delete (globalThis as Record<string, unknown>)[name];
}

describe("library-registry", () => {
  beforeEach(() => {
    installBrowserShims();
    clearCustomMotionPresets();
  });

  afterEach(() => {
    clearCustomMotionPresets();
    restore("localStorage", originalLocalStorage);
    restore("window", originalWindow);
  });

  it("lists entries for all four kinds with unique keys", () => {
    const all = listLibrary();
    for (const kind of LIBRARY_KINDS) {
      expect(all.some((e) => e.kind === kind)).toBe(true);
      expect(listLibrary(kind).every((e) => e.kind === kind)).toBe(true);
    }
    const keys = all.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const e of all) expect(e.key).toBe(`${e.kind}:${e.id}`);
  });

  it("includes custom video effects with their stored source", () => {
    registerCustomVideoEffect({ id: "vfx_test_ai", name: "Test AI Look", source: "ai" });
    registerCustomVideoEffect({ id: "vfx_test_user", name: "Test User Look" });
    const entries = listLibrary("video-effect");
    expect(entries.find((e) => e.id === "vfx_test_ai")?.source).toBe("ai");
    expect(entries.find((e) => e.id === "vfx_test_user")?.source).toBe("user");
  });

  it("lists AI camera motions under camera-motion and makes them applicable", () => {
    let notified = 0;
    const unsubscribe = subscribeLibrary("camera-motion", () => notified++);
    registerCustomMotionPreset({
      id: "ai_motion_test",
      name: "AI Swoop",
      shortLabel: "Swoop",
      keyframes: [
        { t: 0, scale: 1 },
        { t: 1, scale: 1.3, offsetX: 0.1 },
      ],
    });
    unsubscribe();

    const entry = listLibrary("camera-motion").find((e) => e.id === "ai_motion_test");
    expect(entry).toMatchObject({ kind: "camera-motion", source: "ai", category: "custom" });
    expect(notified).toBe(1);

    const preset = resolveCameraMotionPreset("ai_motion_test");
    expect(preset).toMatchObject({ id: "ai_motion_test", name: "AI Swoop", shortLabel: "Swoop" });
    expect(preset?.transform.endScale).toBe(1.3);
  });

  it("ranks a name match above a description-only match", () => {
    registerCustomVideoEffect({
      id: "vfx_desc_only",
      name: "Alpha Look",
      description: "zebrastripe pattern overlay",
    });
    registerCustomVideoEffect({ id: "vfx_name_hit", name: "Zebrastripe Grade" });
    const ids = searchLibrary("zebrastripe").map((e) => e.id);
    expect(ids).toContain("vfx_desc_only");
    expect(ids.indexOf("vfx_name_hit")).toBeLessThan(ids.indexOf("vfx_desc_only"));
  });

  it("filters search by kind and respects limit", () => {
    const res = searchLibrary("glow", { kinds: ["text-effect"], limit: 2 });
    expect(res.length).toBeGreaterThan(0);
    expect(res.length).toBeLessThanOrEqual(2);
    expect(res.every((e) => e.kind === "text-effect")).toBe(true);
  });

  it("marks text effects as live code and video effects as reference code", () => {
    registerCustomTextEffect({
      name: "Custom Wave",
      prompt: "wave letters",
      code: "function effect(ctx) { return { y: Math.sin(ctx.index) * 4 }; }",
    });
    const textEffects = listLibrary("text-effect");
    expect(textEffects.length).toBeGreaterThan(1);
    expect(textEffects.every((e) => e.codeStatus === "live")).toBe(true);
    expect(textEffects.find((e) => e.name === "Custom Wave")?.source).toBe("ai");
    expect(listLibrary("video-effect").every((e) => e.codeStatus === "reference")).toBe(true);
  });
});
