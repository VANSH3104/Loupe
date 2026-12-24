import { buildCreateWithAiPrompt } from "@/lib/library/library-registry";
import type { LibraryKind } from "@/lib/library/library-types";

/**
 * "Create with AI" entry point. Sends the skill-loading prompt directly into
 * the chat composer so the agent loads the matching Loupe skill in-chat.
 */
export function createWithAi(kind: LibraryKind, send: (text: string) => void): void {
  send(buildCreateWithAiPrompt(kind));
}
