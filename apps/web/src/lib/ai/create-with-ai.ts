import { requestChoice, hasChoiceListener } from "@/lib/ai/agent-choice";
import {
  LIBRARY_KIND_LABELS,
  buildCreateWithAiPrompt,
} from "@/lib/library/library-registry";
import type { LibraryKind } from "@/lib/library/library-types";

export const START_IN_TERMINAL_ID = "__start_in_terminal__";

/**
 * "Create with AI" entry point. Opens the choice popup so the user can describe
 * the asset in place, then sends one prompt to the agent. Without a popup host
 * (no agent terminal mounted) it sends the template prompt directly.
 */
export async function createWithAi(kind: LibraryKind, send: (text: string) => void): Promise<void> {
  if (!hasChoiceListener()) {
    send(buildCreateWithAiPrompt(kind));
    return;
  }
  const label = LIBRARY_KIND_LABELS[kind];
  const answer = await requestChoice({
    question: `Create a new ${label} with AI`,
    options: [{ id: START_IN_TERMINAL_ID, kind: "new", name: "Write the prompt in the terminal" }],
    allowCustom: true,
    customPlaceholder: `Describe the ${label} you want`,
  });
  if (answer.status === "custom") {
    send(
      `Create a new ${label}: ${answer.text}. Call suggest_assets first; if nothing matches, call open_ai_playground.`
    );
  } else if (answer.status === "chosen") {
    send(buildCreateWithAiPrompt(kind));
  }
}
