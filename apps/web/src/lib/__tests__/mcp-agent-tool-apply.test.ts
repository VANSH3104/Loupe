import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimelineClip } from "@/types/editor";
import { defaultResourceRegistry } from "../intelligence/resource-registry";
import { executeValidatedBatch } from "../intelligence/timeline-transaction";
import { mcpBridge, type McpBridgeHandlers, type McpBridgeState } from "../mcp-bridge";

// CALL_AGENT_TOOL must hand the tool's edits to the editor (one apply call),
// not just report them back to the MCP client.

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => Promise<void>) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
}

function makeClips(): TimelineClip[] {
  return [
    { id: "clip_a", name: "A.mp4", trackId: "v1", type: "video", start: 0, duration: 10, color: "#3b82f6", url: "blob:a" },
  ];
}

let editorClips: TimelineClip[];
let editorVersion: number;
let editorCaptions: { captionCues?: any[]; captionStyleId?: string };
let applyEdits: ReturnType<typeof vi.fn>;

function getState(): McpBridgeState {
  return {
    currentTime: 0,
    totalDuration: 10,
    aspectRatio: "16:9",
    isPlaying: false,
    selectedClipId: null,
    clips: editorClips,
    timelineVersion: editorVersion,
  };
}

function initBridge(overrides: Partial<McpBridgeHandlers> = {}) {
  mcpBridge.init({
    getState,
    getCaptions: () => editorCaptions,
    onApplyAgentEdits: applyEdits,
    onApplyColorGrade: vi.fn(),
    onUpdateTransform: vi.fn(),
    onSplitClip: vi.fn(),
    onRippleDelete: vi.fn(),
    onSetAspectRatio: vi.fn(),
    onPlaybackControl: vi.fn(),
    onCaptureFrame: vi.fn(async () => ({ currentTime: 0, aspectRatio: "16:9" })),
    ...overrides,
  } as McpBridgeHandlers);
}

async function callAgentTool(name: string, args: unknown) {
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  const requestId = `r_${Math.random()}`;
  await ws.onmessage!({
    data: JSON.stringify({ type: "ACTION", action: "CALL_AGENT_TOOL", requestId, payload: { name, args } }),
  });
  const reply = ws.sent.map((s) => JSON.parse(s)).find((m) => m.type === "RESPONSE" && m.requestId === requestId);
  return reply.payload;
}

beforeAll(() => {
  vi.useFakeTimers();
  (globalThis as any).WebSocket = FakeWebSocket;
});

afterAll(() => {
  vi.useRealTimers();
  delete (globalThis as any).WebSocket;
});

beforeEach(() => {
  editorClips = makeClips();
  editorVersion = 3;
  editorCaptions = { captionCues: [], captionStyleId: "clean" };
  // Stub editor sink: applies commands the way the editor's plan-apply path does.
  applyEdits = vi.fn((edits: any) => {
    if (edits.commands.length > 0) {
      const res = executeValidatedBatch(
        {
          batchId: "mcp_test",
          timelineVersion: edits.timelineVersion,
          commands: edits.commands,
          explanation: edits.summary,
          reversibility: "reversible_timeline",
        },
        editorClips,
        0,
        null,
        editorVersion,
        defaultResourceRegistry
      );
      if (!res.committed) return res.error ?? "rejected";
      editorClips = res.updatedClips;
      editorVersion = res.newVersion;
    }
    if (edits.captionStyleId !== undefined) editorCaptions = { ...editorCaptions, captionStyleId: edits.captionStyleId };
    return null;
  });
  initBridge();
});

describe("MCP CALL_AGENT_TOOL applies edits to the editor", () => {
  it("split reaches the editor apply function exactly once and the response carries the diff", async () => {
    const res = await callAgentTool("split", { clipId: "clip_a", time: 4 });
    expect(res.success).toBe(true);
    expect(applyEdits).toHaveBeenCalledTimes(1);
    const edits = applyEdits.mock.calls[0][0];
    expect(edits.commands).toEqual([{ type: "CLIP_SPLIT", clipId: "clip_a", splitTime: 4 }]);
    expect(edits.timelineVersion).toBe(3);
    expect(editorClips).toHaveLength(2);
    expect(res.data.applied).toBe(true);
    expect(res.data.diff).toContain("Timeline diff");
  });

  it("set_caption_style reaches the editor apply function once with the new style and no commands", async () => {
    const res = await callAgentTool("set_caption_style", { styleId: "sideline" });
    expect(res.success).toBe(true);
    expect(applyEdits).toHaveBeenCalledTimes(1);
    const edits = applyEdits.mock.calls[0][0];
    expect(edits.captionStyleId).toBe("sideline");
    expect(edits.captionCues).toBeUndefined();
    expect(edits.commands).toEqual([]);
    expect(editorCaptions.captionStyleId).toBe("sideline");
    expect(res.message).toContain("Captions now");
  });

  it("read-only tools do not call the editor apply function", async () => {
    const res = await callAgentTool("get_timeline", {});
    expect(res.success).toBe(true);
    expect(applyEdits).not.toHaveBeenCalled();
  });

  it("does not apply when the timeline changed while the tool ran", async () => {
    let calls = 0;
    initBridge({
      getState: () => {
        calls += 1;
        // validate + snapshot see v3; the editor has moved on by the time the tool finishes.
        return { ...getState(), timelineVersion: calls <= 2 ? 3 : 4 };
      },
    });
    const res = await callAgentTool("split", { clipId: "clip_a", time: 4 });
    expect(applyEdits).not.toHaveBeenCalled();
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/changed/i);
  });
});
