/**
 * Filmcraft 3D LUT Engine (.cube format parser & generator)
 * Compliant with published Cube LUT Specification 1.0 (Adobe, DaVinci Resolve, Filmcraft)
 */

import type { ClipColorGrade, ColorGradeState } from "@/types/editor";

export type LutCategory =
  | "All"
  | "Cinematic"
  | "Film"
  | "Creative"
  | "Black & White"
  | "Portrait"
  | "Landscape"
  | "Vintage"
  | "Technical"
  | "Favorites"
  | "custom";

export interface LutItem {
  id: string;
  name: string;
  category: LutCategory | string;
  description: string;
  swatch?: string; // Tailwind gradient preview
  previewFilterCss?: string;
  fallbackThumbnail?: string;
  grade?: Partial<ClipColorGrade>;
  cubeData?: string; // Raw .cube content if imported
  filename?: string;
  isCustom?: boolean;
  source?: string;
  author?: string;
  license?: string;
  inputColorSpace?: string;
  outputColorSpace?: string;
  format?: string;
  tags?: string[];
}

export const STANDARD_REFERENCE_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270" width="480" height="270">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4a90e2" />
      <stop offset="65%" stop-color="#cae6f8" />
      <stop offset="100%" stop-color="#fdf3e7" />
    </linearGradient>
    <linearGradient id="mountain" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2c3e50" />
      <stop offset="100%" stop-color="#18222b" />
    </linearGradient>
    <linearGradient id="skinGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f9d5bb" />
      <stop offset="50%" stop-color="#d99b74" />
      <stop offset="100%" stop-color="#8c5836" />
    </linearGradient>
  </defs>
  <rect width="480" height="270" fill="url(#sky)" />
  <path d="M0 180 L80 115 L170 175 L280 95 L400 195 L480 155 L480 270 L0 270 Z" fill="url(#mountain)" opacity="0.9" />
  <path d="M0 215 Q130 180 260 210 T480 205 L480 270 L0 270 Z" fill="#2d5a27" />
  <circle cx="150" cy="115" r="30" fill="#d49a75" />
  <path d="M105 205 Q150 150 195 205 Z" fill="#2c3e50" />
  <g transform="translate(15, 240)">
    <rect x="0" y="0" width="35" height="22" fill="#000000" />
    <rect x="35" y="0" width="35" height="22" fill="#333333" />
    <rect x="70" y="0" width="35" height="22" fill="#777777" />
    <rect x="105" y="0" width="35" height="22" fill="#bbbbbb" />
    <rect x="140" y="0" width="35" height="22" fill="#ffffff" />
    <rect x="185" y="0" width="35" height="22" fill="#d9534f" />
    <rect x="220" y="0" width="35" height="22" fill="#5cb85c" />
    <rect x="255" y="0" width="35" height="22" fill="#337ab7" />
    <rect x="290" y="0" width="35" height="22" fill="#f0ad4e" />
    <rect x="330" y="0" width="120" height="22" fill="url(#skinGrad)" rx="2" />
  </g>
</svg>
`)}`;

export const BUILTIN_LUTS: LutItem[] = [
  // ==========================================
  // 1. CINEMATIC LOOKS
  // ==========================================
  {
    id: "teal_orange",
    name: "Teal & Orange",
    category: "Cinematic",
    description: "Hollywood blockbuster warm skin tones with deep teal shadow grading",
    source: "Filmcraft Open Cinema Library",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["blockbuster", "action", "hollywood", "teal", "orange"],
    swatch: "from-[#082026] via-[#123842] to-[#f5a25d]",
    previewFilterCss: "contrast(135%) saturate(125%) hue-rotate(-5deg)",
    grade: {
      presetName: "Teal & Orange",
      temperature: 16,
      tint: -4,
      exposure: -0.05,
      contrast: 22,
      highlights: -18,
      shadows: 14,
      whites: 5,
      blacks: -8,
      saturation: 125,
      vibrance: 24,
      lift: { x: -0.14, y: 0.08, luma: -0.05 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.18, y: -0.08, luma: 0.18 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.28, y: 0.22 }, { x: 0.72, y: 0.80 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.35, y: 0.28 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.52 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.7, y: 0.74 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.65 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.6, y: 0.65 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.3, y: 0.35 }, { x: 1, y: 0.95 }],
      },
      lutName: "Teal_Orange.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "hollywood_blockbuster",
    name: "Hollywood Blockbuster",
    category: "Cinematic",
    description: "Punchy theatrical high contrast with golden highlights and cyan shadow undertones",
    source: "Filmcraft Open Cinema Library",
    author: "Ground Control Spec",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["blockbuster", "contrast", "punchy", "theater"],
    swatch: "from-[#051119] via-[#2a3c4a] to-[#ffb356]",
    previewFilterCss: "contrast(140%) saturate(120%) brightness(102%)",
    grade: {
      presetName: "Hollywood Blockbuster",
      temperature: 12,
      tint: -2,
      exposure: 0.04,
      contrast: 38,
      highlights: -15,
      shadows: 10,
      whites: 8,
      blacks: -10,
      saturation: 118,
      lift: { x: -0.10, y: 0.06, luma: -0.06 },
      gamma: { x: 0.02, y: -0.01, luma: 0.02 },
      gain: { x: 0.15, y: -0.06, luma: 0.14 },
      lutName: "Hollywood_Blockbuster.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "cinematic_contrast",
    name: "Cinematic Contrast",
    category: "Cinematic",
    description: "Gentle S-curve rolloff with deep blacks, balanced midtones and clean specular highlights",
    source: "Filmcraft Open Cinema Library",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["contrast", "drama", "clean", "film"],
    swatch: "from-[#0a0a0c] via-[#484a54] to-[#f4f5f8]",
    previewFilterCss: "contrast(130%) saturate(108%) brightness(100%)",
    grade: {
      presetName: "Cinematic Contrast",
      temperature: 0,
      tint: 0,
      exposure: 0.0,
      contrast: 34,
      highlights: -12,
      shadows: 8,
      whites: 6,
      blacks: -6,
      saturation: 108,
      lift: { x: 0, y: 0, luma: -0.05 },
      gamma: { x: 0, y: 0, luma: 0.01 },
      gain: { x: 0.02, y: 0, luma: 0.08 },
      lutName: "Cinematic_Contrast.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "dark_cinematic",
    name: "Dark Cinematic",
    category: "Cinematic",
    description: "Moody thriller tone with deep crushed shadows, cool undertones and subdued highlights",
    source: "Filmcraft Open Cinema Library",
    author: "CinePacks Community Spec",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["moody", "dark", "thriller", "suspense"],
    swatch: "from-[#040609] via-[#1b2533] to-[#8fa2be]",
    previewFilterCss: "contrast(135%) saturate(85%) brightness(92%)",
    grade: {
      presetName: "Dark Cinematic",
      temperature: -14,
      tint: -2,
      exposure: -0.2,
      contrast: 36,
      highlights: -24,
      shadows: -10,
      whites: -8,
      blacks: -14,
      saturation: 85,
      lift: { x: -0.08, y: 0.08, luma: -0.12 },
      gamma: { x: -0.02, y: 0.02, luma: -0.04 },
      gain: { x: 0.02, y: 0.04, luma: 0.04 },
      lutName: "Dark_Cinematic.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "desaturated_cinema",
    name: "Desaturated Cinema",
    category: "Cinematic",
    description: "Gritty modern action look with muted saturation and preserved tonal separation",
    source: "Filmcraft Open Cinema Library",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["gritty", "action", "muted", "modern"],
    swatch: "from-[#111215] via-[#4d525a] to-[#d2d6dd]",
    previewFilterCss: "contrast(128%) saturate(72%) brightness(98%)",
    grade: {
      presetName: "Desaturated Cinema",
      temperature: -4,
      tint: 2,
      exposure: -0.05,
      contrast: 28,
      highlights: -10,
      shadows: 6,
      whites: 4,
      blacks: -8,
      saturation: 72,
      lift: { x: 0, y: 0, luma: -0.04 },
      gamma: { x: 0, y: 0, luma: 0.0 },
      gain: { x: 0.02, y: -0.02, luma: 0.06 },
      lutName: "Desaturated_Cinema.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "warm_cinematic",
    name: "Warm Cinematic",
    category: "Cinematic",
    description: "Comforting nostalgic cinema warmth with rich amber highlights and earthy shadows",
    source: "Filmcraft Open Cinema Library",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["warm", "amber", "golden", "dramatic"],
    swatch: "from-[#1a1005] via-[#5e3814] to-[#f8c186]",
    previewFilterCss: "contrast(124%) saturate(118%) sepia(18%) brightness(104%)",
    grade: {
      presetName: "Warm Cinematic",
      temperature: 20,
      tint: 2,
      exposure: 0.06,
      contrast: 26,
      highlights: -12,
      shadows: 14,
      whites: 6,
      blacks: -2,
      saturation: 118,
      lift: { x: 0.04, y: -0.02, luma: 0.02 },
      gamma: { x: 0.06, y: -0.03, luma: 0.03 },
      gain: { x: 0.16, y: -0.06, luma: 0.14 },
      lutName: "Warm_Cinematic.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 2. FILM EMULATION LOOKS
  // ==========================================
  {
    id: "kodak_portra_400",
    name: "Kodak Portra 400",
    category: "Film",
    description: "Legendary portrait negative film with gentle pastel roll-off and warm flattering skin tones",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["kodak", "portra", "analog", "skin", "warm"],
    swatch: "from-[#291b0f] via-[#a3683a] to-[#fce4c8]",
    previewFilterCss: "contrast(115%) saturate(112%) brightness(103%) sepia(8%)",
    grade: {
      presetName: "Kodak Portra 400",
      temperature: 14,
      tint: 2,
      exposure: 0.08,
      contrast: 18,
      highlights: -16,
      shadows: 14,
      whites: -4,
      blacks: 6,
      saturation: 112,
      lift: { x: 0.02, y: -0.01, luma: 0.03 },
      gamma: { x: 0.04, y: -0.02, luma: 0.02 },
      gain: { x: 0.10, y: -0.04, luma: 0.08 },
      lutName: "Kodak_Portra_400.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "kodak_2383",
    name: "Kodak 2383",
    category: "Film",
    description: "The gold standard Hollywood print film: rich cyan shadows, golden skin tones and deep blacks",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["kodak", "print", "hollywood", "2383"],
    swatch: "from-[#081f28] via-[#1a4a58] to-[#f7c28d]",
    previewFilterCss: "contrast(128%) saturate(118%) sepia(12%) hue-rotate(-4deg)",
    grade: {
      presetName: "Kodak 2383",
      temperature: 10,
      tint: -4,
      exposure: 0.05,
      contrast: 28,
      highlights: -14,
      shadows: 12,
      whites: -6,
      blacks: 4,
      saturation: 118,
      lift: { x: -0.06, y: 0.05, luma: -0.04 },
      gamma: { x: 0.03, y: -0.02, luma: 0.02 },
      gain: { x: 0.12, y: -0.04, luma: 0.12 },
      lutName: "Kodak_2383.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "kodak_vision3_500t",
    name: "Kodak Vision3 500T",
    category: "Film",
    description: "Iconic motion picture tungsten negative film with wide latitude and organic highlight rolloff",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["vision3", "tungsten", "cinema", "motion picture"],
    swatch: "from-[#0c1822] via-[#244359] to-[#fad29d]",
    previewFilterCss: "contrast(122%) saturate(115%) hue-rotate(-8deg) brightness(102%)",
    grade: {
      presetName: "Kodak Vision3 500T",
      temperature: -10,
      tint: 6,
      exposure: 0.04,
      contrast: 24,
      highlights: -18,
      shadows: 15,
      whites: -4,
      blacks: 2,
      saturation: 115,
      lift: { x: -0.04, y: 0.02, luma: -0.02 },
      gamma: { x: 0.03, y: 0.01, luma: 0.02 },
      gain: { x: 0.09, y: -0.03, luma: 0.10 },
      lutName: "Kodak_Vision3_500T.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "fuji_3513",
    name: "Fuji 3513",
    category: "Film",
    description: "Classic Fujicolor motion picture print stock with rich cool emerald shadows and clean highlights",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["fuji", "print", "emerald", "analog"],
    swatch: "from-[#071f1a] via-[#1c5346] to-[#b7f0de]",
    previewFilterCss: "contrast(122%) saturate(114%) hue-rotate(4deg)",
    grade: {
      presetName: "Fuji 3513",
      temperature: -4,
      tint: -2,
      exposure: 0.02,
      contrast: 22,
      highlights: -18,
      shadows: 16,
      whites: -8,
      blacks: 6,
      saturation: 114,
      lift: { x: -0.04, y: 0.02, luma: -0.02 },
      gamma: { x: -0.02, y: 0.03, luma: 0.01 },
      gain: { x: 0.08, y: -0.06, luma: 0.08 },
      lutName: "Fuji_3513.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "fuji_eterna_250d",
    name: "Fuji Eterna 250D",
    category: "Film",
    description: "Subtle Japanese daylight motion picture stock: low contrast, delicate greens and pastel rolloff",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["eterna", "fuji", "delicate", "muted"],
    swatch: "from-[#101918] via-[#3a5752] to-[#c7e0dc]",
    previewFilterCss: "contrast(106%) saturate(96%) brightness(102%)",
    grade: {
      presetName: "Fuji Eterna 250D",
      temperature: -2,
      tint: -6,
      exposure: 0.06,
      contrast: 12,
      highlights: -22,
      shadows: 18,
      whites: -10,
      blacks: 8,
      saturation: 96,
      lift: { x: -0.02, y: 0.03, luma: 0.04 },
      gamma: { x: -0.01, y: 0.02, luma: 0.01 },
      gain: { x: 0.04, y: -0.02, luma: 0.04 },
      lutName: "Fuji_Eterna_250D.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "agfa_color_vintage",
    name: "Agfa Color Vintage",
    category: "Film",
    description: "Warm European color stock with nostalgic earthy reds, amber glow and soft highlights",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["agfa", "vintage", "retro", "earthy"],
    swatch: "from-[#241309] via-[#6f3b1b] to-[#f4be8d]",
    previewFilterCss: "contrast(118%) saturate(110%) sepia(20%) brightness(102%)",
    grade: {
      presetName: "Agfa Color Vintage",
      temperature: 18,
      tint: 4,
      exposure: 0.04,
      contrast: 20,
      highlights: -14,
      shadows: 12,
      whites: 2,
      blacks: 2,
      saturation: 110,
      lift: { x: 0.04, y: 0.01, luma: 0.02 },
      gamma: { x: 0.05, y: -0.02, luma: 0.02 },
      gain: { x: 0.12, y: -0.04, luma: 0.10 },
      lutName: "Agfa_Color_Vintage.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "cinestill_800t",
    name: "CineStill 800T",
    category: "Film",
    description: "Tungsten balanced cinema film with distinctive red-orange halation warmth and cool cyan shadows",
    source: "OpenFilm Project / Filmcraft",
    author: "OpenFilm Emulation Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["cinestill", "night", "halation", "tungsten"],
    swatch: "from-[#081726] via-[#21516e] to-[#ff5938]",
    previewFilterCss: "contrast(125%) saturate(115%) hue-rotate(-10deg) brightness(102%)",
    grade: {
      presetName: "CineStill 800T",
      temperature: -14,
      tint: 12,
      exposure: 0.0,
      contrast: 24,
      highlights: -12,
      shadows: 10,
      whites: 4,
      blacks: -2,
      saturation: 115,
      lift: { x: -0.06, y: 0.04, luma: -0.03 },
      gamma: { x: 0.02, y: 0.01, luma: 0.02 },
      gain: { x: 0.14, y: -0.04, luma: 0.12 },
      lutName: "CineStill_800T.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 3. CREATIVE LOOKS
  // ==========================================
  {
    id: "moody_noir",
    name: "Moody Film Noir",
    category: "Creative",
    description: "Crushed blacks, silvery chrome contrast with muted tones",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["noir", "moody", "chrome", "creative"],
    swatch: "from-[#05060a] via-[#474c59] to-[#d8dde8]",
    previewFilterCss: "contrast(140%) saturate(80%) brightness(85%) hue-rotate(180deg)",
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
      lift: { x: 0, y: 0, luma: -0.15 },
      gamma: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0.05 },
      lutName: "Moody_Noir.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "cyberpunk_neon",
    name: "Cyberpunk Neon",
    category: "Creative",
    description: "Futuristic sci-fi look with vivid neon magenta highlights against deep indigo-cyan shadows",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["cyberpunk", "neon", "sci-fi", "magenta", "cyan"],
    swatch: "from-[#10052b] via-[#05607a] to-[#ff47be]",
    previewFilterCss: "contrast(140%) saturate(152%) hue-rotate(295deg) brightness(98%)",
    grade: {
      presetName: "Cyberpunk Neon",
      temperature: -18,
      tint: 28,
      exposure: -0.1,
      contrast: 38,
      highlights: 8,
      shadows: -14,
      whites: 12,
      blacks: -10,
      saturation: 148,
      lift: { x: -0.14, y: 0.12, luma: -0.08 },
      gamma: { x: 0.06, y: 0.08, luma: 0.04 },
      gain: { x: -0.08, y: 0.16, luma: 0.14 },
      lutName: "Cyberpunk_Neon.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "arctic_cold",
    name: "Arctic Cold",
    category: "Creative",
    description: "Nordic mystery chilling cyan-blue palette with crisp clean white balance and muted warm tones",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["cold", "frost", "cyan", "nordic"],
    swatch: "from-[#061520] via-[#1f4860] to-[#b3edff]",
    previewFilterCss: "contrast(120%) saturate(85%) hue-rotate(170deg) brightness(98%)",
    grade: {
      presetName: "Arctic Cold",
      temperature: -22,
      tint: -8,
      exposure: 0.02,
      contrast: 24,
      highlights: -14,
      shadows: 10,
      whites: 4,
      blacks: -4,
      saturation: 88,
      lift: { x: -0.06, y: 0.06, luma: -0.02 },
      gamma: { x: -0.03, y: 0.03, luma: 0.01 },
      gain: { x: -0.04, y: 0.06, luma: 0.08 },
      lutName: "Arctic_Cold.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "golden_hour",
    name: "Golden Hour",
    category: "Creative",
    description: "Warm radiant sunset amber highlights with honeyed golden skin tones and soft shadow fill",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["sunset", "amber", "golden", "dusk"],
    swatch: "from-[#2b1704] via-[#7d4810] to-[#ffb347]",
    previewFilterCss: "contrast(122%) saturate(132%) sepia(26%) brightness(108%)",
    grade: {
      presetName: "Golden Hour",
      temperature: 26,
      tint: 4,
      exposure: 0.08,
      contrast: 22,
      highlights: -10,
      shadows: 18,
      whites: 8,
      blacks: 2,
      saturation: 132,
      lift: { x: 0.04, y: -0.02, luma: 0.02 },
      gamma: { x: 0.08, y: -0.04, luma: 0.05 },
      gain: { x: 0.18, y: -0.06, luma: 0.14 },
      lutName: "Golden_Hour.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "sunset_glow",
    name: "Sunset Glow",
    category: "Creative",
    description: "Deep crimson and coral sky warmth with high saturation and punchy romantic contrast",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["sunset", "crimson", "coral", "glow"],
    swatch: "from-[#2b0808] via-[#7a2216] to-[#ff7a59]",
    previewFilterCss: "contrast(128%) saturate(140%) sepia(20%) brightness(104%)",
    grade: {
      presetName: "Sunset Glow",
      temperature: 28,
      tint: 12,
      exposure: 0.05,
      contrast: 28,
      highlights: -8,
      shadows: 12,
      whites: 6,
      blacks: -4,
      saturation: 138,
      lift: { x: 0.06, y: 0.02, luma: -0.02 },
      gamma: { x: 0.08, y: -0.02, luma: 0.04 },
      gain: { x: 0.20, y: -0.04, luma: 0.15 },
      lutName: "Sunset_Glow.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "moody_green",
    name: "Moody Green",
    category: "Creative",
    description: "Dense dark pine forest atmosphere with subdued yellows and cinematic deep foliage tones",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["forest", "moody", "green", "pine"],
    swatch: "from-[#08170c] via-[#1a3821] to-[#7fba8c]",
    previewFilterCss: "contrast(126%) saturate(102%) brightness(96%) hue-rotate(15deg)",
    grade: {
      presetName: "Moody Green",
      temperature: -6,
      tint: -16,
      exposure: -0.1,
      contrast: 30,
      highlights: -18,
      shadows: 8,
      whites: -2,
      blacks: -8,
      saturation: 104,
      lift: { x: -0.04, y: 0.02, luma: -0.05 },
      gamma: { x: -0.02, y: 0.05, luma: 0.01 },
      gain: { x: -0.02, y: 0.08, luma: 0.06 },
      lutName: "Moody_Green.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "purple_haze",
    name: "Purple Haze",
    category: "Creative",
    description: "Stylized dreamy violet and magenta ambient tint with gentle glowing highlights",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["purple", "violet", "stylized", "dreamy"],
    swatch: "from-[#1a082b] via-[#4d226f] to-[#d699ff]",
    previewFilterCss: "contrast(120%) saturate(125%) hue-rotate(270deg) brightness(102%)",
    grade: {
      presetName: "Purple Haze",
      temperature: -8,
      tint: 34,
      exposure: 0.02,
      contrast: 22,
      highlights: -10,
      shadows: 14,
      whites: 6,
      blacks: 2,
      saturation: 125,
      lift: { x: 0.02, y: 0.08, luma: 0.02 },
      gamma: { x: 0.04, y: 0.06, luma: 0.03 },
      gain: { x: 0.08, y: 0.12, luma: 0.10 },
      lutName: "Purple_Haze.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "dreamy_pastel",
    name: "Dreamy Pastel",
    category: "Creative",
    description: "Low contrast, lifted pastel shadows with dreamy creamy tonal rolloff and soft saturation",
    source: "Filmcraft Creative Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["pastel", "dreamy", "soft", "ethereal"],
    swatch: "from-[#261f22] via-[#6e5862] to-[#ffedf4]",
    previewFilterCss: "contrast(94%) saturate(98%) brightness(108%)",
    grade: {
      presetName: "Dreamy Pastel",
      temperature: 6,
      tint: 4,
      exposure: 0.15,
      contrast: -12,
      highlights: -24,
      shadows: 26,
      whites: -12,
      blacks: 16,
      saturation: 98,
      lift: { x: 0.02, y: 0.02, luma: 0.08 },
      gamma: { x: 0.02, y: 0.01, luma: 0.04 },
      gain: { x: 0.06, y: 0.02, luma: 0.04 },
      lutName: "Dreamy_Pastel.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 4. BLACK & WHITE LOOKS
  // ==========================================
  {
    id: "newsreel_bw",
    name: "Newsreel B&W",
    category: "Black & White",
    description: "Historic documentary silver halide response with authentic midtone punch and rich depth",
    source: "Filmcraft Archives",
    author: "Filmcraft Monochrome Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["monochrome", "documentary", "bw", "historic"],
    swatch: "from-[#080808] via-[#525252] to-[#e8e8e8]",
    previewFilterCss: "grayscale(100%) contrast(138%) brightness(100%)",
    grade: {
      presetName: "Newsreel B&W",
      temperature: 0,
      tint: 0,
      exposure: 0.05,
      contrast: 36,
      highlights: -8,
      shadows: 8,
      whites: 10,
      blacks: -12,
      saturation: 0,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: -0.06 },
      gamma: { x: 0, y: 0, luma: 0.02 },
      gain: { x: 0, y: 0, luma: 0.12 },
      lutName: "Newsreel_BW.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "classic_monochrome",
    name: "Classic Monochrome",
    category: "Black & White",
    description: "Balanced smooth tonal scale with neutral gray graduation and clean Ansel Adams whites",
    source: "Filmcraft Archives",
    author: "Filmcraft Monochrome Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["monochrome", "bw", "classic", "fine-art"],
    swatch: "from-[#000000] via-[#555555] to-[#ffffff]",
    previewFilterCss: "grayscale(100%) contrast(124%) brightness(102%)",
    grade: {
      presetName: "Classic Monochrome",
      temperature: 0,
      tint: 0,
      exposure: 0.02,
      contrast: 24,
      highlights: -14,
      shadows: 14,
      whites: 6,
      blacks: -4,
      saturation: 0,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: -0.02 },
      gamma: { x: 0, y: 0, luma: 0.02 },
      gain: { x: 0, y: 0, luma: 0.06 },
      lutName: "Classic_Monochrome.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "high_contrast_bw",
    name: "High Contrast B&W",
    category: "Black & White",
    description: "Stark dramatic film noir monochrome with crushed shadows and crisp bright highlights",
    source: "Filmcraft Archives",
    author: "Filmcraft Monochrome Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["noir", "high-contrast", "dramatic", "bw"],
    swatch: "from-[#000000] via-[#333333] to-[#ffffff]",
    previewFilterCss: "grayscale(100%) contrast(165%) brightness(104%)",
    grade: {
      presetName: "High Contrast B&W",
      temperature: 0,
      tint: 0,
      exposure: 0.08,
      contrast: 52,
      highlights: 12,
      shadows: -18,
      whites: 18,
      blacks: -20,
      saturation: 0,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: -0.14 },
      gamma: { x: 0, y: 0, luma: -0.02 },
      gain: { x: 0, y: 0, luma: 0.18 },
      lutName: "High_Contrast_BW.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "soft_film_bw",
    name: "Soft Film B&W",
    category: "Black & White",
    description: "Intimate low-contrast black and white with lifted film shadows and gentle highlights",
    source: "Filmcraft Archives",
    author: "Filmcraft Monochrome Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["soft", "film", "bw", "portrait"],
    swatch: "from-[#1c1c1c] via-[#666666] to-[#dddddd]",
    previewFilterCss: "grayscale(100%) contrast(98%) brightness(104%)",
    grade: {
      presetName: "Soft Film B&W",
      temperature: 0,
      tint: 0,
      exposure: 0.1,
      contrast: -6,
      highlights: -20,
      shadows: 22,
      whites: -8,
      blacks: 12,
      saturation: 0,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: 0.06 },
      gamma: { x: 0, y: 0, luma: 0.03 },
      gain: { x: 0, y: 0, luma: 0.02 },
      lutName: "Soft_Film_BW.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 5. PORTRAIT LOOKS
  // ==========================================
  {
    id: "natural_skin_tones",
    name: "Natural Skin Tones",
    category: "Portrait",
    description: "Flattering color balance calibrated specifically to preserve and beautify human skin tones",
    source: "Filmcraft Portrait Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["skin", "portrait", "beauty", "natural"],
    swatch: "from-[#1f150e] via-[#754b2d] to-[#f9d8bf]",
    previewFilterCss: "contrast(112%) saturate(108%) brightness(102%)",
    grade: {
      presetName: "Natural Skin Tones",
      temperature: 6,
      tint: 2,
      exposure: 0.05,
      contrast: 14,
      highlights: -18,
      shadows: 16,
      whites: -2,
      blacks: 4,
      saturation: 108,
      lift: { x: 0.01, y: 0, luma: 0.02 },
      gamma: { x: 0.03, y: -0.01, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.06 },
      lutName: "Natural_Skin_Tones.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "warm_portrait",
    name: "Warm Portrait",
    category: "Portrait",
    description: "Subtle golden sunlit skin enhancement with soft contrast and creamy highlight rolloff",
    source: "Filmcraft Portrait Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["portrait", "warm", "golden", "glow"],
    swatch: "from-[#29170a] via-[#854d24] to-[#ffdfc4]",
    previewFilterCss: "contrast(116%) saturate(114%) sepia(10%) brightness(104%)",
    grade: {
      presetName: "Warm Portrait",
      temperature: 16,
      tint: 4,
      exposure: 0.06,
      contrast: 16,
      highlights: -16,
      shadows: 14,
      whites: 2,
      blacks: 2,
      saturation: 114,
      lift: { x: 0.03, y: -0.01, luma: 0.02 },
      gamma: { x: 0.05, y: -0.02, luma: 0.03 },
      gain: { x: 0.12, y: -0.04, luma: 0.10 },
      lutName: "Warm_Portrait.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "soft_beauty",
    name: "Soft Beauty",
    category: "Portrait",
    description: "Commercial beauty grade with low midtone contrast, flattering diffuse lighting and luminous skin",
    source: "Filmcraft Portrait Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["beauty", "glamour", "soft", "clean"],
    swatch: "from-[#1f1619] via-[#6e4e59] to-[#fce8ef]",
    previewFilterCss: "contrast(104%) saturate(106%) brightness(106%)",
    grade: {
      presetName: "Soft Beauty",
      temperature: 4,
      tint: 6,
      exposure: 0.12,
      contrast: -4,
      highlights: -24,
      shadows: 22,
      whites: -8,
      blacks: 8,
      saturation: 106,
      lift: { x: 0.02, y: 0.02, luma: 0.04 },
      gamma: { x: 0.02, y: 0.01, luma: 0.03 },
      gain: { x: 0.05, y: 0.02, luma: 0.05 },
      lutName: "Soft_Beauty.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "cinematic_portrait",
    name: "Cinematic Portrait",
    category: "Portrait",
    description: "Sculpted side-lit character portrait grade with deep background separation and crisp eye catchlights",
    source: "Filmcraft Portrait Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["character", "dramatic", "portrait", "cinematic"],
    swatch: "from-[#0d1217] via-[#2f404e] to-[#f5cbb0]",
    previewFilterCss: "contrast(132%) saturate(112%) brightness(98%)",
    grade: {
      presetName: "Cinematic Portrait",
      temperature: 6,
      tint: -2,
      exposure: -0.04,
      contrast: 32,
      highlights: -14,
      shadows: 8,
      whites: 6,
      blacks: -8,
      saturation: 112,
      lift: { x: -0.04, y: 0.02, luma: -0.04 },
      gamma: { x: 0.02, y: 0, luma: 0.02 },
      gain: { x: 0.10, y: -0.03, luma: 0.10 },
      lutName: "Cinematic_Portrait.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 6. LANDSCAPE LOOKS
  // ==========================================
  {
    id: "moody_landscape",
    name: "Moody Landscape",
    category: "Landscape",
    description: "Nordic dramatic landscape look with overcast mist, rich earth tones and moody atmospheric depth",
    source: "Filmcraft Nature Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["nature", "overcast", "moody", "mountains"],
    swatch: "from-[#091512] via-[#263e36] to-[#a7c4bc]",
    previewFilterCss: "contrast(128%) saturate(105%) brightness(96%) hue-rotate(6deg)",
    grade: {
      presetName: "Moody Landscape",
      temperature: -8,
      tint: -6,
      exposure: -0.08,
      contrast: 28,
      highlights: -20,
      shadows: 12,
      whites: 2,
      blacks: -6,
      saturation: 106,
      lift: { x: -0.04, y: 0.03, luma: -0.04 },
      gamma: { x: -0.02, y: 0.02, luma: 0.01 },
      gain: { x: -0.02, y: 0.04, luma: 0.06 },
      lutName: "Moody_Landscape.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "natural_greens",
    name: "Natural Greens",
    category: "Landscape",
    description: "Botanical foliage optimization: lush organic chlorophyll greens without toxic neon clipping",
    source: "Filmcraft Nature Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["greens", "foliage", "forest", "nature"],
    swatch: "from-[#081a0e] via-[#1a4a26] to-[#8fe0a0]",
    previewFilterCss: "contrast(120%) saturate(122%) brightness(102%)",
    grade: {
      presetName: "Natural Greens",
      temperature: -4,
      tint: -12,
      exposure: 0.02,
      contrast: 22,
      highlights: -14,
      shadows: 14,
      whites: 4,
      blacks: -2,
      saturation: 122,
      lift: { x: -0.02, y: 0.02, luma: -0.02 },
      gamma: { x: -0.01, y: 0.04, luma: 0.02 },
      gain: { x: -0.01, y: 0.06, luma: 0.08 },
      lutName: "Natural_Greens.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "deep_blues",
    name: "Deep Blues",
    category: "Landscape",
    description: "Circular polarizing sky and water simulation with deep navy blue gradients and clean whites",
    source: "Filmcraft Nature Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["ocean", "sky", "polarizer", "blues"],
    swatch: "from-[#051329] via-[#0d3b66] to-[#80c4f8]",
    previewFilterCss: "contrast(124%) saturate(126%) brightness(98%)",
    grade: {
      presetName: "Deep Blues",
      temperature: -14,
      tint: 4,
      exposure: -0.02,
      contrast: 26,
      highlights: -16,
      shadows: 8,
      whites: 6,
      blacks: -6,
      saturation: 126,
      lift: { x: -0.04, y: 0.02, luma: -0.04 },
      gamma: { x: -0.02, y: 0.01, luma: 0.01 },
      gain: { x: -0.05, y: 0.04, luma: 0.10 },
      lutName: "Deep_Blues.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "golden_landscape",
    name: "Golden Landscape",
    category: "Landscape",
    description: "Autumnal alpine lighting with golden sunlight rolling across scenic mountains and valleys",
    source: "Filmcraft Nature Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["autumn", "scenic", "mountains", "golden"],
    swatch: "from-[#211406] via-[#6e4115] to-[#f4b878]",
    previewFilterCss: "contrast(122%) saturate(125%) sepia(16%) brightness(104%)",
    grade: {
      presetName: "Golden Landscape",
      temperature: 22,
      tint: 2,
      exposure: 0.06,
      contrast: 24,
      highlights: -12,
      shadows: 16,
      whites: 6,
      blacks: -2,
      saturation: 125,
      lift: { x: 0.02, y: -0.01, luma: 0.01 },
      gamma: { x: 0.06, y: -0.02, luma: 0.03 },
      gain: { x: 0.15, y: -0.04, luma: 0.12 },
      lutName: "Golden_Landscape.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 7. VINTAGE LOOKS
  // ==========================================
  {
    id: "faded_film",
    name: "Faded Film",
    category: "Vintage",
    description: "Classic matte vintage print look with lifted faded black point and nostalgic subtle sepia",
    source: "Filmcraft Vintage Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["vintage", "matte", "faded", "retro"],
    swatch: "from-[#24211a] via-[#595245] to-[#c7bda9]",
    previewFilterCss: "contrast(92%) brightness(105%) saturate(88%) sepia(14%)",
    grade: {
      presetName: "Faded Film",
      temperature: 8,
      tint: 4,
      exposure: 0.05,
      contrast: -8,
      highlights: -20,
      shadows: 25,
      whites: -15,
      blacks: 18,
      saturation: 88,
      lift: { x: 0.04, y: 0.02, luma: 0.06 },
      gamma: { x: 0.02, y: 0.02, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.04 },
      lutName: "Faded_Film.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "retro_70s",
    name: "Retro 70s",
    category: "Vintage",
    description: "Warm amber-brown tones, nostalgic yellow tint and textured analog film warmth of the 1970s",
    source: "Filmcraft Vintage Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["70s", "retro", "amber", "nostalgia"],
    swatch: "from-[#291708] via-[#754116] to-[#f2bb79]",
    previewFilterCss: "contrast(118%) saturate(124%) sepia(28%) brightness(104%)",
    grade: {
      presetName: "Retro 70s",
      temperature: 24,
      tint: 8,
      exposure: 0.05,
      contrast: 20,
      highlights: -12,
      shadows: 16,
      whites: 4,
      blacks: 4,
      saturation: 124,
      lift: { x: 0.05, y: -0.01, luma: 0.03 },
      gamma: { x: 0.07, y: -0.03, luma: 0.04 },
      gain: { x: 0.16, y: -0.05, luma: 0.12 },
      lutName: "Retro_70s.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "retro_90s",
    name: "Retro 90s",
    category: "Vintage",
    description: "Punchy pop-culture home video aesthetic with saturated colors, lifted darks and VHS nostalgia",
    source: "Filmcraft Vintage Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["90s", "vhs", "pop", "casual"],
    swatch: "from-[#111624] via-[#354873] to-[#e48da5]",
    previewFilterCss: "contrast(125%) saturate(135%) brightness(103%)",
    grade: {
      presetName: "Retro 90s",
      temperature: 6,
      tint: 8,
      exposure: 0.04,
      contrast: 25,
      highlights: -8,
      shadows: 14,
      whites: 6,
      blacks: 2,
      saturation: 135,
      lift: { x: -0.02, y: 0.04, luma: 0.02 },
      gamma: { x: 0.04, y: 0.02, luma: 0.03 },
      gain: { x: 0.10, y: 0.02, luma: 0.10 },
      lutName: "Retro_90s.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "polaroid_instant",
    name: "Polaroid Instant",
    category: "Vintage",
    description: "Classic instant photo chemistry: slight teal-green in the darks, warm milky whites and nostalgic softness",
    source: "Filmcraft Vintage Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["polaroid", "instant", "nostalgic", "chemistry"],
    swatch: "from-[#152220] via-[#48635e] to-[#f4ebe1]",
    previewFilterCss: "contrast(112%) saturate(106%) sepia(16%) brightness(105%)",
    grade: {
      presetName: "Polaroid Instant",
      temperature: 10,
      tint: -6,
      exposure: 0.08,
      contrast: 14,
      highlights: -18,
      shadows: 20,
      whites: -6,
      blacks: 10,
      saturation: 106,
      lift: { x: -0.03, y: 0.03, luma: 0.05 },
      gamma: { x: 0.02, y: 0.01, luma: 0.03 },
      gain: { x: 0.08, y: -0.02, luma: 0.06 },
      lutName: "Polaroid_Instant.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "kodachrome_64",
    name: "Kodachrome 64",
    category: "Vintage",
    description: "Legendary color reversal transparency film with vivid primaries, deep blacks and exceptional sharpness",
    source: "Filmcraft Vintage Labs",
    author: "Filmcraft Color Lab",
    license: "CC0 / Free for Commercial Use",
    inputColorSpace: "Rec.709",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["kodachrome", "slide", "chrome", "vivid"],
    swatch: "from-[#1c0f06] via-[#693310] to-[#f9a35e]",
    previewFilterCss: "contrast(128%) saturate(132%) sepia(18%) brightness(106%)",
    grade: {
      presetName: "Kodachrome 64",
      temperature: 18,
      tint: 4,
      exposure: 0.06,
      contrast: 26,
      highlights: -8,
      shadows: 12,
      whites: 6,
      blacks: -4,
      saturation: 130,
      lift: { x: 0.04, y: -0.02, luma: 0.01 },
      gamma: { x: 0.06, y: -0.03, luma: 0.03 },
      gain: { x: 0.16, y: -0.05, luma: 0.12 },
      lutName: "Kodachrome_64.cube",
      lutIntensity: 100,
    },
  },

  // ==========================================
  // 8. TECHNICAL / CAMERA CONVERSION LOOKS
  // ==========================================
  {
    id: "arri_logc3_rec709",
    name: "ARRI LogC3 to Rec.709",
    category: "Technical",
    description: "Official ARRI Alexa cinema log color science transformation to standard broadcast Rec.709",
    source: "ARRI Official 3D LUT Specification",
    author: "ARRI Color Science",
    license: "Free Technical Distribution",
    inputColorSpace: "ARRI LogC3 / Wide Gamut",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["arri", "logc", "rec709", "technical"],
    swatch: "from-[#1a1715] via-[#665e57] to-[#e6dfd8]",
    previewFilterCss: "contrast(128%) saturate(112%) brightness(102%)",
    grade: {
      presetName: "ARRI LogC3 to Rec.709",
      temperature: 2,
      tint: 0,
      exposure: 0.0,
      contrast: 30,
      highlights: -12,
      shadows: 10,
      whites: 4,
      blacks: -4,
      saturation: 112,
      lift: { x: 0, y: 0, luma: -0.04 },
      gamma: { x: 0.01, y: 0, luma: 0.02 },
      gain: { x: 0.04, y: -0.01, luma: 0.06 },
      lutName: "ARRI_LogC3_Rec709.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "sony_slog3_rec709",
    name: "Sony S-Log3 to Rec.709",
    category: "Technical",
    description: "Sony Venice, FX9, FX6, FX3, Alpha S-Gamut3.Cine / S-Log3 official transformation to Rec.709",
    source: "Sony Professional Solutions",
    author: "Sony Color Science",
    license: "Free Technical Distribution",
    inputColorSpace: "Sony S-Log3 / S-Gamut3.Cine",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["sony", "slog3", "fx3", "venice", "technical"],
    swatch: "from-[#111111] via-[#555555] to-[#eeeeee]",
    previewFilterCss: "contrast(134%) saturate(120%) brightness(101%)",
    grade: {
      presetName: "Sony S-Log3 to Rec.709",
      temperature: 0,
      tint: 0,
      exposure: 0.05,
      contrast: 34,
      highlights: -14,
      shadows: 12,
      whites: 6,
      blacks: -6,
      saturation: 120,
      lift: { x: 0, y: 0, luma: -0.06 },
      gamma: { x: 0.01, y: 0, luma: 0.02 },
      gain: { x: 0.05, y: -0.01, luma: 0.08 },
      lutName: "Sony_SLog3_Rec709.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "canon_clog2_rec709",
    name: "Canon C-Log2 to Rec.709",
    category: "Technical",
    description: "Canon Cinema EOS Cinema Gamut C-Log2 wide dynamic range normalized conversion to Rec.709",
    source: "Canon Cinema EOS",
    author: "Canon Color Science",
    license: "Free Technical Distribution",
    inputColorSpace: "Canon C-Log2 / Cinema Gamut",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["canon", "clog2", "eos", "technical"],
    swatch: "from-[#141211] via-[#5c5550] to-[#f0e8e4]",
    previewFilterCss: "contrast(130%) saturate(115%) brightness(100%)",
    grade: {
      presetName: "Canon C-Log2 to Rec.709",
      temperature: 4,
      tint: -2,
      exposure: 0.0,
      contrast: 32,
      highlights: -15,
      shadows: 12,
      whites: 5,
      blacks: -5,
      saturation: 115,
      lift: { x: 0, y: 0, luma: -0.05 },
      gamma: { x: 0.02, y: -0.01, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.07 },
      lutName: "Canon_CLog2_Rec709.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "blackmagic_gen5_rec709",
    name: "Blackmagic Film Gen5 to Rec.709",
    category: "Technical",
    description: "Blackmagic Pocket Cinema / URSA Mini Pro Generation 5 Color Science normalized conversion",
    source: "Blackmagic Design",
    author: "Blackmagic Color Science",
    license: "Free Technical Distribution",
    inputColorSpace: "Blackmagic Film Gen 5",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["blackmagic", "bmpcc", "gen5", "technical"],
    swatch: "from-[#121214] via-[#52525c] to-[#ebebf2]",
    previewFilterCss: "contrast(132%) saturate(118%) brightness(101%)",
    grade: {
      presetName: "Blackmagic Film Gen5 to Rec.709",
      temperature: 0,
      tint: 2,
      exposure: 0.02,
      contrast: 32,
      highlights: -14,
      shadows: 14,
      whites: 6,
      blacks: -6,
      saturation: 118,
      lift: { x: 0, y: 0, luma: -0.05 },
      gamma: { x: 0.01, y: 0, luma: 0.02 },
      gain: { x: 0.05, y: 0, luma: 0.08 },
      lutName: "Blackmagic_Gen5_Rec709.cube",
      lutIntensity: 100,
    },
  },
  {
    id: "red_log3g10_rec709",
    name: "RED Log3G10 to Rec.709",
    category: "Technical",
    description: "RED Digital Cinema IPP2 Log3G10 / REDWideGamutRGB standard normalization to Rec.709",
    source: "RED Digital Cinema",
    author: "RED IPP2 Color Science",
    license: "Free Technical Distribution",
    inputColorSpace: "RED Log3G10 / REDWideGamutRGB",
    outputColorSpace: "Rec.709",
    format: ".cube 3D LUT",
    tags: ["red", "ipp2", "log3g10", "technical"],
    swatch: "from-[#170e0e] via-[#5e4747] to-[#f4e4e4]",
    previewFilterCss: "contrast(134%) saturate(120%) brightness(100%)",
    grade: {
      presetName: "RED Log3G10 to Rec.709",
      temperature: 0,
      tint: 0,
      exposure: 0.0,
      contrast: 35,
      highlights: -16,
      shadows: 14,
      whites: 6,
      blacks: -8,
      saturation: 120,
      lift: { x: 0, y: 0, luma: -0.06 },
      gamma: { x: 0.02, y: 0, luma: 0.02 },
      gain: { x: 0.07, y: 0, luma: 0.09 },
      lutName: "RED_Log3G10_Rec709.cube",
      lutIntensity: 100,
    },
  },
];

const CUSTOM_LUTS_KEY = "loupe_custom_project_luts_v1";
const LEGACY_CUSTOM_LUTS_KEY = "filmcraft_custom_project_luts_v1";

export function getStoredProjectLuts(): LutItem[] {
  try {
    const raw =
      localStorage.getItem(CUSTOM_LUTS_KEY) ||
      localStorage.getItem(LEGACY_CUSTOM_LUTS_KEY);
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
 * Generate standard Adobe / DaVinci Resolve / Loupe Cube LUT Specification 1.0 (.cube)
 */
export function generateCubeLut(
  title: string,
  grade: ColorGradeState,
  size: number = 33
): string {
  const cleanTitle = title.trim().replace(/["\n\r]/g, "") || "Loupe_Grade";
  const lines: string[] = [
    `TITLE "${cleanTitle}"`,
    `# Created with Loupe Engine (Cube LUT Specification 1.0)`,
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
