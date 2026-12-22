import { afterEach, expect, it, vi } from "vitest";
import { mcpBridge, type McpBridgeHandlers } from "../mcp-bridge";

afterEach(() => vi.unstubAllGlobals());

it("opens one socket when init runs twice before the auth token resolves", async () => {
  let opened = 0;
  class FakeSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = 0;
    constructor() {
      opened++;
    }
    send() {}
    close() {}
  }
  vi.stubGlobal("WebSocket", FakeSocket);
  const handlers = {} as McpBridgeHandlers;
  mcpBridge.init(handlers);
  mcpBridge.init(handlers);
  await new Promise((r) => setTimeout(r, 10));
  expect(opened).toBe(1);
});
