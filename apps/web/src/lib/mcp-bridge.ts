import type { TranscriptWord } from "@/lib/captions-engine";
/**
 * Loupe Web Client MCP Bridge
 * Connects the live browser editor to the local MCP Server WebSocket on port 9876.
 * Allows external AI agents (Claude Code, Cursor, Antigravity) to inspect and edit the timeline in real time.
 */

import { requestChoice, type ChoiceOption } from "@/lib/ai/agent-choice";
import {
  canCreateInCurrentMode,
  getAgentMode,
  handlePlaygroundBridgeDisconnect,
  handlePlaygroundBridgeReconnect,
  openPlayground,
  PLAYGROUND_ASSET_TYPES,
  PlaygroundParamFieldSchema,
  updatePlaygroundDraft,
  type PlaygroundAssetType,
  type PlaygroundParamField,
} from "@/lib/ai/playground-store";
import { LIBRARY_KINDS, searchLibrary } from "@/lib/library/library-registry";
import type { LibraryEntry, LibraryKind } from "@/lib/library/library-types";

import type { TimelineClip, ClipColorGrade, AspectRatio, EngineCommand } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import type { CaptionCue } from "@/lib/captions-engine";
import { defaultResourceRegistry, type ResourceRegistry } from "./intelligence/resource-registry";
import { validateCommands } from "./intelligence/command-validator";
import { verifyTimeline } from "./intelligence/quality-verifier";
import { parseTimelineTsx, serializeTimelineToTsx } from "./timeline-jsx";
import { generateAgentsMd, generateTimelineDts, getBundleDirectories } from "./loupe-bundle";
import { defaultSkillRegistry } from "./intelligence/skills/skill-registry";
import { computeTimelineDiff, createInitialAgentState } from "./intelligence/agent/context-manager";
import { withPostEditDiff } from "./ai/api-turn";
import { AGENT_CORE_SYSTEM_PROMPT } from "./intelligence/agent/prompts";
import { defaultEditSessionStore } from "./ai/edit-session";
import { createAgentToolCatalog, searchToolsByQuery } from "./ai/tool-activation";

export interface McpBridgeState {
  currentTime: number;
  totalDuration: number;
  aspectRatio: AspectRatio;
  isPlaying: boolean;
  selectedClipId: string | null;
  clips: TimelineClip[];
  timelineVersion?: number;
  activeColorGrade?: ClipColorGrade | null;
  activeTransform?: ClipTransform | null;
  /** Absolute path of the open .loupe bundle; MCP tools write media and cache there. */
  bundleDir?: string | null;
}

/**
 * Edits an agent tool made, for the editor to apply as one undo step through the
 * same path as an approved Copilot plan. timelineVersion is the version the tool
 * ran against, so the editor rejects the commands if the timeline moved on.
 */
export interface McpAgentEdits {
  commands: EngineCommand[];
  aspectRatio?: AspectRatio;
  captionCues?: CaptionCue[];
  captionStyleId?: string;
  timelineVersion: number;
  summary: string;
}

export interface McpBridgeHandlers {
  getState: () => McpBridgeState;
  /** Current caption track; kept out of getState so STATE_UPDATE stays small. */
  getCaptions?: () => { captionCues?: CaptionCue[]; captionStyleId?: string };
  /** Applies agent tool edits as one undo step; returns an error message or null. */
  onApplyAgentEdits?: (edits: McpAgentEdits) => string | null;
  onApplyColorGrade: (grade: any) => void;
  onUpdateTransform: (transform: Partial<ClipTransform>) => void;
  onSplitClip: (time?: number) => void;
  onRippleDelete: (start: number, end: number) => void;
  onSetAspectRatio: (ratio: AspectRatio) => void;
  onPlaybackControl: (action: "play" | "pause" | "toggle" | "seek", seekTime?: number) => void;
  onCaptureFrame: (time?: number) => Promise<{ dataUrl?: string; currentTime: number; aspectRatio: string; activeClipName?: string }>;
  onAddText?: (params: { text: string; startTime?: number; duration?: number; fontSize?: number; color?: string; behindSubject?: boolean }) => void;
  onCreateTrack?: (type: "video" | "audio") => string;
  onDeleteTrack?: (trackId: string) => boolean | void;
  onAddClip?: (clip: Partial<TimelineClip>) => void;
  onImportMediaFile?: (params: {
    filePath: string;
    name?: string;
    type?: "video" | "audio" | "image";
  }) => Promise<{ id: string; url: string; filePath: string; name: string } | null>;
  onTranscriptReady?: (words: TranscriptWord[], clipId: string) => void;
  onApplyVideoEffect?: (params: {
    name: string;
    effectId?: string;
    start?: number;
    duration?: number;
    amount?: number;
    applyTo?: "all" | "subject" | "background";
    code?: string;
    filterCss?: string;
    animateInOut?: boolean;
    entryDuration?: number;
    exitDuration?: number;
    parameters?: Record<string, number | boolean>;
    paramsSchema?: Array<{
      key: string;
      label: string;
      min: number;
      max: number;
      step?: number;
      unit?: string;
      defaultValue: number;
    }>;
  }) => string | void;
}

const CHOICE_KIND_BY_LIBRARY_KIND: Record<LibraryKind, ChoiceOption["kind"]> = {
  "video-effect": "effect",
  "text-effect": "effect",
  "text-motion": "motion",
  "camera-motion": "motion",
  "scene-template": "template",
};

export const MCP_ASPECT_RATIOS: readonly AspectRatio[] = ["16:9", "9:16", "1:1", "21:9"];

function isMcpAspectRatio(value: unknown): value is AspectRatio {
  return typeof value === "string" && (MCP_ASPECT_RATIOS as readonly string[]).includes(value);
}

const CAMERA_MOTION_EASINGS = new Set(["linear", "ease-in", "ease-out", "ease-in-out", "cubic-bezier"]);

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Builds the APPLY_CAMERA_MOTION engine command from an MCP payload, rejecting
 * values the editor would otherwise silently drop or replace with a default.
 */
export function buildCameraMotionCommand(
  payload: unknown,
  state: McpBridgeState
): { ok: true; command: EngineCommand } | { ok: false; error: string } {
  const p = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const presetId = typeof p.presetId === "string" ? p.presetId.trim() : "";
  if (!presetId) return { ok: false, error: "APPLY_CAMERA_MOTION requires a non-empty presetId" };
  if (p.clipId !== undefined && !state.clips.some((c) => c.id === p.clipId)) {
    return { ok: false, error: `APPLY_CAMERA_MOTION clip "${String(p.clipId)}" does not exist on timeline` };
  }
  if (p.startTime !== undefined && !(isFiniteNumber(p.startTime) && p.startTime >= 0)) {
    return { ok: false, error: `startTime must be a finite number >= 0 (got ${String(p.startTime)})` };
  }
  if (p.duration !== undefined && !(isFiniteNumber(p.duration) && p.duration > 0)) {
    return { ok: false, error: `duration must be a finite number > 0 (got ${String(p.duration)})` };
  }
  if (p.intensity !== undefined && !(isFiniteNumber(p.intensity) && p.intensity >= 0 && p.intensity <= 100)) {
    return { ok: false, error: `intensity must be between 0 and 100 (got ${String(p.intensity)})` };
  }
  if (p.easing !== undefined && !(typeof p.easing === "string" && CAMERA_MOTION_EASINGS.has(p.easing))) {
    return { ok: false, error: `Invalid easing: ${String(p.easing)}` };
  }
  if (p.trackId !== undefined && !(typeof p.trackId === "string" && p.trackId.trim())) {
    return { ok: false, error: "trackId must be a non-empty string" };
  }
  const command: EngineCommand = { type: "APPLY_CAMERA_MOTION", presetId };
  for (const key of ["clipId", "startTime", "duration", "intensity", "easing", "trackId"] as const) {
    if (p[key] !== undefined) command[key] = p[key];
  }
  return { ok: true, command };
}

export function validateMcpAction(
  action: string,
  payload: any,
  state: McpBridgeState,
  registry: ResourceRegistry = defaultResourceRegistry
): { valid: boolean; error?: string } {
  if (
    payload &&
    typeof payload === "object" &&
    typeof payload.timelineVersion === "number" &&
    typeof state.timelineVersion === "number" &&
    payload.timelineVersion !== state.timelineVersion
  ) {
    return {
      valid: false,
      error: `Stale MCP operation: plan version ${payload.timelineVersion} does not match current timeline version ${state.timelineVersion}`,
    };
  }

  let cmd: EngineCommand | null = null;

  switch (action) {
    case "APPLY_COLOR_GRADE":
      cmd = { type: "APPLY_COLOR_GRADE", clipId: payload?.clipId, colorGrade: payload || {} };
      break;
    case "APPLY_LUT":
      cmd = {
        type: "APPLY_LUT",
        clipId: payload?.clipId,
        lutName: payload?.lutName,
        intensity: payload?.intensity ?? payload?.lutIntensity,
      };
      break;
    case "SET_LUT_INTENSITY":
      cmd = {
        type: "SET_LUT_INTENSITY",
        clipId: payload?.clipId,
        intensity: payload?.intensity ?? payload?.lutIntensity,
      };
      break;
    case "RESET_COLOR_GRADE":
      cmd = { type: "RESET_COLOR_GRADE", clipId: payload?.clipId };
      break;
    case "SET_COLOR_WHEELS":
      cmd = { type: "SET_COLOR_WHEELS", clipId: payload?.clipId, payload: payload || {} };
      break;
    case "SET_COLOR_CURVES":
      cmd = { type: "SET_COLOR_CURVES", clipId: payload?.clipId, payload: payload || {} };
      break;
    case "SET_TRANSFORM":
      cmd = { type: "CLIP_TRANSFORM", clipId: payload?.clipId, transform: payload || {} };
      break;
    case "SPLIT_CLIP":
      cmd = { type: "CLIP_SPLIT", clipId: payload?.clipId, splitTime: payload?.splitTime };
      break;
    case "RIPPLE_DELETE":
      cmd = {
        type: "RIPPLE_DELETE",
        ranges: [{ start: payload?.startTime, end: payload?.endTime }],
      };
      break;
    case "SET_ASPECT_RATIO":
      if (!isMcpAspectRatio(payload?.aspectRatio)) {
        return {
          valid: false,
          error: `Invalid aspectRatio: ${String(payload?.aspectRatio)} (expected one of ${MCP_ASPECT_RATIOS.join(", ")})`,
        };
      }
      return { valid: true };
    case "APPLY_CAMERA_MOTION": {
      const built = buildCameraMotionCommand(payload, state);
      if (!built.ok) return { valid: false, error: built.error };
      cmd = built.command;
      break;
    }
    case "REORDER_CLIPS":
      cmd = {
        type: "REORDER_CLIPS",
        order: payload?.order,
        ...(payload?.startOffset !== undefined ? { startOffset: payload.startOffset } : {}),
      };
      break;
    case "DELETE_TRACK":
      if (typeof payload?.trackId !== "string" || payload.trackId.trim().length === 0) {
        return { valid: false, error: "DELETE_TRACK requires a non-empty trackId" };
      }
      return { valid: true };
    default:
      return { valid: true };
  }

  const res = validateCommands(
    [cmd],
    state.clips,
    state.currentTime,
    state.selectedClipId,
    registry
  );

  if (!res.valid) {
    return {
      valid: false,
      error: res.issues.map((i) => i.message).join("; "),
    };
  }
  return { valid: true };
}

export interface McpActivityEvent {
  id: string;
  action: string;
  path: string;
  status: "running" | "done" | "error";
  detail?: string;
  timestamp: number;
}

class McpBridgeClient {
  private ws: WebSocket | null = null;
  private handlers: McpBridgeHandlers | null = null;
  private reconnectTimer: any = null;
  private isConnected = false;
  private authToken: string | null = null;
  private listeners: Set<(connected: boolean) => void> = new Set();
  private activityListeners: Set<(events: McpActivityEvent[]) => void> = new Set();
  private recentActivity: McpActivityEvent[] = [];

  public setAuthToken(token: string | null) {
    this.authToken = token;
  }

  public init(handlers: McpBridgeHandlers) {
    this.handlers = handlers;
    this.connect();
  }

  public subscribe(cb: (connected: boolean) => void): () => void {
    this.listeners.add(cb);
    cb(this.isConnected);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public subscribeActivity(cb: (events: McpActivityEvent[]) => void): () => void {
    this.activityListeners.add(cb);
    cb(this.recentActivity);
    return () => {
      this.activityListeners.delete(cb);
    };
  }

  public getRecentActivity(): McpActivityEvent[] {
    return this.recentActivity;
  }

  private recordActivity(event: McpActivityEvent) {
    const idx = this.recentActivity.findIndex((e) => e.id === event.id);
    if (idx >= 0) {
      this.recentActivity = [
        ...this.recentActivity.slice(0, idx),
        event,
        ...this.recentActivity.slice(idx + 1),
      ];
    } else {
      this.recentActivity = [...this.recentActivity.slice(-11), event];
    }
    this.activityListeners.forEach((cb) => cb(this.recentActivity));
  }

  public getStatus() {
    return this.isConnected;
  }

  public getCurrentTargetClipId(): string | null {
    return this.handlers?.getState().selectedClipId ?? null;
  }

  public async captureCurrentFrame(): Promise<string | undefined> {
    if (!this.handlers?.onCaptureFrame) return undefined;
    try {
      const state = this.handlers.getState();
      const cap = await this.handlers.onCaptureFrame(state.currentTime);
      return cap?.dataUrl;
    } catch {
      return undefined;
    }
  }

  public notifyStateChange() {
    if (!this.isConnected || !this.ws || !this.handlers) return;
    try {
      const state = this.handlers.getState();
      this.ws.send(
        JSON.stringify({
          type: "STATE_UPDATE",
          payload: state,
        })
      );
    } catch {
      // Ignore broadcast errors
    }
  }

  private async refreshTauriAuthToken(): Promise<void> {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const token = await invoke<string | null>("get_mcp_bridge_token");
      if (typeof token === "string" && token.trim().length > 0) {
        this.authToken = token.trim();
      }
    } catch {
      // Ignore outside Tauri or if token file is not yet written
    }
  }

  private hasLiveSocket(): boolean {
    return !!this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN);
  }

  private async connect() {
    if (this.hasLiveSocket()) return;

    await this.refreshTauriAuthToken();
    // A concurrent connect() may have opened a socket while this one awaited the token.
    if (this.hasLiveSocket()) return;

    try {
      this.ws = new WebSocket("ws://127.0.0.1:9876");

      this.ws.onopen = () => {
        if (this.authToken && this.ws) {
          this.ws.send(JSON.stringify({ type: "AUTH", token: this.authToken }));
          return;
        }
        this.isConnected = true;
        handlePlaygroundBridgeReconnect();
        this.listeners.forEach((cb) => cb(true));
        this.notifyStateChange();
        console.log("[MCP Bridge] Connected to Loupe MCP Server on port 9876");
      };

      this.ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "AUTH_OK") {
            this.isConnected = true;
            handlePlaygroundBridgeReconnect();
            this.listeners.forEach((cb) => cb(true));
            this.notifyStateChange();
            console.log("[MCP Bridge] Authenticated with Loupe MCP Server on port 9876");
            return;
          }
          if (msg.type === "AUTH_ERROR") {
            this.authToken = null;
            this.isConnected = false;
            this.listeners.forEach((cb) => cb(false));
            return;
          }
          if (msg.type === "ACTION") {
            await this.handleAction(msg.action, msg.requestId, msg.payload);
          }
        } catch (e) {
          console.warn("[MCP Bridge] Error handling message:", e);
        }
      };

      this.ws.onclose = () => {
        this.isConnected = false;
        handlePlaygroundBridgeDisconnect();
        this.listeners.forEach((cb) => cb(false));
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
        // Silent failover; will auto-reconnect when MCP server is launched
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, 3000);
  }

  private async handleAction(action: string, requestId: string, payload: any) {
    if (!this.handlers || !this.ws) return;

    const activityId = `mcp_${requestId || Date.now()}`;
    this.recordActivity({
      id: activityId,
      action,
      path: `mcp://127.0.0.1:9876/${action}`,
      status: "running",
      timestamp: Date.now(),
    });

    let response: any = { success: true };

    try {
      const currentState = this.handlers.getState();
      const validation = validateMcpAction(action, payload, currentState);
      if (!validation.valid) {
        response = {
          success: false,
          error: validation.error || "MCP action validation failed",
        };
      } else {
        switch (action) {
        case "GET_STATE": {
          response.data = this.handlers.getState();
          break;
        }

        case "APPLY_COLOR_GRADE": {
          this.handlers.onApplyColorGrade(payload);
          response.message = `Applied color grade: ${payload.presetName || payload.lutName || "Custom adjustments"}`;
          break;
        }

        case "APPLY_LUT": {
          if (typeof window !== "undefined" && typeof (window as any).__AI_APPLY_LUT__ === "function") {
            (window as any).__AI_APPLY_LUT__(payload.lutName, payload.intensity, payload.cubeData, payload.clipId);
          } else {
            this.handlers.onApplyColorGrade({
              lutName: payload.lutName,
              lutIntensity: payload.intensity ?? payload.lutIntensity ?? 100,
              lutCubeData: payload.cubeData,
              enabled: true,
            });
          }
          response.message = `Applied LUT ${payload.lutName}`;
          break;
        }

        case "SET_LUT_INTENSITY": {
          const val = payload.intensity ?? payload.lutIntensity ?? 100;
          if (typeof window !== "undefined" && typeof (window as any).__AI_SET_LUT_INTENSITY__ === "function") {
            (window as any).__AI_SET_LUT_INTENSITY__(val, payload.clipId);
          } else {
            this.handlers.onApplyColorGrade({ lutIntensity: val, enabled: true });
          }
          response.message = `Set LUT blend intensity to ${val}%`;
          break;
        }

        case "RESET_COLOR_GRADE": {
          if (typeof window !== "undefined" && typeof (window as any).__AI_RESET_COLOR_GRADE__ === "function") {
            (window as any).__AI_RESET_COLOR_GRADE__(payload.clipId);
          } else {
            this.handlers.onApplyColorGrade({
              presetName: "Natural Rec.709",
              exposure: 0,
              brightness: 0,
              contrast: 0,
              highlights: 0,
              shadows: 0,
              temperature: 0,
              tint: 0,
              saturation: 0,
              vibrance: 0,
              gamma: 1.0,
              lutName: "None",
              lutIntensity: 100,
              lutGrade: undefined,
              lutCubeData: undefined,
              enabled: true,
            });
          }
          response.message = "Reset color grade to clean original state";
          break;
        }

        case "SET_COLOR_WHEELS": {
          if (typeof window !== "undefined" && typeof (window as any).__AI_SET_COLOR_WHEELS__ === "function") {
            (window as any).__AI_SET_COLOR_WHEELS__(payload, payload.clipId);
          } else {
            this.handlers.onApplyColorGrade({
              lift: payload.lift,
              gammaWheel: payload.gamma,
              gain: payload.gain,
              enabled: true,
            });
          }
          response.message = "Updated color wheels";
          break;
        }

        case "SET_COLOR_CURVES": {
          if (typeof window !== "undefined" && typeof (window as any).__AI_SET_COLOR_CURVES__ === "function") {
            (window as any).__AI_SET_COLOR_CURVES__(payload.curves || payload, payload.clipId);
          } else {
            this.handlers.onApplyColorGrade({
              curves: payload.curves || payload,
              enabled: true,
            });
          }
          response.message = "Updated color curves";
          break;
        }

        case "SET_TRANSFORM": {
          this.handlers.onUpdateTransform(payload);
          response.message = "Updated clip transform parameters";
          break;
        }

        case "SPLIT_CLIP": {
          this.handlers.onSplitClip(payload.splitTime);
          response.message = `Split clip at ${payload.splitTime ?? "playhead"}`;
          break;
        }

        case "RIPPLE_DELETE": {
          this.handlers.onRippleDelete(payload.startTime, payload.endTime);
          response.message = `Rippled deleted range [${payload.startTime}s - ${payload.endTime}s]`;
          break;
        }

        case "SET_ASPECT_RATIO": {
          this.handlers.onSetAspectRatio(payload.aspectRatio);
          response.message = `Aspect ratio set to ${payload.aspectRatio}`;
          break;
        }

        case "APPLY_CAMERA_MOTION":
        case "REORDER_CLIPS": {
          const built =
            action === "APPLY_CAMERA_MOTION"
              ? buildCameraMotionCommand(payload, currentState)
              : {
                  ok: true as const,
                  command: {
                    type: "REORDER_CLIPS",
                    order: payload.order,
                    ...(payload.startOffset !== undefined ? { startOffset: payload.startOffset } : {}),
                  } satisfies EngineCommand as EngineCommand,
                };
          if (!built.ok) {
            response.success = false;
            response.error = built.error;
            break;
          }
          if (!this.handlers.onApplyAgentEdits) {
            response.success = false;
            response.error = "Editor apply handler not available";
            break;
          }
          const applyError = this.handlers.onApplyAgentEdits({
            commands: [built.command],
            timelineVersion: currentState.timelineVersion ?? 1,
            summary:
              action === "APPLY_CAMERA_MOTION"
                ? `MCP: camera motion ${String(built.command.presetId)}`
                : `MCP: reorder ${payload.order.length} clip(s)`,
          });
          if (applyError) {
            response.success = false;
            response.error = applyError;
            break;
          }
          response.message =
            action === "APPLY_CAMERA_MOTION"
              ? `Applied camera motion ${String(built.command.presetId)}`
              : `Reordered ${payload.order.length} clip(s)`;
          break;
        }

        case "PLAYBACK_CONTROL": {
          this.handlers.onPlaybackControl(payload.action, payload.seekTime);
          response.message = `Playback ${payload.action} executed`;
          break;
        }

        case "PREVIEW_FRAME": {
          const frameData = await this.handlers.onCaptureFrame(payload.time);
          response.data = frameData;
          break;
        }

        case "ADD_TEXT": {
          if (this.handlers.onAddText) {
            this.handlers.onAddText(payload);
            response.message = `Added text overlay: "${payload.text}"`;
          } else {
            response.success = false;
            response.error = "Text addition handler not available in current view";
          }
          break;
        }

        case "CREATE_TRACK": {
          if (this.handlers.onCreateTrack) {
            const trackId = this.handlers.onCreateTrack(payload.type || "video");
            response.data = { trackId };
            response.message = `Created new ${payload.type || "video"} track: ${trackId}`;
          } else if (typeof window !== "undefined" && (window as any).__AI_CREATE_TRACK__) {
            const trackId = (window as any).__AI_CREATE_TRACK__(payload.type || "video");
            response.data = { trackId };
            response.message = `Created new ${payload.type || "video"} track: ${trackId}`;
          } else {
            response.success = false;
            response.error = "Track creation handler not available";
          }
          break;
        }

        case "DELETE_TRACK": {
          if (this.handlers.onDeleteTrack) {
            this.handlers.onDeleteTrack(payload.trackId);
            response.message = `Deleted track: ${payload.trackId}`;
          } else if (typeof window !== "undefined" && (window as any).__AI_DELETE_TRACK__) {
            (window as any).__AI_DELETE_TRACK__(payload.trackId);
            response.message = `Deleted track: ${payload.trackId}`;
          } else {
            response.success = false;
            response.error = "Track deletion handler not available";
          }
          break;
        }

        case "APPLY_STAGE_PRESET": {
          if (typeof window !== "undefined" && (window as any).__AI_APPLY_STAGE__) {
            const res = (window as any).__AI_APPLY_STAGE__(payload?.presetId);
            response.data = res;
            response.message = `Applied Stage Preset: ${res?.preset || payload?.presetId}`;
          } else {
            response.success = false;
            response.error = "Stage Compositor handler not available";
          }
          break;
        }

        case "SUGGEST_STAGE_PRESET": {
          if (typeof window !== "undefined" && (window as any).__AI_SUGGEST_STAGE__) {
            const res = (window as any).__AI_SUGGEST_STAGE__();
            response.data = res;
            response.message = `Suggested Stage Preset: ${res?.name}`;
          } else {
            response.success = false;
            response.error = "Stage suggest handler not available";
          }
          break;
        }

        case "SET_CLIP_COLOR_GRADE": {
          this.handlers.onApplyColorGrade(payload);
          response.message = `Updated clip color grade: ${payload.presetName || "Custom Grade"}`;
          break;
        }

        case "APPLY_LOOK": {
          this.handlers.onApplyColorGrade(payload);
          response.message = `Applied look: ${payload.name || payload.presetName}`;
          break;
        }

        case "ADD_COLOR_GRADE_LAYER": {
          if (typeof window !== "undefined" && (window as any).__AI_ADD_COLOR_GRADE_LAYER__) {
            const res = (window as any).__AI_ADD_COLOR_GRADE_LAYER__(payload?.duration);
            response.data = res;
            response.message = `Added Color Grade Layer (${payload?.duration || 5}s) to timeline`;
          } else {
            response.success = false;
            response.error = "Add color grade layer handler not available";
          }
          break;
        }

        case "GET_CLIP_INSPECTION": {
          const state = this.handlers.getState();
          const target = state.clips.find((c) => c.id === (payload?.clipId || state.selectedClipId));
          response.data = {
            clip: target,
            colorGrade: target?.colorGrade || state.activeColorGrade,
            transform: target?.transform || state.activeTransform,
            playback: { speed: target?.speed ?? 1.0, volume: target?.volume ?? 1.0, muted: target?.muted ?? false },
          };
          break;
        }

        case "ADD_CLIP": {
          if (this.handlers.onAddClip) {
            this.handlers.onAddClip(payload);
            response.message = `Added clip to timeline: ${payload.name || "AI Clip"}`;
          } else if (typeof window !== "undefined" && (window as any).__AI_ADD_CLIP__) {
            (window as any).__AI_ADD_CLIP__(payload);
            response.message = `Added clip to timeline: ${payload.name || "AI Clip"}`;
          } else {
            response.success = false;
            response.error = "Add clip handler not available";
          }
          break;
        }

        case "INSPECT_BUNDLE": {
          const state = this.handlers.getState();
          const timelineTsx = serializeTimelineToTsx({
            aspectRatio: state.aspectRatio,
            revision: state.timelineVersion,
            clips: state.clips,
          });
          response.data = {
            format: "loupe-project",
            bundleDir: state.bundleDir ?? null,
            aspectRatio: state.aspectRatio,
            revision: state.timelineVersion,
            directories: getBundleDirectories(),
            timelineTsx,
            timelineDts: generateTimelineDts(),
            agentsMd: generateAgentsMd(),
            clips: state.clips,
          };
          response.message = `Returned .loupe bundle (${state.clips.length} clips)`;
          break;
        }

        case "SOURCE_PRINT": {
          const state = this.handlers.getState();
          const tsx = serializeTimelineToTsx({
            aspectRatio: state.aspectRatio,
            revision: state.timelineVersion,
            clips: state.clips,
          });
          response.data = { tsx, revision: state.timelineVersion };
          response.message = "Serialized timeline to TSX";
          break;
        }

        case "SOURCE_APPLY": {
          const state = this.handlers.getState();
          const tsx = String(payload?.tsx ?? payload?.source ?? "");
          if (!tsx.trim()) {
            response.success = false;
            response.error = "SOURCE_APPLY requires non-empty `tsx` or `source`";
            break;
          }
          const parsed = parseTimelineTsx(tsx, state.clips);
          if (typeof (this.handlers as any).applyClips === "function") {
            (this.handlers as any).applyClips(parsed.clips);
          }
          response.data = parsed;
          response.message = `Applied ${parsed.clips.length} clip(s) from TSX`;
          break;
        }

        case "VERIFY_TIMELINE": {
          const state = this.handlers.getState();
          const verification = verifyTimeline({
            clips: state.clips,
            aspectRatio: state.aspectRatio,
            targetDuration: typeof payload?.targetDuration === "number" ? payload.targetDuration : undefined,
          });
          response.success = verification.passed && verification.playback.passed;
          response.data = verification;
          response.message = verification.summary;
          break;
        }

        case "INSPECT_FRAME": {
          const state = this.handlers.getState();
          const targetTime = typeof payload?.time === "number" ? payload.time : state.currentTime;
          const cap = await this.handlers.onCaptureFrame(targetTime);
          const activeClips = state.clips
            .filter((c) => targetTime >= c.start && targetTime <= c.start + c.duration)
            .map((c) => ({
              id: c.id,
              name: c.name,
              type: c.type || "video",
              ...(c.textOverlay?.text ? { text: c.textOverlay.text } : {}),
            }));
          response.data = {
            ...cap,
            activeClips,
          };
          response.message = `Captured frame at ${cap.currentTime.toFixed(2)}s (${activeClips.length} active clip(s))`;
          break;
        }

        case "SUGGEST_ASSETS": {
          const query = String(payload?.query ?? "").trim();
          if (!query) {
            response.success = false;
            response.error = "suggest_assets requires a non-empty query";
            break;
          }
          const kinds = Array.isArray(payload?.kinds)
            ? (payload.kinds as LibraryKind[]).filter((k) => LIBRARY_KINDS.includes(k))
            : undefined;
          const limit = Math.min(Math.max(Number(payload?.limit) || 4, 1), 6);
          const found = searchLibrary(query, { kinds, limit });
          const mode = getAgentMode();

          if (mode === "auto") {
            if (found.length === 0) {
              response.data = {
                status: "none_found",
                query,
              };
              break;
            }
            const best =
              (typeof payload?.recommendKey === "string" &&
                found.find((e) => e.key === payload.recommendKey)) ||
              found[0];
            response.data = {
              status: "chosen",
              key: best.key,
              kind: best.kind,
              id: best.id,
              name: best.name,
            };
            break;
          }

          if (found.length === 0) {
            response.data = { status: "none_found", query };
            break;
          }

          const recommendKey =
            typeof payload?.recommendKey === "string" && found.some((e) => e.key === payload.recommendKey)
              ? payload.recommendKey
              : found[0].key;
          const entries: Record<string, LibraryEntry> = {};
          const options: ChoiceOption[] = found.map((e) => {
            entries[e.key] = e;
            return {
              id: e.key,
              kind: CHOICE_KIND_BY_LIBRARY_KIND[e.kind],
              name: e.name,
              description: e.description,
              recommended: e.key === recommendKey,
              reason: e.key === recommendKey && typeof payload?.reason === "string" ? payload.reason : undefined,
            };
          });
          options.push({ id: "__create_new__", kind: "new", name: "Create new with AI" });
          const answer = await requestChoice(
            { question: String(payload?.question || `Found in your library for "${query}". Use one?`), options, allowCustom: true },
            entries
          );
          if (answer.status === "chosen" && answer.optionId === "__create_new__") {
            response.data = { status: "create_new" };
          } else if (answer.status === "chosen") {
            const e = entries[answer.optionId];
            response.data = { status: "chosen", key: e.key, kind: e.kind, id: e.id, name: e.name };
          } else if (answer.status === "custom") {
            response.data = { status: "custom", text: answer.text };
          } else {
            response.data = { status: "dismissed" };
          }
          break;
        }

        case "TRANSCRIBE": {
          const allTools = createAgentToolCatalog();
          const transcribeTool = allTools.find((t) => t.name === "transcribe");
          if (!transcribeTool) {
            response.success = false;
            response.error = "Transcribe tool unavailable.";
            break;
          }
          const stateSnapshot = this.handlers.getState();
          const targetClip =
            (payload?.clipId ? stateSnapshot.clips.find((c) => c.id === payload.clipId) : undefined) ??
            (stateSnapshot.selectedClipId
              ? stateSnapshot.clips.find((c) => c.id === stateSnapshot.selectedClipId)
              : undefined) ??
            stateSnapshot.clips.find((c) => c.type === "video" || c.type === "audio");
          if (!targetClip) {
            response.success = false;
            response.error = "No video or audio clip found on timeline to transcribe.";
            break;
          }
          const captionsSnapshot = this.handlers.getCaptions?.() ?? {};
          const agentState = createInitialAgentState({
            aspectRatio: stateSnapshot.aspectRatio,
            currentTime: stateSnapshot.currentTime,
            selectedClipId: stateSnapshot.selectedClipId,
            tracks: [],
            clips: stateSnapshot.clips,
            timelineVersion: stateSnapshot.timelineVersion ?? 1,
            registry: defaultResourceRegistry,
            skillRegistry: defaultSkillRegistry,
            captureFrame: (t) => this.handlers!.onCaptureFrame(t),
            captionCues: captionsSnapshot.captionCues,
            captionStyleId: captionsSnapshot.captionStyleId,
          });
          const res = await transcribeTool.execute({ clipId: targetClip.id }, agentState);
          response.success = res.ok;
          if (!res.ok) {
            response.error = res.text;
            break;
          }
          const words = Array.isArray((res.data as any)?.words) ? (res.data as any).words : [];
          if (words.length > 0) {
            this.handlers.onTranscriptReady?.(words, targetClip.id);
          }
          response.data = {
            clipId: targetClip.id,
            text: res.text,
            ...(res.data ?? {}),
          };
          break;
        }
        case "APPLY_VIDEO_EFFECT": {
          if (!this.handlers?.onApplyVideoEffect) {
            response.success = false;
            response.error = "onApplyVideoEffect handler not connected.";
            break;
          }
          const clipId = this.handlers.onApplyVideoEffect({
            name: String(payload?.name || "AI Effect"),
            effectId: typeof payload?.effectId === "string" ? payload.effectId : undefined,
            start: typeof payload?.start === "number" ? payload.start : undefined,
            duration: typeof payload?.duration === "number" ? payload.duration : undefined,
            amount: typeof payload?.amount === "number" ? payload.amount : undefined,
            applyTo:
              payload?.applyTo === "subject" || payload?.applyTo === "background"
                ? payload.applyTo
                : "all",
            code: typeof payload?.code === "string" ? payload.code : undefined,
            filterCss: typeof payload?.filterCss === "string" ? payload.filterCss : undefined,
            animateInOut: typeof payload?.animateInOut === "boolean" ? payload.animateInOut : undefined,
            entryDuration: typeof payload?.entryDuration === "number" ? payload.entryDuration : undefined,
            exitDuration: typeof payload?.exitDuration === "number" ? payload.exitDuration : undefined,
            parameters:
              payload?.parameters && typeof payload.parameters === "object"
                ? payload.parameters
                : undefined,
            paramsSchema: Array.isArray(payload?.paramsSchema) ? payload.paramsSchema : undefined,
          });
          response.success = true;
          response.data = {
            applied: true,
            clipId: clipId || null,
            trackId: "fx1",
          };
          break;
        }
        case "OPEN_AI_PLAYGROUND": {
          if (!canCreateInCurrentMode()) {
            response.success = false;
            response.error = "open_ai_playground is disabled in Auto Mode (reuse-only).";
            break;
          }
          const rawType = String(payload?.assetType || "video-effect") as PlaygroundAssetType;
          if (!PLAYGROUND_ASSET_TYPES.includes(rawType)) {
            response.success = false;
            response.error = `Invalid assetType: ${rawType}`;
            break;
          }
          const parsedSchema: PlaygroundParamField[] = [];
          if (Array.isArray(payload?.paramsSchema)) {
            for (const item of payload.paramsSchema) {
              const res = PlaygroundParamFieldSchema.safeParse(item);
              if (!res.success) {
                response.success = false;
                response.error = `Invalid paramsSchema field: ${res.error.issues[0]?.message ?? "invalid"}`;
                break;
              }
              parsedSchema.push(res.data);
            }
            if (!response.success) break;
          }
          const state = this.handlers.getState();
          let frameDataUrl: string | undefined =
            typeof payload?.previewState?.frameDataUrl === "string"
              ? payload.previewState.frameDataUrl
              : undefined;
          if (!frameDataUrl && this.handlers.onCaptureFrame) {
            try {
              const cap = await this.handlers.onCaptureFrame(state.currentTime);
              frameDataUrl = cap?.dataUrl;
            } catch {
              // fallback to placeholder frame if capture unavailable
            }
          }
          const opened = openPlayground({
            projectId: String(payload?.projectId || "default_project"),
            targetClipId: payload?.targetClipId ?? state.selectedClipId ?? null,
            assetType: rawType,
            assetId: typeof payload?.assetId === "string" ? payload.assetId : undefined,
            name: String(payload?.name || "AI Draft"),
            description: typeof payload?.description === "string" ? payload.description : "",
            code: typeof payload?.code === "string" ? payload.code : undefined,
            parameters:
              payload?.parameters && typeof payload.parameters === "object" ? payload.parameters : {},
            paramsSchema: parsedSchema,
            previewState: {
              ...(payload?.previewState && typeof payload.previewState === "object"
                ? payload.previewState
                : {}),
              ...(frameDataUrl ? { frameDataUrl } : {}),
            },
          });
          if (!opened.ok) {
            response.success = false;
            response.error = opened.error;
            break;
          }
          response.data = {
            draftId: opened.draft.draftId,
            assetType: opened.draft.assetType,
            assetId: opened.draft.assetId,
            name: opened.draft.name,
            version: opened.draft.version,
            mode: getAgentMode(),
          };
          response.message = `Opened AI Playground draft ${opened.draft.draftId} (v${opened.draft.version})`;
          break;
        }

        case "UPDATE_PLAYGROUND_DRAFT": {
          if (!canCreateInCurrentMode()) {
            response.success = false;
            response.error = "update_playground_draft is disabled in Auto Mode (reuse-only).";
            break;
          }
          const draftId = String(payload?.draftId || "").trim();
          if (!draftId) {
            response.success = false;
            response.error = "update_playground_draft requires draftId";
            break;
          }
          const updated = updatePlaygroundDraft(draftId, {
            name: typeof payload?.name === "string" ? payload.name : undefined,
            description: typeof payload?.description === "string" ? payload.description : undefined,
            code: typeof payload?.code === "string" ? payload.code : undefined,
            parameters:
              payload?.parameters && typeof payload.parameters === "object"
                ? payload.parameters
                : undefined,
            previewState:
              payload?.previewState && typeof payload.previewState === "object"
                ? payload.previewState
                : undefined,
            label: typeof payload?.label === "string" ? payload.label : undefined,
          });
          if (!updated.ok) {
            response.success = false;
            response.error = updated.error;
            break;
          }
          response.data = {
            draftId: updated.draft.draftId,
            version: updated.draft.version,
            updatedAt: updated.draft.updatedAt,
          };
          response.message = `Updated Playground draft ${updated.draft.draftId} to v${updated.draft.version}`;
          break;
        }

        case "GET_AGENT_GUIDE": {
          response.data = {
            guide: AGENT_CORE_SYSTEM_PROMPT,
            version: "2.0",
          };
          response.message = "Returned Agent V2 editing workflow guide";
          break;
        }

        case "BEGIN_EDIT_SESSION": {
          const state = this.handlers.getState();
          const session = defaultEditSessionStore.beginSession({
            clientName: payload?.clientName,
            approvalMode: payload?.approvalMode === "auto" ? "auto" : "manual",
            clips: state.clips,
            aspectRatio: state.aspectRatio,
            version: state.timelineVersion ?? 1,
          });
          response.data = defaultEditSessionStore.toSummary(session);
          response.message = `Started edit session ${session.id} (${session.approvalMode})`;
          break;
        }

        case "REVIEW_EDIT_SESSION": {
          const state = this.handlers.getState();
          const sessionId = String(payload?.editSessionId || "");
          const reviewed = defaultEditSessionStore.reviewSession(
            sessionId,
            state.clips,
            state.aspectRatio,
            state.timelineVersion ?? 1
          );
          if (reviewed.shouldApplyImmediately) {
            for (const op of reviewed.session.operations) {
              if (op.command.type === "set_aspect_ratio") {
                this.handlers.onSetAspectRatio(op.command.aspectRatio);
              } else if (op.command.type === "split_at_playhead") {
                this.handlers.onSplitClip(op.command.time);
              } else if (op.command.type === "ripple_delete_range") {
                this.handlers.onRippleDelete(op.command.start, op.command.end);
              }
            }
          }
          response.data = {
            ...defaultEditSessionStore.toSummary(reviewed.session),
            stale: reviewed.stale,
          };
          response.message = `Reviewed edit session ${sessionId}: ${reviewed.session.status}`;
          break;
        }

        case "GET_EDIT_SESSION": {
          const sessionId = String(payload?.editSessionId || "");
          const session = defaultEditSessionStore.get(sessionId);
          if (!session) {
            response.success = false;
            response.error = `Edit session "${sessionId}" not found.`;
            break;
          }
          response.data = defaultEditSessionStore.toSummary(session);
          response.message = `Edit session ${sessionId}: ${session.status}`;
          break;
        }

        case "TOOL_SEARCH": {
          const query = String(payload?.query || "");
          const allTools = createAgentToolCatalog();
          const matches = searchToolsByQuery(query, allTools, Number(payload?.limit) || 10);
          response.data = {
            activatedTools: matches.map((m) => m.name),
            tools: matches.map((m) => ({
              name: m.name,
              category: m.category,
              description: m.description,
              inputSchema: m.jsonSchema,
            })),
          };
          response.message = `Matched ${matches.length} tool(s) for "${query}"`;
          break;
        }

        case "LIST_AGENT_TOOLS": {
          const allTools = createAgentToolCatalog();
          response.data = {
            tools: allTools.map((t) => ({
              name: t.name,
              category: t.category,
              description: t.description,
              inputSchema: t.jsonSchema,
            })),
          };
          response.message = `Listed ${allTools.length} Agent V2 tools`;
          break;
        }

        case "IMPORT_MEDIA_FILE": {
          const fp = String(payload?.filePath || "").trim();
          if (!fp) {
            response.success = false;
            response.error = "IMPORT_MEDIA_FILE requires filePath";
            break;
          }
          if (!this.handlers.onImportMediaFile) {
            response.success = false;
            response.error = "Media import handler not wired";
            break;
          }
          const imported = await this.handlers.onImportMediaFile({
            filePath: fp,
            name: typeof payload?.name === "string" ? payload.name : undefined,
            type:
              payload?.type === "audio" || payload?.type === "image"
                ? payload.type
                : "video",
          });
          if (!imported) {
            response.success = false;
            response.error = `Failed to register media file: ${fp}`;
            break;
          }
          response.success = true;
          response.data = imported;
          response.message = `Registered ${imported.name} in Media Library`;
          break;
        }

        case "CALL_AGENT_TOOL": {
          const expectedToken =
            typeof localStorage !== "undefined" ? localStorage.getItem("loupe_mcp_token") : null;
          if (expectedToken && payload?.authToken !== expectedToken) {
            response.success = false;
            response.error = "Unauthorized: invalid MCP authToken";
            break;
          }
          const toolName = String(payload?.name || "");
          if (!canCreateInCurrentMode() && toolName.startsWith("create_custom_")) {
            response.success = false;
            response.error = `Tool "${toolName}" is blocked in Auto Mode (reuse-only).`;
            break;
          }
          const allTools = createAgentToolCatalog();
          const tool = allTools.find((t) => t.name === toolName);
          if (!tool) {
            response.success = false;
            response.error = `Unknown agent tool: ${toolName}`;
            break;
          }
          const parsed = tool.parseArgs(payload?.args ?? payload?.arguments ?? {});
          if (!parsed.ok) {
            response.success = false;
            response.error = parsed.error;
            break;
          }
          if (!this.handlers) {
            response.success = false;
            response.error = "MCP bridge handlers not initialized";
            break;
          }
          const handlers = this.handlers;
          // Build the agent state from the editor's current timeline at call time.
          const stateSnapshot = handlers.getState();
          const captionsSnapshot = handlers.getCaptions?.() ?? {};
          const agentState = createInitialAgentState({
            aspectRatio: stateSnapshot.aspectRatio,
            currentTime: stateSnapshot.currentTime,
            selectedClipId: stateSnapshot.selectedClipId,
            tracks: [],
            clips: stateSnapshot.clips,
            timelineVersion: stateSnapshot.timelineVersion ?? 1,
            registry: defaultResourceRegistry,
            skillRegistry: defaultSkillRegistry,
            captureFrame: (t) => handlers.onCaptureFrame(t),
            captionCues: captionsSnapshot.captionCues,
            captionStyleId: captionsSnapshot.captionStyleId,
          });
          const before = {
            clips: agentState.clips,
            aspectRatio: agentState.aspectRatio,
            captionCues: agentState.captionCues,
            captionStyleId: agentState.captionStyleId,
          };
          const res = withPostEditDiff(await tool.execute(parsed.data, agentState), before, agentState);
          if (toolName === "transcribe" && res.ok && Array.isArray((res.data as any)?.words)) {
            const words = (res.data as any).words;
            if (words.length > 0) {
              handlers.onTranscriptReady?.(words, String((parsed.data as any)?.clipId || ""));
            }
          }
          const edits: McpAgentEdits = {
            commands: agentState.appliedCommands,
            ...(agentState.aspectRatio !== before.aspectRatio ? { aspectRatio: agentState.aspectRatio } : {}),
            ...(agentState.captionCues !== before.captionCues ? { captionCues: agentState.captionCues } : {}),
            ...(agentState.captionStyleId !== before.captionStyleId
              ? { captionStyleId: agentState.captionStyleId }
              : {}),
            timelineVersion: stateSnapshot.timelineVersion ?? 1,
            summary: `MCP: ${toolName}`,
          };
          const hasEdits =
            edits.commands.length > 0 ||
            edits.aspectRatio !== undefined ||
            edits.captionCues !== undefined ||
            edits.captionStyleId !== undefined;
          let applyError: string | null = null;
          if (res.ok && hasEdits) {
            // Stale guard: drop the edits if the editor changed while the tool ran.
            const nowCaptions = handlers.getCaptions?.() ?? {};
            if (
              (handlers.getState().timelineVersion ?? 1) !== edits.timelineVersion ||
              nowCaptions.captionCues !== captionsSnapshot.captionCues ||
              nowCaptions.captionStyleId !== captionsSnapshot.captionStyleId
            ) {
              applyError = "The timeline changed while the tool ran; edits were not applied. Call the tool again.";
            } else if (!handlers.onApplyAgentEdits) {
              applyError = "Editor apply handler not available";
            } else {
              applyError = handlers.onApplyAgentEdits(edits);
            }
          }
          const applied = res.ok && hasEdits && applyError === null;
          response.success = res.ok && applyError === null;
          response.message = res.text;
          if (applyError) response.error = applyError;
          response.data = {
            ...(res.data || {}),
            images: res.images?.map((img) => ({
              type: "image",
              mimeType: img.mimeType,
              data: img.dataUrl.split(",")[1] || img.dataUrl,
              label: img.label,
            })),
            appliedCommands: agentState.appliedCommands,
            applied,
            diff: computeTimelineDiff(before.clips, agentState.clips, agentState),
          };
          break;
        }

        default: {
          response.success = false;
          response.error = `Unknown action: ${action}`;
        }
      }
      }
    } catch (err: any) {
      response.success = false;
      response.error = err.message || "Action execution failed";
    }

    // Send reply back to MCP server
    this.ws.send(
      JSON.stringify({
        type: "RESPONSE",
        requestId,
        payload: response,
      })
    );

    this.recordActivity({
      id: activityId,
      action,
      path: `mcp://127.0.0.1:9876/${action}`,
      status: response.success ? "done" : "error",
      detail: response.message || response.error,
      timestamp: Date.now(),
    });

    // Push latest state after action
    setTimeout(() => this.notifyStateChange(), 50);
  }
}

export const mcpBridge = new McpBridgeClient();
