import type { MatteParams } from "@/types/editor";
import { clamp01, DEFAULT_MATTE_PARAMS } from "./types";

/**
 * Spatial edge-preserving bilateral denoiser and alpha curve refiner.
 * Cleans 1-pixel confidence speckles around hair and shoulders without blurring
 * sharp subject boundaries, and applies editable edge shift / feather / strength.
 */
export class MatteEdgeRefiner {
  private scratchSpatial: Float32Array | null = null;

  spatialDenoise(
    rawMask: Float32Array,
    mw: number,
    mh: number,
    invertMask: boolean,
    hairDetail = DEFAULT_MATTE_PARAMS.hairDetail
  ): Float32Array {
    const len = Math.min(rawMask.length, mw * mh);
    if (!this.scratchSpatial || this.scratchSpatial.length < len) {
      this.scratchSpatial = new Float32Array(len);
    }
    const out = this.scratchSpatial.subarray(0, len);

    if (mw < 4 || mh < 4) {
      for (let i = 0; i < len; i++) {
        out[i] = invertMask ? 1 - rawMask[i] : rawMask[i];
      }
      return out;
    }

    // Higher hairDetail tightens range sigma so fine strands are preserved
    const sigmaR = 0.22 - clamp01(hairDetail) * 0.09; // 0.13 .. 0.22
    const invTwoSigmaR2 = 1 / (2 * sigmaR * sigmaR);

    for (let y = 0; y < mh; y++) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y;
      const y2 = y + 1 < mh ? y + 1 : mh - 1;
      for (let x = 0; x < mw; x++) {
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x;
        const x2 = x + 1 < mw ? x + 1 : mw - 1;

        const cRaw = rawMask[y1 * mw + x1];
        const c = invertMask ? 1 - cRaw : cRaw;

        let sum = c * 2.0;
        let wSum = 2.0;

        const rows = [y0, y1, y2];
        const cols = [x0, x1, x2];
        for (let ry = 0; ry < 3; ry++) {
          const rowOff = rows[ry] * mw;
          for (let rx = 0; rx < 3; rx++) {
            if (ry === 1 && rx === 1) continue;
            const nRaw = rawMask[rowOff + cols[rx]];
            const n = invertMask ? 1 - nRaw : nRaw;
            const diff = n - c;
            const spatialW = ry === 1 || rx === 1 ? 1.0 : 0.707;
            const rangeW = Math.exp(-(diff * diff) * invTwoSigmaR2);
            const w = spatialW * rangeW;
            sum += n * w;
            wSum += w;
          }
        }
        out[y1 * mw + x1] = sum / wSum;
      }
    }

    return out;
  }

  confidenceToAlpha(
    confidence: number,
    params: MatteParams = DEFAULT_MATTE_PARAMS
  ): number {
    // edgeShift (-1..1) shifts the 0.5 threshold by -0.18..+0.18 (contract/expand)
    const center = 0.5 - params.edgeShift * 0.18;
    // edgeFeather (0..1) controls transition width (0.06 .. 0.30 half-width)
    const halfWidth = 0.06 + clamp01(params.edgeFeather) * 0.24;
    const low = clamp01(center - halfWidth);
    const high = Math.max(low + 0.02, clamp01(center + halfWidth));

    const t = confidence <= low ? 0 : confidence >= high ? 1 : (confidence - low) / (high - low);
    const smooth = t * t * (3 - 2 * t);
    const strengthened = Math.pow(smooth, 1 / (0.65 + clamp01(params.matteStrength) * 0.7));
    return Math.round(clamp01(strengthened * clamp01(params.maskOpacity)) * 255);
  }
}
