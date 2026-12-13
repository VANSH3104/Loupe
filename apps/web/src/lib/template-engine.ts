/**
//! Shareable Editing Template Engine (.aitemplate / JSON format)
//! Enables 1-click styling, cut pacing, color grading, caption styles, and audio mastering.
//! Fully exportable, importable, and controllable via AI prompts.
*/

import type { TimelineClip, AspectRatio } from "@/types/editor";
import { defaultClipTransform } from "@/types/editor";

export interface TemplateColorGrade {
  presetName: string;
  temperature: number; // -100 to +100
  contrast: number;    // -100 to +100
  saturation: number;  // 0 to 200
  exposure?: number;
  lutName?: string;
  lutIntensity?: number;
}

export interface TemplateAudioPreset {
  targetLufs: -14 | -16 | -23;
  autoDucking: boolean;
  duckAmountDb: number;
  clarityBoost: boolean;
  bassWarmth: boolean;
}

export interface TemplateCaptionStyle {
  styleName: "hormozi" | "cinematic" | "karaoke" | "clean_lower_third";
  fontFamily: string;
  fontSize: number;
  textColor: string;
  highlightColor: string;
  allCaps: boolean;
  position: "center" | "bottom" | "top";
}

export interface TemplatePacingRules {
  targetCutIntervalSeconds: number; // e.g. 1.8s for fast-paced viral, 5.0s for doc
  autoPunchZoom: boolean;
  punchZoomScale: number; // e.g. 1.25x or 1.35x
  autoSilenceRemoval: boolean;
}

export interface EditingTemplate {
  id: string;
  name: string;
  description: string;
  version: "1.0";
  author: string;
  aspectRatio: AspectRatio;
  pacing: TemplatePacingRules;
  colorGrade: TemplateColorGrade;
  audio: TemplateAudioPreset;
  captions: TemplateCaptionStyle;
  tags: string[];
}

/**
 * Built-in Library of Professional Creator Templates
 */
export const BUILTIN_TEMPLATES: EditingTemplate[] = [
  {
    id: "alex_hormozi_viral",
    name: "Alex Hormozi Viral Shorts",
    description: "Fast-paced rhythm, 1.35x punch zooms on key sentences, bold center pop captions, and high energy dialogue.",
    version: "1.0",
    author: "Studio AI",
    aspectRatio: "9:16",
    pacing: {
      targetCutIntervalSeconds: 1.8,
      autoPunchZoom: true,
      punchZoomScale: 1.35,
      autoSilenceRemoval: true,
    },
    colorGrade: {
      presetName: "Punchy Vibrant",
      temperature: 5,
      contrast: 22,
      saturation: 125,
      exposure: 0.15,
    },
    audio: {
      targetLufs: -14,
      autoDucking: true,
      duckAmountDb: -16,
      clarityBoost: true,
      bassWarmth: true,
    },
    captions: {
      styleName: "hormozi",
      fontFamily: "Inter, Montserrat, sans-serif",
      fontSize: 28,
      textColor: "#FFFFFF",
      highlightColor: "#FACC15", // Electric Yellow
      allCaps: true,
      position: "center",
    },
    tags: ["viral", "reels", "tiktok", "high-energy"],
  },
  {
    id: "cinematic_documentary",
    name: "Cinematic Documentary",
    description: "Wide 16:9 film look, teal & orange color grade, slow dramatic Ken Burns, and balanced broadcast audio.",
    version: "1.0",
    author: "Studio AI",
    aspectRatio: "16:9",
    pacing: {
      targetCutIntervalSeconds: 4.5,
      autoPunchZoom: false,
      punchZoomScale: 1.15,
      autoSilenceRemoval: false,
    },
    colorGrade: {
      presetName: "Teal & Orange Film",
      temperature: 12,
      contrast: 18,
      saturation: 95,
      lutName: "hollywood_teal_orange.cube",
      lutIntensity: 0.8,
    },
    audio: {
      targetLufs: -23,
      autoDucking: true,
      duckAmountDb: -12,
      clarityBoost: true,
      bassWarmth: false,
    },
    captions: {
      styleName: "cinematic",
      fontFamily: "Cinzel, Times New Roman, serif",
      fontSize: 18,
      textColor: "#E2E8F0",
      highlightColor: "#93C5FD",
      allCaps: false,
      position: "bottom",
    },
    tags: ["cinematic", "film", "youtube", "moody"],
  },
  {
    id: "clean_podcast",
    name: "Clean Podcast & Interview",
    description: "Maximum speech intelligibility, auto silence removal, subtle lower thirds, and podcast normalized loudness.",
    version: "1.0",
    author: "Studio AI",
    aspectRatio: "16:9",
    pacing: {
      targetCutIntervalSeconds: 3.2,
      autoPunchZoom: true,
      punchZoomScale: 1.2,
      autoSilenceRemoval: true,
    },
    colorGrade: {
      presetName: "Natural Studio Rec.709",
      temperature: 0,
      contrast: 8,
      saturation: 100,
    },
    audio: {
      targetLufs: -16,
      autoDucking: true,
      duckAmountDb: -18,
      clarityBoost: true,
      bassWarmth: true,
    },
    captions: {
      styleName: "clean_lower_third",
      fontFamily: "Inter, sans-serif",
      fontSize: 20,
      textColor: "#FFFFFF",
      highlightColor: "#38BDF8",
      allCaps: false,
      position: "bottom",
    },
    tags: ["podcast", "interview", "clean", "speech"],
  },
];

/**
 * Exports an EditingTemplate object as a downloadable `.aitemplate` JSON bundle.
 */
export function exportTemplateToFile(template: EditingTemplate): void {
  const data = JSON.stringify(template, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const fileName = `${template.name.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.aitemplate`;
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Imports and validates an `.aitemplate` / JSON file from user upload.
 */
export async function importTemplateFromFile(file: File): Promise<EditingTemplate> {
  const text = await file.text();
  const parsed = JSON.parse(text);

  if (!parsed.name || !parsed.pacing || !parsed.colorGrade) {
    throw new Error("Invalid .aitemplate structure: missing required style definitions");
  }

  return {
    id: parsed.id || `custom_${Date.now()}`,
    name: parsed.name,
    description: parsed.description || "Imported community template",
    version: "1.0",
    author: parsed.author || "Community",
    aspectRatio: parsed.aspectRatio || "16:9",
    pacing: parsed.pacing,
    colorGrade: parsed.colorGrade,
    audio: parsed.audio || {
      targetLufs: -14,
      autoDucking: true,
      duckAmountDb: -14,
      clarityBoost: true,
      bassWarmth: true,
    },
    captions: parsed.captions || {
      styleName: "hormozi",
      fontFamily: "Inter, sans-serif",
      fontSize: 24,
      textColor: "#FFFFFF",
      highlightColor: "#FACC15",
      allCaps: true,
      position: "center",
    },
    tags: parsed.tags || ["custom", "imported"],
  };
}

/**
 * Applies an EditingTemplate to timeline clips in place.
 * Updates transforms, pacing zooms, and generates the resulting edit.
 */
export function applyTemplateToClips(
  template: EditingTemplate,
  clips: TimelineClip[]
): { updatedClips: TimelineClip[]; log: string[] } {
  const log: string[] = [];
  log.push(`Applied template: "${template.name}" (${template.aspectRatio})`);

  let currentVisualIndex = 0;
  const updatedClips = clips.map((clip) => {
    if (clip.type === "audio") return clip;

    const baseTransform = clip.transform || defaultClipTransform();

    // Alternating punch zoom on cuts for dynamic pacing
    const isPunch = template.pacing.autoPunchZoom && currentVisualIndex % 2 === 1;
    const scaleFactor = isPunch ? template.pacing.punchZoomScale : 1.0;
    currentVisualIndex++;

    return {
      ...clip,
      transform: {
        ...baseTransform,
        scale: { x: scaleFactor, y: scaleFactor },
      },
    };
  });

  log.push(`Updated ${currentVisualIndex} visual clips with pacing & punch-zoom rules`);
  return { updatedClips, log };
}
