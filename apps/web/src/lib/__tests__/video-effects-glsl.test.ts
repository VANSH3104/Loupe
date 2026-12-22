import { describe, expect, it } from "vitest";
import {
  BUILTIN_VIDEO_EFFECTS,
  DEFAULT_CUSTOM_EFFECT_GLSL,
  computeEffectClipCssFilter,
} from "../video-effects-registry";
import { isGlslShaderCode, normalizeFragmentShader } from "../webgl-shader-pass";

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function uniformNamesFor(key: string): string[] {
  const snake = key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
  return [`u_${key}`, `u_${snake}`];
}

function referencesOutsideDeclaration(code: string, ident: string): boolean {
  const body = stripComments(code)
    .split("\n")
    .filter((line) => !new RegExp(`^\\s*uniform\\s+\\w+\\s+${ident}\\s*;`).test(line))
    .join("\n");
  return new RegExp(`\\b${ident}\\b`).test(body);
}

function balanced(src: string): boolean {
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const stack: string[] = [];
  for (const ch of stripComments(src)) {
    if (ch === "(" || ch === "[" || ch === "{") stack.push(ch);
    else if (ch in pairs) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  return stack.length === 0;
}

describe("built-in video effect GLSL bodies", () => {
  for (const fx of BUILTIN_VIDEO_EFFECTS) {
    describe(fx.id, () => {
      it("is a real shader, not a stub", () => {
        const stripped = stripComments(fx.code).trim();
        expect(stripped.length).toBeGreaterThan(40);
        expect(fx.code).not.toMatch(/\/\/\s*\.\.\./);
        expect(isGlslShaderCode(fx.code)).toBe(true);
        expect(/void\s+main\s*\(\s*\)/.test(stripped)).toBe(true);
        expect(/\bfragColor\s*=/.test(stripped)).toBe(true);
        expect(balanced(fx.code)).toBe(true);
      });

      it("references every declared param", () => {
        for (const p of fx.params) {
          const used = uniformNamesFor(p.key).some((name) => referencesOutsideDeclaration(fx.code, name));
          expect(used, `${fx.id} param ${p.key}`).toBe(true);
        }
      });

      it("uses every uniform it declares", () => {
        const declared = [...stripComments(fx.code).matchAll(/\buniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]);
        for (const name of declared) {
          expect(referencesOutsideDeclaration(fx.code, name), `${fx.id} uniform ${name}`).toBe(true);
        }
      });

      it("normalizes to a GLSL ES 3.00 shader that declares each uniform exactly once", () => {
        const normalized = normalizeFragmentShader(fx.code, fx.params.map((p) => p.key));
        expect(normalized.startsWith("#version 300 es")).toBe(true);
        const decls = [...normalized.matchAll(/\buniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]);
        expect(new Set(decls).size).toBe(decls.length);
        for (const ident of ["u_input", "u_resolution", "u_time"]) {
          if (new RegExp(`\\b${ident}\\b`).test(stripComments(fx.code))) {
            expect(decls, `${fx.id} needs ${ident}`).toContain(ident);
          }
        }
        for (const p of fx.params) {
          const declaredOrAuto = uniformNamesFor(p.key).some((n) => decls.includes(n));
          expect(declaredOrAuto, `${fx.id} declares ${p.key}`).toBe(true);
        }
      });
    });
  }

  it("default custom effect code is a real shader", () => {
    expect(isGlslShaderCode(DEFAULT_CUSTOM_EFFECT_GLSL)).toBe(true);
  });
});

describe("computeEffectClipCssFilter with GLSL bodies", () => {
  const cfg = (effectId: string, code: string | undefined) =>
    ({ effectId, amount: 100, params: {}, code }) as unknown as Parameters<typeof computeEffectClipCssFilter>[0];

  it("returns no CSS when the clip carries GLSL so preview does not double-apply it", () => {
    const fx = BUILTIN_VIDEO_EFFECTS.find((e) => e.id === "vfx_duotone")!;
    expect(computeEffectClipCssFilter(cfg(fx.id, fx.code))).toBe("");
  });

  it("keeps the CSS chain for legacy clips whose code is a comment", () => {
    expect(computeEffectClipCssFilter(cfg("vfx_noir", "// Noir: scaled CSS filter chain"))).toMatch(/grayscale/);
  });
});
