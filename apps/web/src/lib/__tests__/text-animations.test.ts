import { describe, expect, it } from "vitest";
import {
  EDITOR_FONT_FAMILIES,
  TEXT_ANIMATION_PRESETS,
  evaluateTextAnimation,
  type TextAnimationCategory,
  type TextAnimationId,
} from "../text-animations";

describe("TEXT_ANIMATION_PRESETS", () => {
  it("contains every animation across the 4 categories", () => {
    expect(TEXT_ANIMATION_PRESETS).toHaveLength(27);

    const categories = new Set<TextAnimationCategory>(
      TEXT_ANIMATION_PRESETS.map((preset) => preset.category),
    );
    expect(categories).toEqual(
      new Set<TextAnimationCategory>(["basics", "reveal", "move", "scale-spin"]),
    );

    const expectedIds: TextAnimationId[] = [
      "none",
      "fade",
      "blur-in",
      "breathe",
      "typewriter",
      "glitch",
      "wipe",
      "rise-up",
      "drop-in",
      "slide-left",
      "slide-right",
      "settle-up",
      "settle-down",
      "zoom-in",
      "zoom-out",
      "pop-in",
      "focus-pop",
      "rotate-in",
      "bounce",
      "pulse",
      "slam",
      "swing-in",
      "elastic-pop",
      "whip-left",
      "whip-right",
      "cinematic-rise",
      "float",
    ];

    const actualIds = TEXT_ANIMATION_PRESETS.map((preset) => preset.id);
    expect(new Set(actualIds)).toEqual(new Set(expectedIds));
  });
});

describe("EDITOR_FONT_FAMILIES", () => {
  it("includes all Vedit and Loupe / AI Edit Studio fonts", () => {
    const names = new Set(EDITOR_FONT_FAMILIES.map((font) => font.name));
    const expectedFonts = [
      "Montserrat",
      "Poppins",
      "Bebas Neue",
      "Anton",
      "Archivo Black",
      "DM Serif Display",
      "Bangers",
      "Pacifico",
      "Permanent Marker",
      "Inter",
      "Space Grotesk",
      "JetBrains Mono",
    ];

    for (const fontName of expectedFonts) {
      expect(names.has(fontName)).toBe(true);
    }
  });
});

describe("evaluateTextAnimation", () => {
  it("evaluates fade in, hold, and fade out phases", () => {
    const start = evaluateTextAnimation(
      { animationIn: "fade", animationOut: "fade", animationDuration: 0.5, outDuration: 0.5 },
      0,
      3,
    );
    expect(start.opacity).toBe(0);

    const midIn = evaluateTextAnimation(
      { animationIn: "fade", animationOut: "fade", animationDuration: 0.5, outDuration: 0.5 },
      0.25,
      3,
    );
    expect(midIn.opacity).toBeGreaterThan(0);
    expect(midIn.opacity).toBeLessThan(1);

    const hold = evaluateTextAnimation(
      { animationIn: "fade", animationOut: "fade", animationDuration: 0.5, outDuration: 0.5 },
      1.5,
      3,
    );
    expect(hold.opacity).toBe(1);
    expect(hold.translateX).toBe(0);
    expect(hold.translateY).toBe(0);
    expect(hold.scale).toBe(1);

    const midOut = evaluateTextAnimation(
      { animationIn: "fade", animationOut: "fade", animationDuration: 0.5, outDuration: 0.5 },
      2.75,
      3,
    );
    expect(midOut.opacity).toBeGreaterThan(0);
    expect(midOut.opacity).toBeLessThan(1);

    const end = evaluateTextAnimation(
      { animationIn: "fade", animationOut: "fade", animationDuration: 0.5, outDuration: 0.5 },
      3,
      3,
    );
    expect(end.opacity).toBe(0);
  });

  it("evaluates blur-in with decreasing blur and increasing opacity", () => {
    const start = evaluateTextAnimation(
      { animationIn: "blur-in", animationDuration: 0.5 },
      0,
      3,
    );
    expect(start.opacity).toBe(0);
    expect(start.blurPx).toBeGreaterThan(0);

    const hold = evaluateTextAnimation(
      { animationIn: "blur-in", animationDuration: 0.5 },
      1.0,
      3,
    );
    expect(hold.opacity).toBe(1);
    expect(hold.blurPx).toBe(0);
  });

  it("evaluates typewriter and wipe reveal via visibleCharsRatio", () => {
    const twStart = evaluateTextAnimation(
      { animationIn: "typewriter", animationDuration: 1.0 },
      0,
      3,
    );
    const twMid = evaluateTextAnimation(
      { animationIn: "typewriter", animationDuration: 1.0 },
      0.5,
      3,
    );
    expect(twStart.visibleCharsRatio).toBe(0);
    expect(twMid.visibleCharsRatio).toBeCloseTo(0.5, 4);

    const wipeStart = evaluateTextAnimation(
      { animationIn: "wipe", animationDuration: 1.0 },
      0,
      3,
    );
    const wipeMid = evaluateTextAnimation(
      { animationIn: "wipe", animationDuration: 1.0 },
      0.5,
      3,
    );
    expect(wipeStart.visibleCharsRatio).toBe(0);
    expect(wipeMid.visibleCharsRatio).toBeGreaterThan(0);
    expect(wipeMid.visibleCharsRatio).toBeLessThan(1);
  });

  it("evaluates glitch with non-zero glitchOffsetPx during entry and 0 in hold", () => {
    const glitchMid = evaluateTextAnimation(
      { animationIn: "glitch", animationDuration: 0.6 },
      0.2,
      3,
    );
    expect(glitchMid.glitchOffsetPx).not.toBe(0);

    const glitchHold = evaluateTextAnimation(
      { animationIn: "glitch", animationDuration: 0.6 },
      1.5,
      3,
    );
    expect(glitchHold.glitchOffsetPx).toBe(0);
  });

  it("evaluates directional move presets (rise-up, drop-in, slide-left, slide-right)", () => {
    const rise = evaluateTextAnimation(
      { animationIn: "rise-up", animationDuration: 0.5 },
      0,
      3,
    );
    expect(rise.translateY).toBeGreaterThan(0);

    const drop = evaluateTextAnimation(
      { animationIn: "drop-in", animationDuration: 0.5 },
      0,
      3,
    );
    expect(drop.translateY).toBeLessThan(0);

    const left = evaluateTextAnimation(
      { animationIn: "slide-left", animationDuration: 0.5 },
      0,
      3,
    );
    expect(left.translateX).toBeLessThan(0);

    const right = evaluateTextAnimation(
      { animationIn: "slide-right", animationDuration: 0.5 },
      0,
      3,
    );
    expect(right.translateX).toBeGreaterThan(0);
  });

  it("evaluates pop-in, bounce, and rotate-in scale & rotation presets", () => {
    const popMid = evaluateTextAnimation(
      { animationIn: "pop-in", animationDuration: 0.5 },
      0.32,
      3,
    );
    expect(popMid.scale).toBeGreaterThan(1);

    const bounceStart = evaluateTextAnimation(
      { animationIn: "bounce", animationDuration: 0.6 },
      0,
      3,
    );
    const bounceOvershoot = evaluateTextAnimation(
      { animationIn: "bounce", animationDuration: 0.6 },
      0.25,
      3,
    );
    expect(bounceStart.scale).toBeLessThan(1);
    expect(bounceOvershoot.scale).toBeGreaterThan(1);

    const rotateStart = evaluateTextAnimation(
      { animationIn: "rotate-in", animationDuration: 0.5 },
      0,
      3,
    );
    expect(rotateStart.rotation).not.toBe(0);
    expect(rotateStart.scale).toBeLessThan(1);
  });

  it("evaluates breathe and pulse continuous hold-phase motion", () => {
    const breatheHoldA = evaluateTextAnimation(
      { animationIn: "breathe", animationDuration: 0.4 },
      1.0,
      4,
    );
    const breatheHoldB = evaluateTextAnimation(
      { animationIn: "breathe", animationDuration: 0.4 },
      2.0,
      4,
    );
    expect(breatheHoldA.scale).not.toBe(breatheHoldB.scale);

    const pulsePeak = evaluateTextAnimation(
      { animationIn: "pulse", animationDuration: 0.4 },
      1.25,
      4,
    );
    expect(pulsePeak.scale).toBeGreaterThan(1);
  });
});

describe("new text animations render", () => {
  const NEW_IDS: TextAnimationId[] = [
    "slam",
    "swing-in",
    "elastic-pop",
    "whip-left",
    "whip-right",
    "cinematic-rise",
    "float",
  ];

  for (const id of NEW_IDS) {
    it(`${id}: starts off-identity, settles to identity, stays finite when scrubbed, and plays out`, () => {
      const cfg = { animationIn: id, animationOut: id, animationDuration: 0.6, outDuration: 0.6, easing: "ease-out" };
      const frames = Array.from({ length: 41 }, (_, i) => evaluateTextAnimation(cfg, (i / 40) * 3, 3));
      for (const f of frames) {
        for (const v of Object.values(f)) expect(Number.isFinite(v)).toBe(true);
      }
      const start = frames[0];
      const moved =
        start.opacity < 1 || start.scale !== 1 || start.translateX !== 0 || start.translateY !== 0 || start.rotation !== 0 || start.blurPx > 0;
      expect(moved).toBe(true);
      const settled = evaluateTextAnimation(cfg, 1.5, 3);
      expect(settled.opacity).toBe(1);
      expect(settled.scale).toBe(1);
      expect(settled.translateX).toBe(0);
      expect(settled.rotation).toBe(0);
      const end = frames[frames.length - 1];
      expect(end.opacity).toBeLessThan(1);
    });
  }

  it("float keeps drifting while held, others hold still", () => {
    const f1 = evaluateTextAnimation({ animationIn: "float", animationDuration: 0.5 }, 1.0, 4);
    const f2 = evaluateTextAnimation({ animationIn: "float", animationDuration: 0.5 }, 2.0, 4);
    expect(f1.translateY).not.toBe(f2.translateY);
    const s1 = evaluateTextAnimation({ animationIn: "slam", animationDuration: 0.3 }, 1.0, 4);
    const s2 = evaluateTextAnimation({ animationIn: "slam", animationDuration: 0.3 }, 2.0, 4);
    expect(s1).toEqual(s2);
  });
});
