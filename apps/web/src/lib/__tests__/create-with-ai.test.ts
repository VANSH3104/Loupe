import { describe, expect, it, vi } from "vitest";
import { createWithAi } from "../ai/create-with-ai";
import { subscribeChoice, type PendingChoice } from "../ai/agent-choice";

describe("Create with AI button", () => {
  it("loads the matching skill directly in chat without opening a popup dialog", () => {
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));
    const send = vi.fn();

    createWithAi("video-effect", send);
    expect(shown).toBeNull();
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toContain("loupe://skills/video-effects");
    expect(send.mock.calls[0][0]).not.toContain("open_ai_playground");

    send.mockClear();
    createWithAi("camera-motion", send);
    expect(send.mock.calls[0][0]).toContain("loupe://skills/motion-effects");

    send.mockClear();
    createWithAi("text-effect", send);
    expect(send.mock.calls[0][0]).toContain("loupe://skills/text-creation");

    send.mockClear();
    createWithAi("scene-template", send);
    expect(send.mock.calls[0][0]).toContain("loupe://skills/template-scene");

    off();
  });
});
