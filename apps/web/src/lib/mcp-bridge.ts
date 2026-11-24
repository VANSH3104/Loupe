/**
 * Filmcraft Web Client MCP Bridge
 * Connects the live browser editor to the local MCP Server WebSocket on port 9876.
 * Allows external AI agents (Claude Code, Cursor, Antigravity) to inspect and edit the timeline in real time.
 */

import type { TimelineClip, ClipColorGrade, AspectRatio } from "@/types/editor";
import type { ClipTransform } from "@/types/models";

export interface McpBridgeHandlers {
  getState: () => {
    currentTime: number;
    totalDuration: number;
    aspectRatio: AspectRatio;
    isPlaying: boolean;
    selectedClipId: string | null;
    clips: TimelineClip[];
    activeColorGrade?: ClipColorGrade | null;
    activeTransform?: ClipTransform | null;
  };
  onApplyColorGrade: (grade: any) => void;
  onUpdateTransform: (transform: Partial<ClipTransform>) => void;
  onSplitClip: (time?: number) => void;
  onRippleDelete: (start: number, end: number) => void;
  onSetAspectRatio: (ratio: AspectRatio) => void;
  onPlaybackControl: (action: "play" | "pause" | "toggle" | "seek", seekTime?: number) => void;
  onCaptureFrame: (time?: number) => Promise<{ dataUrl?: string; currentTime: number; aspectRatio: string; activeClipName?: string }>;
  onAddText?: (params: { text: string; startTime?: number; duration?: number; fontSize?: number; color?: string; behindSubject?: boolean }) => void;
}

class McpBridgeClient {
  private ws: WebSocket | null = null;
  private handlers: McpBridgeHandlers | null = null;
  private reconnectTimer: any = null;
  private isConnected = false;
  private listeners: Set<(connected: boolean) => void> = new Set();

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

  public getStatus() {
    return this.isConnected;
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

  private connect() {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    try {
      this.ws = new WebSocket("ws://127.0.0.1:9876");

      this.ws.onopen = () => {
        this.isConnected = true;
        this.listeners.forEach((cb) => cb(true));
        this.notifyStateChange();
        console.log("[MCP Bridge] Connected to Filmcraft MCP Server on port 9876");
      };

      this.ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "ACTION") {
            await this.handleAction(msg.action, msg.requestId, msg.payload);
          }
        } catch (e) {
          console.warn("[MCP Bridge] Error handling message:", e);
        }
      };

      this.ws.onclose = () => {
        this.isConnected = false;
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

    let response: any = { success: true };

    try {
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

        default: {
          response.success = false;
          response.error = `Unknown action: ${action}`;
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

    // Push latest state after action
    setTimeout(() => this.notifyStateChange(), 50);
  }
}

export const mcpBridge = new McpBridgeClient();
