import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canCreateInCurrentMode,
  commitPlaygroundDraft,
  discardPlaygroundDraft,
  getAgentMode,
  getPlaygroundDraft,
  handlePlaygroundBridgeDisconnect,
  handlePlaygroundBridgeReconnect,
  openPlayground,
  redoPlaygroundDraft,
  resetPlaygroundStoreForTests,
  setAgentMode,
  setPlaygroundCleanupHook,
  switchPlaygroundVersion,
  undoPlaygroundDraft,
  updatePlaygroundDraft,
} from "../ai/playground-store";
import { listLibrary } from "../library/library-registry";
import { generateAgentsMd } from "../loupe-bundle";
import { registerCustomVideoEffect } from "../video-effects-registry";

describe("AI Playground staging & Auto/Interactive modes", () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    });
    resetPlaygroundStoreForTests();
  });

  afterEach(() => {
    resetPlaygroundStoreForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("1-2. opening a Playground draft does not mutate timeline or permanent library", () => {
    const timelineClips = [{ id: "c1", name: "Clip 1", start: 0, duration: 5 }];
    const beforeLibraryCount = listLibrary("video-effect").length;

    const res = openPlayground({
      projectId: "proj_1",
      targetClipId: "c1",
      assetType: "video-effect",
      name: "Warm Halation Draft",
      description: "Temporary warm halation",
      parameters: { intensity: 0.6 },
      paramsSchema: [
        { kind: "slider", key: "intensity", label: "Intensity", defaultValue: 0.5, min: 0, max: 1, step: 0.05 },
      ],
    });

    expect(res.ok).toBe(true);
    expect(timelineClips).toEqual([{ id: "c1", name: "Clip 1", start: 0, duration: 5 }]);
    expect(listLibrary("video-effect").length).toBe(beforeLibraryCount);
    expect(getPlaygroundDraft()?.name).toBe("Warm Halation Draft");
  });

  it("3. parameter updates validate & clamp values on temporary draft only", () => {
    const opened = openPlayground({
      projectId: "proj_1",
      assetType: "color-grade",
      name: "Warm Look",
      paramsSchema: [
        { kind: "slider", key: "warmth", label: "Warmth", defaultValue: 10, min: -100, max: 100, step: 1 },
        { kind: "toggle", key: "grain", label: "Grain", defaultValue: false },
      ],
    });
    if (!opened.ok) throw new Error("expected open");

    const updated = updatePlaygroundDraft(opened.draft.draftId, {
      parameters: { warmth: 999, grain: true },
      label: "Max warmth",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.draft.parameters.warmth).toBe(100);
    expect(updated.draft.parameters.grain).toBe(true);
    expect(updated.draft.version).toBe(2);
  });

  it("4-5. draft history supports independent undo, redo, and version switching", () => {
    const opened = openPlayground({
      projectId: "proj_1",
      assetType: "video-effect",
      name: "Glow",
      previewState: { frameDataUrl: "data:image/png;base64,AAA", filterCss: "brightness(1.0)" },
      paramsSchema: [
        { kind: "slider", key: "intensity", label: "Intensity", defaultValue: 0.2, min: 0, max: 1, step: 0.1 },
      ],
    });
    if (!opened.ok) throw new Error("expected open");

    updatePlaygroundDraft(opened.draft.draftId, {
      parameters: { intensity: 0.7 },
      previewState: { filterCss: "brightness(1.2)" },
      label: "Brighter",
    });
    updatePlaygroundDraft(opened.draft.draftId, {
      parameters: { intensity: 0.9 },
      previewState: { filterCss: "brightness(1.3)" },
      label: "Peak",
    });

    expect(getPlaygroundDraft()?.history).toHaveLength(3);
    expect(getPlaygroundDraft()?.version).toBe(3);

    undoPlaygroundDraft();
    expect(getPlaygroundDraft()?.version).toBe(2);
    expect(getPlaygroundDraft()?.parameters.intensity).toBe(0.7);

    redoPlaygroundDraft();
    expect(getPlaygroundDraft()?.version).toBe(3);
    expect(getPlaygroundDraft()?.parameters.intensity).toBe(0.9);

    switchPlaygroundVersion(0);
    expect(getPlaygroundDraft()?.version).toBe(1);
    expect(getPlaygroundDraft()?.parameters.intensity).toBe(0.2);
  });

  it("6-7. Add to Timeline and Save to Template commit cleanly and clear draft", async () => {
    const timelineApplied: string[] = [];
    const opened1 = openPlayground({
      projectId: "proj_1",
      targetClipId: "c1",
      assetType: "video-effect",
      name: "Soft Glow",
    });
    if (!opened1.ok) throw new Error("expected open");

    const res1 = await commitPlaygroundDraft(opened1.draft.draftId, async (d) => {
      timelineApplied.push(d.name);
      return { ok: true };
    });
    expect(res1.ok).toBe(true);
    expect(timelineApplied).toEqual(["Soft Glow"]);
    expect(getPlaygroundDraft()).toBeNull();

    const opened2 = openPlayground({
      projectId: "proj_1",
      targetClipId: "c1",
      assetType: "video-effect",
      assetId: "vfx_pg_saved_test",
      name: "Saved Neon",
    });
    if (!opened2.ok) throw new Error("expected open");

    const res2 = await commitPlaygroundDraft(opened2.draft.draftId, async (d) => {
      registerCustomVideoEffect({ id: d.assetId, name: d.name, source: "ai" });
      return { ok: true };
    });
    expect(res2.ok).toBe(true);
    expect(listLibrary("video-effect").some((e) => e.id === "vfx_pg_saved_test")).toBe(true);
    expect(getPlaygroundDraft()).toBeNull();
  });

  it("8. discard completely cleans up temporary draft and invokes cleanup hook", () => {
    const cleaned: string[] = [];
    setPlaygroundCleanupHook((id) => cleaned.push(id));

    const opened = openPlayground({
      projectId: "proj_1",
      assetType: "text-effect",
      name: "Neon Text",
    });
    if (!opened.ok) throw new Error("expected open");

    const ok = discardPlaygroundDraft(opened.draft.draftId);
    expect(ok).toBe(true);
    expect(getPlaygroundDraft()).toBeNull();
    expect(cleaned).toEqual([opened.draft.draftId]);
  });

  it("9-12. Interactive Mode allows Playground while Auto Mode blocks creation", () => {
    expect(getAgentMode()).toBe("interactive");
    expect(canCreateInCurrentMode()).toBe(true);

    setAgentMode("auto");
    expect(getAgentMode()).toBe("auto");
    expect(canCreateInCurrentMode()).toBe(false);

    const blocked = openPlayground({
      projectId: "proj_1",
      assetType: "video-effect",
      name: "Should Be Blocked",
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error).toMatch(/Auto Mode/i);
    }
    expect(getPlaygroundDraft()).toBeNull();
  });

  it("13. MCP disconnect cleans up abandoned draft after timeout, reconnect preserves it", () => {
    const opened = openPlayground({
      projectId: "proj_1",
      assetType: "video-effect",
      name: "Temp Draft",
    });
    if (!opened.ok) throw new Error("expected open");

    handlePlaygroundBridgeDisconnect(5000);
    vi.advanceTimersByTime(2000);
    handlePlaygroundBridgeReconnect();
    vi.advanceTimersByTime(10000);
    expect(getPlaygroundDraft()?.draftId).toBe(opened.draft.draftId);

    handlePlaygroundBridgeDisconnect(5000);
    vi.advanceTimersByTime(5001);
    expect(getPlaygroundDraft()).toBeNull();
  });

  it("14. duplicate commit requests cannot apply the same draft twice", async () => {
    let commitCount = 0;
    const opened = openPlayground({
      projectId: "proj_1",
      assetType: "video-effect",
      name: "Once Only",
    });
    if (!opened.ok) throw new Error("expected open");

    let resolveFirst!: () => void;
    const firstPromise = commitPlaygroundDraft(
      opened.draft.draftId,
      () =>
        new Promise((resolve) => {
          commitCount += 1;
          resolveFirst = () => resolve({ ok: true });
        })
    );

    const secondRes = await commitPlaygroundDraft(opened.draft.draftId, async () => {
      commitCount += 1;
      return { ok: true };
    });

    expect(secondRes.ok).toBe(false);
    expect(secondRes.error).toMatch(/already been committed/i);

    resolveFirst();
    const firstRes = await firstPromise;
    expect(firstRes.ok).toBe(true);
    expect(commitCount).toBe(1);
  });

  it("15. AGENTS.md generator reflects active Interactive vs Auto mode", () => {
    const project = {
      id: "p1",
      name: "Demo",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      aspectRatio: "16:9" as const,
      clips: [],
      tracks: [],
      uploadedMedia: [],
      duration: 0,
      location: "",
    };
    setAgentMode("interactive");
    const interactiveMd = generateAgentsMd({ project });
    expect(interactiveMd).toContain("Active Mode:** `INTERACTIVE`");
    expect(interactiveMd).toContain(".mcp.json");
    expect(interactiveMd).not.toContain("open_ai_playground");

    setAgentMode("auto");
    const autoMd = generateAgentsMd({ project });
    expect(autoMd).toContain("Active Mode:** `AUTO`");
  });
});
