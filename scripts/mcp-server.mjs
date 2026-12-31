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
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { MediaCacheDb } from "./media-aggregator/cache-db.mjs";
import { searchUnifiedMedia, downloadAndRecordAsset } from "./media-aggregator/aggregator.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_PACK_DIR = path.resolve(__dirname, "..", "skills", "loupe");

function loadLoupeSkillsPack() {
  try {
    const manifestRaw = fs.readFileSync(path.join(SKILLS_PACK_DIR, "manifest.json"), "utf-8");
    const manifest = JSON.parse(manifestRaw);
    const list = Array.isArray(manifest?.skills) ? manifest.skills : [];
    return list.map((s) => {
      let content = "";
      try {
        content = fs.readFileSync(path.join(SKILLS_PACK_DIR, s.file), "utf-8");
      } catch {
        content = "";
      }
      return { ...s, content };
    });
  } catch {
    return [];
  }
}

const execFileAsync = promisify(execFile);

const REPO_LOUPE_DIR = path.resolve(__dirname, "..", ".loupe");

/**
 * The .loupe bundle the editor has open. The editor reports it in STATE_UPDATE
 * (Tauri: <customDir>/<projectId>.loupe, browser dev: the Vite plugin's root).
 * LOUPE_BUNDLE_DIR overrides it for headless use; the repo .loupe is the last resort.
 */
function getActiveBundleDir() {
  const fromEditor = latestEditorState?.bundleDir;
  if (typeof fromEditor === "string" && fromEditor.trim()) return path.resolve(fromEditor.trim());
  const fromEnv = process.env.LOUPE_BUNDLE_DIR;
  if (fromEnv && fromEnv.trim()) return path.resolve(fromEnv.trim());
  return REPO_LOUPE_DIR;
}

/**
 * A relay-mode process never receives STATE_UPDATE, so before touching the
 * bundle it asks the primary bridge which bundle the editor has open.
 */
async function syncBundleDirFromEditor() {
  if (!isRelayMode) return;
  const res = await sendToEditor("GET_STATE", {}, 3000);
  if (res?.success && res.data && typeof res.data === "object") {
    latestEditorState = { ...latestEditorState, ...res.data };
  }
}

let _mediaCacheDb = null;
let _mediaCacheDbPath = null;
function getMediaCacheDb() {
  const dbPath = path.join(getActiveBundleDir(), "cache", "media_aggregator.sqlite");
  if (_mediaCacheDb && _mediaCacheDbPath === dbPath) return _mediaCacheDb;
  if (_mediaCacheDb) _mediaCacheDb.close();
  _mediaCacheDb = new MediaCacheDb(dbPath);
  _mediaCacheDbPath = dbPath;
  return _mediaCacheDb;
}
let _runtimeStockKeys = {};
function getEffectiveStockKeys(override = {}) {
  return {
    pexelsApiKey: override.pexelsApiKey || _runtimeStockKeys.pexelsApiKey || process.env.PEXELS_API_KEY,
    pixabayApiKey: override.pixabayApiKey || _runtimeStockKeys.pixabayApiKey || process.env.PIXABAY_API_KEY,
    coverrApiKey: override.coverrApiKey || _runtimeStockKeys.coverrApiKey || process.env.COVERR_API_KEY,
    unsplashAccessKey: override.unsplashAccessKey || _runtimeStockKeys.unsplashAccessKey || process.env.UNSPLASH_ACCESS_KEY,
    freesoundApiKey: override.freesoundApiKey || _runtimeStockKeys.freesoundApiKey || process.env.FREESOUND_API_KEY,
    jamendoClientId: override.jamendoClientId || _runtimeStockKeys.jamendoClientId || process.env.JAMENDO_CLIENT_ID,
    lotsOfSoundsApiKey: override.lotsOfSoundsApiKey || _runtimeStockKeys.lotsOfSoundsApiKey || process.env.LOS_API_KEY,
    nasaApiKey: override.nasaApiKey || _runtimeStockKeys.nasaApiKey || process.env.NASA_API_KEY,
  };
}
function getLoupeMediaDir() {
  const dir = path.join(getActiveBundleDir(), "media");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const BRIDGE_ONLY_MODE = process.argv.includes("--bridge-only");
const BRIDGE_PORT = Number(process.env.LOUPE_MCP_BRIDGE_PORT) || 9876;
const PROTOCOL_VERSION = "2024-11-05";
const SERVER_NAME = "loupe-studio";
const SERVER_VERSION = "1.0.0";

function readExistingBridgeToken() {
  try {
    return fs.readFileSync(path.join(os.homedir(), ".loupe", "mcp-bridge.token"), "utf-8").trim();
  } catch {
    return "";
  }
}

const MCP_BRIDGE_TOKEN =
  process.env.LOUPE_MCP_TOKEN ||
  process.env.FILMCRAFT_MCP_TOKEN ||
  crypto.randomBytes(32).toString("hex");

function persistBridgeToken(token) {
  try {
    const tokenDir = path.join(os.homedir(), ".loupe");
    fs.mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(tokenDir, "mcp-bridge.token"), token, {
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

let isRelayMode = false;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    /^https?:\/\/tauri\.localhost(:\d+)?$/i.test(origin) ||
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
  const origin = req.headers["origin"] || "*";
  if (req.url?.startsWith("/stock-")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "POST") {
      let rawBody = "";
      req.on("data", (chunk) => {
        rawBody += chunk;
        if (rawBody.length > 5 * 1024 * 1024) req.destroy();
      });
      req.on("end", async () => {
        try {
          const body = JSON.parse(rawBody || "{}");
          const cacheDb = getMediaCacheDb();
          if (req.url === "/stock-local") {
            const assets = cacheDb.searchDownloadedAssets(
              String(body.query || ""),
              Array.isArray(body.categories) ? body.categories : [],
              Number(body.limit || 30)
            );
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, assets }));
            return;
          }
          if (req.url === "/stock-config") {
            if (body.keys && typeof body.keys === "object") {
              _runtimeStockKeys = { ..._runtimeStockKeys, ...body.keys };
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            return;
          }
          if (req.url === "/stock-search") {
            const result = await searchUnifiedMedia({
              query: String(body.query || ""),
              categories: Array.isArray(body.categories) ? body.categories : ["video", "music", "sound_effects", "images"],
              commercialOnly: body.commercialOnly !== false,
              limit: Number(body.limit || 60),
              page: Number(body.page || 1),
              keys: getEffectiveStockKeys(body.keys || {}),
              cacheDb,
            });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, ...result }));
            return;
          }
          if (req.url === "/stock-import") {
            const asset = body.asset || cacheDb.getAssetById(String(body.id || ""));
            if (!asset) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: false, error: "Asset not found" }));
              return;
            }
            const dl = await downloadAndRecordAsset({
              asset,
              targetDir: getLoupeMediaDir(),
              cacheDb,
            });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, asset, ...dl }));
            return;
          }
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
          return;
        }
      });
      return;
    }
  }
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", editorConnected: !!activeEditorSocket }));
    return;
  }
  if (req.url === "/bridge-rpc" && req.method === "POST") {
    const headerToken = String(req.headers["x-loupe-token"] || "");
    if (!timingSafeTokenMatch(headerToken)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: "Unauthorized" }));
      return;
    }
    let rawBody = "";
    req.on("data", (chunk) => {
      rawBody += chunk;
      if (rawBody.length > 10 * 1024 * 1024) req.destroy();
    });
    req.on("end", async () => {
      try {
        const { action, payload = {}, timeoutMs = 10000 } = JSON.parse(rawBody || "{}");
        const result = await sendToEditor(action, payload, timeoutMs);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: false, error: err?.message || "Invalid RPC body" }));
      }
    });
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

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    if (BRIDGE_ONLY_MODE) {
      logErr(`[MCP Bridge] Port ${BRIDGE_PORT} already in use; existing bridge stays active.`);
      process.exit(0);
    }
    isRelayMode = true;
    logErr(`[MCP Bridge] Port ${BRIDGE_PORT} already in use; relaying MCP calls to primary bridge.`);
    return;
  }
  logErr(`[MCP Bridge] Server error: ${err?.message || err}`);
});

server.listen(BRIDGE_PORT, "127.0.0.1", () => {
  persistBridgeToken(MCP_BRIDGE_TOKEN);
  logErr(`[MCP Bridge] Bridge server listening on ws://127.0.0.1:${BRIDGE_PORT}`);
});

function logErr(msg) {
  process.stderr.write(`${msg}\n`);
}

function sendToEditor(action, payload = {}, timeoutMs = 10000) {
  if (isRelayMode) {
    const token = readExistingBridgeToken() || MCP_BRIDGE_TOKEN;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs + 2000);
    return fetch(`http://127.0.0.1:${BRIDGE_PORT}/bridge-rpc`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-loupe-token": token,
      },
      body: JSON.stringify({ action, payload, timeoutMs }),
      signal: controller.signal,
    })
      .then((r) => r.json())
      .catch((err) => ({
        success: false,
        error: `MCP bridge relay error: ${err?.message || err}`,
      }))
      .finally(() => clearTimeout(timer));
  }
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
    }, timeoutMs);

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
        fontFamily: { type: "string", description: "Optional font family id (e.g. 'Inter', 'dm-serif-display', 'bebas-neue', 'anton', 'permanent-marker')" },
        color: { type: "string", description: "Text color hex (e.g. #ffffff)" },
        position: { type: "string", enum: ["top", "center", "bottom"], description: "Vertical placement preset (defaults to center if x/y given, else bottom)" },
        x: { type: "number", description: "Optional horizontal offset from stage center (reference px)" },
        y: { type: "number", description: "Optional vertical offset from stage center (reference px)" },
        animationIn: { type: "string", description: "Optional entrance animation preset (e.g. 'fade', 'pop-in', 'cinematic-rise', 'slam')" },
        animationOut: { type: "string", description: "Optional exit animation preset (e.g. 'fade', 'none')" },
        behindSubject: { type: "boolean", description: "If true, positions text behind the speaker/person using AI matting" },
      },
      required: ["text"],
    },
  },
  {
    name: "apply_stage_grid",
    description: "Apply a multi-camera / split-screen Stage Grid layout preset (e.g. 'basic-2col', 'split-hero-left', 'split-hero-right', 'basic-3col', 'basic-2x2', 'split-pip-br', 'split-70-30', 'basic-2row') to the timeline.",
    inputSchema: {
      type: "object",
      properties: {
        presetId: {
          type: "string",
          description: "Stage grid preset ID (e.g. 'basic-2col', 'split-hero-left', 'split-pip-br', 'basic-2x2')",
        },
        duration: {
          type: "number",
          minimum: 0.5,
          description: "Optional duration in seconds for the stage composition node",
        },
      },
      required: ["presetId"],
    },
  },
  {
    name: "apply_camera_motion",
    description: "Apply a cinematic camera motion preset (push-in, pull-out, pan, Ken Burns, handheld drift) to the selected or targeted clip.",
    inputSchema: {
      type: "object",
      properties: {
        presetId: {
          type: "string",
          description: "Camera motion preset ID (e.g. 'push-in', 'pull-out', 'pan-left', 'pan-right', 'ken-burns-up', 'handheld-drift')",
        },
        startTime: { type: "number", description: "Optional start time offset in seconds" },
        duration: { type: "number", minimum: 0.1, description: "Optional motion duration in seconds" },
        easing: {
          type: "string",
          enum: ["linear", "ease-in", "ease-out", "ease-in-out"],
          description: "Easing curve for the motion",
        },
        intensity: {
          type: "number",
          minimum: 0,
          maximum: 100,
          description: "Motion intensity (0-100)",
        },
      },
      required: ["presetId"],
    },
  },
  {
    name: "reorder_clips",
    description: "Reorder timeline clips sequentially according to an ordered array of clip IDs.",
    inputSchema: {
      type: "object",
      properties: {
        order: {
          type: "array",
          items: { type: "string" },
          description: "Ordered list of clip IDs defining the new sequence",
        },
        startOffset: {
          type: "number",
          minimum: 0,
          description: "Optional timeline start offset in seconds (default 0)",
        },
      },
      required: ["order"],
    },
  },
  {
    name: "review_timeline",
    description: "Analyze the live timeline state for pacing gaps (> 1.5s), overlapping clips, and missing color grades or camera motion, returning a structured JSON quality score and suggested fixes.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "export_nle_timeline",
    description: "Generate a CMX3600 EDL, Final Cut Pro FCPXML, or YouTube Chapters string directly from the current timeline state.",
    inputSchema: {
      type: "object",
      properties: {
        format: {
          type: "string",
          enum: ["edl", "fcpxml", "chapters"],
          description: "NLE interchange or chapter format",
        },
        fps: { type: "number", minimum: 1, maximum: 120, description: "Timebase FPS (default 30)" },
        title: { type: "string", description: "Project/sequence title" },
      },
      required: ["format"],
    },
  },
  {
    name: "qc_media_file",
    description: "Run headless FFprobe + FFmpeg quality control (EBU R128 loudness, true peak dBTP, blackdetect, silencedetect) on an exported media file.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Absolute path to the exported MP4/MOV/WebM file" },
        targetLufs: { type: "number", description: "Target integrated loudness in LUFS (default -14)" },
      },
      required: ["filePath"],
    },
  },
  {
    name: "inspect_bundle",
    description: "Inspect the self-contained .loupe project bundle structure, registered directories, timeline.tsx, timeline.d.ts, and AGENTS.md.",
    inputSchema: {
      type: "object",
      properties: {
        includeSource: { type: "boolean", description: "Include timeline.tsx source in response" },
      },
    },
  },
  {
    name: "source_print",
    description: "Serialize the live editor timeline into declarative JSX/TSX (timeline.tsx) for inspection and direct editing.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "source_apply",
    description: "Parse and apply an edited timeline.tsx JSX/TSX document back onto the live editor timeline.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "Full timeline.tsx JSX/TSX source" },
      },
      required: ["source"],
    },
  },
  {
    name: "verify_timeline",
    description: "Run structural quality verification (gaps, offscreen overlays, empty text, short durations) on the live timeline.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "inspect_frame",
    description: "Capture a live video frame from the editor preview at the given timestamp (or current playhead) for visual inspection.",
    inputSchema: {
      type: "object",
      properties: {
        time: { type: "number", description: "Timestamp in seconds (defaults to current playhead)" },
      },
    },
  },
  {
    name: "list_agent_tools",
    description: "List all internal Loupe agent tools (including macro tools and registries) available via call_agent_tool.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "call_agent_tool",
    description: "Execute any internal Loupe agent tool by name with JSON arguments against the live editor state.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Tool name from list_agent_tools" },
        arguments: { type: "object", description: "Tool arguments object" },
      },
      required: ["name"],
    },
  },
  {
    name: "list_skill_packs",
    description: "List all loaded Loupe Skill Packs (documentary-depth, animated-story-kit, 2d-whiteboard-explainer, ppt-deck-motion, 3d-product-showcase, podcast-social-clips, rea-video-overlays), their palettes, and scene template IDs.",
    inputSchema: {
      type: "object",
      properties: {
        skillId: { type: "string", description: "Optional Skill Pack ID filter" },
      },
    },
  },
  {
    name: "add_scene_node",
    description: "Add a universal Scene node (2D canvas, SVG, 3D, or GLSL) instantiated from a Skill Pack templateId or custom props onto the Scene track.",
    inputSchema: {
      type: "object",
      properties: {
        templateId: { type: "string" },
        name: { type: "string" },
        trackId: { type: "string" },
        start: { type: "number" },
        duration: { type: "number" },
        mode: { type: "string", enum: ["overlay", "slide", "panel", "background"] },
        renderer: { type: "string", enum: ["svg-canvas", "canvas-2d", "three-3d", "glsl"] },
        props: { type: "object" },
        theme: { type: "object" },
        codeOverride: { type: "string" },
      },
    },
  },
  {
    name: "update_scene_node",
    description: "Patch props, theme, mode, or codeOverride on an existing Scene clip.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        mode: { type: "string", enum: ["overlay", "slide", "panel", "background"] },
        props: { type: "object" },
        theme: { type: "object" },
        codeOverride: { type: "string" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "upgrade_scene_node",
    description: "Upgrade a Scene node's schemaVersion and template defaults non-destructively while preserving instance props and codeOverride.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "save_scene_template",
    description: "Save an existing Scene clip into the reusable Scene Template library.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        templateId: { type: "string" },
        name: { type: "string" },
        category: { type: "string" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "replace_clip_media",
    description: "Replace the source media on one clip or all reference clips while preserving cuts, effects, color grades, motion presets, captions, and scene overlays. Never use this to swap timeline edits with a pre-rendered/baked montage .mp4.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        oldUrlOrPath: { type: "string" },
        newUrl: { type: "string" },
        newFilePath: { type: "string" },
        newName: { type: "string" },
        newDuration: { type: "number" },
      },
    },
  },
  {
    name: "import_video_url",
    description: "Download a reference video or Instagram/YouTube/TikTok Reel URL to a local MP4 using yt-dlp so REA can analyze and recreate it.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Video or reel URL to download" },
        outputDir: { type: "string", description: "Optional destination directory (defaults to active project media/ or temp folder)" },
        filename: { type: "string", description: "Optional output filename without extension" },
        cookiesFromBrowser: { type: "string", description: "Optional browser name for gated links (e.g. chrome, safari)" },
      },
      required: ["url"],
    },
  },
  {
    name: "begin_edit_session",
    description: "Start an isolated OpenChatCut-style edit session (manual or auto approvalMode) and return its editSessionId.",
    inputSchema: {
      type: "object",
      properties: {
        clientName: { type: "string", description: "Caller client name" },
        approvalMode: { type: "string", enum: ["manual", "auto"], description: "Approval policy for review_edit_session" },
      },
    },
  },
  {
    name: "review_edit_session",
    description: "Finalize and review an edit session. Auto mode applies immediately if not stale; manual mode marks awaiting_review.",
    inputSchema: {
      type: "object",
      properties: {
        editSessionId: { type: "string", description: "Session ID from begin_edit_session" },
      },
      required: ["editSessionId"],
    },
  },
  {
    name: "get_edit_session",
    description: "Poll status (drafting, awaiting_review, applied, rejected, stale) of an edit session.",
    inputSchema: {
      type: "object",
      properties: {
        editSessionId: { type: "string", description: "Session ID from begin_edit_session" },
      },
      required: ["editSessionId"],
    },
  },
  {
    name: "search_local_library",
    description:
      "Local-first media check: search already-downloaded audio, video, and image assets in .loupe/media/ and the local SQLite index before querying external stock APIs.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional search keywords" },
        categories: {
          type: "array",
          items: { type: "string", enum: ["music", "sound_effects", "video", "images", "textures", "3d_models"] },
        },
        limit: { type: "number", description: "Max results (default 20)" },
      },
    },
  },
  {
    name: "search_stock_media",
    description:
      "Search across key-free and user-keyed stock media providers (Incompetech, Lots of Sounds, Openverse, NASA, Wikimedia Commons, Pexels, Pixabay, Freesound, Jamendo) with 24h SQLite caching. Use after search_local_library if no local asset fits.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query, e.g. 'cinematic whoosh' or 'mountain landscape'" },
        categories: {
          type: "array",
          items: { type: "string", enum: ["music", "sound_effects", "video", "images", "textures", "3d_models"] },
        },
        commercialOnly: { type: "boolean", description: "Filter out non-commercial NC/ND assets (default true)" },
        limit: { type: "number", description: "Max results (default 15)" },
      },
      required: ["query"],
    },
  },
  {
    name: "import_stock_media",
    description:
      "Download a stock media asset by id (from search_stock_media or search_local_library) into .loupe/media/, save its .license.json credit sidecar, and optionally place it on the timeline.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Normalized asset ID returned by search_stock_media" },
        trackId: { type: "string", description: "Optional timeline track ID (e.g. 'v1', 'a1')" },
        startTime: { type: "number", description: "Optional timeline start time in seconds" },
        addToTimeline: { type: "boolean", description: "Insert clip onto timeline after downloading (default true)" },
      },
      required: ["id"],
    },
  },
  {
    name: "suggest_assets",
    description: "Search the Loupe template library (video effects, text effects, text motions, camera motions) and show the user matching cards in the editor, with the best match marked recommended. Returns only the user's pick: {status:'chosen',key,kind,id,name} | 'create_new' | 'custom' | 'none_found' | 'dismissed'. Call this before creating or applying any effect or motion. Waits for the user, up to 10 minutes.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Short search words, e.g. 'glow' or 'slow zoom'" },
        kinds: { type: "array", items: { type: "string", enum: ["video-effect", "text-effect", "text-motion", "camera-motion"] }, description: "Limit to these kinds" },
        limit: { type: "number", description: "Max cards, 1-6 (default 4)" },
        recommendKey: { type: "string", description: "Optional library key to mark recommended instead of the top match" },
        reason: { type: "string", description: "One short line on why it is recommended" },
        question: { type: "string", description: "Optional card title" },
      },
      required: ["query"],
    },
  },
  {
    name: "transcribe",
    description:
      "Transcribe speech in a video or audio clip using local Whisper, persist the transcript to .loupe/cache/transcripts/, and populate captions/transcript in the Loupe UI.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: {
          type: "string",
          description: "Optional clip ID (defaults to the primary video/audio clip on the timeline)",
        },
      },
    },
  },
  {
    name: "apply_video_effect",
    description:
      "Timeline-first tool: adds or updates a video effect clip directly on the fx1 timeline track (with 1-click Undo history) and selects it in the Effects Inspector. Supports GLSL ES 3.00 fragment shader code, CSS filter fallback, custom paramsSchema sliders, and All/Subject/Background scoping.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Display name for the effect" },
        effectId: { type: "string", description: "Optional preset/custom effect ID" },
        start: { type: "number", description: "Start time in seconds (defaults to playhead)" },
        duration: { type: "number", description: "Duration in seconds (default 2.0)" },
        amount: { type: "number", description: "Effect intensity 0-100 (default 100)" },
        applyTo: { type: "string", enum: ["all", "subject", "background"], description: "Segmentation scope" },
        code: { type: "string", description: "Optional GLSL ES 3.00 fragment shader source" },
        filterCss: { type: "string", description: "Optional CSS filter fallback string" },
        animateInOut: { type: "boolean", description: "Smoothly animate effect intensity on entry and exit" },
        entryDuration: { type: "number", description: "Entry animation duration in seconds (default 0.8)" },
        exitDuration: { type: "number", description: "Exit animation duration in seconds (default 0.6)" },
        parameters: { type: "object", description: "Initial parameter values" },
        paramsSchema: { type: "array", items: { type: "object" }, description: "Custom slider definitions ({ key, label, min, max, step, unit, defaultValue })" },
      },
      required: ["name"],
    },
  },
  {
    name: "open_ai_playground",
    description:
      "Open a non-destructive AI Playground staging session after user approval (Interactive Mode only; blocked in Auto Mode). Never modifies timeline.tsx or .loupe/library/ until committed. For video-effect drafts, design custom paramsSchema controls and initial parameters tailored to the requested effect, plus clean code and a matching previewState.filterCss.",
    inputSchema: {
      type: "object",
      properties: {
        assetType: { type: "string", enum: ["video-effect", "text-effect", "text-motion", "camera-motion", "color-grade", "caption-style", "transition", "template"] },
        name: { type: "string", description: "Display name for the staged draft" },
        description: { type: "string", description: "Short summary of what this draft does" },
        targetClipId: { type: "string", description: "Optional target clip ID" },
        assetId: { type: "string", description: "Optional existing/draft asset ID" },
        code: { type: "string", description: "Optional shader/JS/CSS code for custom effects" },
        parameters: { type: "object", description: "Initial effect-specific parameter values" },
        paramsSchema: { type: "array", items: { type: "object" }, description: "Interactive parameter controls (slider, toggle, select, number)" },
        previewState: { type: "object", description: "Preview CSS filter ({ filterCss }) and optional overlay metadata" },
      },
      required: ["assetType", "name"],
    },
  },
  {
    name: "update_playground_draft",
    description: "Update an active temporary AI Playground draft with new parameters, code, or AI tweaks and push a new draft version.",
    inputSchema: {
      type: "object",
      properties: {
        draftId: { type: "string", description: "Active Playground draftId" },
        name: { type: "string" },
        description: { type: "string" },
        code: { type: "string" },
        parameters: { type: "object" },
        previewState: { type: "object" },
        label: { type: "string", description: "Optional version label (e.g. 'Warmer glow')" },
      },
      required: ["draftId"],
    },
  },
  {
    name: "ToolSearch",
    description: "Search and activate Loupe internal editor tools on demand by keyword.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query for matching tools" },
        limit: { type: "number", description: "Max tools to return (default 10)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_beats",
    description: "Detects beat timestamps, beat strengths, and estimated tempo from an audio or video clip's waveform.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip ID, short ID (e.g. a1, c1), or clip name" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "get_audio_stats",
    description: "Analyzes clip audio energy (0-100), silence regions, detected beats, and waveform availability.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip ID, short ID (e.g. a1, c1), or clip name" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "find_dead_air",
    description: "Finds silent/dead-air segments on a clip from waveform peaks.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip ID, short ID, or clip name" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "find_filler_and_flubs",
    description: "Finds filler words (um, uh, like) and repeated/flubbed takes via local Whisper transcription.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip ID, short ID, or clip name" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "detect_scenes",
    description: "Detects visual scene boundaries in a video clip.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip ID, short ID, or clip name" },
      },
      required: ["clipId"],
    },
  },
  {
    name: "beat_sync_cuts",
    description: "Builds a beat-synced montage by splitting/trimming visual clips to detected music beats with an optional cut-density profile.",
    inputSchema: {
      type: "object",
      properties: {
        musicClipId: { type: "string", description: "Optional audio/music clip ID (defaults to first audio clip)" },
        density: { type: "string", enum: ["sparse", "medium", "dense"], description: "Target cut density" },
      },
    },
  },
  {
    name: "set_background_matte",
    description: "Controls AI background removal/cutout matte, edge refinement, and independent scoped mask brush strokes (scope: 'matte' | 'text' | 'effect') on a video or image clip.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string", description: "Clip ID, short ID, or clip name" },
        enabled: { type: "boolean", description: "Enable or disable background matte" },
        outputMode: { type: "string", enum: ["cutout", "erase-subject", "foreground-behind", "manual"] },
        edgeRefinement: { type: "number", minimum: 0, maximum: 1 },
        edgeFeather: { type: "number", minimum: 0, maximum: 1 },
        edgeShift: { type: "number", minimum: -1, maximum: 1 },
        hairDetail: { type: "number", minimum: 0, maximum: 1 },
        spillRemoval: { type: "number", minimum: 0, maximum: 1 },
        clearScope: { type: "string", enum: ["matte", "text", "effect", "all"] },
        strokes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["add", "remove", "restore"] },
              scope: { type: "string", enum: ["matte", "text", "effect"] },
              points: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"] } },
              radius: { type: "number" },
              softness: { type: "number" },
              timeRange: { type: "array", items: { type: "number" }, description: "Optional [startSec, endSec] source time window" },
            },
            required: ["mode", "points"],
          },
        },
      },
      required: ["clipId", "enabled"],
    },
  },
];

// 3. Headless Analysis, NLE Export & Media QC Helpers
async function fetchLiveTimelineState() {
  const stateRes = await sendToEditor("GET_STATE");
  return stateRes?.success && stateRes.data ? stateRes.data : latestEditorState;
}

function hasColorGradeApplied(clip) {
  const g = clip?.colorGrade;
  if (!g || g.enabled === false) return false;
  if (g.lutName && g.lutName !== "None") return true;
  const numericFields = [
    "exposure",
    "brightness",
    "contrast",
    "highlights",
    "shadows",
    "temperature",
    "tint",
    "saturation",
    "vibrance",
  ];
  return numericFields.some((k) => typeof g[k] === "number" && Math.abs(g[k]) > 0.001);
}

function hasCameraMotionApplied(clip) {
  if (clip?.cameraMotion || clip?.cameraMotionId || clip?.motionPreset) return true;
  const t = clip?.transform;
  if (!t) return false;
  return (
    (typeof t.scale === "number" && Math.abs(t.scale - 1) > 0.01) ||
    (typeof t.positionX === "number" && Math.abs(t.positionX) > 0.01) ||
    (typeof t.positionY === "number" && Math.abs(t.positionY) > 0.01) ||
    (typeof t.rotation === "number" && Math.abs(t.rotation) > 0.01)
  );
}

function analyzeTimelineState(state) {
  const clips = Array.isArray(state?.clips) ? state.clips : [];
  if (clips.length === 0) {
    return {
      score: 0,
      clipCount: 0,
      totalDuration: 0,
      summary: { gaps: 0, overlaps: 0, missingColorCount: 0, missingMotionCount: 0 },
      issues: [{ type: "empty_timeline", severity: "high", message: "Timeline has no clips." }],
      suggestedFixes: [{ tool: "get_timeline_state", reason: "Add media clips to the timeline first." }],
    };
  }

  const byTrack = new Map();
  let maxEnd = 0;
  for (const c of clips) {
    const start = Number(c.start) || 0;
    const duration = Number(c.duration) || 0;
    if (start + duration > maxEnd) maxEnd = start + duration;
    const trackId = c.trackId || (c.type === "audio" ? "a1" : "v1");
    if (!byTrack.has(trackId)) byTrack.set(trackId, []);
    byTrack.get(trackId).push(c);
  }

  const issues = [];
  const suggestedFixes = [];
  let gaps = 0;
  let overlaps = 0;
  let missingColorCount = 0;
  let missingMotionCount = 0;

  for (const [trackId, trackClips] of byTrack.entries()) {
    const sorted = [...trackClips].sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      const currStart = Number(curr.start) || 0;
      const currDur = Number(curr.duration) || 0;

      if (i > 0) {
        const prev = sorted[i - 1];
        const prevEnd = (Number(prev.start) || 0) + (Number(prev.duration) || 0);
        const delta = currStart - prevEnd;
        if (delta > 1.5) {
          gaps++;
          const gapSec = Number(delta.toFixed(2));
          issues.push({
            type: "gap",
            severity: "medium",
            trackId,
            startTime: Number(prevEnd.toFixed(2)),
            endTime: Number(currStart.toFixed(2)),
            duration: gapSec,
            message: `Dead-air gap of ${gapSec}s on track ${trackId} between "${prev.name || prev.id}" and "${curr.name || curr.id}".`,
          });
          suggestedFixes.push({
            tool: "ripple_delete_range",
            arguments: { startTime: Number(prevEnd.toFixed(2)), endTime: Number(currStart.toFixed(2)) },
            reason: `Remove ${gapSec}s gap on track ${trackId}`,
          });
        } else if (delta < -0.01) {
          overlaps++;
          const overlapSec = Number(Math.abs(delta).toFixed(2));
          issues.push({
            type: "overlap",
            severity: "high",
            trackId,
            clipId: curr.id,
            overlapSeconds: overlapSec,
            message: `Clip "${curr.name || curr.id}" overlaps "${prev.name || prev.id}" by ${overlapSec}s on track ${trackId}.`,
          });
          suggestedFixes.push({
            tool: "reorder_clips",
            arguments: { order: sorted.map((c) => c.id), startOffset: 0 },
            reason: `Resolve ${overlapSec}s overlap on track ${trackId}`,
          });
        }
      }

      if (curr.type !== "audio" && curr.type !== "text") {
        if (!hasColorGradeApplied(curr)) {
          missingColorCount++;
          issues.push({
            type: "missing_color_grade",
            severity: "low",
            clipId: curr.id,
            message: `Clip "${curr.name || curr.id}" has no color grade or LUT applied.`,
          });
          suggestedFixes.push({
            tool: "apply_color_grade",
            arguments: { clipId: curr.id, presetName: "Cinematic" },
            reason: `Enhance visual tone on "${curr.name || curr.id}"`,
          });
        }
        if (!hasCameraMotionApplied(curr)) {
          missingMotionCount++;
          issues.push({
            type: "missing_camera_motion",
            severity: "low",
            clipId: curr.id,
            message: `Clip "${curr.name || curr.id}" is static (no camera motion or transform keyframes).`,
          });
          suggestedFixes.push({
            tool: "apply_camera_motion",
            arguments: { presetId: "push-in", startTime: currStart, duration: Math.min(currDur, 4) },
            reason: `Add subtle motion to "${curr.name || curr.id}"`,
          });
        }
      }
    }
  }

  const rawScore = 100 - overlaps * 15 - gaps * 10 - missingColorCount * 5 - missingMotionCount * 3;
  const score = Math.max(0, Math.min(100, rawScore));

  return {
    score,
    clipCount: clips.length,
    totalDuration: Number((state?.totalDuration || state?.duration || maxEnd).toFixed(2)),
    summary: { gaps, overlaps, missingColorCount, missingMotionCount },
    issues,
    suggestedFixes,
  };
}

function formatTimecode(seconds, fps = 30) {
  const safeSec = Math.max(0, Number(seconds) || 0);
  const totalFrames = Math.round(safeSec * fps);
  const frames = totalFrames % fps;
  const totalWholeSec = Math.floor(totalFrames / fps);
  const secs = totalWholeSec % 60;
  const mins = Math.floor(totalWholeSec / 60) % 60;
  const hrs = Math.floor(totalWholeSec / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

function formatChapterTimestamp(seconds) {
  const totalSec = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function generateNleExport(state, format, fps = 30, title = "Loupe Timeline") {
  const clips = [...(Array.isArray(state?.clips) ? state.clips : [])].sort(
    (a, b) => (Number(a.start) || 0) - (Number(b.start) || 0)
  );

  if (format === "edl") {
    const lines = [`TITLE: ${title}`, "FCM: NON-DROP FRAME", ""];
    clips.forEach((clip, idx) => {
      const ev = String(idx + 1).padStart(3, "0");
      const reel = (clip.name || clip.id || "AX")
        .replace(/[^A-Za-z0-9_]/g, "")
        .slice(0, 8)
        .padEnd(8, " ")
        .toUpperCase();
      const trackCode = clip.type === "audio" ? "A" : "V";
      const srcIn = Number(clip.sourceIn ?? clip.offset ?? 0);
      const dur = Number(clip.duration) || 0;
      const recIn = Number(clip.start) || 0;
      lines.push(
        `${ev}  ${reel} ${trackCode.padEnd(5, " ")} C        ${formatTimecode(srcIn, fps)} ${formatTimecode(srcIn + dur, fps)} ${formatTimecode(recIn, fps)} ${formatTimecode(recIn + dur, fps)}`
      );
      lines.push(`* FROM CLIP NAME: ${clip.name || clip.id}`);
      lines.push("");
    });
    return lines.join("\n");
  }

  if (format === "fcpxml") {
    const frameDur = `100/${Math.round(fps * 100)}s`;
    const totalDur = clips.reduce((max, c) => Math.max(max, (Number(c.start) || 0) + (Number(c.duration) || 0)), 0);
    const assetsXml = clips
      .map(
        (c, i) =>
          `    <asset id="r${i + 2}" name="${escapeXml(c.name || c.id)}" src="${escapeXml(c.filePath ? `file://${c.filePath}` : `file:///tmp/${c.id}.mp4`)}" start="0s" duration="${(Number(c.duration) || 0).toFixed(3)}s" hasVideo="${c.type === "audio" ? "0" : "1"}" hasAudio="1"/>`
      )
      .join("\n");
    const spineXml = clips
      .map(
        (c, i) =>
          `          <asset-clip name="${escapeXml(c.name || c.id)}" ref="r${i + 2}" offset="${(Number(c.start) || 0).toFixed(3)}s" start="${(Number(c.sourceIn ?? c.offset ?? 0)).toFixed(3)}s" duration="${(Number(c.duration) || 0).toFixed(3)}s"/>`
      )
      .join("\n");
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<!DOCTYPE fcpxml>",
      '<fcpxml version="1.10">',
      "  <resources>",
      `    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="${frameDur}" width="1920" height="1080"/>`,
      assetsXml,
      "  </resources>",
      "  <library>",
      `    <event name="${escapeXml(title)}">`,
      `      <project name="${escapeXml(title)}">`,
      `        <sequence format="r1" duration="${totalDur.toFixed(3)}s">`,
      "          <spine>",
      spineXml,
      "          </spine>",
      "        </sequence>",
      "      </project>",
      "    </event>",
      "  </library>",
      "</fcpxml>",
    ].join("\n");
  }

  // YouTube chapters
  const videoClips = clips.filter((c) => c.type !== "audio");
  const chapterSource = videoClips.length > 0 ? videoClips : clips;
  if (chapterSource.length === 0) return "00:00 Intro";
  const lines = chapterSource.map((c) => `${formatChapterTimestamp(c.start)} ${c.name || c.id}`);
  if (!lines[0].startsWith("00:00") && !lines[0].startsWith("0:00:00")) {
    lines.unshift("00:00 Intro");
  }
  return lines.join("\n");
}

async function runMediaQc(filePath, targetLufs = -14) {
  if (!filePath || typeof filePath !== "string") {
    throw new Error("filePath is required.");
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`Media file not found: ${filePath}`);
  }

  const { stdout: probeOut } = await execFileAsync(
    "ffprobe",
    ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", filePath],
    { maxBuffer: 5 * 1024 * 1024 }
  );
  const probe = JSON.parse(probeOut || "{}");
  const streams = Array.isArray(probe.streams) ? probe.streams : [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  const audioStream = streams.find((s) => s.codec_type === "audio");
  const durationSec = probe.format?.duration ? Number(probe.format.duration) : null;

  const { stderr: ffErr } = await execFileAsync(
    "ffmpeg",
    [
      "-hide_banner",
      "-nostats",
      "-i",
      filePath,
      "-af",
      "ebur128=peak=true,silencedetect=noise=-50dB:d=1.5",
      "-vf",
      "blackdetect=d=0.5:pix_th=0.10",
      "-f",
      "null",
      "-",
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );

  const lufsMatches = [...ffErr.matchAll(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)];
  const integratedLufs = lufsMatches.length > 0 ? Number(lufsMatches[lufsMatches.length - 1][1]) : null;

  const peakMatches = [...ffErr.matchAll(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/g)];
  const truePeakDbtp = peakMatches.length > 0 ? Number(peakMatches[peakMatches.length - 1][1]) : null;

  const blackRanges = [...ffErr.matchAll(/black_start:(\d+(?:\.\d+)?)\s+black_end:(\d+(?:\.\d+)?)\s+black_duration:(\d+(?:\.\d+)?)/g)].map(
    (m) => ({ start: Number(m[1]), end: Number(m[2]), duration: Number(m[3]) })
  );

  const silenceStarts = [...ffErr.matchAll(/silence_start:\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  const silenceEnds = [...ffErr.matchAll(/silence_end:\s*(\d+(?:\.\d+)?)\s*\|\s*silence_duration:\s*(\d+(?:\.\d+)?)/g)].map((m) => ({
    end: Number(m[1]),
    duration: Number(m[2]),
  }));
  const silenceRanges = silenceEnds.map((e, i) => ({
    start: silenceStarts[i] ?? Math.max(0, Number((e.end - e.duration).toFixed(3))),
    end: e.end,
    duration: e.duration,
  }));

  const issues = [];
  if (integratedLufs !== null && Math.abs(integratedLufs - targetLufs) > 2.0) {
    issues.push(
      `Integrated loudness ${integratedLufs} LUFS deviates from target ${targetLufs} LUFS by > 2.0 LU.`
    );
  }
  if (truePeakDbtp !== null && truePeakDbtp > -1.0) {
    issues.push(`True peak ${truePeakDbtp} dBTP exceeds -1.0 dBTP broadcast ceiling.`);
  }
  if (blackRanges.length > 0) {
    issues.push(`Detected ${blackRanges.length} black frame segment(s).`);
  }
  if (silenceRanges.length > 0) {
    issues.push(`Detected ${silenceRanges.length} extended silence segment(s) (>= 1.5s).`);
  }

  return {
    passed: issues.length === 0,
    filePath,
    targetLufs,
    integratedLufs,
    truePeakDbtp,
    blackRanges,
    silenceRanges,
    durationSec,
    videoCodec: videoStream?.codec_name ?? null,
    audioCodec: audioStream?.codec_name ?? null,
    issues,
  };
}

// 4. MCP JSON-RPC Stdio Protocol Handler
const rl = BRIDGE_ONLY_MODE
  ? null
  : readline.createInterface({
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

rl?.on("line", async (line) => {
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
        prompts: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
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

  // List Resources / Prompts backed by portable skills/loupe/ pack
  if (method === "resources/list") {
    const skills = loadLoupeSkillsPack();
    sendMcpResponse(id, {
      resources: skills.map((s) => ({
        uri: `loupe://skills/${s.id}`,
        name: s.name,
        description: s.description,
        mimeType: "text/markdown",
      })),
    });
    return;
  }

  if (method === "resources/read") {
    const uri = String(params?.uri || "");
    const skillId = uri.replace(/^loupe:\/\/skills\//, "");
    const skill = loadLoupeSkillsPack().find((s) => s.id === skillId);
    if (!skill) {
      sendMcpResponse(id, null, { code: -32602, message: `Skill resource not found: ${uri}` });
      return;
    }
    sendMcpResponse(id, {
      contents: [{ uri, mimeType: "text/markdown", text: skill.content }],
    });
    return;
  }

  if (method === "resources/templates/list") {
    sendMcpResponse(id, { resourceTemplates: [] });
    return;
  }

  if (method === "prompts/list") {
    const skills = loadLoupeSkillsPack();
    sendMcpResponse(id, {
      prompts: skills.map((s) => ({
        name: s.id,
        description: s.description,
      })),
    });
    return;
  }

  if (method === "prompts/get") {
    const promptName = String(params?.name || "");
    const skill = loadLoupeSkillsPack().find((s) => s.id === promptName);
    if (!skill) {
      sendMcpResponse(id, null, { code: -32602, message: `Prompt/skill not found: ${promptName}` });
      return;
    }
    sendMcpResponse(id, {
      description: skill.description,
      messages: [
        {
          role: "user",
          content: { type: "text", text: skill.content },
        },
      ],
    });
    return;
  }

  // Call Tool
  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments || {};

    try {
      if (["search_local_library", "search_stock_media", "import_stock_media", "import_video_url"].includes(toolName)) {
        await syncBundleDirFromEditor();
      }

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

      if (toolName === "apply_stage_grid") {
        const res = await sendToEditor("APPLY_STAGE_PRESET", args);
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: res?.success
                ? `Stage grid preset applied: ${res.message || args.presetId}`
                : `Failed to apply stage grid: ${res?.error || "Unknown error"}`,
            },
          ],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "apply_camera_motion") {
        const res = await sendToEditor("APPLY_CAMERA_MOTION", args);
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: res?.success
                ? `Camera motion applied: ${res.message || args.presetId}`
                : `Failed to apply camera motion: ${res?.error || "Unknown error"}`,
            },
          ],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "reorder_clips") {
        const res = await sendToEditor("REORDER_CLIPS", args);
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: res?.success
                ? `Reordered ${Array.isArray(args.order) ? args.order.length : 0} clips.`
                : `Failed to reorder clips: ${res?.error || "Unknown error"}`,
            },
          ],
          isError: !res?.success,
        });
        return;
      }

      if (toolName === "review_timeline") {
        const state = await fetchLiveTimelineState();
        const review = analyzeTimelineState(state);
        sendMcpResponse(id, {
          content: [{ type: "text", text: JSON.stringify(review, null, 2) }],
        });
        return;
      }

      if (toolName === "export_nle_timeline") {
        const state = await fetchLiveTimelineState();
        const format = args.format || "edl";
        const fps = Number(args.fps) || 30;
        const title = args.title || "Loupe Timeline";
        const output = generateNleExport(state, format, fps, title);
        sendMcpResponse(id, {
          content: [{ type: "text", text: output }],
        });
        return;
      }

      if (toolName === "qc_media_file") {
        const qcResult = await runMediaQc(args.filePath, args.targetLufs ?? -14);
        sendMcpResponse(id, {
          content: [{ type: "text", text: JSON.stringify(qcResult, null, 2) }],
        });
        return;
      }

      const bridgeToolMap = {
        inspect_bundle: "INSPECT_BUNDLE",
        source_print: "SOURCE_PRINT",
        source_apply: "SOURCE_APPLY",
        verify_timeline: "VERIFY_TIMELINE",
        inspect_frame: "INSPECT_FRAME",
        list_agent_tools: "LIST_AGENT_TOOLS",
        call_agent_tool: "CALL_AGENT_TOOL",
        begin_edit_session: "BEGIN_EDIT_SESSION",
        review_edit_session: "REVIEW_EDIT_SESSION",
        get_edit_session: "GET_EDIT_SESSION",
        ToolSearch: "TOOL_SEARCH",
        suggest_assets: "SUGGEST_ASSETS",
        open_ai_playground: "OPEN_AI_PLAYGROUND",
        update_playground_draft: "UPDATE_PLAYGROUND_DRAFT",
        apply_video_effect: "APPLY_VIDEO_EFFECT",
        transcribe: "TRANSCRIBE",
      };

      if (toolName === "search_local_library") {
        try {
          const cacheDb = getMediaCacheDb();
          const assets = cacheDb.searchDownloadedAssets(
            String(args?.query || ""),
            Array.isArray(args?.categories) ? args.categories : [],
            Number(args?.limit || 20)
          );
          sendMcpResponse(id, {
            content: [{ type: "text", text: JSON.stringify({ count: assets.length, assets }, null, 2) }],
          });
        } catch (err) {
          sendMcpResponse(id, { isError: true, content: [{ type: "text", text: err?.message || String(err) }] });
        }
        return;
      }

      if (toolName === "search_stock_media") {
        try {
          const cacheDb = getMediaCacheDb();
          const result = await searchUnifiedMedia({
            query: String(args?.query || ""),
            categories: Array.isArray(args?.categories)
              ? args.categories
              : ["video", "music", "sound_effects", "images"],
            commercialOnly: args?.commercialOnly !== false,
            limit: Number(args?.limit || 15),
            keys: getEffectiveStockKeys(),
            cacheDb,
          });
          sendMcpResponse(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          });
        } catch (err) {
          sendMcpResponse(id, { isError: true, content: [{ type: "text", text: err?.message || String(err) }] });
        }
        return;
      }

      if (toolName === "import_stock_media") {
        try {
          const cacheDb = getMediaCacheDb();
          const asset = cacheDb.getAssetById(String(args?.id || ""));
          if (!asset) {
            sendMcpResponse(id, {
              isError: true,
              content: [{ type: "text", text: `Asset "${args?.id}" not found in local index. Run search_stock_media first.` }],
            });
            return;
          }
          const dl = await downloadAndRecordAsset({
            asset,
            targetDir: getLoupeMediaDir(),
            cacheDb,
          });
          // sendToEditor relays through the primary bridge when this process is in
          // relay mode, so never gate on the local socket here.
          let timeline = { requested: args?.addToTimeline !== false, added: false, error: null };
          if (timeline.requested) {
            const isAudio = asset.category === "music" || asset.category === "sound_effects";
            const addRes = await sendToEditor("ADD_CLIP", {
              type: isAudio ? "audio" : asset.category === "images" ? "image" : "video",
              name: asset.title,
              filePath: dl.localPath,
              trackId: args?.trackId || (isAudio ? "a1" : "v1"),
              start: typeof args?.startTime === "number" ? args.startTime : undefined,
              duration: asset.duration || (isAudio ? 8 : 5),
            });
            timeline = {
              requested: true,
              added: Boolean(addRes?.success),
              error: addRes?.success ? null : addRes?.error || "Unknown error adding clip",
            };
          }
          sendMcpResponse(id, {
            content: [{ type: "text", text: JSON.stringify({ imported: true, asset, ...dl, timeline }, null, 2) }],
          });
        } catch (err) {
          sendMcpResponse(id, { isError: true, content: [{ type: "text", text: err?.message || String(err) }] });
        }
        return;
      }

      if (toolName === "import_video_url") {
        const url = String(args?.url ?? "").trim();
        if (!url) {
          sendMcpResponse(id, {
            isError: true,
            content: [{ type: "text", text: "Missing required `url` argument." }],
          });
          return;
        }
        const isWin = process.platform === "win32";
        const localBinDir = path.join(os.homedir(), ".loupe", "bin");
        const localBinPath = path.join(localBinDir, isWin ? "yt-dlp.exe" : "yt-dlp");
        const candidateBins = [
          localBinPath,
          "yt-dlp",
          "/opt/homebrew/bin/yt-dlp",
          "/usr/local/bin/yt-dlp",
        ];
        let ytDlpBin = null;
        for (const bin of candidateBins) {
          try {
            await execFileAsync(bin, ["--version"], { timeout: 3000 });
            ytDlpBin = bin;
            break;
          } catch {
            // try next candidate
          }
        }
        if (!ytDlpBin) {
          try {
            const assetName = isWin
              ? "yt-dlp.exe"
              : process.platform === "darwin"
              ? "yt-dlp_macos"
              : "yt-dlp_linux";
            const dlUrl = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`;
            const resp = await fetch(dlUrl, { redirect: "follow" });
            if (!resp.ok) {
              throw new Error(`HTTP ${resp.status} while downloading ${assetName}`);
            }
            const buf = Buffer.from(await resp.arrayBuffer());
            fs.mkdirSync(localBinDir, { recursive: true });
            fs.writeFileSync(localBinPath, buf);
            if (!isWin) fs.chmodSync(localBinPath, 0o755);
            ytDlpBin = localBinPath;
          } catch (dlErr) {
            sendMcpResponse(id, {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Auto-install of yt-dlp failed: ${dlErr?.message || String(dlErr)}. You can install it manually with \`brew install yt-dlp\` or upload the .mp4 to the Media panel.`,
                },
              ],
            });
            return;
          }
        }
        let resolvedOutDir = args?.outputDir ? path.resolve(String(args.outputDir)) : null;
        if (args?.outputDir && String(args.outputDir).includes("..")) {
          sendMcpResponse(id, {
            isError: true,
            content: [
              {
                type: "text",
                text: `Rejected outputDir "${args.outputDir}": path traversal ("..") is not allowed.`,
              },
            ],
          });
          return;
        }
        if (!resolvedOutDir) {
          // sendToEditor resolves (never throws); a missing editor just yields no bundleDir.
          const bundleInfo = await sendToEditor("INSPECT_BUNDLE", {}, 3000);
          const loc = bundleInfo?.data?.bundleDir ?? latestEditorState.bundleDir;
          if (typeof loc === "string" && loc.trim()) {
            resolvedOutDir = path.join(loc.trim(), "media");
          }
        }
        if (!resolvedOutDir) {
          const cwd = process.cwd();
          if (cwd.endsWith(".loupe") || fs.existsSync(path.join(cwd, "project.json"))) {
            resolvedOutDir = path.join(cwd, "media");
          }
        }
        if (!resolvedOutDir) {
          sendMcpResponse(id, {
            isError: true,
            content: [
              {
                type: "text",
                text: "No active .loupe project folder found. Open a project in Loupe or pass outputDir='<project>.loupe/media' (never save to system temp).",
              },
            ],
          });
          return;
        }
        const destDir = resolvedOutDir;
        fs.mkdirSync(destDir, { recursive: true });
        const stem = args?.filename
          ? String(args.filename).replace(/[^a-z0-9-_]/gi, "_")
          : `rea_${Date.now()}`;
        const outTemplate = path.join(destDir, `${stem}.%(ext)s`);
        const dlArgs = [
          "-f",
          "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
          "--merge-output-format",
          "mp4",
          "--no-playlist",
          "-o",
          outTemplate,
          "--print",
          "after_move:filepath",
        ];
        if (args?.cookiesFromBrowser) {
          dlArgs.push("--cookies-from-browser", String(args.cookiesFromBrowser));
        }
        dlArgs.push(url);
        try {
          const { stdout } = await execFileAsync(ytDlpBin, dlArgs, { timeout: 120000 });
          const downloadedPath = stdout.trim().split("\n").pop()?.trim() || path.join(destDir, `${stem}.mp4`);
          // The download is the primary result; editor registration is reported, not required.
          const imp = await sendToEditor(
            "IMPORT_MEDIA_FILE",
            {
              filePath: downloadedPath,
              name: path.basename(downloadedPath),
              type: "video",
            },
            5000
          );
          const registered = imp?.success ? imp.data : null;
          const registrationError = imp?.success ? null : imp?.error || "Unknown error";
          sendMcpResponse(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  { ok: true, url, filePath: downloadedPath, ytDlpBin, registeredMedia: registered, registrationError },
                  null,
                  2
                ),
              },
            ],
          });
        } catch (err) {
          sendMcpResponse(id, {
            isError: true,
            content: [
              {
                type: "text",
                text: `import_video_url failed: ${err?.message || String(err)}. If the reel is login-gated, pass cookiesFromBrowser (e.g. "chrome" or "safari") or upload the .mp4 manually.`,
              },
            ],
          });
        }
        return;
      }

      const agentForwardedTools = new Set([
        "list_skill_packs",
        "add_scene_node",
        "update_scene_node",
        "upgrade_scene_node",
        "save_scene_template",
        "replace_clip_media",
        "get_beats",
        "get_audio_stats",
        "find_dead_air",
        "find_filler_and_flubs",
        "detect_scenes",
        "beat_sync_cuts",
        "set_background_matte",
      ]);

      if (agentForwardedTools.has(toolName)) {
        const longTimeoutTools = new Set([
          "get_beats",
          "get_audio_stats",
          "find_dead_air",
          "find_filler_and_flubs",
          "beat_sync_cuts",
        ]);
        // MCP tool names that differ from the editor's agent tool catalog.
        const agentToolName = { set_background_matte: "set_clip_matte" }[toolName] ?? toolName;
        const res = await sendToEditor(
          "CALL_AGENT_TOOL",
          { name: agentToolName, arguments: args ?? {} },
          longTimeoutTools.has(toolName) ? 60000 : 10000
        );
        sendMcpResponse(id, {
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
          isError: !res?.success,
        });
        return;
      }

      const bridgeAction = bridgeToolMap[toolName];
      if (bridgeAction) {
        const res = await sendToEditor(bridgeAction, args, toolName === "suggest_assets" ? 600000 : 10000);
        if (toolName === "inspect_frame" && res?.success && res?.data?.dataUrl) {
          const match = String(res.data.dataUrl).match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            sendMcpResponse(id, {
              content: [
                { type: "image", data: match[2], mimeType: match[1] },
                { type: "text", text: JSON.stringify({ currentTime: res.data.currentTime, aspectRatio: res.data.aspectRatio, activeClipName: res.data.activeClipName }) },
              ],
            });
            return;
          }
        }
        sendMcpResponse(id, {
          content: [
            {
              type: "text",
              text: res?.success ? JSON.stringify(res.data ?? res, null, 2) : `Failed: ${res?.error || "Unknown error"}`,
            },
          ],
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
    return;
  }

  if (id !== undefined && id !== null) {
    sendMcpResponse(id, null, { code: -32601, message: `Method not found: ${method}` });
  }
});
