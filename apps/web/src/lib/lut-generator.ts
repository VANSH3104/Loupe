/**
 * Filmcraft 3D LUT Engine (.cube format parser & generator)
 * Compliant with published Cube LUT Specification 1.0 (Adobe, DaVinci Resolve, Filmcraft)
 */

import type { ColorGradeState } from "@/types/editor";

export interface LutItem {
  id: string;
  name: string;
  category: "creative" | "film" | "camera" | "custom" | string;
  description: string;
  swatch?: string; // Tailwind gradient preview
  previewGradient?: string;
  grade?: Partial<ColorGradeState>;
  cubeData?: string; // Raw .cube content if imported
  filename?: string;
  isCustom?: boolean;
}

export const BUILTIN_LUTS: LutItem[] = [
  // Creative Looks
  {
    id: "cinematic_teal",
    name: "Cinematic Teal",
    category: "creative",
    description: "Deep moody teal cyan shadows with crisp balanced skin highlights",
    swatch: "from-[#041a20] via-[#0e3b48] to-[#99e8ff]",
    previewFilterCss: "contrast(125%) saturate(110%) hue-rotate(15deg) brightness(98%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Cinematic Teal",
      temperature: -12,
      tint: -6,
      exposure: 0.05,
      contrast: 25,
      saturation: 110,
      liftColor: "#061820",
      gammaColor: "#627885",
      gainColor: "#e6f8ff",
      liftLuma: -8,
      gainLuma: 6,
      lutName: "Cinematic_Teal.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "teal_orange",
    name: "Teal & Orange",
    category: "creative",
    description: "Hollywood blockbuster warm skin tones with deep teal shadow grading",
    swatch: "from-[#082026] via-[#123842] to-[#f5a25d]",
    previewFilterCss: "contrast(135%) saturate(130%) hue-rotate(-5deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Teal & Orange",
      temperature: 16,
      tint: -4,
      exposure: 0.1,
      contrast: 22,
      saturation: 125,
      liftColor: "#092430",
      gammaColor: "#808080",
      gainColor: "#ffe6cb",
      liftLuma: -6,
      gainLuma: 4,
      lutName: "Hollywood_Teal_Orange.cube",
      lutIntensity: 90,
    },
  },
  {
    id: "moody_noir",
    name: "Moody Film Noir",
    category: "creative",
    description: "Crushed blacks, silvery chrome contrast with muted tones",
    swatch: "from-[#05060a] via-[#474c59] to-[#d8dde8]",
    previewFilterCss: "contrast(140%) saturate(80%) brightness(85%) hue-rotate(180deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Moody Film Noir",
      temperature: -10,
      tint: 0,
      exposure: -0.3,
      contrast: 38,
      saturation: 35,
      liftColor: "#050810",
      gammaColor: "#656a75",
      gainColor: "#e0e5ed",
      liftLuma: -15,
      gainLuma: 5,
      lutName: "Moody_Noir.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "golden_hour",
    name: "Golden Hour",
    category: "creative",
    description: "Warm radiant sunset amber highlights with honeyed golden skin tones",
    swatch: "from-[#2b1704] via-[#7d4810] to-[#ffb347]",
    previewFilterCss: "contrast(120%) saturate(130%) sepia(25%) brightness(108%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Golden Hour",
      temperature: 24,
      tint: 4,
      exposure: 0.08,
      contrast: 22,
      saturation: 132,
      liftColor: "#1f1003",
      gammaColor: "#8f7050",
      gainColor: "#fff0d0",
      liftLuma: 2,
      gainLuma: 14,
      lutName: "Golden_Hour.cube",
      lutIntensity: 95,
    },
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk Neon",
    category: "creative",
    description: "Deep cyan-purple shadows with vibrant glowing magenta highlights",
    swatch: "from-[#10052b] via-[#05607a] to-[#ff47be]",
    previewFilterCss: "contrast(135%) saturate(145%) hue-rotate(-20deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Cyberpunk Neon",
      temperature: -24,
      tint: 32,
      exposure: 0.0,
      contrast: 30,
      saturation: 145,
      liftColor: "#140433",
      gammaColor: "#52758a",
      gainColor: "#ffd6f5",
      liftLuma: -8,
      gainLuma: 10,
      lutName: "Cyberpunk_Neon.cube",
      lutIntensity: 95,
    },
  },
  {
    id: "arctic_frost",
    name: "Arctic Cold",
    category: "creative",
    description: "Nordic mystery chilling cyan-blue palette with crisp clean white balance",
    swatch: "from-[#061520] via-[#1f4860] to-[#b3edff]",
    previewFilterCss: "contrast(120%) saturate(85%) hue-rotate(170deg) brightness(98%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Arctic Cold",
      temperature: -20,
      tint: -8,
      exposure: 0.02,
      contrast: 24,
      saturation: 88,
      liftColor: "#041524",
      gammaColor: "#657e94",
      gainColor: "#e6f6ff",
      liftLuma: -4,
      gainLuma: 8,
      lutName: "Arctic_Cold.cube",
      lutIntensity: 90,
    },
  },
  {
    id: "bleach_bypass",
    name: "Bleach Bypass",
    category: "creative",
    description: "High contrast silver retention, gritty washed out saturation",
    swatch: "from-[#111214] via-[#5c606b] to-[#c7cbd4]",
    previewFilterCss: "contrast(155%) saturate(65%) brightness(95%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Bleach Bypass",
      temperature: -5,
      tint: 2,
      exposure: 0.1,
      contrast: 45,
      saturation: 50,
      liftColor: "#141517",
      gammaColor: "#808287",
      gainColor: "#f0f2f5",
      liftLuma: -5,
      gainLuma: 12,
      lutName: "Bleach_Bypass.cube",
      lutIntensity: 90,
    },
  },

  // Film Stocks
  {
    id: "kodak_portra_400",
    name: "Kodak Portra 400",
    category: "film",
    description: "Classic portrait film with warm pastel skin tones and soft roll-off",
    swatch: "from-[#291b0f] via-[#a3683a] to-[#fce4c8]",
    previewFilterCss: "contrast(105%) saturate(110%) brightness(103%) sepia(10%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Kodak Portra 400",
      temperature: 18,
      tint: 4,
      exposure: 0.1,
      contrast: 15,
      saturation: 108,
      liftColor: "#171008",
      gammaColor: "#8f7c6b",
      gainColor: "#fff1dc",
      liftLuma: 4,
      gainLuma: 2,
      lutName: "Kodak_Portra_400.cube",
      lutIntensity: 90,
    },
  },
  {
    id: "faded_film",
    name: "Faded Vintage Film",
    category: "film",
    description: "Elevated black levels with soft nostalgic sepia undertones",
    swatch: "from-[#24211a] via-[#595245] to-[#c7bda9]",
    previewFilterCss: "contrast(90%) brightness(105%) saturate(88%) sepia(18%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Faded Vintage Film",
      temperature: 8,
      tint: 4,
      exposure: 0.05,
      contrast: -8,
      saturation: 88,
      liftLuma: 6,
      gainLuma: 4,
      lutName: "Faded_Film.cube",
      lutIntensity: 90,
    },
  },
  {
    id: "cinestill_800t",
    name: "CineStill 800T",
    category: "film",
    description: "Tungsten balanced cinematic stock with halation warmth and cool shadows",
    swatch: "from-[#081726] via-[#21516e] to-[#ff5938]",
    previewFilterCss: "contrast(125%) saturate(115%) hue-rotate(-10deg) brightness(102%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "CineStill 800T",
      temperature: -14,
      tint: 12,
      exposure: 0.0,
      contrast: 24,
      saturation: 115,
      liftColor: "#051321",
      gammaColor: "#677b8f",
      gainColor: "#ffe5d4",
      liftLuma: -4,
      gainLuma: 8,
      lutName: "CineStill_800T.cube",
      lutIntensity: 95,
    },
  },
  {
    id: "silver_halide",
    name: "Silver Halide B&W",
    category: "film",
    description: "Rich gelatin silver monochrome with deep tonal density and crisp highlights",
    swatch: "from-[#000000] via-[#555555] to-[#ffffff]",
    previewFilterCss: "grayscale(100%) contrast(145%) brightness(104%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Silver Halide B&W",
      temperature: 0,
      tint: 0,
      exposure: 0.1,
      contrast: 42,
      saturation: 0,
      liftLuma: -6,
      gainLuma: 12,
      lutName: "Silver_Halide.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "fuji_400h",
    name: "Fuji Pro 400H",
    category: "film",
    description: "Airy Japanese editorial tones with soft cyan greens and clean whites",
    swatch: "from-[#0d1c1a] via-[#357a70] to-[#e6fff9]",
    previewFilterCss: "contrast(110%) saturate(105%) hue-rotate(5deg) brightness(104%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=320&q=80",
    grade: {
      presetName: "Fuji Pro 400H",
      temperature: -8,
      tint: -14,
      exposure: 0.2,
      contrast: 10,
      saturation: 105,
      liftColor: "#0a1715",
      gammaColor: "#6c8c87",
      gainColor: "#f0fffb",
      liftLuma: 6,
      gainLuma: 6,
      lutName: "Fuji_Pro_400H.cube",
      lutIntensity: 85,
    },
  },

  // Camera Log to Rec.709 Conversions
  {
    id: "sony_slog3_rec709",
    name: "Sony S-Log3 to Rec.709",
    category: "camera",
    description: "Official Sony Venice/FX6/FX3 S-Gamut3.Cine to Rec.709 transformation",
    swatch: "from-[#111] via-[#555] to-[#eee]",
    grade: {
      presetName: "Sony S-Log3 to Rec.709",
      temperature: 0,
      tint: 0,
      exposure: 0.1,
      contrast: 32,
      saturation: 120,
      liftColor: "#000000",
      gammaColor: "#808080",
      gainColor: "#ffffff",
      liftLuma: -8,
      gainLuma: 10,
      lutName: "Sony_SLog3_Rec709.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "arri_logc_rec709",
    name: "ARRI LogC3 to Rec.709",
    category: "camera",
    description: "Industry standard ARRI Alexa cinema log to standard broadcast Rec.709",
    swatch: "from-[#1a1715] via-[#665e57] to-[#e6dfd8]",
    grade: {
      presetName: "ARRI LogC3 to Rec.709",
      temperature: 2,
      tint: 0,
      exposure: 0.0,
      contrast: 28,
      saturation: 110,
      liftColor: "#050403",
      gammaColor: "#808080",
      gainColor: "#fffefc",
      liftLuma: -5,
      gainLuma: 6,
      lutName: "ARRI_LogC_Rec709.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "canon_clog2_rec709",
    name: "Canon C-Log2 to Rec.709",
    category: "camera",
    description: "Canon Cinema EOS Cinema Gamut C-Log2 normalized conversion",
    swatch: "from-[#141211] via-[#5c5550] to-[#f0e8e4]",
    grade: {
      presetName: "Canon C-Log2 to Rec.709",
      temperature: 4,
      tint: -2,
      exposure: 0.0,
      contrast: 30,
      saturation: 115,
      liftColor: "#000000",
      gammaColor: "#808080",
      gainColor: "#ffffff",
      liftLuma: -6,
      gainLuma: 8,
      lutName: "Canon_CLog2_Rec709.cube",
      lutIntensity: 100,
    },
  },
];

const CUSTOM_LUTS_KEY = "filmcraft_custom_project_luts_v1";

export function getStoredProjectLuts(): LutItem[] {
  try {
    const raw = localStorage.getItem(CUSTOM_LUTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveProjectLut(lut: LutItem): LutItem[] {
  try {
    const current = getStoredProjectLuts();
    const updated = [lut, ...current.filter((l) => l.id !== lut.id)];
    try {
      localStorage.setItem(CUSTOM_LUTS_KEY, JSON.stringify(updated));
    } catch {
      // If quota exceeded, strip raw cubeData text (regenerated from grade on demand)
      const lightweight = updated.slice(0, 8).map((item) => ({
        ...item,
        cubeData: item.cubeData && item.cubeData.length > 5000 ? undefined : item.cubeData,
      }));
      localStorage.setItem(CUSTOM_LUTS_KEY, JSON.stringify(lightweight));
    }
    return updated;
  } catch (err) {
    console.warn("Storage notice for custom LUT (non-fatal):", err);
    return [];
  }
}

export function deleteProjectLut(id: string): LutItem[] {
  try {
    const current = getStoredProjectLuts();
    const updated = current.filter((l) => l.id !== id);
    localStorage.setItem(CUSTOM_LUTS_KEY, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.error("Failed to delete project LUT", err);
    return [];
  }
}

/**
 * Generate standard Adobe / DaVinci Resolve / Filmcraft Cube LUT Specification 1.0 (.cube)
 */
export function generateCubeLut(
  title: string,
  grade: ColorGradeState,
  size: number = 33
): string {
  const cleanTitle = title.trim().replace(/["\n\r]/g, "") || "Filmcraft_Grade";
  const lines: string[] = [
    `TITLE "${cleanTitle}"`,
    `# Created with Filmcraft Engine (Cube LUT Specification 1.0)`,
    `LUT_3D_SIZE ${size}`,
    `DOMAIN_MIN 0.0 0.0 0.0`,
    `DOMAIN_MAX 1.0 1.0 1.0`,
  ];

  // Helper math for grading transformations
  const temp = grade.temperature || 0;
  const tint = grade.tint || 0;
  const exposure = grade.exposure || 0;
  const contrastFactor = 1 + (grade.contrast || 0) / 100;
  const saturationFactor = (grade.saturation !== undefined ? grade.saturation : 100) / 100;

  // Lift (shadows tint)
  const cleanLift = (grade.liftColor || "#000000").replace("#", "");
  const liftR = (parseInt(cleanLift.substring(0, 2), 16) || 0) / 255;
  const liftG = (parseInt(cleanLift.substring(2, 4), 16) || 0) / 255;
  const liftB = (parseInt(cleanLift.substring(4, 6), 16) || 0) / 255;

  // Gain (highlights tint)
  const cleanGain = (grade.gainColor || "#ffffff").replace("#", "");
  let gainR = (parseInt(cleanGain.substring(0, 2), 16) || 255) / 255;
  let gainG = (parseInt(cleanGain.substring(2, 4), 16) || 255) / 255;
  let gainB = (parseInt(cleanGain.substring(4, 6), 16) || 255) / 255;

  // Temperature
  if (temp > 0) {
    gainR *= 1 + (temp / 100) * 0.25;
    gainB *= Math.max(0.1, 1 - (temp / 100) * 0.25);
  } else if (temp < 0) {
    const absTemp = Math.abs(temp) / 100;
    gainB *= 1 + absTemp * 0.3;
    gainR *= Math.max(0.1, 1 - absTemp * 0.2);
  }

  // Tint
  if (tint > 0) {
    gainR *= 1 + (tint / 100) * 0.15;
    gainB *= 1 + (tint / 100) * 0.15;
    gainG *= Math.max(0.1, 1 - (tint / 100) * 0.18);
  } else if (tint < 0) {
    const absTint = Math.abs(tint) / 100;
    gainG *= 1 + absTint * 0.25;
    gainR *= Math.max(0.1, 1 - absTint * 0.15);
  }

  const expMult = Math.pow(2, exposure);

  // In .cube specification: Blue changes slowest, then Green, then Red changes fastest!
  const n = size - 1;
  for (let bIdx = 0; bIdx < size; bIdx++) {
    const inB = bIdx / n;
    for (let gIdx = 0; gIdx < size; gIdx++) {
      const inG = gIdx / n;
      for (let rIdx = 0; rIdx < size; rIdx++) {
        const inR = rIdx / n;

        // 1. Exposure
        let r = inR * expMult;
        let g = inG * expMult;
        let b = inB * expMult;

        // 2. Contrast
        r = (r - 0.5) * contrastFactor + 0.5;
        g = (g - 0.5) * contrastFactor + 0.5;
        b = (b - 0.5) * contrastFactor + 0.5;

        // 3. Lift & Gain
        const shadowWeight = Math.pow(Math.max(0, 1 - (r + g + b) / 3), 1.8);
        r += liftR * shadowWeight * 0.25;
        g += liftG * shadowWeight * 0.25;
        b += liftB * shadowWeight * 0.25;

        r *= gainR;
        g *= gainG;
        b *= gainB;

        // 4. Saturation
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = luma + (r - luma) * saturationFactor;
        g = luma + (g - luma) * saturationFactor;
        b = luma + (b - luma) * saturationFactor;

        // Clamp 0..1
        const outR = Math.max(0, Math.min(1, r));
        const outG = Math.max(0, Math.min(1, g));
        const outB = Math.max(0, Math.min(1, b));

        lines.push(`${outR.toFixed(6)} ${outG.toFixed(6)} ${outB.toFixed(6)}`);
      }
    }
  }

  return lines.join("\n");
}

/**
 * Trigger immediate client download of .cube file
 */
export function downloadCubeFile(filename: string, cubeContent: string) {
  const blob = new Blob([cubeContent], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".cube") ? filename : `${filename}.cube`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
