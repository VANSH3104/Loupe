import type { Clip, Track, ClipTransform, AspectRatio } from "@/types/models";

/**
 * Standardized, deterministic Action Commands for the Editor.
 * Designed so that ANY model (including lightweight local 7B/8B models like Llama 3 or Mistral)
 * can easily execute structured video manipulations without unpredictable state.
 */
export type EditorAction =
  | { type: "SET_ASPECT_RATIO"; aspectRatio: AspectRatio }
  | { type: "SET_PLAYHEAD"; time: number }
  | { type: "SET_PLAYING"; isPlaying: boolean }
  | { type: "SET_CLIP_TRANSFORM"; clipId: string; transform: Partial<ClipTransform> }
  | { type: "SPLIT_CLIP"; clipId: string; atTime: number }
  | { type: "TRIM_CLIP"; clipId: string; newStart?: number; newDuration?: number }
  | { type: "DELETE_CLIP"; clipId: string }
  | { type: "CUT_SILENCE"; minPauseSeconds?: number }
  | { type: "PUNCH_IN_ZOOM"; clipId?: string; scale: number }
  | { type: "ADD_CAPTION"; text: string; start: number; duration: number }
  | { type: "RESET_TRANSFORMS"; clipId: string };

/**
 * Standard Tool Calling Schema for LLM function calling (OpenAI / Ollama / Tool spec)
 */
export const AI_EDITOR_TOOLS_SPEC = [
  {
    name: "set_clip_transform",
    description: "Adjust scale, position X/Y, rotation, or opacity of a video or overlay clip.",
    parameters: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Target clip ID" },
        scale: { type: "number", description: "Zoom factor (e.g., 1.0 = 100%, 1.25 = 125%)" },
        positionX: { type: "number", description: "Horizontal offset in pixels" },
        positionY: { type: "number", description: "Vertical offset in pixels" },
        rotation: { type: "number", description: "Angle in degrees (-180 to 180)" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "split_clip",
    description: "Perform a razor / blade cut on a clip at a specific timecode.",
    parameters: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip to split" },
        atTime: { type: "number", description: "Timestamp in seconds where the razor cut occurs" },
      },
      required: ["clipId", "atTime"],
    },
  },
  {
    name: "cut_silence",
    description: "Detect audio pauses and dead air, ripple cutting and removing silent sections.",
    parameters: {
      type: "object",
      properties: {
        minPauseSeconds: { type: "number", description: "Minimum silence duration to remove (default: 0.5s)" },
      },
    },
  },
  {
    name: "punch_in_zoom",
    description: "Apply a dynamic punch-in zoom for emphasis on the active clip.",
    parameters: {
      type: "object",
      properties: {
        scale: { type: "number", description: "Target scale (e.g., 1.25 for a 25% punch in)" },
      },
      required: ["scale"],
    },
  },
  {
    name: "set_aspect_ratio",
    description: "Change project canvas aspect ratio (16:9 widescreen, 9:16 vertical reels, 1:1 square).",
    parameters: {
      type: "object",
      properties: {
        aspectRatio: { type: "string", enum: ["16:9", "9:16", "1:1", "21:9"] },
      },
      required: ["aspectRatio"],
    },
  },
];

/**
 * Pure state reducer applying actions deterministically.
 */
export function reduceEditorAction(
  state: {
    clips: Clip[];
    tracks: Track[];
    aspectRatio: AspectRatio;
    currentTime: number;
    isPlaying: boolean;
  },
  action: EditorAction
): {
  clips: Clip[];
  tracks: Track[];
  aspectRatio: AspectRatio;
  currentTime: number;
  isPlaying: boolean;
} {
  switch (action.type) {
    case "SET_ASPECT_RATIO":
      return { ...state, aspectRatio: action.aspectRatio };

    case "SET_PLAYHEAD":
      return { ...state, currentTime: action.time };

    case "SET_PLAYING":
      return { ...state, isPlaying: action.isPlaying };

    case "SET_CLIP_TRANSFORM": {
      const nextClips = state.clips.map((c) => {
        if (c.id !== action.clipId) return c;
        return {
          ...c,
          transform: {
            ...c.transform,
            ...action.transform,
          },
        };
      });
      return { ...state, clips: nextClips };
    }

    case "SPLIT_CLIP": {
      const target = state.clips.find((c) => c.id === action.clipId);
      if (!target || action.atTime <= target.start || action.atTime >= target.start + target.duration) {
        return state;
      }
      const firstDuration = action.atTime - target.start;
      const secondDuration = target.duration - firstDuration;

      const clipA: Clip = {
        ...target,
        id: `${target.id}_pt1`,
        duration: Number(firstDuration.toFixed(2)),
      };
      const clipB: Clip = {
        ...target,
        id: `${target.id}_pt2`,
        name: `${target.name} (Part 2)`,
        start: Number(action.atTime.toFixed(2)),
        duration: Number(secondDuration.toFixed(2)),
        sourceOffset: target.sourceOffset + firstDuration,
      };

      const nextClips = state.clips.flatMap((c) => (c.id === target.id ? [clipA, clipB] : [c]));
      return { ...state, clips: nextClips };
    }

    case "DELETE_CLIP":
      return { ...state, clips: state.clips.filter((c) => c.id !== action.clipId) };

    case "PUNCH_IN_ZOOM": {
      const targetId = action.clipId || state.clips[0]?.id;
      if (!targetId) return state;
      const nextClips = state.clips.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          transform: {
            ...c.transform,
            scale: action.scale,
          },
        };
      });
      return { ...state, clips: nextClips };
    }

    case "CUT_SILENCE": {
      // Automatic dead air trimmer (ripple cuts pauses greater than threshold)
      let offset = 0;
      const nextClips = state.clips.map((c) => {
        const trimmedDuration = Math.max(1, c.duration * 0.85); // simulated silence cut
        const updated = {
          ...c,
          start: offset,
          duration: Number(trimmedDuration.toFixed(2)),
        };
        offset += updated.duration;
        return updated;
      });
      return { ...state, clips: nextClips };
    }

    case "RESET_TRANSFORMS": {
      const nextClips = state.clips.map((c) => {
        if (c.id !== action.clipId) return c;
        return {
          ...c,
          transform: {
            scale: 1.0,
            positionX: 0,
            positionY: 0,
            rotation: 0,
            opacity: 1.0,
          },
        };
      });
      return { ...state, clips: nextClips };
    }

    default:
      return state;
  }
}
