import { z } from "zod";

const BaseCardFields = {
  id: z.string().min(1),
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  badge: z.string().optional(),
  details: z.string().optional(),
  applyPrompt: z.string().optional(),
};

export const TemplateCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("template"),
  name: z.string().min(1),
  category: z.string().optional(),
  previewGradient: z.string().optional(),
  tags: z.array(z.string()).optional(),
  templateId: z.string().optional(),
});

export const EffectCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("effect"),
  name: z.string().min(1),
  effectId: z.string().optional(),
  category: z.string().optional(),
  intensity: z.number().min(0).max(1).optional(),
  previewGradient: z.string().optional(),
});

export const TransitionCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("transition"),
  name: z.string().min(1),
  transitionId: z.string().optional(),
  duration: z.number().positive().optional(),
  direction: z.string().optional(),
});

export const PresetCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("preset"),
  name: z.string().min(1),
  presetId: z.string().optional(),
  category: z.string().optional(),
  previewColors: z.array(z.string()).optional(),
});

export const CaptionStyleCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("caption-style"),
  name: z.string().min(1),
  styleId: z.string().optional(),
  sampleText: z.string().optional(),
  fontFamily: z.string().optional(),
  accentColor: z.string().optional(),
  bgColor: z.string().optional(),
});

export const AnimationCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("animation"),
  name: z.string().min(1),
  animationId: z.string().optional(),
  easing: z.string().optional(),
  duration: z.number().positive().optional(),
  direction: z.string().optional(),
});

export const SliderControlSchema = z.object({
  kind: z.literal("slider"),
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.number(),
  min: z.number(),
  max: z.number(),
  step: z.number().positive().optional(),
  unit: z.string().optional(),
});

export const SelectControlSchema = z.object({
  kind: z.literal("select"),
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.string(),
  options: z.array(
    z.object({
      label: z.string().min(1),
      value: z.string().min(1),
    })
  ).min(1),
});

export const ToggleControlSchema = z.object({
  kind: z.literal("toggle"),
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.boolean(),
});

export const NumberControlSchema = z.object({
  kind: z.literal("number"),
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.number(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  unit: z.string().optional(),
});

export const ParameterControlSchema = z.discriminatedUnion("kind", [
  SliderControlSchema,
  SelectControlSchema,
  ToggleControlSchema,
  NumberControlSchema,
]);

export const ParameterCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("parameter"),
  title: z.string().min(1),
  target: z.string().optional(),
  controls: z.array(ParameterControlSchema).min(1),
});

export const ComparisonOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  badge: z.string().optional(),
  previewGradient: z.string().optional(),
  metrics: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
  applyPrompt: z.string().optional(),
});

export const ComparisonCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("comparison"),
  title: z.string().min(1),
  options: z.array(ComparisonOptionSchema).min(2),
  selectedOptionId: z.string().optional(),
});

export const ConfirmationCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("confirmation"),
  title: z.string().min(1),
  description: z.string().min(1),
  impact: z.string().optional(),
  severity: z.enum(["info", "warning", "destructive"]).optional(),
  confirmLabel: z.string().optional(),
  cancelLabel: z.string().optional(),
  confirmPrompt: z.string().optional(),
});

export const ProgressStepSchema = z.object({
  label: z.string().min(1),
  status: z.enum(["pending", "running", "done", "error"]),
});

export const ProgressCardSchema = z.object({
  ...BaseCardFields,
  type: z.literal("progress"),
  title: z.string().min(1),
  status: z.enum(["idle", "running", "completed", "error"]),
  progress: z.number().min(0).max(100),
  currentStep: z.string().optional(),
  steps: z.array(ProgressStepSchema).optional(),
  errorMessage: z.string().optional(),
});

export const InteractiveCardSchema = z.discriminatedUnion("type", [
  TemplateCardSchema,
  EffectCardSchema,
  TransitionCardSchema,
  PresetCardSchema,
  CaptionStyleCardSchema,
  AnimationCardSchema,
  ParameterCardSchema,
  ComparisonCardSchema,
  ConfirmationCardSchema,
  ProgressCardSchema,
]);

export type InteractiveCard = z.infer<typeof InteractiveCardSchema>;
export type ParameterControl = z.infer<typeof ParameterControlSchema>;
export type ComparisonOption = z.infer<typeof ComparisonOptionSchema>;

const CardsEnvelopeSchema = z.union([
  z.array(InteractiveCardSchema),
  z.object({ cards: z.array(InteractiveCardSchema) }),
  InteractiveCardSchema,
]);

export function validateInteractiveCards(input: unknown): {
  cards: InteractiveCard[];
  errors: string[];
} {
  const parsed = CardsEnvelopeSchema.safeParse(input);
  if (parsed.success) {
    if (Array.isArray(parsed.data)) return { cards: parsed.data, errors: [] };
    if ("cards" in parsed.data) return { cards: parsed.data.cards, errors: [] };
    return { cards: [parsed.data], errors: [] };
  }

  // Fallback: validate element-by-element if an array had one bad item
  if (Array.isArray(input)) {
    const cards: InteractiveCard[] = [];
    const errors: string[] = [];
    input.forEach((item, idx) => {
      const res = InteractiveCardSchema.safeParse(item);
      if (res.success) {
        cards.push(res.data);
      } else {
        errors.push(`Card[${idx}]: ${res.error.issues[0]?.message ?? "Invalid card"}`);
      }
    });
    return { cards, errors };
  }

  return {
    cards: [],
    errors: [parsed.error.issues[0]?.message ?? "Invalid interactive card payload"],
  };
}

const FENCED_CARD_BLOCK_RE = /```(loupe-cards|loupe-ui|ui-cards|json)\s*\n([\s\S]*?)```/g;

export interface ParsedAssistantMessage {
  cleanMarkdown: string;
  cards: InteractiveCard[];
  parseErrors: string[];
}

/**
 * Extracts Zod-validated interactive card blocks from assistant markdown.
 * Explicit `loupe-cards` / `loupe-ui` / `ui-cards` blocks are always stripped from markdown;
 * plain `json` blocks are only consumed if they validate as interactive cards.
 */
export function parseAssistantMessageCards(rawText: string): ParsedAssistantMessage {
  if (!rawText) return { cleanMarkdown: "", cards: [], parseErrors: [] };

  const cards: InteractiveCard[] = [];
  const parseErrors: string[] = [];

  const cleanMarkdown = rawText
    .replace(FENCED_CARD_BLOCK_RE, (fullMatch, lang: string, body: string) => {
      const isExplicitCardLang = lang !== "json";
      try {
        const parsedJson = JSON.parse(body.trim());
        const result = validateInteractiveCards(parsedJson);
        if (result.cards.length > 0) {
          cards.push(...result.cards);
          if (result.errors.length > 0) parseErrors.push(...result.errors);
          return "";
        }
        if (isExplicitCardLang) {
          parseErrors.push(...result.errors);
          return "";
        }
        return fullMatch;
      } catch (err) {
        if (isExplicitCardLang) {
          parseErrors.push(err instanceof Error ? err.message : "Malformed card JSON");
          return "";
        }
        return fullMatch;
      }
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanMarkdown, cards, parseErrors };
}
