import { describe, expect, it } from "vitest";
import {
  parseAssistantMessageCards,
  validateInteractiveCards,
} from "../copilot/card-schemas";

describe("copilot card schemas & parser", () => {
  it("validates all 10 interactive card types", () => {
    const payload = {
      cards: [
        {
          id: "tpl-1",
          type: "template",
          name: "Podcast Intro",
          category: "social",
          description: "Clean title + lower third",
          tags: ["16:9", "clean"],
        },
        {
          id: "fx-1",
          type: "effect",
          name: "Halation Glow",
          effectId: "vfx_halation",
          category: "light-film",
          intensity: 0.45,
          description: "Warm analog film halation around highlights.",
        },
        {
          id: "tr-1",
          type: "transition",
          name: "Whip Pan",
          transitionId: "whip_pan",
          duration: 0.4,
          direction: "left",
        },
        {
          id: "pr-1",
          type: "preset",
          name: "Warm Kodak 2383",
          presetId: "kodak_2383",
          category: "color",
          previewColors: ["#1b1512", "#d98c4a", "#f5e1c0"],
        },
        {
          id: "cap-1",
          type: "caption-style",
          name: "Bold Kinetic",
          styleId: "bold_kinetic",
          sampleText: "Make every cut intentional.",
          accentColor: "#f59e0b",
        },
        {
          id: "anim-1",
          type: "animation",
          name: "Spring Pop",
          animationId: "spring_pop",
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          duration: 0.35,
        },
        {
          id: "param-1",
          type: "parameter",
          title: "Color Warmth & Halation",
          target: "Selected Clip",
          controls: [
            { kind: "slider", key: "warmth", label: "Warmth", value: 25, min: -100, max: 100, step: 1, unit: "%" },
            { kind: "select", key: "lut", label: "Look", value: "kodak", options: [{ label: "Kodak 2383", value: "kodak" }] },
            { kind: "toggle", key: "grain", label: "Film Grain", value: true },
            { kind: "number", key: "fade", label: "Fade In", value: 0.5, min: 0, max: 5, step: 0.1, unit: "s" },
          ],
        },
        {
          id: "cmp-1",
          type: "comparison",
          title: "Choose Transition Style",
          options: [
            { id: "opt-a", label: "Cross Dissolve", description: "Smooth 0.5s blend" },
            { id: "opt-b", label: "Film Burn", description: "Organic light leak cut", badge: "Recommended" },
          ],
        },
        {
          id: "conf-1",
          type: "confirmation",
          title: "Ripple Delete 6 Silences",
          description: "Removes 6 silent gaps totaling 4.2s across Track 1.",
          severity: "warning",
          confirmLabel: "Delete Silences",
        },
        {
          id: "prog-1",
          type: "progress",
          title: "Transcribing Audio",
          status: "running",
          progress: 65,
          currentStep: "Running Whisper alignment...",
          steps: [
            { label: "Extract audio", status: "done" },
            { label: "Transcribe speech", status: "running" },
            { label: "Generate caption cues", status: "pending" },
          ],
        },
      ],
    };

    const res = validateInteractiveCards(payload);
    expect(res.errors).toEqual([]);
    expect(res.cards).toHaveLength(10);
  });

  it("extracts loupe-cards fenced blocks and keeps conversational markdown clean", () => {
    const raw = [
      "Here are two cinematic looks you can preview:",
      "",
      "```loupe-cards",
      JSON.stringify([
        { id: "fx-a", type: "effect", name: "Halation", effectId: "vfx_halation", intensity: 0.5 },
        { id: "fx-b", type: "effect", name: "Film Grain", effectId: "vfx_grain", intensity: 0.3 },
      ]),
      "```",
      "",
      "Click **Preview** to test on the active frame.",
    ].join("\n");

    const parsed = parseAssistantMessageCards(raw);
    expect(parsed.parseErrors).toEqual([]);
    expect(parsed.cards).toHaveLength(2);
    expect(parsed.cleanMarkdown).toBe(
      "Here are two cinematic looks you can preview:\n\nClick **Preview** to test on the active frame."
    );
  });

  it("preserves normal json code blocks that are not interactive cards", () => {
    const raw = [
      "Sample config:",
      "```json",
      '{"hello": "world"}',
      "```",
    ].join("\n");

    const parsed = parseAssistantMessageCards(raw);
    expect(parsed.cards).toEqual([]);
    expect(parsed.cleanMarkdown).toContain('{"hello": "world"}');
  });

  it("drops invalid cards safely without throwing", () => {
    const res = validateInteractiveCards([
      { id: "good", type: "effect", name: "Glow" },
      { id: "bad", type: "effect" }, // missing name
    ]);
    expect(res.cards).toHaveLength(1);
    expect(res.errors).toHaveLength(1);
  });
});
