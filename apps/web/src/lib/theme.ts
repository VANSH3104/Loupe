// Studio Pro Design System Theme & Color Tokens
export const STUDIO_THEME = {
  text: "#f2f2f4",
  muted: "#777780",
  dim: "#55555e",
  subtle: "#a0a0a8",
  soft: "#b4b4bc",
  light: "#c9c9cf",
  border: "#2b2b31",
  divider: "#1f1f24",
  surface: "#17171a",
  panel: "#0d0d0f",
  page: "#151518",
  hover: "#202024",
  sheet: "#f4f4f6",
  ink: "#1b1b1e",
  rule: "#d9d9de",
  well: "#131316",
  accent: "#f0b75e", // Amber Gold Accent
  accentBackground: "#2a241b",
  accentBorder: "#8a652d",
  rail: "#45454d",
  grey: "#3a3a40",
  error: "#ff8b8b",
  activeTimeline: "#211a0f",
  menu: "#1b1b1e",
  menuHover: "#34343a",
} as const;

export type TrackKind = "V" | "A" | "T";

export const TRACK_BADGE_COLORS: Record<
  TrackKind,
  { fill: string; border: string; clipFill: string; clipBorder: string; text: string }
> = {
  V: {
    fill: "#294d75",
    border: "#395d85",
    clipFill: "#3c6a91",
    clipBorder: "#538ab8",
    text: "#cfe6ff",
  },
  A: {
    fill: "#24656b",
    border: "#34757b",
    clipFill: "#2f7d6d",
    clipBorder: "#43a390",
    text: "#c9f2e7",
  },
  T: {
    fill: "#7251a3",
    border: "#8261b3",
    clipFill: "#7a5fb0",
    clipBorder: "#987ecc",
    text: "#e3d4ff",
  },
};
