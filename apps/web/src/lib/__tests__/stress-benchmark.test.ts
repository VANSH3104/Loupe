import os from "node:os";
import { describe, expect, it } from "vitest";
import type { TimelineClip, TimelineTrack } from "@/types/editor";
import {
  buildFramePlan,
  buildCurveLut,
  cssFilterToColorMatrices,
  extractGradeUniforms,
} from "../unified-webgl-compositor";
import {
  evaluateCutTransition,
  evaluateMotionAtTime,
  evaluateTransformKeyframes,
} from "../motion-engine";
import {
  buildGlTransitionShader,
  getGlTransition,
  GL_TRANSITIONS,
} from "../gl-transitions";
import { resolveStageComposition, DEFAULT_STAGE_PRESETS } from "../stage-presets";
import { computeTrackDuckMultiplier } from "../audio-ducking";
import { closeTimelineGaps, hasTimelineGaps } from "../timeline-gaps";

interface StressResult {
  domain: string;
  fpsTarget: number;
  budgetMs: number;
  avgMs: number;
  p95Ms: number;
  opsPerSec: number;
  headroomPct: number;
}

const FPS_PROFILES = [
  { label: "24fps (Cinema)", fps: 24, budgetMs: 1000 / 24 },
  { label: "30fps (Standard)", fps: 30, budgetMs: 1000 / 30 },
  { label: "60fps (Smooth)", fps: 60, budgetMs: 1000 / 60 },
  { label: "120fps (ProMotion)", fps: 120, budgetMs: 1000 / 120 },
] as const;

const RESOLUTION_PROFILES = [
  { label: "720p HD", width: 1280, height: 720 },
  { label: "1080p FHD", width: 1920, height: 1080 },
  { label: "1080x1920 Vertical", width: 1080, height: 1920 },
  { label: "4K UHD", width: 3840, height: 2160 },
] as const;

function buildStressTimeline(clipCount: number): {
  clips: TimelineClip[];
  tracks: TimelineTrack[];
} {
  const tracks: TimelineTrack[] = [
    { id: "grid", name: "Grid", type: "video" },
    { id: "text1", name: "Text 1", type: "text" },
    { id: "v2", name: "Track 2", type: "video" },
    { id: "v1", name: "Track 1", type: "video" },
    { id: "a1", name: "Audio 1", type: "audio", duckRole: "anchor" },
    { id: "a2", name: "Audio 2", type: "audio", duckRole: "follower" },
  ];

  const clips: TimelineClip[] = [];
  const presetIds = GL_TRANSITIONS.map((t) => `motion-${t.id}`);

  for (let i = 0; i < clipCount; i++) {
    const start = Number((i * 1.5).toFixed(3));
    const isEven = i % 2 === 0;
    const presetId = presetIds[i % presetIds.length];

    clips.push({
      id: `v_${i}`,
      name: `Video ${i}`,
      type: "video",
      trackId: i % 5 === 0 ? "v2" : "v1",
      start,
      duration: 1.5,
      offset: 0,
      sourceIn: 0,
      url: `/media/clip_${i % 4}.mp4`,
      motionIn: {
        presetId,
        duration: 0.6,
        intensity: 1,
        easing: "ease-in-out",
      },
      filter: "contrast(1.12) saturate(1.18) brightness(1.03)",
      colorAdjustments: {
        exposure: 0.1,
        contrast: 12,
        saturation: 15,
        temperature: 8,
        tint: -4,
        highlights: -10,
        shadows: 14,
      },
      keyframes: {
        scale: [
          { time: 0, value: 1, easing: "ease-out" },
          { time: 1.5, value: 1.08, easing: "ease-in" },
        ],
        opacity: [
          { time: 0, value: 0.9 },
          { time: 0.5, value: 1 },
        ],
      },
    });

    if (isEven) {
      clips.push({
        id: `a_${i}`,
        name: `Audio ${i}`,
        type: "audio",
        trackId: i % 4 === 0 ? "a1" : "a2",
        start,
        duration: 1.5,
        offset: 0,
        url: `/media/audio_${i % 2}.mp3`,
      });
    }
  }

  return { clips, tracks };
}

function measureBatch(
  domain: string,
  fpsTarget: number,
  iterations: number,
  fn: (iter: number) => void
): StressResult {
  // Warmup
  for (let i = 0; i < Math.min(50, iterations); i++) fn(i);

  const samples: number[] = [];
  const tStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    const s0 = performance.now();
    fn(i);
    samples.push(performance.now() - s0);
  }
  const totalMs = performance.now() - tStart;
  samples.sort((a, b) => a - b);
  const avgMs = totalMs / iterations;
  const p95Ms = samples[Math.floor(samples.length * 0.95)] ?? avgMs;
  const budgetMs = 1000 / fpsTarget;
  const opsPerSec = totalMs > 0 ? Math.round((iterations / totalMs) * 1000) : 0;
  const headroomPct = Number((((budgetMs - avgMs) / budgetMs) * 100).toFixed(2));

  return { domain, fpsTarget, budgetMs, avgMs, p95Ms, opsPerSec, headroomPct };
}

describe("Cross-Domain Stress Benchmark (MacBook / Windows / Multi-FPS / Multi-Scale)", () => {
  it("stays within 24/30/60/120fps CPU frame budgets under heavy multi-clip timelines", () => {
    const hostInfo = {
      platform: `${os.platform()} ${os.arch()}`,
      cpus: os.cpus().length,
      model: os.cpus()[0]?.model ?? "unknown",
      memoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      node: process.version,
    };

    const results: StressResult[] = [];

    // 1. Multi-scale frame planning (10, 50, 200, 500 clips) across 24/30/60/120fps
    for (const clipCount of [10, 50, 200, 500]) {
      const { clips } = buildStressTimeline(clipCount);
      const totalDur = clipCount * 1.5;
      for (const profile of FPS_PROFILES) {
        const res = measureBatch(
          `buildFramePlan(${clipCount} clips) @ ${profile.label}`,
          profile.fps,
          300,
          (i) => {
            const t = ((i * 13) % Math.max(1, Math.floor(totalDur * 10))) / 10;
            buildFramePlan(clips, t, ["grid", "text1", "v2", "v1"]);
          }
        );
        results.push(res);
        expect(res.avgMs).toBeLessThan(profile.budgetMs);
      }
    }

    // 2. Multi-resolution stage composition + grade + curve LUT stress
    const { clips: stageClips } = buildStressTimeline(12);
    for (const resProfile of RESOLUTION_PROFILES) {
      const preset = DEFAULT_STAGE_PRESETS[0];
      const res = measureBatch(
        `stage+grade+LUT (${resProfile.label} ${resProfile.width}x${resProfile.height})`,
        120,
        500,
        (i) => {
          resolveStageComposition(
            preset.slots,
            stageClips,
            resProfile.width,
            resProfile.height,
            0.5
          );
          cssFilterToColorMatrices("contrast(1.2) saturate(1.15) hue-rotate(8deg)");
          extractGradeUniforms({
            exposure: 0.2,
            contrast: 18,
            saturation: 14,
            temperature: 10,
            tint: -5,
          });
          buildCurveLut({
            r: `0 ${0.24 + (i % 5) * 0.01} 0.5 0.78 1`,
            g: "0 0.25 0.52 0.77 1",
            b: "0 0.22 0.48 0.74 1",
          });
        }
      );
      results.push(res);
      expect(res.avgMs).toBeLessThan(8.33);
    }

    // 3. Heavy GLSL shader assembly + motion + cut transition + keyframe + audio ducking per frame
    const { clips: heavyClips, tracks: heavyTracks } = buildStressTimeline(100);
    const motionStress = measureBatch(
      "frame-eval(motion+cut+kf+glsl+ducking)",
      120,
      2000,
      (i) => {
        const t = (i % 600) * 0.025;
        const clip = heavyClips[i % heavyClips.length];
        evaluateMotionAtTime(clip, t);
        evaluateTransformKeyframes(clip.keyframes, t - clip.start);
        evaluateCutTransition(heavyClips[0], heavyClips[2], 1.48);
        const tr = getGlTransition(GL_TRANSITIONS[i % GL_TRANSITIONS.length].id);
        if (tr) buildGlTransitionShader(tr.glsl);
        computeTrackDuckMultiplier({
          trackId: "a2",
          time: t,
          clips: heavyClips,
          tracks: heavyTracks,
          duckDb: 12,
        });
      }
    );
    results.push(motionStress);
    expect(motionStress.avgMs).toBeLessThan(8.33);

    // 4. Large-timeline gap-closing stress (500 clips with scattered gaps)
    const gappedClips: TimelineClip[] = Array.from({ length: 500 }, (_, i) => ({
      id: `g_${i}`,
      name: `Clip ${i}`,
      type: "video",
      trackId: "v1",
      start: i * 3 + 2,
      duration: 1.5,
      offset: 0,
      url: "/media/a.mp4",
    }));
    const gapStress = measureBatch("closeTimelineGaps(500 clips)", 60, 200, () => {
      hasTimelineGaps(gappedClips, "v1");
      closeTimelineGaps(gappedClips, "v1");
    });
    results.push(gapStress);
    expect(gapStress.avgMs).toBeLessThan(16.67);

    console.info(
      `[stress-benchmark] host=${JSON.stringify(hostInfo)}\n` +
        results
          .map(
            (r) =>
              `  ${r.domain}: avg=${r.avgMs.toFixed(4)}ms p95=${r.p95Ms.toFixed(
                4
              )}ms budget=${r.budgetMs.toFixed(2)}ms headroom=${r.headroomPct}% (${r.opsPerSec} ops/s)`
          )
          .join("\n")
    );
  });
});
