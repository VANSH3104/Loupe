#!/usr/bin/env node

/**
 * Loupe Studio Video Editor MCP Server
 * Standard Model Context Protocol (MCP) server over stdio for Claude Code, Cursor, Antigravity, and other AI agents.
 * Connects to the running web/desktop creative editor via local WebSocket bridge on port 9876.
 */

import http from "node:http";
import crypto from "node:crypto";
import readline from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BRIDGE_PORT = 9876;
const PROTOCOL_VERSION = "2024-11-05";
const SERVER_NAME = "loupe-studio";
const SERVER_VERSION = "1.0.0";

const MCP_BRIDGE_TOKEN =
  process.env.LOUPE_MCP_TOKEN ||
  process.env.FILMCRAFT_MCP_TOKEN ||
  crypto.randomBytes(32).toString("hex");

try {
  const tokenDir = path.join(os.homedir(), ".loupe");
  fs.mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(tokenDir, "mcp-bridge.token"), MCP_BRIDGE_TOKEN, {
    mode: 0o600,
  });
} catch {
  // Non-fatal in read-only sandboxes
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    /^tauri:\/\/localhost$/i.test(origin)
  );
}

function timingSafeTokenMatch(candidate) {
  if (typeof candidate !== "string") return false;
  const a = Buffer.from(candidate, "utf-8");
  const b = Buffer.from(MCP_BRIDGE_TOKEN, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Maintain active browser/editor client connection
let activeEditorSocket = null;
let pendingRequests = new Map();
let requestIdCounter = 1;

// Cached editor state
let latestEditorState = {
  connected: false,
  currentTime: 0,
  duration: 0,
  aspectRatio: "16:9",
  isPlaying: false,
  selectedClipId: null,
  clips: [],
  activeColorGrade: null,
  activeTransform: null,
};

function sendWsFrame(socket, text) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(text, "utf-8");
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length <= 65535) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

// 1. WebSocket Bridge Server for the Web Editor (Zero External Dependencies)
const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", editorConnected: !!activeEditorSocket }));
    return;
  }
  res.writeHead(404);
  res.end();
});

server.on("upgrade", (req, socket) => {
  const origin = req.headers["origin"];
  if (!isAllowedOrigin(origin)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }

  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }

  const hash = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${hash}\r\n\r\n`
  );

  // Require explicit AUTH handshake unless legacy localhost mode is opted in
  let isAuthenticated =
    process.env.LOUPE_MCP_ALLOW_LEGACY_LOCALHOST === "1" ||
    process.env.FILMCRAFT_MCP_ALLOW_LEGACY_LOCALHOST === "1";
  if (isAuthenticated) {
    activeEditorSocket = socket;
    logErr(`[MCP Bridge] Video editor connected via WebSocket (legacy localhost mode).`);
  }

  let buffer = Buffer.alloc(0);

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const byte1 = buffer[0];
      const byte2 = buffer[1];
      const opcode = byte1 & 0x0f;
      const isMasked = (byte2 & 0x80) !== 0;
      let payloadLength = byte2 & 0x7f;
      let offset = 2;

      if (payloadLength === 126) {
        if (buffer.length < 4) return;
        payloadLength = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLength === 127) {
        if (buffer.length < 10) return;
        payloadLength = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskKeyLength = isMasked ? 4 : 0;
      if (buffer.length < offset + maskKeyLength + payloadLength) return;

      let payload = buffer.subarray(offset + maskKeyLength, offset + maskKeyLength + payloadLength);
      if (isMasked) {
        const maskKey = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLength);
        for (let i = 0; i < payloadLength; i++) {
          unmasked[i] = payload[i] ^ maskKey[i % 4];
        }
        payload = unmasked;
      }

      buffer = buffer.subarray(offset + maskKeyLength + payloadLength);

      if (opcode === 8) {
        socket.end();
        return;
      } else if (opcode === 1) {
        try {
          const msg = JSON.parse(payload.toString("utf-8"));
          if (!isAuthenticated) {
            if (msg.type === "AUTH" && timingSafeTokenMatch(msg.token)) {
              isAuthenticated = true;
              activeEditorSocket = socket;
              sendWsFrame(socket, JSON.stringify({ type: "AUTH_OK" }));
              logErr(`[MCP Bridge] Authenticated editor connected via WebSocket.`);
            } else {
              sendWsFrame(socket, JSON.stringify({ type: "AUTH_ERROR", error: "Unauthorized" }));
              socket.end();
              socket.destroy();
              return;
            }
            continue;
          }
          if (msg.type === "STATE_UPDATE") {
            latestEditorState = {
              ...latestEditorState,
              ...msg.payload,
              connected: true,
            };
          } else if (msg.type === "RESPONSE" && msg.requestId) {
            const resolver = pendingRequests.get(msg.requestId);
            if (resolver) {
              resolver(msg.payload);
              pendingRequests.delete(msg.requestId);
            }
          }
        } catch (e) {
          logErr(`[MCP Bridge] Error parsing message from editor: ${e.message}`);
        }
      }
    }
  });

  socket.on("close", () => {
    if (activeEditorSocket === socket) {
      activeEditorSocket = null;
      latestEditorState.connected = false;
      logErr(`[MCP Bridge] Video editor disconnected.`);
    }
  });

  socket.on("error", (err) => {
    logErr(`[MCP Bridge] Socket error: ${err.message}`);
  });
});

server.listen(BRIDGE_PORT, "127.0.0.1", () => {
  logErr(`[MCP Bridge] Bridge server listening on ws://127.0.0.1:${BRIDGE_PORT}`);
});

function logErr(msg) {
  process.stderr.write(`${msg}\n`);
}

function sendToEditor(action, payload = {}) {
  return new Promise((resolve) => {
    if (!activeEditorSocket || activeEditorSocket.destroyed) {
      resolve({
        success: false,
        error: "Video editor is not currently open. Please open the editor in your browser (http://localhost:5173).",
      });
      return;
    }

    const reqId = `mcp_req_${Date.now()}_${requestIdCounter++}`;
    const timeout = setTimeout(() => {
      pendingRequests.delete(reqId);
      resolve({
        success: false,
        error: `Timed out waiting for editor response for action: ${action}`,
      });
    }, 10000);

    pendingRequests.set(reqId, (result) => {
      clearTimeout(timeout);
      resolve(result);
    });

    sendWsFrame(
      activeEditorSocket,
      JSON.stringify({
        type: "ACTION",
        action,
        requestId: reqId,
        payload,
      })
    );
  });
}

// 2. Define MCP Tools Available to Claude Code and Agents
const MCP_TOOLS = [
  {
    name: "get_timeline_state",
    description: "Get full real-time inspection of the video editor timeline: clips, playhead timecode, total duration, selected clip, aspect ratio, color grade, and transform.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "apply_color_grade",
    description: "Apply professional color grading to the selected or specified clip: 3-way color wheels (lift/shadows, gamma/midtones, gain/highlights with x,y tint vectors and luma), tone sliders (exposure, contrast, temperature, tint, saturation, vibrance, highlights, shadows), spline curves (rgb, r, g, b), and signature cinematic LUTs (Teal & Orange, Moody Noir, Kodak Portra 400, Golden Hour, Cyberpunk Neon, Bleach Bypass, CineStill 800T, Fuji Pro 400H).",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Optional clip ID (defaults to currently selected clip)" },
        target: { type: "string", enum: ["clip", "timeline"], description: "Whether to apply to selected clip or entire timeline" },
        presetName: { type: "string", description: "Preset name (e.g. 'Teal & Orange', 'Moody Noir', 'Golden Hour', 'Cinematic', 'Film Stock')" },
        lutName: { type: "string", description: "LUT profile name to apply" },
        lutIntensity: { type: "number", minimum: 0, maximum: 100, description: "LUT intensity from 0 to 100%" },
        exposure: { type: "number", minimum: -5, maximum: 5, description: "Exposure EV offset (-5.0 to +5.0)" },
        contrast: { type: "number", minimum: -100, maximum: 100, description: "Contrast offset (-100 to +100)" },
        temperature: { type: "number", minimum: -100, maximum: 100, description: "Color temperature: negative is cool/blue, positive is warm/amber" },
        tint: { type: "number", minimum: -100, maximum: 100, description: "Color tint: negative is green, positive is magenta" },
        saturation: { type: "number", minimum: -100, maximum: 100, description: "Saturation offset: 0 is normal, -100 is B&W, +100 is high vibrance" },
        vibrance: { type: "number", minimum: -100, maximum: 100, description: "Vibrance boost on muted tones" },
        highlights: { type: "number", minimum: -100, maximum: 100, description: "Highlight recovery or boost (-100 to +100)" },
        shadows: { type: "number", minimum: -100, maximum: 100, description: "Shadow lift or crush (-100 to +100)" },
        lift: {
          type: "object",
          description: "Lift wheel (Shadows): x (-1 to 1), y (-1 to 1), luma (-1 to 1)",
          properties: { x: { type: "number" }, y: { type: "number" }, luma: { type: "number" } },
        },
        gamma: {
          type: "object",
          description: "Gamma wheel (Midtones): x (-1 to 1), y (-1 to 1), luma (-1 to 1)",
          properties: { x: { type: "number" }, y: { type: "number" }, luma: { type: "number" } },
        },
        gain: {
          type: "object",
          description: "Gain wheel (Highlights): x (-1 to 1), y (-1 to 1), luma (-1 to 1)",
          properties: { x: { type: "number" }, y: { type: "number" }, luma: { type: "number" } },
        },
        offset: {
          type: "object",
          description: "Offset wheel (Master Global): x (-1 to 1), y (-1 to 1), luma (-1 to 1)",
          properties: { x: { type: "number" }, y: { type: "number" }, luma: { type: "number" } },
        },
        curves: {
          type: "object",
          description: "Spline curve points [{x, y}] where x and y are between 0 and 1",
          properties: {
            rgb: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
            r: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
            g: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
            b: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
            shadows: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
            midtones: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
            highlights: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } } } },
          },
        },
      },
    },
  },
  {
    name: "set_clip_transform",
    description: "Modify visual transform of selected or specified clip: position X/Y (percentage offset), uniform scale or independent scaleX/scaleY, rotation degrees, opacity (0-1), edge crop percentages (top, bottom, left, right), and horizontal/vertical flip mirror.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Optional clip ID (defaults to selected clip)" },
        positionX: { type: "number", description: "Horizontal position offset as percentage of container (-100 to +100)" },
        positionY: { type: "number", description: "Vertical position offset as percentage of container (-100 to +100)" },
        scale: { type: "number", minimum: 0.1, maximum: 5.0, description: "Uniform scale factor (1.0 is 100%)" },
        scaleX: { type: "number", minimum: 0.1, maximum: 5.0, description: "Independent horizontal scale" },
        scaleY: { type: "number", minimum: 0.1, maximum: 5.0, description: "Independent vertical scale" },
        rotation: { type: "number", description: "Rotation in degrees" },
        opacity: { type: "number", minimum: 0, maximum: 1, description: "Opacity from 0.0 (transparent) to 1.0 (opaque)" },
        crop: {
          type: "object",
          description: "Crop inwards from edges as percentages (0 to 100)",
          properties: {
            top: { type: "number" },
            bottom: { type: "number" },
            left: { type: "number" },
            right: { type: "number" },
          },
        },
        mirror: {
          type: "object",
          properties: {
            horizontal: { type: "boolean" },
            vertical: { type: "boolean" },
          },
        },
      },
    },
  },
  {
    name: "split_clip",
    description: "Cut/split a video, image, or audio clip into two adjacent clips at a specified timeline timestamp in seconds (or at the playhead).",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Optional clip ID to split (defaults to clip intersecting playhead)" },
        splitTime: { type: "number", description: "Timeline time in seconds to cut (defaults to current playhead)" },
      },
    },
  },
  {
    name: "ripple_delete_range",
    description: "Delete a time range from the timeline, automatically trimming or removing clips in that range and shifting subsequent clips left (ripple delete). Ideal for cutting dead air, silences, or unwanted takes.",
    inputSchema: {
      type: "object",
      properties: {
        startTime: { type: "number", description: "Start of range to delete in seconds" },
        endTime: { type: "number", description: "End of range to delete in seconds" },
      },
      required: ["startTime", "endTime"],
    },
  },
  {
    name: "set_aspect_ratio",
    description: "Set the project viewport aspect ratio (e.g. '9:16' for vertical Reels/Shorts/TikTok, '16:9' for YouTube/Widescreen, '1:1' for Square, '21:9' for Anamorphic Cinema).",
    inputSchema: {
      type: "object",
      properties: {
        aspectRatio: { type: "string", enum: ["16:9", "9:16", "1:1", "21:9"], description: "Target aspect ratio" },
      },
      required: ["aspectRatio"],
    },
  },
  {
    name: "playback_control",
    description: "Control editor playback: play, pause, seek to specific timecode, or toggle play/pause.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["play", "pause", "toggle", "seek"], description: "Playback action" },
        seekTime: { type: "number", description: "Target timecode in seconds (required for 'seek')" },
      },
      required: ["action"],
    },
  },
  {
    name: "preview_frame",
    description: "Renders and captures the current Program monitor frame as an image and returns inspection stats (dimensions, playhead, active clip) so the AI can verify visual layout, framing, and color fidelity.",
    inputSchema: {
      type: "object",
      properties: {
        time: { type: "number", description: "Optional timecode in seconds to inspect (defaults to current playhead)" },
      },
    },
  },
  {
    name: "add_text_or_caption",
    description: "Add an overlay text or animated caption block to the timeline with custom font, size, color, background pill, and optional behind-subject matting.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Text content" },
        startTime: { type: "number", description: "Start time in seconds" },
        duration: { type: "number", description: "Duration in seconds" },
        fontSize: { type: "number", description: "Font size in pixels" },
        color: { type: "string", description: "Text color hex (e.g. #ffffff)" },
        behindSubject: { type: "boolean", description: "If true, positions text behind the speaker/person using AI matting" },
      },
      required: ["text"],
    },
  },
];

// 3. MCP JSON-RPC Stdio Protocol Handler
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

function sendMcpResponse(id, result, error = null) {
  const msg = { jsonrpc: "2.0", id };
  if (error) {
    msg.error = error;
  } else {
    msg.result = result;
  }
  process.stdout.write(JSON.stringify(msg) + "\n");
}

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let rpc;
  try {
    rpc = JSON.parse(trimmed);
  } catch (err) {
    logErr(`[MCP] Failed to parse JSON-RPC: ${err.message}`);
    return;
  }

  const { id, method, params } = rpc;

  // Initialize
  if (method === "initialize") {
    sendMcpResponse(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: SERVER_NAME,
        version: SERVER_VERSION,
      },
    });
    return;
  }

  // Initialized Notification
  if (method === "notifications/initialized") {
    return;
  }

  // Ping
  if (method === "ping") {
    sendMcpResponse(id, {});
    return;
  }

  // List Tools
  if (method === "tools/list") {
    sendMcpResponse(id, { tools: MCP_TOOLS });
    return;
  }

  // Call Tool
  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments || {};

    try {
      if (toolName === "get_timeline_state") {
        const stateRes = await sendToEditor("GET_STATE");
        const resData = stateRes?.success ? stateRes.data : latestEditorState;
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(resData, null, 2),
            },
          ],
        });
        return;
      }

      if (toolName === "apply_color_grade") {
        const res = await sendToEditor("APPLY_COLOR_GRADE", args);
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: res?.success
                ? `Color grade successfully applied: ${res.message || "Updated grading parameters."}`
                : `Failed to apply color grade: ${res?.error || "Unknown error"}`,
            },
          ],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "set_clip_transform") {
        const res = await sendToEditor("SET_TRANSFORM", args);
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: res?.success
                ? `Transform updated: ${res.message || "Clip position/scale/rotation applied."}`
                : `Failed to set transform: ${res?.error || "Unknown error"}`,
            },
          ],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "split_clip") {
        const res = await sendToEditor("SPLIT_CLIP", args);
        sendMcpResponse(id, {
          content: [{ type: "text", text: res?.success ? `Clip split successfully at ${args.splitTime || "playhead"}.` : `Split failed: ${res?.error}` }],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "ripple_delete_range") {
        const res = await sendToEditor("RIPPLE_DELETE", args);
        sendMcpResponse(id, {
          content: [{ type: "text", text: res?.success ? `Deleted range [${args.startTime}s - ${args.endTime}s] and rippled timeline.` : `Failed: ${res?.error}` }],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "set_aspect_ratio") {
        const res = await sendToEditor("SET_ASPECT_RATIO", args);
        sendMcpResponse(id, {
          content: [{ type: "text", text: res?.success ? `Viewport aspect ratio set to ${args.aspectRatio}.` : `Failed: ${res?.error}` }],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "playback_control") {
        const res = await sendToEditor("PLAYBACK_CONTROL", args);
        sendMcpResponse(id, {
          content: [{ type: "text", text: res?.success ? `Playback action ${args.action} executed.` : `Failed: ${res?.error}` }],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "preview_frame") {
        const res = await sendToEditor("PREVIEW_FRAME", args);
        if (res?.success && res.data?.dataUrl) {
          // Provide image block if base64 available, plus metadata
          const base64Data = res.data.dataUrl.replace(/^data:image\/[a-z]+;base64,/, "");
          sendMcpResponse(id, {
            content: [
              {
                type: "image",
                data: base64Data,
                mimeType: "image/png",
              },
              {
                type: "text",
                text: `Captured frame at ${res.data.currentTime?.toFixed(2)}s. Aspect: ${res.data.aspectRatio}. Active clip: ${res.data.activeClipName || "None"}.`,
              },
            ],
          });
        } else {
          sendMcpResponse(id, {
            content: [{ type: "text", text: res?.success ? `Frame captured.` : `Capture notice: ${res?.error || "Editor canvas rendered."}` }],
          });
        }
        return;
      }

      if (toolName === "add_text_or_caption") {
        const res = await sendToEditor("ADD_TEXT", args);
        sendMcpResponse(id, {
          content: [{ type: "text", text: res?.success ? `Text block added: "${args.text}".` : `Failed: ${res?.error}` }],
          isError: !res?.success,
        });
        return;
      }

      sendMcpResponse(id, null, { code: -32601, message: `Tool not found: ${toolName}` });
    } catch (err) {
      sendMcpResponse(id, {
        content: [{ type: "text", text: `Execution error: ${err.message}` }],
        isError: true,
      });
    }
  }
});
