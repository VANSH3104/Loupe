import { describe, it, expect } from "vitest";
import { requestChoice, answerChoice, subscribeChoice, type PendingChoice } from "../ai/agent-choice";

const req = (q: string) => ({
  question: q,
  options: [
    { id: "a", kind: "template", name: "Cinematic Reel", recommended: true, reason: "matches your 9:16 timeline" },
    { id: "b", kind: "new", name: "Create new" },
  ],
});

describe("agent choice store", () => {
  it("resolves the pending promise with the user's pick and clears the card", async () => {
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));
    const promise = requestChoice(req("Use existing template?"));
    expect(shown).not.toBeNull();
    expect(shown!.request.options[0].recommended).toBe(true);
    expect(answerChoice(shown!.id, { status: "chosen", optionId: "a" })).toBe(true);
    await expect(promise).resolves.toEqual({ status: "chosen", optionId: "a" });
    expect(shown).toBeNull();
    off();
  });

  it("queues a second question until the first is answered", async () => {
    let shown: PendingChoice | null = null;
    const off = subscribeChoice((p) => (shown = p));
    const first = requestChoice(req("first"));
    const second = requestChoice(req("second"));
    expect(shown!.request.question).toBe("first");
    answerChoice(shown!.id, { status: "dismissed" });
    await first;
    expect(shown!.request.question).toBe("second");
    answerChoice(shown!.id, { status: "custom", text: "make it darker" });
    await expect(second).resolves.toEqual({ status: "custom", text: "make it darker" });
    off();
  });

  it("rejects a request with no options and ignores stale answer ids", async () => {
    await expect(requestChoice({ question: "q", options: [] })).rejects.toThrow(/Invalid choice request/);
    expect(answerChoice("choice_missing", { status: "dismissed" })).toBe(false);
  });
});
