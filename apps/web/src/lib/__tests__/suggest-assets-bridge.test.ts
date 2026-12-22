import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mcpBridge, type McpBridgeHandlers } from "../mcp-bridge";
import { answerChoice, subscribeChoice, type PendingChoice } from "../ai/agent-choice";
import { listLibrary } from "../library/library-registry";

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

beforeAll(() => {
  vi.useFakeTimers();
  (globalThis as any).WebSocket = FakeWebSocket;
  mcpBridge.init({
    getState: () => ({
      currentTime: 0,
      totalDuration: 10,
      aspectRatio: "16:9",
      isPlaying: false,
      selectedClipId: null,
      clips: [],
      timelineVersion: 1,
    }),
  } as unknown as McpBridgeHandlers);
});

afterAll(() => {
  vi.useRealTimers();
  delete (globalThis as any).WebSocket;
});

function send(action: string, payload: unknown) {
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  const requestId = `r_${Math.random()}`;
  const done = ws.onmessage!({ data: JSON.stringify({ type: "ACTION", action, requestId, payload }) });
  const reply = async () => {
    await done;
    return ws.sent.map((s) => JSON.parse(s)).find((m) => m.type === "RESPONSE" && m.requestId === requestId).payload;
  };
  return reply;
}

describe("suggest_assets over the MCP bridge", () => {
  it("shows ranked library cards, marks the best match, and returns only the user's pick", async () => {
    const target = listLibrary()[0];
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));

    const reply = send("SUGGEST_ASSETS", { query: target.name, reason: "closest to your request" });
    await vi.waitFor(() => expect(shown).not.toBeNull());

    const opts = shown!.request.options;
    expect(opts[0].recommended).toBe(true);
    expect(opts[0].reason).toBe("closest to your request");
    expect(opts[opts.length - 1].id).toBe("__create_new__");
    expect(shown!.entries[opts[0].id].name).toBe(target.name);

    answerChoice(shown!.id, { status: "chosen", optionId: opts[0].id });
    const payload = await reply();
    expect(payload.success).toBe(true);
    expect(payload.data).toEqual({ status: "chosen", key: target.key, kind: target.kind, id: target.id, name: target.name });
    expect(shown).toBeNull();
    off();
  });

  it("returns none_found without opening a card when nothing matches", async () => {
    let opened = false;
    const off = subscribeChoice((p) => {
      if (p) opened = true;
    });
    const payload = await send("SUGGEST_ASSETS", { query: "zzzz-no-such-asset-qqq" })();
    expect(payload.data).toEqual({ status: "none_found", query: "zzzz-no-such-asset-qqq" });
    expect(opened).toBe(false);
    off();
  });

  it("maps the create-new tile and free text answers", async () => {
    const target = listLibrary()[0];
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));

    const r1 = send("SUGGEST_ASSETS", { query: target.name });
    await vi.waitFor(() => expect(shown).not.toBeNull());
    answerChoice(shown!.id, { status: "chosen", optionId: "__create_new__" });
    expect((await r1()).data).toEqual({ status: "create_new" });

    const r2 = send("SUGGEST_ASSETS", { query: target.name });
    await vi.waitFor(() => expect(shown).not.toBeNull());
    answerChoice(shown!.id, { status: "custom", text: "something warmer" });
    expect((await r2()).data).toEqual({ status: "custom", text: "something warmer" });
    off();
  });
});
