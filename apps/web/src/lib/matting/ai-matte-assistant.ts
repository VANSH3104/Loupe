import type { MatteBrushStroke, MatteParams } from "@/types/editor";
import { clamp, clamp01 } from "./types";

export interface MatteAssistantResult {
  paramPatch: Partial<MatteParams>;
  addedStrokes: MatteBrushStroke[];
  explanation: string;
}

/**
 * Translates natural-language mask refinement instructions into nondestructive
 * MatteParams adjustments and/or localized MatteBrushStroke operations without
 * regenerating or overwriting the underlying AI matte.
 */
export class AIMatteAssistant {
  interpret(instruction: string, currentParams: MatteParams): MatteAssistantResult {
    const q = instruction.toLowerCase().trim();
    const paramPatch: Partial<MatteParams> = {};
    const addedStrokes: MatteBrushStroke[] = [];
    const notes: string[] = [];

    if (
      q.includes("hair") &&
      (q.includes("natural") ||
        q.includes("detail") ||
        q.includes("preserve") ||
        q.includes("soft") ||
        q.includes("halo") ||
        q.includes("clean") ||
        q.includes("refine") ||
        q.includes("edge"))
    ) {
      paramPatch.hairDetail = clamp01(Math.max(currentParams.hairDetail, 0.85) + 0.1);
      paramPatch.edgeRefinement = clamp01(Math.max(currentParams.edgeRefinement, 0.78));
      paramPatch.edgeFeather = clamp01(Math.max(currentParams.edgeFeather, 0.35));
      paramPatch.spillRemoval = clamp01(Math.max(currentParams.spillRemoval, 0.82));
      notes.push("boosted hair detail, guided edge refinement, and spill removal");
    }

    if (q.includes("halo") || q.includes("green") || q.includes("outline") || q.includes("spill") || q.includes("contamination")) {
      paramPatch.spillRemoval = clamp01(Math.max(currentParams.spillRemoval, 0.92));
      paramPatch.edgeShift = clamp(currentParams.edgeShift - 0.12, -1, 1);
      notes.push("increased foreground spill decontamination and slightly contracted edge");
    }

    if (q.includes("tight") || q.includes("shrink") || q.includes("remove") && (q.includes("background") || q.includes("around"))) {
      paramPatch.edgeShift = clamp((paramPatch.edgeShift ?? currentParams.edgeShift) - 0.18, -1, 1);
      paramPatch.edgeRefinement = clamp01(Math.max(currentParams.edgeRefinement, 0.8));
      notes.push("tightened matte boundary to remove background fringes");
    }

    if (q.includes("expand") || q.includes("wider") || q.includes("looser")) {
      paramPatch.edgeShift = clamp((paramPatch.edgeShift ?? currentParams.edgeShift) + 0.18, -1, 1);
      notes.push("expanded matte boundary slightly");
    }

    if (q.includes("flicker") || q.includes("jitter") || q.includes("glitter") || q.includes("stable") || q.includes("smooth")) {
      paramPatch.temporalSmoothing = clamp01(Math.max(currentParams.temporalSmoothing, 0.82));
      paramPatch.edgeRefinement = clamp01(Math.max(currentParams.edgeRefinement, 0.75));
      notes.push("increased motion-aware temporal stabilization");
    }

    if (q.includes("shoulder") || q.includes("head")) {
      if (q.includes("restore") || q.includes("missing") || q.includes("add")) {
        const isLeft = q.includes("left");
        const isRight = q.includes("right");
        const isHead = q.includes("head");
        const cx = isHead ? 0.5 : isLeft ? 0.36 : isRight ? 0.64 : 0.5;
        const cy = isHead ? 0.28 : 0.66;
        addedStrokes.push({
          id: `ai-stroke-${Date.now()}`,
          mode: "add",
          points: [
            { x: cx - 0.04, y: cy },
            { x: cx, y: cy - 0.02 },
            { x: cx + 0.04, y: cy },
          ],
          radius: 0.075,
          softness: 0.65,
        });
        notes.push(`added nondestructive restore brush over ${isHead ? "head" : isLeft ? "left shoulder" : isRight ? "right shoulder" : "shoulders"}`);
      } else if (q.includes("clean") || q.includes("remove")) {
        paramPatch.edgeRefinement = clamp01(Math.max(currentParams.edgeRefinement, 0.82));
        paramPatch.spillRemoval = clamp01(Math.max(currentParams.spillRemoval, 0.85));
        notes.push("refined shoulder/head boundary edges and reduced background spill");
      }
    }

    if (notes.length === 0) {
      paramPatch.edgeRefinement = clamp01(currentParams.edgeRefinement + 0.1);
      paramPatch.spillRemoval = clamp01(currentParams.spillRemoval + 0.1);
      notes.push("applied balanced edge refinement and decontamination");
    }

    return {
      paramPatch,
      addedStrokes,
      explanation: `Matte updated: ${notes.join("; ")}.`,
    };
  }
}
