interface TemporalState {
  prevConfidence: Float32Array;
  mw: number;
  mh: number;
  lastTimeSec: number;
}

/**
 * Motion-aware temporal matte stabilizer.
 * Dampens micro-jitter on static and semi-transparent hair/shoulder boundaries
 * while snapping immediately during fast motion, head turns, or seek jumps.
 */
export class MatteTemporalProcessor {
  private readonly states = new Map<string, TemporalState>();

  stabilize(
    cleanedConfidence: Float32Array,
    mw: number,
    mh: number,
    cacheKey: string,
    timeSec: number,
    temporalSmoothing = 0.65
  ): Float32Array {
    const len = Math.min(cleanedConfidence.length, mw * mh);
    const out = new Float32Array(len);

    if (temporalSmoothing <= 0.02) {
      out.set(cleanedConfidence.subarray(0, len));
      return out;
    }

    const prevState = this.states.get(cacheKey);
    const isDiscontinuous =
      !prevState ||
      prevState.mw !== mw ||
      prevState.mh !== mh ||
      prevState.prevConfidence.length !== len ||
      Math.abs(timeSec - prevState.lastTimeSec) > 0.35;

    if (isDiscontinuous) {
      out.set(cleanedConfidence.subarray(0, len));
      this.states.set(cacheKey, {
        prevConfidence: new Float32Array(out),
        mw,
        mh,
        lastTimeSec: timeSec,
      });
      return out;
    }

    const prev = prevState.prevConfidence;
    // Scale deadzone & damping strength by user temporalSmoothing (0..1)
    // Prioritize zero motion lag: damp only static micro-jitter (< 0.035), snap on any real edge motion.
    const dampScale = Math.max(0.15, Math.min(1, temporalSmoothing));
    const deadzoneAlpha = 0.10 + (1 - dampScale) * 0.20;
    const edgeAlpha = 0.72 + (1 - dampScale) * 0.25;

    for (let i = 0; i < len; i++) {
      const cur = cleanedConfidence[i];
      const p = prev[i];
      const delta = Math.abs(cur - p);

      let alpha: number;
      if (delta < 0.045) {
        alpha = deadzoneAlpha;
      } else if (delta >= 0.12) {
        // Any real subject motion: snap immediately to prevent mask lag
        alpha = 1.0;
      } else {
        alpha = edgeAlpha + ((delta - 0.045) / 0.075) * (1.0 - edgeAlpha);
      }

      const next = p + (cur - p) * alpha;
      prev[i] = next;
      out[i] = next;
    }

    prevState.lastTimeSec = timeSec;
    return out;
  }

  clear(cacheKey?: string): void {
    if (!cacheKey) {
      this.states.clear();
      return;
    }
    this.states.delete(cacheKey);
  }
}
