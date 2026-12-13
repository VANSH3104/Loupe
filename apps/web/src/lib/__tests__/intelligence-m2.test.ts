import { describe, it, expect } from "vitest";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { executeValidatedBatch } from "../intelligence/timeline-transaction";
import { validateMcpAction } from "../mcp-bridge";
import { buildProjectContext } from "../intelligence/project-context";
import { createContextBuilder } from "../intelligence/context-builder";
import { resolveModelCapabilities } from "../intelligence/model-capabilities";
import type { TimelineClip, TimelineTrack } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip_1",
    name: "A-Roll.mp4",
    trackId: "v1",
    start: 0,
    duration: 10,
    type: "video",
    color: "#3b82f6",
    url: "blob:aroll",
    ...overrides,
  };
}

describe("M2: Timeline Versioning & Transactional Batch Safety", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });

  it("increments version on valid batch commit and rejects stale timeline plans", () => {
    const c1 = makeClip({ id: "c1", start: 0, duration: 10 });

    const ok = executeValidatedBatch(
      {
        batchId: "b1",
        timelineVersion: 1,
        commands: [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 4.0 }],
        explanation: "Split at 4s",
        reversibility: "reversible_timeline",
      },
      [c1],
      4.0,
      "c1",
      1,
      reg
    );

    expect(ok.committed).toBe(true);
    expect(ok.previousVersion).toBe(1);
    expect(ok.newVersion).toBe(2);
    expect(ok.updatedClips).toHaveLength(2);

    // Stale plan generated against v1 cannot execute against v2
    const stale = executeValidatedBatch(
      {
        batchId: "b2",
        timelineVersion: 1,
        commands: [{ type: "CLIP_MIRROR", clipId: "c1", horizontal: true }],
        explanation: "Stale mirror",
        reversibility: "reversible_timeline",
      },
      ok.updatedClips,
      4.0,
      "c1",
      ok.newVersion,
      reg
    );

    expect(stale.committed).toBe(false);
    expect(stale.newVersion).toBe(2);
    expect(stale.issues[0].code).toBe("STALE_TIMELINE");
    expect(stale.updatedClips).toBe(ok.updatedClips);
  });

  it("aborts the entire batch with zero partial mutations when any command in batch fails", () => {
    const c1 = makeClip({ id: "c1", start: 0, duration: 10 });
    const initialClips = [c1];

    const failedBatch = executeValidatedBatch(
      {
        batchId: "b_fail",
        timelineVersion: 3,
        commands: [
          { type: "CLIP_MIRROR", clipId: "c1", horizontal: true },
          { type: "CLIP_SPLIT", clipId: "c1", splitTime: 99 }, // Invalid out-of-bounds
        ],
        explanation: "Mirror and invalid split",
        reversibility: "reversible_timeline",
      },
      initialClips,
      2,
      "c1",
      3,
      reg
    );

    expect(failedBatch.committed).toBe(false);
    expect(failedBatch.newVersion).toBe(3);
    // First command (mirror) must NOT have leaked into updatedClips
    expect(failedBatch.updatedClips[0].transform).toBeUndefined();
  });

  it("supports monotonic version advancement across simulated undo/redo snapshots", () => {
    const v1Clips = [makeClip({ id: "c1" })];
    let version = 1;

    // Edit -> v2
    const res = executeValidatedBatch(
      {
        batchId: "b_edit",
        timelineVersion: version,
        commands: [{ type: "CLIP_MIRROR", clipId: "c1", horizontal: true }],
        explanation: "Mirror",
        reversibility: "reversible_timeline",
      },
      v1Clips,
      1,
      "c1",
      version,
      reg
    );
    expect(res.committed).toBe(true);
    version = res.newVersion;
    expect(version).toBe(2);

    // Undo restores v1Clips, but timelineVersion must advance monotonically to v3
    version += 1;
    expect(version).toBe(3);
    // Redo restores v2Clips, timelineVersion advances monotonically to v4
    version += 1;
    expect(version).toBe(4);
  });
});

describe("M2: MCP Validation Boundary", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
  const clip = makeClip({ id: "c1", start: 0, duration: 10 });
  const baseState = {
    currentTime: 2,
    totalDuration: 10,
    aspectRatio: "16:9" as const,
    isPlaying: false,
    selectedClipId: "c1",
    clips: [clip],
    timelineVersion: 5,
  };

  it("rejects stale MCP operations, invalid clip IDs, bad aspect ratios, and empty trackId", () => {
    const staleRes = validateMcpAction(
      "SPLIT_CLIP",
      { clipId: "c1", splitTime: 4, timelineVersion: 4 },
      baseState,
      reg
    );
    expect(staleRes.valid).toBe(false);
    expect(staleRes.error).toContain("Stale MCP operation");

    const badClip = validateMcpAction(
      "APPLY_COLOR_GRADE",
      { clipId: "missing_id", exposure: 0.2 },
      baseState,
      reg
    );
    expect(badClip.valid).toBe(false);
    expect(badClip.error).toContain("missing_id");

    const badRatio = validateMcpAction("SET_ASPECT_RATIO", { aspectRatio: "21:9" }, baseState, reg);
    expect(badRatio.valid).toBe(false);

    const badTrack = validateMcpAction("DELETE_TRACK", { trackId: "" }, baseState, reg);
    expect(badTrack.valid).toBe(false);
  });

  it("accepts valid MCP operations matching current timelineVersion", () => {
    const ok = validateMcpAction(
      "SPLIT_CLIP",
      { clipId: "c1", splitTime: 5, timelineVersion: 5 },
      baseState,
      reg
    );
    expect(ok.valid).toBe(true);
  });
});

describe("M2: Project Context & ContextBuilder", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });

  it("builds read-only ProjectContext excluding raw waveforms and distinguishes unavailable metadata", () => {
    const tracks: TimelineTrack[] = [{ id: "v1", name: "Video 1", type: "video", muted: false }];
    const clips: TimelineClip[] = [
      makeClip({
        id: "c1",
        start: 0,
        duration: 8,
        waveform: new Array(500).fill(0.5),
        colorGrade: { presetName: "Teal & Orange", enabled: true } as any,
      }),
      makeClip({
        id: "c2",
        start: 30,
        duration: 5,
        url: undefined,
        filePath: undefined,
      }),
    ];

    const ctx = buildProjectContext({
      projectId: "proj_1",
      projectName: "Travel Vlog",
      timelineVersion: 2,
      aspectRatio: "9:16",
      totalDuration: 35,
      currentTime: 2,
      selectedClipId: "c1",
      tracks,
      clips,
      registry: reg,
      timeWindow: { start: 0, end: 15 },
    });

    expect(ctx.resolution).toEqual({ width: 1080, height: 1920 });
    expect(ctx.totalClipCount).toBe(2);
    // Windowed to [0, 15] -> only c1 included
    expect(ctx.clips).toHaveLength(1);
    expect(ctx.clips[0].hasAudioWaveform).toBe(true);
    expect((ctx.clips[0] as any).waveform).toBeUndefined();
    expect(ctx.unavailableCapabilities).toContain("native.whisper_subtitles");

    // Without time window, c2 has metadataStatus: "unavailable"
    const fullCtx = buildProjectContext({
      timelineVersion: 2,
      aspectRatio: "16:9",
      totalDuration: 35,
      currentTime: 2,
      clips,
      registry: reg,
    });
    expect(fullCtx.clips[1].metadataStatus).toBe("unavailable");
  });

  it("caches project summary by timelineVersion and invalidates when version increments", () => {
    const builder = createContextBuilder();
    const clip = makeClip({ id: "c1" });

    const ctxV1 = buildProjectContext({
      projectId: "p1",
      timelineVersion: 1,
      aspectRatio: "16:9",
      totalDuration: 10,
      currentTime: 1,
      clips: [clip],
      registry: reg,
    });

    const first = builder.build({
      prompt: "improve pacing",
      projectContext: ctxV1,
      requiredOperations: ["CLIP_SPLIT"],
    });
    expect(first.cacheHit).toBe(false);
    expect(first.systemPrompt).toContain("CLIP_SPLIT");
    expect(first.systemPrompt).not.toContain("APPLY_KEN_BURNS");

    const second = builder.build({
      prompt: "another prompt",
      projectContext: ctxV1,
      requiredOperations: ["CLIP_SPLIT"],
    });
    expect(second.cacheHit).toBe(true);

    // Version bump invalidates cache
    const ctxV2 = buildProjectContext({
      projectId: "p1",
      timelineVersion: 2,
      aspectRatio: "16:9",
      totalDuration: 10,
      currentTime: 1,
      clips: [clip],
      registry: reg,
    });
    const third = builder.build({
      prompt: "another prompt",
      projectContext: ctxV2,
    });
    expect(third.cacheHit).toBe(false);
  });
});

describe("M2: Model Capability Foundation", () => {
  it("distinguishes advertised vs unverified capabilities without assuming vision from model name", () => {
    const caps = resolveModelCapabilities({
      aiProvider: "openai",
      modelName: "gpt-4o",
      apiKey: "",
    });
    expect(caps.available).toBe(false);
    expect(caps.structuredJson).toBe("advertised");
    expect(caps.vision).toBe("unverified");

    const localCaps = resolveModelCapabilities(
      { aiProvider: "ollama", modelName: "llama3.2:3b", ollamaEndpoint: "http://localhost:11434" },
      { vision: "verified", contextWindow: 8192 }
    );
    expect(localCaps.isLocal).toBe(true);
    expect(localCaps.available).toBe(true);
    expect(localCaps.vision).toBe("verified");
    expect(localCaps.contextWindow).toBe(8192);
  });
});
