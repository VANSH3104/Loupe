import { BUILTIN_LUTS, STANDARD_REFERENCE_IMAGE } from "@/lib/lut-generator";
import type { ClipColorGrade } from "@/types/editor";

export interface LookPreset {
  id: string;
  name: string;
  category: "Cinematic" | "Film" | "Creative" | "Black & White" | "Portrait" | "Landscape" | "Vintage" | "Technical" | "Favorites" | "Commercial" | string;
  description?: string;
  source?: string;
  author?: string;
  license?: string;
  inputColorSpace?: string;
  outputColorSpace?: string;
  format?: string;
  tags?: string[];
  grade: Partial<ClipColorGrade>;
  previewFilterCss: string;
  fallbackThumbnail: string;
}

export const LOOK_PRESETS: LookPreset[] = BUILTIN_LUTS.map((l) => {
  const isTealOrange = l.name === "Teal & Orange";
  return {
    id: l.id,
    name: l.name,
    category: l.category as any,
    description: l.description,
    source: l.source,
    author: l.author,
    license: l.license,
    inputColorSpace: l.inputColorSpace,
    outputColorSpace: l.outputColorSpace,
    format: l.format,
    tags: l.tags,
    grade: {
      presetName: l.name,
      lutName: l.grade?.lutName || `${l.name.replace(/\s+/g, "_")}.cube`,
      lutCategory: l.category,
      lutCubeData: l.cubeData,
      lutIntensity: l.grade?.lutIntensity ?? 100,
      lutGrade: l.grade as any,
      ...l.grade,
      ...(isTealOrange ? { contrast: 35, saturation: 32 } : {}),
    },
    previewFilterCss: l.previewFilterCss || "contrast(120%) saturate(110%)",
    fallbackThumbnail: l.fallbackThumbnail || STANDARD_REFERENCE_IMAGE,
  };
});
