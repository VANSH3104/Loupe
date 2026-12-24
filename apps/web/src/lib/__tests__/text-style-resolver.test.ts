import { describe, expect, it } from "vitest";
import {
  buildCaptionWordRuns,
  formatTextShadowCss,
  isVisibleColor,
  layoutCaptionWords,
  parseTextShadowCss,
  resolveCaptionStyle,
  resolveCharEffectFrame,
  resolveTextFontSizePx,
  resolveTextStyle,
  scaleTextAnimationOffsets,
  textStageScale,
} from "../text-style-resolver";
import { getCaptionPresetById, isClipStyleDirty, saveClipStyleAsPreset } from "../caption-presets-registry";

describe("text sizing is resolution independent", () => {
  it("scales with stageHeight / 720 so preview and export keep the same proportion", () => {
    const preview = resolveTextFontSizePx(60, 450);
    const exportPx = resolveTextFontSizePx(60, 1080);
    expect(preview / 450).toBeCloseTo(exportPx / 1080, 10);
    expect(resolveTextFontSizePx(60, 720)).toBeCloseTo(60 * 0.48, 10);
  });

  it("applies the minimum size in reference px, then scales", () => {
    expect(resolveTextFontSizePx(10, 720)).toBe(14);
    expect(resolveTextFontSizePx(10, 1440)).toBe(28);
  });

  it("uses one default font size for missing values", () => {
    expect(resolveTextFontSizePx(undefined, 720)).toBeCloseTo(48 * 0.48);
    expect(resolveTextFontSizePx(Number.NaN, 720)).toBeCloseTo(48 * 0.48);
  });

  it("guards invalid stage heights", () => {
    expect(textStageScale(0)).toBe(1);
    expect(textStageScale(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("resolveTextStyle", () => {
  const overlay = {
    text: "Hello",
    fontSize: 50,
    outlineWidth: 3,
    shadowBlur: 10,
    shadowOffsetY: 4,
    backgroundColor: "rgba(0,0,0,0)",
    letterSpacing: 0.1,
  };

  it("keeps every length proportional between a 450px preview stage and a 1080p export", () => {
    const a = resolveTextStyle(overlay, 800, 450);
    const b = resolveTextStyle(overlay, 1920, 1080);
    const ratio = 1080 / 450;
    expect(b.fontSize / a.fontSize).toBeCloseTo(ratio);
    expect(b.outlineWidthPx / a.outlineWidthPx).toBeCloseTo(ratio);
    expect(b.shadow.blurPx / a.shadow.blurPx).toBeCloseTo(ratio);
    expect(b.letterSpacingPx / a.letterSpacingPx).toBeCloseTo(ratio);
    expect(b.baseY / a.baseY).toBeCloseTo(ratio);
  });

  it("treats fully transparent backgrounds as no background", () => {
    expect(resolveTextStyle(overlay, 1280, 720).backgroundColor).toBeNull();
    expect(resolveTextStyle({ ...overlay, backgroundColor: "#000000aa" }, 1280, 720).backgroundColor).toBe("#000000aa");
  });

  it("uses the same defaults the preview shows (weight 700, line height 1.15, default shadow)", () => {
    const st = resolveTextStyle({ text: "x" }, 1280, 720);
    expect(st.fontWeight).toBe("700");
    expect(st.lineHeightPx / st.fontSize).toBeCloseTo(1.15);
    expect(st.shadow).toEqual({ offsetXPx: 0, offsetYPx: 2, blurPx: 12, color: "rgba(0,0,0,0.85)" });
    expect(st.shadowCss).toBe("0px 2px 12px rgba(0,0,0,0.85)");
  });

  it("supports percent placement and named positions", () => {
    expect(resolveTextStyle({ text: "x", position: "top" }, 1000, 1000).baseY).toBe(140);
    const free: { text: string; x?: number; y?: number } = { text: "x", x: 25, y: 75 };
    const st = resolveTextStyle(free, 1000, 1000);
    expect(st.baseX).toBe(250);
    expect(st.baseY).toBe(750);
  });
});

describe("animation and custom effect scaling", () => {
  it("scales translate, blur and glitch offsets", () => {
    expect(scaleTextAnimationOffsets({ translateX: 10, translateY: -4, blurPx: 2, glitchOffsetPx: 3 }, 1.5)).toEqual({
      translateXPx: 15,
      translateYPx: -6,
      blurPx: 3,
      glitchOffsetPx: 4.5,
    });
  });

  it("resolves per-char frames identically for both renderers", () => {
    const f = resolveCharEffectFrame(
      {
        x: 4,
        y: -2,
        blur: 1,
        strokeWidth: 2,
        textShadow: "0 0 8px #ff0, 2px 2px 0 rgba(0,0,0,0.5)",
        particles: [
          { dx: 10, dy: 0, size: 4, opacity: 0.5, shape: "spark" },
          { dx: 0, dy: 5, size: 2, opacity: 1, shape: "square" },
        ],
      },
      2
    );
    expect(f.xPx).toBe(8);
    expect(f.yPx).toBe(-4);
    expect(f.blurPx).toBe(2);
    expect(f.strokeWidthPx).toBe(8);
    expect(f.shadows).toEqual([
      { offsetXPx: 0, offsetYPx: 0, blurPx: 16, color: "#ff0" },
      { offsetXPx: 4, offsetYPx: 4, blurPx: 0, color: "rgba(0,0,0,0.5)" },
    ]);
    expect(f.particles[0]).toMatchObject({ dxPx: 20, widthPx: 8, heightPx: 14.4, rotationDeg: 0 });
    expect(f.particles[1]).toMatchObject({ dyPx: 10, widthPx: 4, heightPx: 4, rotationDeg: 25 });
  });

  it("defaults missing frames to identity", () => {
    const f = resolveCharEffectFrame(undefined, 3);
    expect(f).toMatchObject({ xPx: 0, yPx: 0, scale: 1, opacity: 1, blurPx: 0, strokeWidthPx: null, particles: [] });
  });

  it("round-trips shadow css", () => {
    const layers = parseTextShadowCss("1px 2px 3px red");
    expect(formatTextShadowCss(layers)).toBe("1px 2px 3px red");
    expect(parseTextShadowCss("none")).toEqual([]);
  });
});

describe("color visibility", () => {
  it("detects transparent colors in common syntaxes", () => {
    for (const c of ["transparent", "rgba(0, 0, 0, 0)", "rgba(0 0 0 / 0%)", "#00000000", "#0000", ""]) {
      expect(isVisibleColor(c), c).toBe(false);
    }
    for (const c of ["#000", "rgba(0,0,0,0.4)", "red", "#11223344"]) {
      expect(isVisibleColor(c), c).toBe(true);
    }
  });
});

describe("captions", () => {
  it("resolves legacy caption style ids instead of falling back to a behind-subject preset", () => {
    expect(getCaptionPresetById("clean").id).toBe("clean");
    expect(getCaptionPresetById("lower-third").id).toBe("lower-third-cap");
    const boldPop = getCaptionPresetById("bold-pop");
    expect(boldPop.id).toBe("bold-pop");
    expect(boldPop.behindSubject).toBeFalsy();
    expect(getCaptionPresetById("does-not-exist").id).toBe("clean");
  });

  it("detects when caption or text style diverges from its preset or defaults", () => {
    const clean = getCaptionPresetById("clean");
    expect(
      isClipStyleDirty(
        {
          type: "caption",
          textOverlay: {
            text: "Hello",
            fontFamily: clean.fontFamily,
            fontSize: clean.fontSize,
            fontWeight: clean.fontWeight,
            color: clean.color,
            position: clean.position,
          },
        },
        "clean"
      )
    ).toBe(false);
    expect(
      isClipStyleDirty(
        {
          type: "caption",
          textOverlay: {
            text: "Hello",
            fontFamily: clean.fontFamily,
            fontSize: clean.fontSize + 8,
            color: clean.color,
          },
        },
        "clean"
      )
    ).toBe(true);
    expect(isClipStyleDirty({ type: "text", textOverlay: { text: "Title", fontSize: 48, fontWeight: 700, color: "#FFFFFF" } })).toBe(false);
    expect(isClipStyleDirty({ type: "text", textOverlay: { text: "Title", fontSize: 64 } })).toBe(true);

    // Title preset baseline should not be dirty until modified
    expect(
      isClipStyleDirty({
        type: "text",
        textOverlay: {
          text: "Your Story Starts Here",
          fontFamily: "'Inter', system-ui, sans-serif",
          fontSize: 72,
          fontWeight: 800,
          color: "#FFFFFF",
          position: "center",
          animationIn: "none",
          animationOut: "none",
          stylePresetId: "hero-title",
        },
      })
    ).toBe(false);
    expect(
      isClipStyleDirty({
        type: "text",
        textOverlay: {
          text: "Your Story Starts Here",
          fontFamily: "'Inter', system-ui, sans-serif",
          fontSize: 80,
          fontWeight: 800,
          color: "#FFFFFF",
          position: "center",
          animationIn: "none",
          animationOut: "none",
          stylePresetId: "hero-title",
        },
      })
    ).toBe(true);

    // Saving routes caption -> caption presets and text -> text presets, and clears dirty state
    const store = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => { store.clear(); },
      },
    });
    try {
      const dirtyCaption = {
        type: "caption" as const,
        captionStyleId: "clean",
        textOverlay: {
          text: "Hello",
          fontFamily: clean.fontFamily,
          fontSize: clean.fontSize + 10,
          fontWeight: clean.fontWeight,
          color: "#FF0000",
          position: clean.position,
        },
      };
      const savedCaption = saveClipStyleAsPreset(dirtyCaption, "Red Clean");
      expect(savedCaption.kind).toBe("caption");
      expect(
        isClipStyleDirty({
          ...dirtyCaption,
          textOverlay: { ...dirtyCaption.textOverlay, stylePresetId: savedCaption.id },
        })
      ).toBe(false);

      const dirtyText = {
        type: "text" as const,
        textOverlay: {
          text: "Headline",
          fontSize: 64,
          fontWeight: 900,
          color: "#FACC15",
          position: "center",
        },
      };
      const savedText = saveClipStyleAsPreset(dirtyText, "Gold Headline");
      expect(savedText.kind).toBe("text");
      expect(
        isClipStyleDirty({
          ...dirtyText,
          textOverlay: { ...dirtyText.textOverlay, stylePresetId: savedText.id },
        })
      ).toBe(false);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: prevStorage,
      });
    }
  });

  it("highlights the active word in current-word mode and keywords in keyword mode", () => {
    expect(buildCaptionWordRuns("we ship today", 1, "current-word", true)).toEqual([
      { text: "WE", highlighted: false },
      { text: "SHIP", highlighted: true },
      { text: "TODAY", highlighted: false },
    ]);
    const kw = buildCaptionWordRuns("revenue grew 40 percent because", -1, "keywords", false);
    expect(kw.map((r) => r.highlighted)).toEqual([true, false, true, true, false]);
    expect(buildCaptionWordRuns("a b", 0, "none", false).some((r) => r.highlighted)).toBe(false);
  });

  it("lays out words centered and wraps at maxWidth with the same measure function", () => {
    const style = resolveCaptionStyle(
      {
        id: "clean",
        fontFamily: "Inter",
        fontSize: 42,
        fontWeight: 700,
        color: "#fff",
        highlightColor: "#ff0",
        backgroundColor: "rgba(0,0,0,0.7)",
        outlineColor: "#000",
        position: "bottom",
      },
      400,
      720
    );
    const measure = (t: string) => t.length * 22;
    const runs = buildCaptionWordRuns("aaaa bbbb cccc dddd", 0, "current-word", false);
    const layout = layoutCaptionWords(runs, style, measure);
    const ys = [...new Set(layout.words.map((w) => w.y))];
    expect(ys.length).toBeGreaterThan(1);
    for (const y of ys) {
      const line = layout.words.filter((w) => w.y === y);
      const left = line[0].x;
      const right = line[line.length - 1].x + line[line.length - 1].width;
      expect((left + right) / 2).toBeCloseTo(200);
    }
    expect(style.boxColor).toBe("rgba(0,0,0,0.7)");
    expect(layout.box.height).toBeCloseTo(ys.length * style.lineHeightPx + style.padYPx * 2);
  });
});
