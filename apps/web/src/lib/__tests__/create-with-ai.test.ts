import { describe, expect, it, vi } from "vitest";
import { createWithAi, START_IN_TERMINAL_ID } from "../ai/create-with-ai";
import { answerChoice, subscribeChoice, type PendingChoice } from "../ai/agent-choice";

describe("Create with AI button", () => {
  it("sends the template prompt straight away when no popup host is mounted", async () => {
    const send = vi.fn();
    await createWithAi("video-effect", send);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toMatch(/Create a new video effect template/);
  });

  it("opens the popup, then sends the user's description as one prompt", async () => {
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));
    const send = vi.fn();
    const done = createWithAi("text-motion", send);
    expect(shown).not.toBeNull();
    expect(shown!.request.question).toMatch(/text motion/);
    expect(shown!.request.allowCustom).toBe(true);
    expect(send).not.toHaveBeenCalled();
    answerChoice(shown!.id, { status: "custom", text: "a bouncy letter-by-letter drop" });
    await done;
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toContain("a bouncy letter-by-letter drop");
    off();
  });

  it("sends the editable template prompt for 'write in terminal' and nothing on skip", async () => {
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));
    const send = vi.fn();
    const a = createWithAi("camera-motion", send);
    answerChoice(shown!.id, { status: "chosen", optionId: START_IN_TERMINAL_ID });
    await a;
    expect(send.mock.calls[0][0]).toMatch(/<describe the look>/);

    send.mockClear();
    const b = createWithAi("camera-motion", send);
    answerChoice(shown!.id, { status: "dismissed" });
    await b;
    expect(send).not.toHaveBeenCalled();
    off();
  });
});
