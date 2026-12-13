import { describe, it, expect } from "vitest";
import { buildProjectContext } from "../intelligence/project-context";
import { defaultContextBuilder } from "../intelligence/context-builder";
import { createResourceRegistry } from "../intelligence/resource-registry";
import {
  createChatSession,
  deriveChatTitle,
  groupChatSessionsByDate,
  loadChatSessions,
  saveChatSessions,
} from "../chat-store";
import { requiresConfirmationForPlan, executeAiEditorPrompt } from "../ai-service";
import type { ChatContextAttachment, ChatSession, TimelineClip, TimelineTrack } from "@/types/editor";

describe("Timeline Multi-Selection & AI Context Exposure", () => {
  const tracks: TimelineTrack[] = [
    { id: "v2", name: "Track 2", type: "video", index: 1 },
    { id: "v1", name: "Track 1", type: "video", index: 0 },
    { id: "a1", name: "Audio 1", type: "audio", index: 2 },
  ];

  const clips: TimelineClip[] = [
    {
      id: "c1",
      name: "intro.mp4",
      start: 0,
      duration: 5,
      trackId: "v1",
      color: "#3b82f6",
      type: "video",
      url: "blob:intro",
    },
    {
      id: "c2",
      name: "broll.mp4",
      start: 5,
      duration: 4,
      trackId: "v2",
      color: "#3b82f6",
      type: "video",
      url: "blob:broll",
    },
    {
      id: "c3",
      name: "music.mp3",
      start: 0,
      duration: 9,
      trackId: "a1",
      color: "#10b981",
      type: "audio",
      url: "blob:music",
    },
  ];

  it("exposes selectedClipIds and resolved selectedClips array with metadata to AI ProjectContext", () => {
    const registry = createResourceRegistry({
      isDesktop: () => false,
      hasDom: () => true,
      getSettings: () => ({}),
    });

    const ctx = buildProjectContext({
      projectId: "proj_1",
      projectName: "Multi-Select Demo",
      timelineVersion: 3,
      aspectRatio: "16:9",
      totalDuration: 9,
      currentTime: 2.5,
      selectedClipId: "c3",
      selectedClipIds: ["c1", "c3"],
      tracks,
      clips,
      registry,
    });

    expect(ctx.selectedClipIds).toEqual(["c1", "c3"]);
    expect(ctx.selectedClips).toHaveLength(2);
    expect(ctx.selectedClips[0]).toMatchObject({
      id: "c1",
      name: "intro.mp4",
      type: "video",
      trackId: "v1",
      trackIndex: 0,
      startTime: 0,
      duration: 5,
    });
    expect(ctx.selectedClips[0].metadata.url).toBe("blob:intro");

    expect(ctx.selectedClips[1]).toMatchObject({
      id: "c3",
      name: "music.mp3",
      type: "audio",
      trackId: "a1",
      trackIndex: 2,
      startTime: 0,
      duration: 9,
    });

    const built = defaultContextBuilder.build({
      prompt: "Fade out selected clips",
      projectContext: ctx,
    });
    expect(built.userMessage).toContain("Selected (2): c1,c3");
    expect(built.userMessage).toContain("c1 (video, track[0]=v1)");
    expect(built.userMessage).toContain("c3 (audio, track[2]=a1)");
  });

  it("falls back to single selectedClipId when selectedClipIds is omitted", () => {
    const registry = createResourceRegistry({
      isDesktop: () => false,
      hasDom: () => true,
      getSettings: () => ({}),
    });

    const ctx = buildProjectContext({
      timelineVersion: 1,
      aspectRatio: "16:9",
      totalDuration: 9,
      currentTime: 0,
      selectedClipId: "c2",
      tracks,
      clips,
      registry,
    });

    expect(ctx.selectedClipIds).toEqual(["c2"]);
    expect(ctx.selectedClips).toHaveLength(1);
    expect(ctx.selectedClips[0].trackIndex).toBe(1);
  });

  it("serializes attached timeline range and clip chips into AI context", () => {
    const registry = createResourceRegistry({
      isDesktop: () => false,
      hasDom: () => true,
      getSettings: () => ({}),
    });

    const attachments: ChatContextAttachment[] = [
      {
        id: "att_1",
        kind: "range",
        label: "0:02.3–0:08.5 (2)",
        startTime: 2.3,
        endTime: 8.5,
        duration: 6.2,
        clips: [
          {
            id: "c1",
            name: "intro.mp4",
            type: "video",
            trackId: "v1",
            trackIndex: 0,
            startTime: 0,
            duration: 5,
          },
          {
            id: "c2",
            name: "broll.mp4",
            type: "video",
            trackId: "v2",
            trackIndex: 1,
            startTime: 5,
            duration: 4,
          },
        ],
      },
    ];

    const ctx = buildProjectContext({
      projectId: "proj_att",
      projectName: "Chip Context Demo",
      timelineVersion: 4,
      aspectRatio: "16:9",
      totalDuration: 9,
      currentTime: 3,
      attachments,
      tracks,
      clips,
      registry,
    });

    const built = defaultContextBuilder.build({
      prompt: "Remove pauses in this range",
      projectContext: ctx,
    });

    expect(built.userMessage).toContain("Attached Timeline Context (1):");
    expect(built.userMessage).toContain("[range] 0:02.3–0:08.5 (2): 2.3s..8.5s (duration 6.2s)");
    expect(built.userMessage).toContain("c1 (video, track[0]=v1)");
    expect(built.userMessage).toContain("c2 (video, track[1]=v2)");
  });

  it("persists multi-chat sessions and groups them into TODAY, PREVIOUS 7 DAYS, and OLDER", () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
    };

    expect(deriveChatTitle("   look   remove and make it better for social media reels  ")).toBe(
      "look remove and make it better for s..."
    );

    const now = new Date("2026-11-27T18:00:00Z").getTime();
    const sToday: ChatSession = { ...createChatSession("p1"), title: "Today chat", updatedAt: now - 1000 };
    const sWeek: ChatSession = {
      ...createChatSession("p1"),
      title: "3 days ago",
      updatedAt: now - 3 * 24 * 60 * 60 * 1000,
    };
    const sOlder: ChatSession = {
      ...createChatSession("p1"),
      title: "Last month",
      updatedAt: now - 20 * 24 * 60 * 60 * 1000,
    };

    saveChatSessions([sToday, sWeek, sOlder], "p1");
    const loaded = loadChatSessions("p1");
    expect(loaded).toHaveLength(3);

    const grouped = groupChatSessionsByDate(loaded, now);
    expect(grouped.today.map((s) => s.title)).toEqual(["Today chat"]);
    expect(grouped.previous7Days.map((s) => s.title)).toEqual(["3 days ago"]);
    expect(grouped.older.map((s) => s.title)).toEqual(["Last month"]);
  });

  it("gates plan confirmation according to auto, mixed, and manual execution modes", () => {
    const safeGrade = [{ type: "APPLY_COLOR_GRADE" as const, clipId: "c1", exposure: 0.3 }];
    const destructiveDelete = [{ type: "RIPPLE_DELETE" as const, clipId: "c1" }];
    const multiClipGrade = [
      { type: "APPLY_COLOR_GRADE" as const, clipId: "c1", exposure: 0.3 },
      { type: "APPLY_COLOR_GRADE" as const, clipId: "c2", exposure: 0.3 },
    ];

    expect(requiresConfirmationForPlan("auto", destructiveDelete)).toBe(false);
    expect(requiresConfirmationForPlan("manual", safeGrade)).toBe(true);
    expect(requiresConfirmationForPlan("mixed", safeGrade)).toBe(false);
    expect(requiresConfirmationForPlan("mixed", destructiveDelete)).toBe(true);
    expect(requiresConfirmationForPlan("mixed", multiClipGrade)).toBe(true);
  });

  it("emits agent steps and structured clarification options when target clip is missing", async () => {
    const emitted: string[] = [];
    const res = await executeAiEditorPrompt({
      prompt: "Grade this clip warm",
      clips,
      currentTime: 1,
      selectedClipId: null,
      timelineVersion: 2,
      onStep: (s) => emitted.push(s.label),
    });

    expect(res.requiresClarification).toBe(true);
    expect(res.clarification?.options?.length).toBeGreaterThan(0);
    expect(res.clarification?.allowCustomInput).toBe(true);
    expect(emitted.some((l) => l.includes("Read timeline"))).toBe(true);
  });
});
