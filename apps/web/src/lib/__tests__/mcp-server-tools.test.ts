// @vitest-environment node
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TimelineClip } from "@/types/editor";
import { mcpBridge, type McpAgentEdits, type McpBridgeState } from "../mcp-bridge";
// @ts-expect-error plain .mjs module without type declarations
import { MediaCacheDb } from "../../../../../scripts/media-aggregator/cache-db.mjs";

// Drives scripts/mcp-server.mjs over real stdio JSON-RPC, with the real
// McpBridgeClient connected over a real WebSocket as the "editor". Every tool
// in tools/list must route to a handler; none may fall through to
// "Unknown action" / "Tool not found".

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const SERVER = path.join(REPO_ROOT, "scripts", "mcp-server.mjs");
const TOKEN = "test-token-mcp-server-tools";

const ROUTING_FAILURE =
  /Unknown action|Tool not found|Unknown agent tool|not currently open|Timed out waiting|relay error|handler not wired|is not a function|Cannot read properties/;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") return reject(new Error("no port"));
      srv.close(() => resolve(addr.port));
    });
  });
}

class McpStdioClient {
  private nextId = 1;
  private waiters = new Map<number, (msg: any) => void>();
  readonly stderr: string[] = [];
  constructor(readonly proc: ChildProcessWithoutNullStreams) {
    readline.createInterface({ input: proc.stdout }).on("line", (line) => {
      const msg = JSON.parse(line);
      const w = this.waiters.get(msg.id);
      if (w) {
        this.waiters.delete(msg.id);
        w(msg);
      }
    });
    proc.stderr.on("data", (d) => this.stderr.push(String(d)));
  }
  request(method: string, params: unknown = {}): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.waiters.set(id, resolve);
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }
  async callTool(name: string, args: Record<string, unknown>) {
    const msg = await this.request("tools/call", { name, arguments: args });
    const text = (msg.result?.content ?? [])
      .filter((c: any) => c.type === "text")
      .map((c: any) => c.text)
      .join("\n");
    return { msg, text, isError: Boolean(msg.result?.isError) || Boolean(msg.error) };
  }
  async waitForStderr(pattern: RegExp, timeoutMs = 10000) {
    const start = Date.now();
    while (!pattern.test(this.stderr.join(""))) {
      if (Date.now() - start > timeoutMs) throw new Error(`stderr never matched ${pattern}: ${this.stderr.join("")}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
}

function startServer(env: Record<string, string>): McpStdioClient {
  const proc = spawn(process.execPath, [SERVER], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  return new McpStdioClient(proc);
}

const clips: TimelineClip[] = [
  { id: "c1", name: "One.mp4", trackId: "v1", type: "video", start: 0, duration: 4, color: "#3b82f6", url: "blob:one" },
  { id: "c2", name: "Two.mp4", trackId: "v1", type: "video", start: 4, duration: 4, color: "#3b82f6", url: "blob:two" },
];

const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

let tmpHome: string;
let bundleDir: string;
let port: number;
let primary: McpStdioClient;
let relay: McpStdioClient;
let assetServer: http.Server;
let assetUrl: string;
const applied: McpAgentEdits[] = [];
const addedClips: Array<Partial<TimelineClip>> = [];
const handlerCalls: string[] = [];
const OriginalWebSocket = globalThis.WebSocket;
const captions = { captionCues: [], captionStyleId: "clean" };

function editorState(): McpBridgeState {
  return {
    currentTime: 1,
    totalDuration: 8,
    aspectRatio: "16:9",
    isPlaying: false,
    selectedClipId: "c1",
    clips,
    timelineVersion: 1,
    bundleDir,
  };
}

beforeAll(async () => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-mcp-home-"));
  bundleDir = path.join(tmpHome, "proj.loupe");
  fs.mkdirSync(bundleDir, { recursive: true });
  port = await freePort();

  assetServer = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "audio/mpeg" });
    res.end(Buffer.from("ID3-fake-audio-bytes"));
  });
  await new Promise<void>((r) => assetServer.listen(0, "127.0.0.1", () => r()));
  const addr = assetServer.address() as net.AddressInfo;
  assetUrl = `http://127.0.0.1:${addr.port}/whoosh.mp3`;

  const db = new MediaCacheDb(path.join(bundleDir, "cache", "media_aggregator.sqlite"));
  db.upsertAssets([
    {
      id: "test:whoosh",
      title: "Test Whoosh",
      category: "sound_effects",
      source: "test",
      downloadUrl: assetUrl,
      license: "CC0",
      commercialUse: true,
      format: "mp3",
    },
  ]);
  db.close();

  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere: keep the
  // token file out of the real ~/.loupe.
  const env = {
    LOUPE_MCP_BRIDGE_PORT: String(port),
    LOUPE_MCP_TOKEN: TOKEN,
    HOME: tmpHome,
    USERPROFILE: tmpHome,
  };
  primary = startServer(env);
  await primary.waitForStderr(/Bridge server listening/);

  class TestWebSocket extends OriginalWebSocket {
    constructor() {
      super(`ws://127.0.0.1:${port}`);
    }
  }
  (globalThis as any).WebSocket = TestWebSocket;
  mcpBridge.setAuthToken(TOKEN);
  const connected = new Promise<void>((resolve) => {
    const unsub = mcpBridge.subscribe((ok) => {
      if (ok) {
        queueMicrotask(() => unsub());
        resolve();
      }
    });
  });
  mcpBridge.init({
    getState: editorState,
    // Stable identity, like the editor's refs: CALL_AGENT_TOOL compares it to detect concurrent edits.
    getCaptions: () => captions,
    onApplyAgentEdits: (edits) => {
      applied.push(edits);
      return null;
    },
    onApplyColorGrade: () => handlerCalls.push("colorGrade"),
    onUpdateTransform: () => handlerCalls.push("transform"),
    onSplitClip: () => handlerCalls.push("split"),
    onRippleDelete: () => handlerCalls.push("rippleDelete"),
    onSetAspectRatio: (r) => handlerCalls.push(`aspect:${r}`),
    onPlaybackControl: (a) => handlerCalls.push(`playback:${a}`),
    onCaptureFrame: async (t) => ({ dataUrl: PNG_1PX, currentTime: t ?? 1, aspectRatio: "16:9", activeClipName: "One.mp4" }),
    onAddText: () => handlerCalls.push("addText"),
    onAddClip: (clip) => addedClips.push(clip),
    onImportMediaFile: async (p) => ({ id: "m1", url: p.filePath, filePath: p.filePath, name: p.name ?? "x" }),
    onApplyVideoEffect: () => {
      handlerCalls.push("videoEffect");
      return "fx_test";
    },
  });
  await connected;
  // The server learns bundleDir from the STATE_UPDATE that follows AUTH_OK.
  await new Promise((r) => setTimeout(r, 100));

  relay = startServer({ ...env });
  await relay.waitForStderr(/relaying MCP calls/);
}, 30000);

afterAll(async () => {
  (globalThis as any).WebSocket = OriginalWebSocket;
  primary?.proc.kill();
  relay?.proc.kill();
  await new Promise<void>((r) => assetServer?.close(() => r()));
  vi.useRealTimers();
});

type Case = {
  args: Record<string, unknown>;
  /** Domain failures this tool may legitimately return with the stub editor. */
  allowError?: RegExp;
  check?: (r: { text: string; isError: boolean }) => void;
};

const CASES: Record<string, Case> = {
  get_timeline_state: { args: {}, check: (r) => expect(JSON.parse(r.text).clips).toHaveLength(2) },
  apply_color_grade: { args: { exposure: 0.5 }, check: () => expect(handlerCalls).toContain("colorGrade") },
  set_clip_transform: { args: { clipId: "c1", scale: 1.2 }, check: () => expect(handlerCalls).toContain("transform") },
  split_clip: { args: { clipId: "c1", splitTime: 2 }, check: () => expect(handlerCalls).toContain("split") },
  ripple_delete_range: { args: { startTime: 1, endTime: 2 }, check: () => expect(handlerCalls).toContain("rippleDelete") },
  set_aspect_ratio: {
    args: { aspectRatio: "21:9" },
    check: (r) => {
      expect(r.isError).toBe(false);
      expect(handlerCalls).toContain("aspect:21:9");
    },
  },
  playback_control: { args: { action: "pause" }, check: () => expect(handlerCalls).toContain("playback:pause") },
  preview_frame: { args: { time: 1 }, check: (r) => expect(r.text).toContain("Captured frame") },
  add_text_or_caption: { args: { text: "Hello" }, check: () => expect(handlerCalls).toContain("addText") },
  // The stage compositor registers itself on window in the real editor.
  apply_stage_grid: { args: { presetId: "basic-2col" }, allowError: /Stage Compositor handler not available/ },
  apply_camera_motion: {
    args: { presetId: "push-in", clipId: "c1", duration: 2, easing: "ease-in-out" },
    check: (r) => {
      expect(r.isError).toBe(false);
      const cmd = applied.find((e) => e.commands[0]?.type === "APPLY_CAMERA_MOTION")?.commands[0];
      expect(cmd).toMatchObject({ type: "APPLY_CAMERA_MOTION", presetId: "push-in", clipId: "c1", duration: 2 });
    },
  },
  reorder_clips: {
    args: { order: ["c2", "c1"] },
    check: (r) => {
      expect(r.isError).toBe(false);
      expect(r.text).toContain("Reordered 2 clips");
      const cmd = applied.find((e) => e.commands[0]?.type === "REORDER_CLIPS")?.commands[0];
      expect(cmd).toEqual({ type: "REORDER_CLIPS", order: ["c2", "c1"] });
    },
  },
  review_timeline: { args: {}, check: (r) => expect(() => JSON.parse(r.text)).not.toThrow() },
  export_nle_timeline: { args: { format: "edl" }, check: (r) => expect(r.text).toContain("TITLE") },
  qc_media_file: {
    args: { filePath: path.join(os.tmpdir(), "definitely-missing-loupe.mp4") },
    allowError: /Media file not found/,
  },
  inspect_bundle: {
    args: {},
    check: (r) => {
      const data = JSON.parse(r.text);
      expect(data.bundleDir).toBe(bundleDir);
      expect(data.timelineTsx).toContain("c1");
    },
  },
  source_print: { args: {}, check: (r) => expect(JSON.parse(r.text).tsx).toBeTruthy() },
  source_apply: { args: { source: "" }, allowError: /requires non-empty/ },
  verify_timeline: { args: {}, allowError: /./ },
  inspect_frame: { args: { time: 1 } },
  list_agent_tools: { args: {}, check: (r) => expect(JSON.parse(r.text).tools.length).toBeGreaterThan(5) },
  call_agent_tool: { args: { name: "get_timeline", arguments: {} } },
  list_skill_packs: { args: {} },
  add_scene_node: { args: { name: "Title", start: 0, duration: 2, renderer: "canvas-2d", mode: "overlay" } },
  update_scene_node: { args: { clipId: "c1", props: {} }, allowError: /scene|Scene/ },
  upgrade_scene_node: { args: { clipId: "c1" }, allowError: /scene|Scene/ },
  save_scene_template: { args: { clipId: "c1" }, allowError: /scene|Scene/ },
  replace_clip_media: { args: { clipId: "c1", newUrl: "blob:three", newName: "Three.mp4", newDuration: 4 } },
  import_video_url: { args: { url: "" }, allowError: /Missing required `url`/ },
  begin_edit_session: { args: { clientName: "test" } },
  review_edit_session: { args: { editSessionId: "nope" }, allowError: /./ },
  get_edit_session: { args: { editSessionId: "nope" }, allowError: /not found/ },
  search_local_library: { args: { query: "whoosh" } },
  search_stock_media: { args: { query: "" }, check: (r) => expect(JSON.parse(r.text).assets).toEqual([]) },
  import_stock_media: {
    args: { id: "test:whoosh" },
    check: (r) => {
      const data = JSON.parse(r.text);
      expect(data.localPath.startsWith(path.join(bundleDir, "media"))).toBe(true);
      expect(data.timeline).toEqual({ requested: true, added: true, error: null });
      expect(addedClips.at(-1)).toMatchObject({ type: "audio", trackId: "a1" });
    },
  },
  suggest_assets: { args: { query: "zzzz-no-such-asset-zzzz" }, check: (r) => expect(r.text).toContain("none_found") },
  transcribe: { args: { clipId: "c1" }, allowError: /./ },
  apply_video_effect: { args: { name: "Glow" }, check: () => expect(handlerCalls).toContain("videoEffect") },
  open_ai_playground: { args: { assetType: "video-effect", name: "Draft" } },
  update_playground_draft: { args: { draftId: "missing" }, allowError: /./ },
  ToolSearch: { args: { query: "split" } },
  get_beats: { args: { clipId: "c1" }, allowError: /./ },
  get_audio_stats: { args: { clipId: "c1" }, allowError: /./ },
  find_dead_air: { args: { clipId: "c1" }, allowError: /./ },
  find_filler_and_flubs: { args: { clipId: "c1" }, allowError: /./ },
  detect_scenes: { args: { clipId: "c1" }, allowError: /./ },
  beat_sync_cuts: { args: {}, allowError: /./ },
  set_background_matte: { args: { clipId: "c1", enabled: true } },
};

describe("mcp-server.mjs tools end to end", () => {
  it("the case table covers exactly the advertised tools", async () => {
    const list = await primary.request("tools/list");
    const names: string[] = list.result.tools.map((t: { name: string }) => t.name);
    expect(names.sort()).toEqual(Object.keys(CASES).sort());
  });

  for (const [name, c] of Object.entries(CASES)) {
    it(`routes ${name}`, async () => {
      const r = await primary.callTool(name, c.args);
      expect(r.msg.error, JSON.stringify(r.msg.error)).toBeUndefined();
      expect(r.text).not.toMatch(ROUTING_FAILURE);
      if (r.isError && !(c.allowError && c.allowError.test(r.text))) {
        throw new Error(`${name} failed: ${r.text}`);
      }
      c.check?.(r);
    }, 70000);
  }

  it("relay-mode server forwards editor actions through the primary bridge", async () => {
    const before = handlerCalls.length;
    const r = await relay.callTool("set_aspect_ratio", { aspectRatio: "9:16" });
    expect(r.isError).toBe(false);
    expect(handlerCalls.slice(before)).toContain("aspect:9:16");
  });

  it("relay-mode import_stock_media still adds the clip to the timeline", async () => {
    const before = addedClips.length;
    const r = await relay.callTool("import_stock_media", { id: "test:whoosh" });
    expect(r.isError, r.text).toBe(false);
    expect(JSON.parse(r.text).timeline.added).toBe(true);
    expect(addedClips.length).toBe(before + 1);
  });

  it("IMPORT_MEDIA_FILE (used by import_video_url) reaches the editor's import handler", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/bridge-rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-loupe-token": TOKEN },
      body: JSON.stringify({ action: "IMPORT_MEDIA_FILE", payload: { filePath: "/tmp/reel.mp4", name: "reel.mp4" } }),
    });
    const body = await res.json();
    expect(body.success, body.error).toBe(true);
    expect(body.data).toMatchObject({ id: "m1", filePath: "/tmp/reel.mp4", name: "reel.mp4" });
  });

  it("rejects an invalid camera motion before it reaches the editor", async () => {
    const before = applied.length;
    const r = await primary.callTool("apply_camera_motion", { presetId: "push-in", duration: -1 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/duration must be/);
    expect(applied.length).toBe(before);
  });

  it("rejects reorder_clips with unknown ids", async () => {
    const r = await primary.callTool("reorder_clips", { order: ["c1", "ghost"] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/ghost/);
  });
});
