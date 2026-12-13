/**
 * Studio Pro Design System Tokens.
 * Exact approved palette and design parameters for the Premium AI-Native Video Editor.
 */

export const STUDIO_PALETTE = {
  // Foundation dark tones
  obsidian: "#090a0f", // Primary window background & master canvas
  secondary: "#0d0e14", // Sidebars, track header surfaces, dock backgrounds
  surface: "#12151e", // Cards, active panels, inspectors, dialogs
  surfaceElevated: "#181c28", // Dropdowns, context menus, tooltips
  surfaceWell: "#06070a", // Timeline tracks, video container wells, input wells

  // Borders & Separators
  border: "#212536", // Primary crisp border
  borderSubtle: "rgba(255, 255, 255, 0.07)", // Hairline inner dividers
  borderFocus: "rgba(99, 102, 241, 0.5)", // Focus ring

  // Creative Functional Accents
  violet: "#8b5cf6", // AI operations, reasoning logs, synthetic B-roll
  green: "#10b981", // Voiceover tracks, success badges, audio waveforms
  blue: "#3b82f6", // Primary video track (V1), playhead needle, selection bounds
  amber: "#f0b75e", // Warnings, retakes, silence gaps, playhead accents

  // Text Typography
  textPrimary: "#f2f2f4", // High-contrast crisp labels & titles
  textSecondary: "#a0a0a8", // Secondary descriptions & properties
  textMuted: "#6b7280", // Telemetry, timestamps, empty placeholders
  textInverse: "#090a0f", // Dark text on bright badge fills

  // Track Badge Colors
  trackVideo: {
    badge: "#2563eb",
    fill: "#1e3a8a",
    border: "#3b82f6",
    text: "#dbeafe",
  },
  trackAudio: {
    badge: "#059669",
    fill: "#064e3b",
    border: "#10b981",
    text: "#d1fae5",
  },
  trackOverlay: {
    badge: "#7c3aed",
    fill: "#4c1d95",
    border: "#8b5cf6",
    text: "#ede9fe",
  },
  trackText: {
    badge: "#d97706",
    fill: "#78350f",
    border: "#f59e0b",
    text: "#fef3c7",
  },
} as const;

export const STUDIO_MEASUREMENTS = {
  titlebarHeight: 38,
  navRailWidth: 48,
  sidebarWidth: 280,
  inspectorWidth: 320,
  timelineHeaderWidth: 190,
  timelineRowHeight: 74,
  timelineToolbarHeight: 46,
  timelineRulerHeight: 28,
  statusBarHeight: 24,
} as const;
