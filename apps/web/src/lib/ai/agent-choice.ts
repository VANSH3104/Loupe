import { z } from "zod";
import type { LibraryEntry } from "@/lib/library/library-types";

export const CHOICE_KINDS = ["template", "effect", "motion", "caption-style", "preset", "new"] as const;

export const ChoiceOptionSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(CHOICE_KINDS).default("preset"),
  name: z.string().min(1),
  description: z.string().optional(),
  reason: z.string().optional(),
  recommended: z.boolean().optional(),
});

export const ChoiceRequestSchema = z.object({
  question: z.string().min(1),
  options: z.array(ChoiceOptionSchema).min(1).max(8),
  allowCustom: z.boolean().optional(),
  customPlaceholder: z.string().optional(),
});

export type ChoiceOption = z.infer<typeof ChoiceOptionSchema>;
export type ChoiceRequest = z.infer<typeof ChoiceRequestSchema>;

export type ChoiceAnswer =
  | { status: "chosen"; optionId: string }
  | { status: "custom"; text: string }
  | { status: "dismissed" };

export interface PendingChoice {
  id: string;
  request: ChoiceRequest;
  entries: Record<string, LibraryEntry>;
}

type Listener = (pending: PendingChoice | null) => void;

let seq = 0;
let current: { pending: PendingChoice; resolve: (a: ChoiceAnswer) => void } | null = null;
const queue: Array<{ pending: PendingChoice; resolve: (a: ChoiceAnswer) => void }> = [];
const listeners = new Set<Listener>();

function emit() {
  const p = current?.pending ?? null;
  listeners.forEach((l) => l(p));
}

function advance() {
  current = queue.shift() ?? null;
  emit();
}

export function requestChoice(
  raw: unknown,
  entries: Record<string, LibraryEntry> = {}
): Promise<ChoiceAnswer> {
  const parsed = ChoiceRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return Promise.reject(new Error(`Invalid choice request: ${parsed.error.issues[0]?.message ?? "bad shape"}`));
  }
  return new Promise<ChoiceAnswer>((resolve) => {
    const entry = { pending: { id: `choice_${++seq}`, request: parsed.data, entries }, resolve };
    if (current) queue.push(entry);
    else {
      current = entry;
      emit();
    }
  });
}

export function answerChoice(id: string, answer: ChoiceAnswer): boolean {
  if (!current || current.pending.id !== id) return false;
  const { resolve } = current;
  advance();
  resolve(answer);
  return true;
}

export function subscribeChoice(listener: Listener): () => void {
  listeners.add(listener);
  listener(current?.pending ?? null);
  return () => {
    listeners.delete(listener);
  };
}

export function hasChoiceListener(): boolean {
  return listeners.size > 0;
}
