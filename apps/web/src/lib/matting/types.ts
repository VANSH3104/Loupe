import type { ClipMatteState, MatteBrushStroke, MatteOutputMode, MatteParams } from "@/types/editor";

export const MATTING_MODEL_ID = "mediapipe-selfie-segmenter-v1";
export const MATTING_PIPELINE_VERSION = 3;

export const MAX_INFERENCE_EDGE = 512;
/** Longest inference edge for quality "export". */
export const EXPORT_INFERENCE_EDGE = 1024;
/** Matte cache resolution key used by interactive preview renders. */
export const PREVIEW_RESOLUTION_KEY = "720p";

export const DEFAULT_MATTE_PARAMS: MatteParams = {
  edgeRefinement: 0.65,
  edgeFeather: 0.25,
  edgeShift: 0,
  hairDetail: 0.75,
  spillRemoval: 0.75,
  temporalSmoothing: 0.65,
  matteStrength: 1.0,
  maskOpacity: 1.0,
};

export function normalizeMatteParams(partial?: Partial<MatteParams>): MatteParams {
  return {
    edgeRefinement: clamp01(partial?.edgeRefinement ?? DEFAULT_MATTE_PARAMS.edgeRefinement),
    edgeFeather: clamp01(partial?.edgeFeather ?? DEFAULT_MATTE_PARAMS.edgeFeather),
    edgeShift: clamp(partial?.edgeShift ?? DEFAULT_MATTE_PARAMS.edgeShift, -1, 1),
    hairDetail: clamp01(partial?.hairDetail ?? DEFAULT_MATTE_PARAMS.hairDetail),
    spillRemoval: clamp01(partial?.spillRemoval ?? DEFAULT_MATTE_PARAMS.spillRemoval),
    temporalSmoothing: clamp01(partial?.temporalSmoothing ?? DEFAULT_MATTE_PARAMS.temporalSmoothing),
    matteStrength: clamp01(partial?.matteStrength ?? DEFAULT_MATTE_PARAMS.matteStrength),
    maskOpacity: clamp01(partial?.maskOpacity ?? DEFAULT_MATTE_PARAMS.maskOpacity),
  };
}

export function createDefaultClipMatteState(
  enabled = true,
  outputMode: MatteOutputMode = "foreground-behind"
): ClipMatteState {
  return {
    enabled,
    outputMode,
    modelId: MATTING_MODEL_ID,
    params: { ...DEFAULT_MATTE_PARAMS },
    strokes: [],
    version: MATTING_PIPELINE_VERSION,
  };
}

/**
 * Appends a brush stroke to a clip's matte state, keeping its scope. A clip
 * without a matte gets a fresh one that is enabled only for "matte"-scoped
 * strokes: effect / text strokes must never switch on the clip cutout.
 */
export function appendMatteBrushStroke(
  matte: ClipMatteState | undefined,
  stroke: MatteBrushStroke
): ClipMatteState {
  const scope = stroke.scope ?? "matte";
  const base = matte ?? createDefaultClipMatteState(scope === "matte");
  return {
    ...base,
    strokes: [...(base.strokes ?? []), { ...stroke, scope }],
  };
}

export function computeMatteSettingsHash(params: MatteParams, strokes: MatteBrushStroke[]): string {
  const p = [
    params.edgeRefinement.toFixed(2),
    params.edgeFeather.toFixed(2),
    params.edgeShift.toFixed(2),
    params.hairDetail.toFixed(2),
    params.spillRemoval.toFixed(2),
    params.temporalSmoothing.toFixed(2),
    params.matteStrength.toFixed(2),
    params.maskOpacity.toFixed(2),
  ].join(",");
  return `v${MATTING_PIPELINE_VERSION}:${p}:s${strokes.length}`;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
