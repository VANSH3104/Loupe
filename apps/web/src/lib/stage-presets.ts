import type { GlTransitionId, StagePreset, StageSlot, StageSlotRect, UploadedMedia, TimelineClip, TimelineTrack } from "@/types/editor";

export const DEFAULT_STAGE_PRESETS: StagePreset[] = [
  // ==========================================
  // CORE LAYOUT PRESETS (Matching UI)
  // ==========================================
  {
    id: "basic-2col",
    name: "Side by Side",
    category: "basic",
    description: "Even vertical split into left and right columns",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Left Column", shortLabel: "L", rect: { x: 0, y: 0, width: 50, height: 100 } },
      { slotId: "s2", label: "Right Column", shortLabel: "R", rect: { x: 50, y: 0, width: 50, height: 100 } },
    ],
  },
  {
    id: "split-hero-left",
    name: "Hero on Left",
    category: "split",
    description: "Dominant left video with two stacked right panels",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Hero Video", shortLabel: "H", rect: { x: 0, y: 0, width: 50, height: 100 } },
      { slotId: "s2", label: "Top Right", shortLabel: "TR", rect: { x: 50, y: 0, width: 50, height: 50 } },
      { slotId: "s3", label: "Bottom Right", shortLabel: "BR", rect: { x: 50, y: 50, width: 50, height: 50 } },
    ],
  },
  {
    id: "split-hero-right",
    name: "Hero on Right",
    category: "split",
    description: "Dominant right video with two stacked left panels",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Top Left", shortLabel: "TL", rect: { x: 0, y: 0, width: 50, height: 50 } },
      { slotId: "s2", label: "Bottom Left", shortLabel: "BL", rect: { x: 0, y: 50, width: 50, height: 50 } },
      { slotId: "s3", label: "Hero Video", shortLabel: "H", rect: { x: 50, y: 0, width: 50, height: 100 } },
    ],
  },
  {
    id: "basic-3col",
    name: "3 Columns",
    category: "basic",
    description: "Three equal vertical columns side-by-side",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Left Column", shortLabel: "1", rect: { x: 0, y: 0, width: 33.33, height: 100 } },
      { slotId: "s2", label: "Center Column", shortLabel: "2", rect: { x: 33.33, y: 0, width: 33.33, height: 100 } },
      { slotId: "s3", label: "Right Column", shortLabel: "3", rect: { x: 66.66, y: 0, width: 33.34, height: 100 } },
    ],
  },
  {
    id: "split-pip-br",
    name: "PIP - Bottom Right",
    category: "split",
    description: "Full base video with picture-in-picture in lower right",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 72, y: 68, width: 25, height: 28 } },
    ],
  },
  {
    id: "split-pip-tr",
    name: "PIP - Top Right",
    category: "split",
    description: "Full base video with picture-in-picture in upper right",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 72, y: 4, width: 25, height: 28 } },
    ],
  },
  {
    id: "basic-4col",
    name: "4 Columns",
    category: "basic",
    description: "Four vertical strips arranged horizontally",
    slotCount: 4,
    slots: [
      { slotId: "s1", label: "Column 1", shortLabel: "1", rect: { x: 0, y: 0, width: 25, height: 100 } },
      { slotId: "s2", label: "Column 2", shortLabel: "2", rect: { x: 25, y: 0, width: 25, height: 100 } },
      { slotId: "s3", label: "Column 3", shortLabel: "3", rect: { x: 50, y: 0, width: 25, height: 100 } },
      { slotId: "s4", label: "Column 4", shortLabel: "4", rect: { x: 75, y: 0, width: 25, height: 100 } },
    ],
  },
  {
    id: "basic-2x2",
    name: "2x2 Grid",
    category: "basic",
    description: "Four equal quadrants (TL, TR, BL, BR)",
    slotCount: 4,
    slots: [
      { slotId: "s1", label: "Top Left", shortLabel: "TL", rect: { x: 0, y: 0, width: 50, height: 50 } },
      { slotId: "s2", label: "Top Right", shortLabel: "TR", rect: { x: 50, y: 0, width: 50, height: 50 } },
      { slotId: "s3", label: "Bottom Left", shortLabel: "BL", rect: { x: 0, y: 50, width: 50, height: 50 } },
      { slotId: "s4", label: "Bottom Right", shortLabel: "BR", rect: { x: 50, y: 50, width: 50, height: 50 } },
    ],
  },
  {
    id: "basic-3row",
    name: "3 Rows",
    category: "basic",
    description: "Three equal horizontal rows stacked vertically",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Top Row", shortLabel: "1", rect: { x: 0, y: 0, width: 100, height: 33.33 } },
      { slotId: "s2", label: "Middle Row", shortLabel: "2", rect: { x: 0, y: 33.33, width: 100, height: 33.33 } },
      { slotId: "s3", label: "Bottom Row", shortLabel: "3", rect: { x: 0, y: 66.66, width: 100, height: 33.34 } },
    ],
  },
  {
    id: "basic-4row",
    name: "4 Rows",
    category: "basic",
    description: "Four stacked horizontal rows",
    slotCount: 4,
    slots: [
      { slotId: "s1", label: "Row 1", shortLabel: "1", rect: { x: 0, y: 0, width: 100, height: 25 } },
      { slotId: "s2", label: "Row 2", shortLabel: "2", rect: { x: 0, y: 25, width: 100, height: 25 } },
      { slotId: "s3", label: "Row 3", shortLabel: "3", rect: { x: 0, y: 50, width: 100, height: 25 } },
      { slotId: "s4", label: "Row 4", shortLabel: "4", rect: { x: 0, y: 75, width: 100, height: 25 } },
    ],
  },
  {
    id: "split-pip-bl",
    name: "PIP - Bottom Left",
    category: "split",
    description: "Full base video with picture-in-picture in lower left",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 4, y: 68, width: 25, height: 28 } },
    ],
  },
  {
    id: "split-pip-tl",
    name: "PIP - Top Left",
    category: "split",
    description: "Full base video with picture-in-picture in upper left",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 4, y: 4, width: 25, height: 28 } },
    ],
  },
  {
    id: "split-hero-top",
    name: "Hero on Top",
    category: "split",
    description: "Wide widescreen video on top with two lower panels",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Hero Video", shortLabel: "H", rect: { x: 0, y: 0, width: 100, height: 60 } },
      { slotId: "s2", label: "Bottom Left", shortLabel: "BL", rect: { x: 0, y: 60, width: 50, height: 40 } },
      { slotId: "s3", label: "Bottom Right", shortLabel: "BR", rect: { x: 50, y: 60, width: 50, height: 40 } },
    ],
  },
  {
    id: "split-hero-bottom",
    name: "Hero on Bottom",
    category: "split",
    description: "Two upper panels with dominant wide video on bottom",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Top Left", shortLabel: "TL", rect: { x: 0, y: 0, width: 50, height: 40 } },
      { slotId: "s2", label: "Top Right", shortLabel: "TR", rect: { x: 50, y: 0, width: 50, height: 40 } },
      { slotId: "s3", label: "Hero Video", shortLabel: "H", rect: { x: 0, y: 40, width: 100, height: 60 } },
    ],
  },
  {
    id: "basic-2row",
    name: "Top & Bottom",
    category: "basic",
    description: "Horizontal 50/50 split into top and bottom halves",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Top Row", shortLabel: "T", rect: { x: 0, y: 0, width: 100, height: 50 } },
      { slotId: "s2", label: "Bottom Row", shortLabel: "B", rect: { x: 0, y: 50, width: 100, height: 50 } },
    ],
  },
  {
    id: "basic-1col",
    name: "Full Canvas (1 Col)",
    category: "basic",
    description: "Standard single full-bleed screen composition",
    slotCount: 1,
    slots: [
      { slotId: "s1", label: "Main Canvas", shortLabel: "F", rect: { x: 0, y: 0, width: 100, height: 100 } },
    ],
  },
  {
    id: "basic-2x3",
    name: "2x3 Grid (6 Panels)",
    category: "basic",
    description: "Six equal boxes in 2 rows by 3 columns",
    slotCount: 6,
    slots: [
      { slotId: "s1", label: "Panel 1", shortLabel: "1", rect: { x: 0, y: 0, width: 33.33, height: 50 } },
      { slotId: "s2", label: "Panel 2", shortLabel: "2", rect: { x: 33.33, y: 0, width: 33.33, height: 50 } },
      { slotId: "s3", label: "Panel 3", shortLabel: "3", rect: { x: 66.66, y: 0, width: 33.34, height: 50 } },
      { slotId: "s4", label: "Panel 4", shortLabel: "4", rect: { x: 0, y: 50, width: 33.33, height: 50 } },
      { slotId: "s5", label: "Panel 5", shortLabel: "5", rect: { x: 33.33, y: 50, width: 33.33, height: 50 } },
      { slotId: "s6", label: "Panel 6", shortLabel: "6", rect: { x: 66.66, y: 50, width: 33.34, height: 50 } },
    ],
  },
  {
    id: "basic-3x3",
    name: "3x3 Grid (9 Panels)",
    category: "basic",
    description: "Nine quadrant layout for gallery or multi-stream",
    slotCount: 9,
    slots: [
      { slotId: "s1", label: "Box 1", shortLabel: "1", rect: { x: 0, y: 0, width: 33.33, height: 33.33 } },
      { slotId: "s2", label: "Box 2", shortLabel: "2", rect: { x: 33.33, y: 0, width: 33.33, height: 33.33 } },
      { slotId: "s3", label: "Box 3", shortLabel: "3", rect: { x: 66.66, y: 0, width: 33.34, height: 33.33 } },
      { slotId: "s4", label: "Box 4", shortLabel: "4", rect: { x: 0, y: 33.33, width: 33.33, height: 33.33 } },
      { slotId: "s5", label: "Box 5", shortLabel: "5", rect: { x: 33.33, y: 33.33, width: 33.33, height: 33.33 } },
      { slotId: "s6", label: "Box 6", shortLabel: "6", rect: { x: 66.66, y: 33.33, width: 33.34, height: 33.33 } },
      { slotId: "s7", label: "Box 7", shortLabel: "7", rect: { x: 0, y: 66.66, width: 33.33, height: 33.34 } },
      { slotId: "s8", label: "Box 8", shortLabel: "8", rect: { x: 33.33, y: 66.66, width: 33.33, height: 33.34 } },
      { slotId: "s9", label: "Box 9", shortLabel: "9", rect: { x: 66.66, y: 66.66, width: 33.34, height: 33.34 } },
    ],
  },

  // ==========================================
  // SPLIT SCREEN LAYOUTS
  // ==========================================
  {
    id: "split-hero-left",
    name: "Hero on Left",
    category: "split",
    description: "Dominant left video with two stacked right panels",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Hero Video", shortLabel: "H", rect: { x: 0, y: 0, width: 50, height: 100 } },
      { slotId: "s2", label: "Top Right", shortLabel: "TR", rect: { x: 50, y: 0, width: 50, height: 50 } },
      { slotId: "s3", label: "Bottom Right", shortLabel: "BR", rect: { x: 50, y: 50, width: 50, height: 50 } },
    ],
  },
  {
    id: "split-hero-right",
    name: "Hero on Right",
    category: "split",
    description: "Dominant right video with two stacked left panels",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Top Left", shortLabel: "TL", rect: { x: 0, y: 0, width: 50, height: 50 } },
      { slotId: "s2", label: "Bottom Left", shortLabel: "BL", rect: { x: 0, y: 50, width: 50, height: 50 } },
      { slotId: "s3", label: "Hero Video", shortLabel: "H", rect: { x: 50, y: 0, width: 50, height: 100 } },
    ],
  },
  {
    id: "split-hero-top",
    name: "Hero on Top",
    category: "split",
    description: "Wide widescreen video on top with two lower panels",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Hero Video", shortLabel: "H", rect: { x: 0, y: 0, width: 100, height: 60 } },
      { slotId: "s2", label: "Bottom Left", shortLabel: "BL", rect: { x: 0, y: 60, width: 50, height: 40 } },
      { slotId: "s3", label: "Bottom Right", shortLabel: "BR", rect: { x: 50, y: 60, width: 50, height: 40 } },
    ],
  },
  {
    id: "split-hero-bottom",
    name: "Hero on Bottom",
    category: "split",
    description: "Two upper panels with dominant wide video on bottom",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Top Left", shortLabel: "TL", rect: { x: 0, y: 0, width: 50, height: 40 } },
      { slotId: "s2", label: "Top Right", shortLabel: "TR", rect: { x: 50, y: 0, width: 50, height: 40 } },
      { slotId: "s3", label: "Hero Video", shortLabel: "H", rect: { x: 0, y: 40, width: 100, height: 60 } },
    ],
  },
  {
    id: "split-70-30",
    name: "70/30 Split",
    category: "split",
    description: "Primary content taking 70% with 30% side strip",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Main 70%", shortLabel: "70", rect: { x: 0, y: 0, width: 70, height: 100 } },
      { slotId: "s2", label: "Side 30%", shortLabel: "30", rect: { x: 70, y: 0, width: 30, height: 100 } },
    ],
  },
  {
    id: "split-30-70",
    name: "30/70 Split",
    category: "split",
    description: "Left sidebar taking 30% with 70% primary focus",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Side 30%", shortLabel: "30", rect: { x: 0, y: 0, width: 30, height: 100 } },
      { slotId: "s2", label: "Main 70%", shortLabel: "70", rect: { x: 30, y: 0, width: 70, height: 100 } },
    ],
  },
  {
    id: "split-60-40",
    name: "60/40 Split",
    category: "split",
    description: "Balanced dual widescreen layout",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Primary 60%", shortLabel: "60", rect: { x: 0, y: 0, width: 60, height: 100 } },
      { slotId: "s2", label: "Secondary 40%", shortLabel: "40", rect: { x: 60, y: 0, width: 40, height: 100 } },
    ],
  },
  {
    id: "split-pip-br",
    name: "PiP - Bottom Right",
    category: "split",
    description: "Full base video with picture-in-picture in lower right",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 72, y: 68, width: 25, height: 28 } },
    ],
  },
  {
    id: "split-pip-tr",
    name: "PiP - Top Right",
    category: "split",
    description: "Full base video with picture-in-picture in upper right",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 72, y: 4, width: 25, height: 28 } },
    ],
  },
  {
    id: "split-pip-bl",
    name: "PiP - Bottom Left",
    category: "split",
    description: "Full base video with picture-in-picture in lower left",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 4, y: 68, width: 25, height: 28 } },
    ],
  },
  {
    id: "split-pip-tl",
    name: "PiP - Top Left",
    category: "split",
    description: "Full base video with picture-in-picture in upper left",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Base Video", shortLabel: "B", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "PiP Corner", shortLabel: "PiP", rect: { x: 4, y: 4, width: 25, height: 28 } },
    ],
  },

  // ==========================================
  // CREATIVE & USE-CASE LAYOUTS
  // ==========================================
  {
    id: "creative-podcast",
    name: "Podcast Dual Speaker",
    category: "creative",
    description: "Host on left, Guest on right with framed camera cards",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Host Camera", shortLabel: "Host", rect: { x: 2, y: 5, width: 46, height: 90 } },
      { slotId: "s2", label: "Guest Camera", shortLabel: "Guest", rect: { x: 52, y: 5, width: 46, height: 90 } },
    ],
  },
  {
    id: "creative-interview",
    name: "Interview 3-Angle",
    category: "creative",
    description: "Wide shot on top with Host & Guest isolated below",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Wide Room Shot", shortLabel: "Wide", rect: { x: 0, y: 0, width: 100, height: 55 } },
      { slotId: "s2", label: "Host Close-up", shortLabel: "Host", rect: { x: 0, y: 55, width: 50, height: 45 } },
      { slotId: "s3", label: "Guest Close-up", shortLabel: "Guest", rect: { x: 50, y: 55, width: 50, height: 45 } },
    ],
  },
  {
    id: "creative-reaction",
    name: "Reaction Video",
    category: "creative",
    description: "Full screen reacting video with prominent facecam",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Content Watched", shortLabel: "Video", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "Reactor Facecam", shortLabel: "React", rect: { x: 68, y: 62, width: 30, height: 35 } },
    ],
  },
  {
    id: "creative-gaming",
    name: "Gaming Stream",
    category: "creative",
    description: "Fullscreen gameplay with top facecam and side b-roll",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Gameplay Feed", shortLabel: "Game", rect: { x: 0, y: 0, width: 75, height: 100 } },
      { slotId: "s2", label: "Streamer Facecam", shortLabel: "Cam", rect: { x: 75, y: 0, width: 25, height: 40 } },
      { slotId: "s3", label: "Overlay / B-Roll", shortLabel: "Info", rect: { x: 75, y: 40, width: 25, height: 60 } },
    ],
  },
  {
    id: "creative-news",
    name: "News Broadcast",
    category: "creative",
    description: "Anchor studio frame with Over-The-Shoulder graphics box",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Studio Anchor", shortLabel: "Studio", rect: { x: 0, y: 0, width: 100, height: 100 } },
      { slotId: "s2", label: "OTS Graphic Box", shortLabel: "OTS", rect: { x: 62, y: 10, width: 34, height: 40 } },
    ],
  },
  {
    id: "creative-cctv",
    name: "CCTV / Multi-Cam",
    category: "creative",
    description: "Four synchronized camera angles in a tight security matrix",
    slotCount: 4,
    slots: [
      { slotId: "s1", label: "Cam 1 (Front)", shortLabel: "CAM1", rect: { x: 1, y: 1, width: 48, height: 48 } },
      { slotId: "s2", label: "Cam 2 (Side)", shortLabel: "CAM2", rect: { x: 51, y: 1, width: 48, height: 48 } },
      { slotId: "s3", label: "Cam 3 (Overhead)", shortLabel: "CAM3", rect: { x: 1, y: 51, width: 48, height: 48 } },
      { slotId: "s4", label: "Cam 4 (Rear)", shortLabel: "CAM4", rect: { x: 51, y: 51, width: 48, height: 48 } },
    ],
  },
  {
    id: "creative-social-collage",
    name: "Social Media 3-Stack",
    category: "creative",
    description: "Three vertical clips framed side by side with modern borders",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Reel 1", shortLabel: "1", rect: { x: 2, y: 4, width: 30, height: 92 } },
      { slotId: "s2", label: "Reel 2 (Center)", shortLabel: "2", rect: { x: 35, y: 4, width: 30, height: 92 } },
      { slotId: "s3", label: "Reel 3", shortLabel: "3", rect: { x: 68, y: 4, width: 30, height: 92 } },
    ],
  },
  {
    id: "creative-before-after",
    name: "Before & After Split",
    category: "creative",
    description: "Left/Right comparison with hairline divider",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Original (Before)", shortLabel: "Before", rect: { x: 0, y: 0, width: 50, height: 100 } },
      { slotId: "s2", label: "Graded (After)", shortLabel: "After", rect: { x: 50, y: 0, width: 50, height: 100 } },
    ],
  },

  // ==========================================
  // TRACK-BASED PRODUCTION LAYOUTS
  // ==========================================
  {
    id: "track-v1-v2",
    name: "Main Video + B-Roll Overlay",
    category: "track",
    description: "Syncs Track 1 primary footage with Track 2 B-roll overlay",
    slotCount: 2,
    slots: [
      { slotId: "s1", label: "Track 1 (A-Roll)", shortLabel: "V1", rect: { x: 0, y: 0, width: 100, height: 100 }, trackId: "v1" },
      { slotId: "s2", label: "Track 2 (B-Roll)", shortLabel: "V2", rect: { x: 65, y: 60, width: 32, height: 36 }, trackId: "v2" },
    ],
  },
  {
    id: "track-3layer",
    name: "3-Track Production Stage",
    category: "track",
    description: "Track 1 Hero with Track 2 and Track 3 upper picture-in-picture badges",
    slotCount: 3,
    slots: [
      { slotId: "s1", label: "Track 1 (Master)", shortLabel: "V1", rect: { x: 0, y: 0, width: 100, height: 100 }, trackId: "v1" },
      { slotId: "s2", label: "Track 2 (Overlay L)", shortLabel: "V2", rect: { x: 4, y: 4, width: 28, height: 32 }, trackId: "v2" },
      { slotId: "s3", label: "Track 3 (Overlay R)", shortLabel: "V3", rect: { x: 68, y: 4, width: 28, height: 32 }, trackId: "v3" },
    ],
  },
];

const CUSTOM_STAGE_PRESETS_KEY = "ai_editor_custom_stage_presets_v1";

export function getCustomStagePresets(): StagePreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_STAGE_PRESETS_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (err) {
    console.warn("Failed to load custom stage presets:", err);
    return [];
  }
}

export function saveCustomStagePreset(preset: StagePreset): StagePreset[] {
  if (typeof window === "undefined") return [];
  try {
    const current = getCustomStagePresets();
    const updated = [preset, ...current.filter((p) => p.id !== preset.id)];
    localStorage.setItem(CUSTOM_STAGE_PRESETS_KEY, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.error("Failed to save custom stage preset:", err);
    return [];
  }
}

export function deleteCustomStagePreset(presetId: string): StagePreset[] {
  if (typeof window === "undefined") return [];
  try {
    const current = getCustomStagePresets();
    const updated = current.filter((p) => p.id !== presetId);
    localStorage.setItem(CUSTOM_STAGE_PRESETS_KEY, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.error("Failed to delete custom stage preset:", err);
    return [];
  }
}

/**
 * AI Smart Recommendation:
 * Analyzes current media & timeline tracks to suggest the optimal stage preset.
 */
export function suggestStagePreset(
  mediaList: UploadedMedia[],
  clips: TimelineClip[]
): StagePreset {
  const visualMedia = mediaList.filter((m) => m.type === "video" || m.type === "image");
  const visualTracks = new Set(
    clips.filter((c) => c.type !== "audio").map((c) => c.trackId)
  );

  const totalVisualSources = Math.max(visualMedia.length, visualTracks.size);

  if (totalVisualSources >= 4) {
    // 4 sources: suggest 2x2 Grid or Hero on Left
    return (
      DEFAULT_STAGE_PRESETS.find((p) => p.id === "basic-2x2") ||
      DEFAULT_STAGE_PRESETS[1]
    );
  } else if (totalVisualSources === 3) {
    // 3 sources: suggest Hero on Left (1 main + 2 side panels)
    return (
      DEFAULT_STAGE_PRESETS.find((p) => p.id === "split-hero-left") ||
      DEFAULT_STAGE_PRESETS[2]
    );
  } else if (totalVisualSources === 2) {
    // 2 sources: Side by Side or Podcast
    return (
      DEFAULT_STAGE_PRESETS.find((p) => p.id === "basic-2col") ||
      DEFAULT_STAGE_PRESETS[1]
    );
  }

  // Default fallback: PiP or 2 Columns
  return (
    DEFAULT_STAGE_PRESETS.find((p) => p.id === "split-hero-left") ||
    DEFAULT_STAGE_PRESETS[0]
  );
}

/**
 * AI Auto-Arrange:
 * Assigns timeline tracks or media items intelligently into preset slots.
 * Matches longest/master footage to the primary/hero slot, and secondary clips to supporting slots.
 */
export function autoAssignSlots(
  preset: StagePreset,
  mediaList: UploadedMedia[],
  timelineTracks: TimelineTrack[],
  clips: TimelineClip[]
): StageSlot[] {
  // Only target standard content video tracks (v1, v2, v3...), ignoring grid/layout control tracks
  const availableVideoTracks = timelineTracks
    .filter((t) => t.type === "video" && t.id !== "grid" && t.id !== "layout" && t.id !== "stage")
    .sort((a, b) => {
      const numA = parseInt(a.id.replace(/\D/g, "") || "1", 10);
      const numB = parseInt(b.id.replace(/\D/g, "") || "1", 10);
      return numA - numB;
    });
  const availableMedia = mediaList.filter((m) => m.type === "video" || m.type === "image");

  return preset.slots.map((slot, index) => {
    // Priority 1: Match existing timeline track if available
    const matchedTrack = availableVideoTracks[index];
    if (matchedTrack) {
      const activeClip = clips.find((c) => c.trackId === matchedTrack.id && c.type !== "stage");
      return {
        ...slot,
        trackId: matchedTrack.id,
        mediaUrl: undefined, // Dynamic lookup from timeline track to avoid static duplicate caching
        mediaName: activeClip?.name || matchedTrack.name,
        cropMode: slot.cropMode || "contain",
      };
    }

    // Priority 2: Match project library media
    const matchedMedia = availableMedia[index];
    if (matchedMedia) {
      return {
        ...slot,
        mediaId: matchedMedia.id,
        mediaUrl: matchedMedia.url,
        mediaName: matchedMedia.name,
        cropMode: slot.cropMode || "contain",
      };
    }

    // Otherwise leave slot clear with default label
    return { ...slot, cropMode: slot.cropMode || "contain" };
  });
}

export type CameraMotionCategory = "zoom" | "pan" | "stylized" | "transition";

export interface CameraMotionPreset {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  category?: CameraMotionCategory | "custom";
  glsl?: GlTransitionId;
  direction?: "left" | "right" | "up" | "down";
  iconType:
    | "zoom"
    | "pan-left"
    | "pan-right"
    | "push"
    | "pull"
    | "tilt"
    | "tilt-down"
    | "whip"
    | "crash-zoom"
    | "dutch"
    | "breathing"
    | "drift"
    | "fade"
    | "fly"
    | "push-slide"
    | "slide"
    | "dissolve"
    | "flash"
    | "iris"
    | "spin"
    | "wipe"
    | "crosswarp"
    | "film-burn";
  transform: {
    startScale: number;
    endScale: number;
    startPosition: { x: number; y: number };
    endPosition: { x: number; y: number };
  };
}

export const CAMERA_MOTION_PRESETS: CameraMotionPreset[] = [
  {
    id: "motion-zoom-in",
    name: "Dynamic Zoom",
    shortLabel: "Zoom",
    description: "Snappy zoom punch into the cut and settle out",
    category: "zoom",
    iconType: "zoom",
    transform: {
      startScale: 1.0,
      endScale: 1.25,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-cinematic-push",
    name: "Cinematic Push-In",
    shortLabel: "Push",
    description: "Continuous slow push-in across both sides of the cut",
    category: "zoom",
    iconType: "push",
    transform: {
      startScale: 1.0,
      endScale: 1.08,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-pull-back",
    name: "Pull-Back Reveal",
    shortLabel: "Pull",
    description: "Incoming clip reveals from zoomed-in frame back to wide",
    category: "zoom",
    iconType: "pull",
    transform: {
      startScale: 1.25,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-pan-left",
    name: "Pan & Tilt",
    shortLabel: "Pan",
    description: "Directional pan or tilt camera move (Left / Right / Up / Down)",
    category: "pan",
    iconType: "pan-left",
    transform: {
      startScale: 1.05,
      endScale: 1.05,
      startPosition: { x: 5, y: 0 },
      endPosition: { x: -5, y: 0 },
    },
  },
  {
    id: "motion-whip-pan",
    name: "Whip Pan",
    shortLabel: "Whip",
    description: "High-energy directional whip transition across the cut",
    category: "pan",
    iconType: "whip",
    transform: {
      startScale: 1.0,
      endScale: 1.15,
      startPosition: { x: -8, y: 0 },
      endPosition: { x: 8, y: 0 },
    },
  },
  {
    id: "motion-drift",
    name: "Organic Drift",
    shortLabel: "Drift",
    description: "Natural handheld camera drift",
    category: "stylized",
    iconType: "drift",
    transform: {
      startScale: 1.03,
      endScale: 1.05,
      startPosition: { x: -1.5, y: 1 },
      endPosition: { x: 1.5, y: -1 },
    },
  },
  {
    id: "motion-dutch-tilt",
    name: "Dutch Tilt",
    shortLabel: "Dutch",
    description: "Subtle dynamic rotational roll across the cut",
    category: "stylized",
    iconType: "dutch",
    transform: {
      startScale: 1.14,
      endScale: 1.14,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-spin",
    name: "Spin",
    shortLabel: "Spin",
    description: "Dynamic rotational spin into and out of the cut",
    category: "stylized",
    iconType: "spin",
    transform: {
      startScale: 1.35,
      endScale: 1.35,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-fade",
    name: "Fade",
    shortLabel: "Fade",
    description: "Fade out to black, then fade in from black",
    category: "transition",
    iconType: "fade",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-dissolve",
    name: "Dissolve",
    shortLabel: "Dissolve",
    description: "Soft cross-dissolve blend across the cut",
    category: "transition",
    glsl: "dissolve",
    iconType: "dissolve",
    transform: {
      startScale: 1.0,
      endScale: 1.03,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-slide",
    name: "Push Slide",
    shortLabel: "Slide",
    description: "Incoming clip pushes outgoing clip across the frame",
    category: "transition",
    glsl: "slide",
    iconType: "slide",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-wipe",
    name: "Soft Wipe",
    shortLabel: "Wipe",
    description: "Soft directional wipe reveal across the cut",
    category: "transition",
    glsl: "wipe",
    iconType: "wipe",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-crosswarp",
    name: "Cross Warp",
    shortLabel: "Warp",
    description: "Elastic cross-warp blend between clips",
    category: "transition",
    glsl: "crosswarp",
    iconType: "crosswarp",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-zoom-through",
    name: "Zoom Through",
    shortLabel: "Zoom",
    description: "Seamless zoom-through blend across the cut",
    category: "transition",
    glsl: "zoom",
    iconType: "zoom",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-flash",
    name: "Flash",
    shortLabel: "Flash",
    description: "Bright warm exposure flash burst over the cut",
    category: "transition",
    glsl: "flash",
    iconType: "flash",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-film-burn",
    name: "Film Burn",
    shortLabel: "Burn",
    description: "Organic light-leak film burn across the cut",
    category: "transition",
    glsl: "film-burn",
    iconType: "film-burn",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-grid",
    name: "Grid",
    shortLabel: "Grid",
    description: "Staggered tile grid flip across the cut",
    category: "transition",
    glsl: "grid",
    iconType: "dissolve",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-grid-unwrap",
    name: "Grid Shift Unwrap",
    shortLabel: "Grid Unwrap",
    description: "3x3 panels shift and unwrap the next clip together",
    category: "transition",
    glsl: "grid-shift-unwrap",
    iconType: "slide-left",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-grid-snake",
    name: "Grid Snake",
    shortLabel: "Grid Snake",
    description: "Serpentine snake-order grid reveal across the cut",
    category: "transition",
    glsl: "grid-snake",
    iconType: "dissolve",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-person-focus",
    name: "Person Focus",
    shortLabel: "Focus",
    category: "transition",
    description: "Rack-focus bokeh pull centered on the subject",
    glsl: "person-focus",
    iconType: "crash-zoom",
    transform: {
      startScale: 1.0,
      endScale: 1.04,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-directional-wipe",
    name: "Directional Wipe",
    shortLabel: "Angle",
    description: "Angled diagonal wipe across the cut",
    category: "transition",
    glsl: "directional-wipe",
    iconType: "wipe",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-cross-zoom",
    name: "Cross Zoom",
    shortLabel: "X-Zoom",
    description: "Dynamic radial zoom blur across the cut",
    category: "transition",
    glsl: "cross-zoom",
    iconType: "zoom",
    transform: {
      startScale: 1.0,
      endScale: 1.03,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-rgb-split",
    name: "RGB Split",
    shortLabel: "RGB",
    description: "Chromatic aberration and scanline glitch cut",
    category: "transition",
    glsl: "rgb-split",
    iconType: "flash",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-window-slice",
    name: "Window Slice",
    shortLabel: "Slice",
    description: "Clean vertical venetian-slice reveal",
    category: "transition",
    glsl: "window-slice",
    iconType: "slide",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-portal-expand",
    name: "Portal Expand",
    shortLabel: "Portal",
    description: "Expanding frame-open portal reveal",
    category: "transition",
    glsl: "portal-expand",
    iconType: "iris",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-swirl",
    name: "Swirl",
    shortLabel: "Swirl",
    description: "Smooth vortex spin across the cut",
    category: "transition",
    glsl: "swirl",
    iconType: "spin",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-radial",
    name: "Radial Wipe",
    shortLabel: "Radial",
    description: "Smooth clock-sweep radial wipe",
    category: "transition",
    glsl: "radial",
    iconType: "spin",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
  {
    id: "motion-silhouette-flash",
    name: "Silhouette Flash",
    shortLabel: "Silh-Flash",
    description: "Subject-masked white silhouette flash before cut",
    category: "transition",
    glsl: "silhouette-flash",
    iconType: "flash",
    transform: {
      startScale: 1.0,
      endScale: 1.0,
      startPosition: { x: 0, y: 0 },
      endPosition: { x: 0, y: 0 },
    },
  },
];

export const CAMERA_MOTION_CATEGORIES: Array<{
  id: CameraMotionCategory;
  label: string;
}> = [
  { id: "zoom", label: "Zoom & Push" },
  { id: "pan", label: "Pan & Tilt" },
  { id: "stylized", label: "Stylized & Organic" },
  { id: "transition", label: "Transitions" },
];

export function getMotionPresetCategory(preset: CameraMotionPreset): CameraMotionCategory | "custom" {
  if (preset.category) return preset.category;
  if (preset.id === "motion-pan-left" || preset.id === "motion-whip-pan") {
    return "pan";
  }
  if (
    preset.id === "motion-dutch-tilt" ||
    preset.id === "motion-drift" ||
    preset.id === "motion-spin"
  ) {
    return "stylized";
  }
  if (
    preset.glsl ||
    preset.id === "motion-fade" ||
    preset.id === "motion-slide" ||
    preset.id === "motion-dissolve" ||
    preset.id === "motion-wipe" ||
    preset.id === "motion-crosswarp" ||
    preset.id === "motion-zoom-through" ||
    preset.id === "motion-flash" ||
    preset.id === "motion-film-burn"
  ) {
    return "transition";
  }
  return "zoom";
}

// ==========================================
// VISUAL COMPOSITION ENGINE & HELPERS
// ==========================================

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SlotRect = Rect;

export interface Size {
  width: number;
  height: number;
}

export interface FocalPoint {
  x: number; // 0..100 percentage, default 50
  y: number; // 0..100 percentage, default 50
}

export interface FitResult {
  cellRect: Rect;
  drawRect: Rect;
  clipRect: Rect;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
}

export interface SlotTransformResult {
  draw_rect: SlotRect;
  clip_rect: SlotRect;
  base_scale_x: number;
  base_scale_y: number;
  content_scale: number;
  content_offset_x: number;
  content_offset_y: number;
  user_scale?: number;
  offset_x?: number;
  offset_y?: number;
}

export interface SlotContent {
  offsetX: number;
  offsetY: number;
  scale: number;
  fit: "cover" | "contain" | "stretch";
}

/**
 * Content transform of a slot. Canonical fields win; older projects stored the same
 * values as `offset_x`, `contentOffsetX` (percent), `user_scale` and `fit_mode`.
 */
export function readSlotContent(slot: Partial<StageSlot>): SlotContent {
  const legacyNumber = (key: string): number | undefined => {
    const v: unknown = Reflect.get(slot, key);
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };
  const legacyFit: unknown = Reflect.get(slot, "fit_mode");
  const percentX = legacyNumber("contentOffsetX");
  const percentY = legacyNumber("contentOffsetY");
  return {
    offsetX: slot.content_offset_x ?? legacyNumber("offset_x") ?? (percentX ? percentX / 100 : 0),
    offsetY: slot.content_offset_y ?? legacyNumber("offset_y") ?? (percentY ? percentY / 100 : 0),
    scale: slot.content_scale ?? legacyNumber("user_scale") ?? 1,
    fit:
      slot.cropMode ??
      (legacyFit === "contain" || legacyFit === "stretch" || legacyFit === "cover" ? legacyFit : "cover"),
  };
}

/**
 * Normalizes a StageSlot ensuring new content transform fields exist with defaults
 * so that old projects without these fields load seamlessly.
 */
export function normalizeStageSlot(slot: Partial<StageSlot>): StageSlot {
  const content = readSlotContent(slot);

  return {
    slotId: slot.slotId || `slot_${Date.now()}`,
    label: slot.label || "Video Slot",
    shortLabel: slot.shortLabel,
    rect: slot.rect ? { ...slot.rect } : { x: 0, y: 0, width: 50, height: 50 },
    rotation: slot.rotation ?? 0,
    scaleX: slot.scaleX ?? 1,
    scaleY: slot.scaleY ?? 1,
    content_offset_x: content.offsetX,
    content_offset_y: content.offsetY,
    content_scale: content.scale,
    cropMode: content.fit,
    anchorX: slot.anchorX ?? 50,
    anchorY: slot.anchorY ?? 50,
    opacity: slot.opacity ?? 1,
    aspectLocked: slot.aspectLocked ?? false,
    zIndex: slot.zIndex,
    locked: Boolean(slot.locked),
    visible: slot.visible !== false,
    trackId: slot.trackId,
    mediaId: slot.mediaId,
    mediaUrl: slot.mediaUrl,
    mediaName: slot.mediaName,
    cropInsets: slot.cropInsets,
    cornerRadius: slot.cornerRadius,
    colorGradeOverride: slot.colorGradeOverride,
  };
}

/**
 * Shared slot draw rect function used by preview and exporter.
 * CORE CONCEPT: CELL = MASK, VIDEO = MOVABLE CONTENT
 *
 * 1. cell_rect: fixed mask / viewport (from grid layout)
 * 2. draw_rect: actual scaled & positioned video rectangle
 * 3. clip_rect: cell_rect (ALWAYS, for every fit mode)
 */
export function compute_slot_draw_rect(
  src_size: { width: number; height: number },
  cell_rect: SlotRect,
  fit_mode: "cover" | "contain" | "stretch" = "cover",
  content_scale: number = 1.0,
  content_offset: { x: number; y: number } = { x: 0, y: 0 }
): SlotTransformResult {
  const src_w = src_size.width;
  const src_h = src_size.height;
  const cell_w = cell_rect.width;
  const cell_h = cell_rect.height;

  if (src_w <= 0 || src_h <= 0 || cell_w <= 0 || cell_h <= 0) {
    const fallback = { x: cell_rect.x, y: cell_rect.y, width: Math.max(0, cell_w), height: Math.max(0, cell_h) };
    return {
      draw_rect: fallback,
      clip_rect: fallback,
      base_scale_x: 1,
      base_scale_y: 1,
      content_scale: 1,
      content_offset_x: 0,
      content_offset_y: 0,
      user_scale: 1,
      offset_x: 0,
      offset_y: 0,
    };
  }

  // 1. base_scale:
  //    Cover   -> max(cell_w / src_w, cell_h / src_h)
  //    Contain -> min(cell_w / src_w, cell_h / src_h)
  //    Stretch -> separate sx = cell_w / src_w, sy = cell_h / src_h
  let base_scale_x: number;
  let base_scale_y: number;

  const mode = (fit_mode || "cover").toLowerCase();
  if (mode === "contain") {
    const s = Math.min(cell_w / src_w, cell_h / src_h);
    base_scale_x = s;
    base_scale_y = s;
  } else if (mode === "stretch") {
    base_scale_x = cell_w / src_w;
    base_scale_y = cell_h / src_h;
  } else {
    // Cover
    const s = Math.max(cell_w / src_w, cell_h / src_h);
    base_scale_x = s;
    base_scale_y = s;
  }

  const c_scale = typeof content_scale === "number" && !isNaN(content_scale) && content_scale > 0 ? content_scale : 1.0;
  const off_x = typeof content_offset?.x === "number" && !isNaN(content_offset.x) ? content_offset.x : 0.0;
  const off_y = typeof content_offset?.y === "number" && !isNaN(content_offset.y) ? content_offset.y : 0.0;

  // 2. draw_w = src_w * base_scale_x * content_scale
  //    draw_h = src_h * base_scale_y * content_scale
  const draw_w = src_w * base_scale_x * c_scale;
  const draw_h = src_h * base_scale_y * c_scale;

  // 3. centre = cell_center + (content_offset_x * cell_w, content_offset_y * cell_h)
  const cell_center_x = cell_rect.x + cell_w / 2;
  const cell_center_y = cell_rect.y + cell_h / 2;
  const centre_x = cell_center_x + off_x * cell_w;
  const centre_y = cell_center_y + off_y * cell_h;

  // 4. draw_rect = rect centred on `centre` with size (draw_w, draw_h)
  const draw_rect: SlotRect = {
    x: Number((centre_x - draw_w / 2).toFixed(3)),
    y: Number((centre_y - draw_h / 2).toFixed(3)),
    width: Number(draw_w.toFixed(3)),
    height: Number(draw_h.toFixed(3)),
  };

  // 5. clip_rect = cell_rect (ALWAYS, for every fit mode)
  const clip_rect: SlotRect = {
    x: cell_rect.x,
    y: cell_rect.y,
    width: cell_w,
    height: cell_h,
  };

  return {
    draw_rect,
    clip_rect,
    base_scale_x,
    base_scale_y,
    content_scale: c_scale,
    content_offset_x: off_x,
    content_offset_y: off_y,
    user_scale: c_scale,
    offset_x: off_x,
    offset_y: off_y,
  };
}

export const compute_slot_transform = compute_slot_draw_rect;

/**
 * Clamping function:
 * - Cover: clamp offset and min scale so the cell is always fully covered (no black gaps).
 * - Contain / Stretch: allow free movement, keeping at least ~20% of draw_rect overlapping the cell.
 */
export function clamp_slot_transform(
  src_size: { width: number; height: number },
  cell_rect: SlotRect,
  fit_mode: "cover" | "contain" | "stretch" = "cover",
  user_scale: number = 1.0,
  offset: { x: number; y: number } = { x: 0, y: 0 }
): { user_scale: number; offset: { x: number; y: number } } {
  const mode = (fit_mode || "cover").toLowerCase();
  const src_w = src_size.width;
  const src_h = src_size.height;
  const cell_w = cell_rect.width;
  const cell_h = cell_rect.height;

  if (src_w <= 0 || src_h <= 0 || cell_w <= 0 || cell_h <= 0) {
    return { user_scale: 1.0, offset: { x: 0, y: 0 } };
  }

  if (mode === "cover") {
    // Min scale must be at least 1.0 so cell is covered
    const clamped_scale = Math.max(1.0, user_scale || 1.0);
    const base_scale = Math.max(cell_w / src_w, cell_h / src_h);
    const draw_w = src_w * base_scale * clamped_scale;
    const draw_h = src_h * base_scale * clamped_scale;

    // Max allowed offset in fraction of cell size
    const max_off_x = Math.max(0, (draw_w - cell_w) / (2 * cell_w));
    const max_off_y = Math.max(0, (draw_h - cell_h) / (2 * cell_h));

    const clamped_x = Math.max(-max_off_x, Math.min(max_off_x, offset.x || 0));
    const clamped_y = Math.max(-max_off_y, Math.min(max_off_y, offset.y || 0));

    return {
      user_scale: Number(clamped_scale.toFixed(4)),
      offset: {
        x: Number(clamped_x.toFixed(4)),
        y: Number(clamped_y.toFixed(4)),
      },
    };
  }

  // Contain / Stretch:
  const clamped_scale = Math.max(0.1, user_scale || 1.0);
  let base_sx = cell_w / src_w;
  let base_sy = cell_h / src_h;
  if (mode === "contain") {
    const s = Math.min(cell_w / src_w, cell_h / src_h);
    base_sx = s;
    base_sy = s;
  }
  const draw_w = src_w * base_sx * clamped_scale;
  const draw_h = src_h * base_sy * clamped_scale;

  // Allow movement while keeping ~20% overlap
  const max_off_x = (cell_w / 2 + draw_w / 2 - 0.2 * Math.min(cell_w, draw_w)) / cell_w;
  const max_off_y = (cell_h / 2 + draw_h / 2 - 0.2 * Math.min(cell_h, draw_h)) / cell_h;

  const clamped_x = Math.max(-max_off_x, Math.min(max_off_x, offset.x || 0));
  const clamped_y = Math.max(-max_off_y, Math.min(max_off_y, offset.y || 0));

  return {
    user_scale: Number(clamped_scale.toFixed(4)),
    offset: {
      x: Number(clamped_x.toFixed(4)),
      y: Number(clamped_y.toFixed(4)),
    },
  };
}

/**
 * Computes exact placement and clipping for media inside a grid cell.
 * Backwards-compatible wrapper around compute_slot_transform.
 */
export function computeFit(
  srcSize: Size,
  cellRect: Rect,
  fitMode: "cover" | "contain" | "stretch" = "cover",
  focalPoint: FocalPoint = { x: 50, y: 50 }
): FitResult {
  const fx = Math.max(0, Math.min(100, focalPoint.x ?? 50));
  const fy = Math.max(0, Math.min(100, focalPoint.y ?? 50));

  // In Cover, focal point (50, 50) means centered. (0, 50) means left-aligned, (100, 50) right-aligned.
  // Converting focal point fraction to normalized cell offset:
  const base_scale = fitMode === "contain" 
    ? Math.min(cellRect.width / srcSize.width, cellRect.height / srcSize.height)
    : Math.max(cellRect.width / srcSize.width, cellRect.height / srcSize.height);
  const draw_w = srcSize.width * base_scale;
  const draw_h = srcSize.height * base_scale;

  const offX = cellRect.width > 0 && draw_w > cellRect.width
    ? ((cellRect.width - draw_w) * (fx / 100) - (cellRect.width - draw_w) / 2) / cellRect.width
    : 0;
  const offY = cellRect.height > 0 && draw_h > cellRect.height
    ? ((cellRect.height - draw_h) * (fy / 100) - (cellRect.height - draw_h) / 2) / cellRect.height
    : 0;

  const transform = compute_slot_transform(srcSize, cellRect, fitMode, 1.0, { x: offX, y: offY });

  return {
    cellRect,
    drawRect: transform.draw_rect,
    clipRect: transform.clip_rect,
    scaleX: transform.base_scale_x,
    scaleY: transform.base_scale_y,
    offsetX: Number((transform.draw_rect.x - cellRect.x).toFixed(3)),
    offsetY: Number((transform.draw_rect.y - cellRect.y).toFixed(3)),
  };
}

export interface ResolvedCompositionObject {
  slotId: string;
  label: string;
  zIndex: number;
  visible: boolean;
  locked: boolean;
  trackId?: string;
  mediaUrl?: string | null;
  sourceClipId?: string;
  // Unclipped percentage coordinates (relative to output canvas)
  rect: { x: number; y: number; width: number; height: number };
  // Pixel coordinates in output frame
  pixelRect: { x: number; y: number; width: number; height: number };
  // Clipped pixel coordinates intersected with [0..outputWidth, 0..outputHeight]
  clippedPixelRect: { x: number; y: number; width: number; height: number };
  drawRect: { x: number; y: number; width: number; height: number };
  clipRect: { x: number; y: number; width: number; height: number };
  fitResult: FitResult;
  focalPoint: { x: number; y: number };
  isPartiallyOutside: boolean;
  isCompletelyOutside: boolean;
  rotation: number;
  scaleX: number;
  scaleY: number;
  anchorX: number;
  anchorY: number;
  opacity: number;
  cropMode: "cover" | "contain" | "stretch";
  cropInsets: { top: number; right: number; bottom: number; left: number };
  cornerRadius: number;
  colorGrade: any;
}

/**
 * Shared Composition Resolver used by both Preview and Export.
 * Resolves visible objects, layer ordering, source bindings, transforms,
 * and strict output boundary clipping for any aspect ratio and resolution.
 */
export function resolveStageComposition(
  slots: StageSlot[],
  clips: TimelineClip[],
  outputWidth: number,
  outputHeight: number,
  time?: number,
  mediaSizes?: Record<string, { width: number; height: number }>
): ResolvedCompositionObject[] {
  const sorted = slots
    .map((slot, index) => ({ slot, originalIndex: index }))
    .filter(({ slot }) => slot.visible !== false)
    .sort((a, b) => {
      const za = a.slot.zIndex ?? a.originalIndex;
      const zb = b.slot.zIndex ?? b.originalIndex;
      return za - zb;
    });

  return sorted.map(({ slot, originalIndex }) => {
    const zIndex = slot.zIndex ?? originalIndex;
    const trackClip = slot.trackId
      ? clips.find((c) => {
          if (c.trackId !== slot.trackId || c.type === "stage") return false;
          if (typeof time === "number") {
            return time >= c.start - 0.005 && time < c.start + c.duration;
          }
          return true;
        })
      : undefined;

    const px = (slot.rect.x / 100) * outputWidth;
    const py = (slot.rect.y / 100) * outputHeight;
    const pw = (slot.rect.width / 100) * outputWidth;
    const ph = (slot.rect.height / 100) * outputHeight;

    const clipLeft = Math.max(0, px);
    const clipTop = Math.max(0, py);
    const clipRight = Math.min(outputWidth, px + pw);
    const clipBottom = Math.min(outputHeight, py + ph);
    const clipW = Math.max(0, clipRight - clipLeft);
    const clipH = Math.max(0, clipBottom - clipTop);

    const isPartiallyOutside =
      px < 0 || py < 0 || px + pw > outputWidth || py + ph > outputHeight;
    const isCompletelyOutside = clipW <= 0 || clipH <= 0;

    const content = readSlotContent(slot);
    const content_scale = content.scale;
    const content_offset_x = content.offsetX;
    const content_offset_y = content.offsetY;
    const fit_mode = content.fit;
    const srcSize =
      (trackClip?.id && mediaSizes?.[trackClip.id]) ||
      (slot.mediaId && mediaSizes?.[slot.mediaId]) ||
      { width: 1920, height: 1080 };

    const slotTransform = compute_slot_draw_rect(
      srcSize,
      { x: px, y: py, width: pw, height: ph },
      fit_mode,
      content_scale,
      { x: content_offset_x, y: content_offset_y }
    );

    const focalX = slot.focalPoint?.x ?? (50 + content_offset_x * 100);
    const focalY = slot.focalPoint?.y ?? (50 + content_offset_y * 100);
    const fit = computeFit(srcSize, { x: px, y: py, width: pw, height: ph }, fit_mode, { x: focalX, y: focalY });

    return {
      slotId: slot.slotId,
      label: slot.label,
      zIndex,
      visible: slot.visible !== false,
      locked: Boolean(slot.locked),
      trackId: slot.trackId,
      mediaUrl: slot.trackId ? (trackClip?.url ?? null) : (slot.mediaUrl ?? null),
      sourceClipId: trackClip?.id,
      rect: { ...slot.rect },
      pixelRect: { x: px, y: py, width: pw, height: ph },
      clippedPixelRect: { x: clipLeft, y: clipTop, width: clipW, height: clipH },
      drawRect: slotTransform.draw_rect,
      clipRect: slotTransform.clip_rect,
      draw_rect: slotTransform.draw_rect,
      clip_rect: slotTransform.clip_rect,
      slotTransform,
      fitResult: fit,
      user_scale: content_scale,
      offset_x: content_offset_x,
      offset_y: content_offset_y,
      content_scale,
      content_offset_x,
      content_offset_y,
      fit_mode,
      focalPoint: { x: focalX, y: focalY },
      isPartiallyOutside,
      isCompletelyOutside,
      rotation: slot.rotation ?? 0,
      scaleX: slot.scaleX ?? 1,
      scaleY: slot.scaleY ?? 1,
      anchorX: slot.anchorX ?? 50,
      anchorY: slot.anchorY ?? 50,
      opacity: slot.opacity ?? 1,
      cropMode: slot.cropMode || "contain",
      cropInsets: slot.cropInsets || { top: 0, right: 0, bottom: 0, left: 0 },
      cornerRadius: slot.cornerRadius ?? 0,
      colorGrade: slot.colorGradeOverride || trackClip?.colorGrade || null,
    };
  });
}

export type StageAlignmentType =
  | "left"
  | "center-h"
  | "right"
  | "top"
  | "center-v"
  | "bottom"
  | "distribute-h"
  | "distribute-v";

/**
 * Align or distribute selected objects (to canvas when 1 is selected, or to selection bounds when 2+ are selected).
 */
export function alignStageSlots(
  slots: StageSlot[],
  selectedSlotIds: string[],
  alignment: StageAlignmentType
): StageSlot[] {
  const targets = slots.filter((s) => selectedSlotIds.includes(s.slotId) && !s.locked);
  if (targets.length === 0) return slots;

  // If distributing 3+ items
  if ((alignment === "distribute-h" || alignment === "distribute-v") && targets.length >= 3) {
    const sorted = [...targets].sort((a, b) =>
      alignment === "distribute-h" ? a.rect.x - b.rect.x : a.rect.y - b.rect.y
    );
    const first = sorted[0];
    const last = sorted[sorted.length - 1];

    if (alignment === "distribute-h") {
      const totalSpan = last.rect.x + last.rect.width - first.rect.x;
      const sumWidths = sorted.reduce((acc, s) => acc + s.rect.width, 0);
      const gap = (totalSpan - sumWidths) / (sorted.length - 1);
      let cursor = first.rect.x;
      const nextPositions = new Map<string, number>();
      for (const s of sorted) {
        nextPositions.set(s.slotId, Number(cursor.toFixed(2)));
        cursor += s.rect.width + gap;
      }
      return slots.map((s) =>
        nextPositions.has(s.slotId)
          ? { ...s, rect: { ...s.rect, x: nextPositions.get(s.slotId)! } }
          : s
      );
    } else {
      const totalSpan = last.rect.y + last.rect.height - first.rect.y;
      const sumHeights = sorted.reduce((acc, s) => acc + s.rect.height, 0);
      const gap = (totalSpan - sumHeights) / (sorted.length - 1);
      let cursor = first.rect.y;
      const nextPositions = new Map<string, number>();
      for (const s of sorted) {
        nextPositions.set(s.slotId, Number(cursor.toFixed(2)));
        cursor += s.rect.height + gap;
      }
      return slots.map((s) =>
        nextPositions.has(s.slotId)
          ? { ...s, rect: { ...s.rect, y: nextPositions.get(s.slotId)! } }
          : s
      );
    }
  }

  // Reference bounding box: canvas [0..100] when 1 selected, or selection bounding box when 2+ selected
  const refMinX = targets.length === 1 ? 0 : Math.min(...targets.map((t) => t.rect.x));
  const refMaxX = targets.length === 1 ? 100 : Math.max(...targets.map((t) => t.rect.x + t.rect.width));
  const refMinY = targets.length === 1 ? 0 : Math.min(...targets.map((t) => t.rect.y));
  const refMaxY = targets.length === 1 ? 100 : Math.max(...targets.map((t) => t.rect.y + t.rect.height));
  const refCenterX = (refMinX + refMaxX) / 2;
  const refCenterY = (refMinY + refMaxY) / 2;

  return slots.map((s) => {
    if (!selectedSlotIds.includes(s.slotId) || s.locked) return s;
    const r = { ...s.rect };
    switch (alignment) {
      case "left":
        r.x = Number(refMinX.toFixed(2));
        break;
      case "center-h":
        r.x = Number((refCenterX - r.width / 2).toFixed(2));
        break;
      case "right":
        r.x = Number((refMaxX - r.width).toFixed(2));
        break;
      case "top":
        r.y = Number(refMinY.toFixed(2));
        break;
      case "center-v":
        r.y = Number((refCenterY - r.height / 2).toFixed(2));
        break;
      case "bottom":
        r.y = Number((refMaxY - r.height).toFixed(2));
        break;
    }
    return { ...s, rect: r };
  });
}

/**
 * Reorder object z-index layer order cleanly.
 */
export function reorderStageSlot(
  slots: StageSlot[],
  slotId: string,
  action: "forward" | "backward" | "front" | "back"
): StageSlot[] {
  const ordered = [...slots]
    .map((s, idx) => ({ ...s, zIndex: s.zIndex ?? idx }))
    .sort((a, b) => a.zIndex - b.zIndex);

  const idx = ordered.findIndex((s) => s.slotId === slotId);
  if (idx === -1) return slots;

  const [item] = ordered.splice(idx, 1);
  if (action === "forward") {
    ordered.splice(Math.min(ordered.length, idx + 1), 0, item);
  } else if (action === "backward") {
    ordered.splice(Math.max(0, idx - 1), 0, item);
  } else if (action === "front") {
    ordered.push(item);
  } else if (action === "back") {
    ordered.unshift(item);
  }

  return ordered.map((s, i) => ({ ...s, zIndex: i }));
}

export function duplicateStageSlot(slots: StageSlot[], slotId: string): { slots: StageSlot[]; newSlotId: string } {
  const source = slots.find((s) => s.slotId === slotId);
  if (!source) return { slots, newSlotId: "" };
  const newId = `slot_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const maxZ = slots.reduce((max, s, i) => Math.max(max, s.zIndex ?? i), 0);
  const copy: StageSlot = {
    ...JSON.parse(JSON.stringify(source)),
    slotId: newId,
    label: `${source.label} Copy`,
    rect: {
      ...source.rect,
      x: Number((source.rect.x + 4).toFixed(2)),
      y: Number((source.rect.y + 4).toFixed(2)),
    },
    zIndex: maxZ + 1,
    locked: false,
  };
  return { slots: [...slots, copy], newSlotId: newId };
}

export function createNewStageSlot(
  slots: StageSlot[],
  trackIdOrOptions?: string | {
    rect?: StageSlotRect;
    trackId?: string;
    media?: { id?: string; name?: string; url?: string; type?: "video" | "image" };
    label?: string;
  }
): { slots: StageSlot[]; newSlotId: string } {
  const options = typeof trackIdOrOptions === "object" ? trackIdOrOptions : { trackId: trackIdOrOptions };
  const newId = `slot_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const maxZ = slots.reduce((max, s, i) => Math.max(max, s.zIndex ?? i), 0);
  const index = slots.length + 1;

  const defaultRect: StageSlotRect = options.rect || {
    x: Number((15 + ((index * 5) % 30)).toFixed(2)),
    y: Number((15 + ((index * 5) % 30)).toFixed(2)),
    width: 40,
    height: 40,
  };

  const newSlot: StageSlot = {
    slotId: newId,
    label: options.label || (options.media?.name ? options.media.name : `Video Layer ${index}`),
    shortLabel: `L${index}`,
    rect: defaultRect,
    trackId: options.trackId || `v${index}`,
    mediaId: options.media?.id,
    mediaUrl: options.media?.url,
    mediaName: options.media?.name,
    cropMode: "contain",
    zIndex: maxZ + 1,
    opacity: 1,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    anchorX: 50,
    anchorY: 50,
    visible: true,
    locked: false,
  };
  return { slots: [...slots, newSlot], newSlotId: newId };
}

export function parseMediaDimensions(dimensions?: string): { width: number; height: number } | null {
  if (!dimensions) return null;
  const match = dimensions.match(/(\d+)\s*[×xX]\s*(\d+)/);
  if (!match) return null;
  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

/**
 * Fits a normalized slot rectangle (0..100%) to the natural aspect ratio of its media
 * inside the slot's existing bounds, so the full image/video stays intact with zero cropping.
 */
export function fitSlotRectToMediaAspect(
  rect: StageSlot["rect"],
  mediaWidth: number,
  mediaHeight: number,
  canvasAspectRatio: number = 16 / 9
): StageSlot["rect"] {
  if (mediaWidth <= 0 || mediaHeight <= 0 || rect.width <= 0 || rect.height <= 0) {
    return rect;
  }
  const mediaAspect = mediaWidth / mediaHeight;
  const slotVisualAspect = (rect.width / rect.height) * canvasAspectRatio;

  if (Math.abs(slotVisualAspect - mediaAspect) < 0.01) {
    return rect;
  }

  if (slotVisualAspect > mediaAspect) {
    const nextWidth = Number((rect.height * (mediaAspect / canvasAspectRatio)).toFixed(2));
    const nextX = Number((rect.x + (rect.width - nextWidth) / 2).toFixed(2));
    return {
      x: Math.max(0, nextX),
      y: rect.y,
      width: Math.min(rect.width, Math.max(4, nextWidth)),
      height: rect.height,
    };
  }

  const nextHeight = Number((rect.width * (canvasAspectRatio / mediaAspect)).toFixed(2));
  const nextY = Number((rect.y + (rect.height - nextHeight) / 2).toFixed(2));
  return {
    x: rect.x,
    y: Math.max(0, nextY),
    width: rect.width,
    height: Math.min(rect.height, Math.max(4, nextHeight)),
  };
}

export function fitStageSlotsToMedia(
  slots: StageSlot[],
  clips: TimelineClip[],
  mediaList: UploadedMedia[],
  canvasAspectRatio: number = 16 / 9,
  referenceWindow?: { start: number; duration: number }
): StageSlot[] {
  return slots.map((slot) => {
    const trackClips = slot.trackId
      ? clips.filter((c) => c.trackId === slot.trackId && c.type !== "audio")
      : [];
    const trackClip =
      (referenceWindow
        ? trackClips.find(
            (c) =>
              c.start < referenceWindow.start + referenceWindow.duration &&
              c.start + c.duration > referenceWindow.start
          )
        : undefined) || trackClips[0];
    const media =
      (slot.mediaId ? mediaList.find((m) => m.id === slot.mediaId) : undefined) ||
      (slot.mediaUrl ? mediaList.find((m) => m.url === slot.mediaUrl) : undefined) ||
      (trackClip
        ? mediaList.find(
            (m) =>
              (trackClip.url && m.url === trackClip.url) ||
              (trackClip.filePath && m.filePath === trackClip.filePath) ||
              m.name === trackClip.name
          )
        : undefined);
    const dims = parseMediaDimensions(media?.dimensions);
    const nextRect = dims
      ? fitSlotRectToMediaAspect(slot.rect, dims.width, dims.height, canvasAspectRatio)
      : slot.rect;

    return {
      ...slot,
      cropMode: "contain",
      rect: nextRect,
    };
  });
}
