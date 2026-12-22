import { isTauriRuntime } from "@/lib/loupe-bundle-fs";
import type { SupportedCliAgentId } from "./cli-mcp-adapters";

export interface CliCheckResult {
  agentId: string;
  binary: string;
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  authenticated: boolean;
  authDetail: string;
  error: string | null;
}

export interface PtySessionInfo {
  sessionId: string;
  cwd: string;
  command: string;
}

export interface PtyLaunchSpec {
  agentId: SupportedCliAgentId;
  displayName: string;
  command: string;
  args: string[];
  extraEnv?: Record<string, string>;
}

export interface PtyTransport {
  spawn(options: {
    sessionId: string;
    projectId: string;
    customDir?: string;
    spec: PtyLaunchSpec;
    cols: number;
    rows: number;
  }): Promise<PtySessionInfo>;
  write(sessionId: string, data: string): Promise<void>;
  resize(sessionId: string, cols: number, rows: number): Promise<void>;
  kill(sessionId: string): Promise<void>;
  onData(cb: (evt: { sessionId: string; data: string }) => void): Promise<() => void>;
  onExit(cb: (evt: { sessionId: string; code: number }) => void): Promise<() => void>;
  /** Browser bridge only: asks the local bridge whether `command` is on its PATH. */
  check?(command: string): Promise<{ installed: boolean; resolvedPath: string | null; error: string | null }>;
}

export function parseCommandString(raw: string): { command: string; args: string[] } {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return {
    command: tokens[0] || "",
    args: tokens.slice(1),
  };
}

export function buildCliLaunchSpec(options: {
  agentId?: string;
  customCommand?: string;
  templatesDir?: string;
  resumeLast?: boolean;
}): PtyLaunchSpec {
  const id = (options.agentId || "claude") as SupportedCliAgentId;
  const env: Record<string, string> = {};
  if (options.templatesDir) {
    env.LOUPE_TEMPLATES_DIR = options.templatesDir;
  }
  const resumeArgs = options.resumeLast ? ["--continue"] : [];

  switch (id) {
    case "claude":
      return {
        agentId: "claude",
        displayName: "Claude Code",
        command: "claude",
        args: [...resumeArgs],
        extraEnv: env,
      };
    case "agy":
      return {
        agentId: "agy",
        displayName: "Antigravity CLI",
        command: "agy",
        args: [...resumeArgs],
        extraEnv: env,
      };
    case "opencode":
      return {
        agentId: "opencode",
        displayName: "OpenCode",
        command: "opencode",
        args: resumeArgs,
        extraEnv: env,
      };
    case "custom":
    default: {
      const parsed = parseCommandString(options.customCommand || "");
      return {
        agentId: "custom",
        displayName: "Custom CLI",
        command: parsed.command || "sh",
        args: parsed.args,
        extraEnv: env,
      };
    }
  }
}

export async function checkAgentCli(
  agentId: string,
  customCommand?: string,
  transport?: PtyTransport
): Promise<CliCheckResult> {
  if (!isTauriRuntime() && transport?.check) {
    const binary = agentId === "custom" ? parseCommandString(customCommand || "").command : agentId;
    try {
      const res = await transport.check(binary);
      return {
        agentId,
        binary,
        installed: res.installed,
        resolvedPath: res.resolvedPath,
        version: null,
        authenticated: res.installed,
        authDetail: res.installed ? "Found by local PTY bridge" : "Not found by local PTY bridge",
        error: res.error,
      };
    } catch (err) {
      return {
        agentId,
        binary,
        installed: false,
        resolvedPath: null,
        version: null,
        authenticated: false,
        authDetail: "Local PTY bridge unreachable",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  if (!isTauriRuntime()) {
    return {
      agentId,
      binary: agentId === "custom" ? parseCommandString(customCommand || "").command : agentId,
      installed: false,
      resolvedPath: null,
      version: null,
      authenticated: false,
      authDetail: "Browser mode: requires Tauri desktop or local PTY bridge",
      error: "CLI binary detection requires Tauri desktop or local PTY bridge",
    };
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<CliCheckResult>("check_agent_cli", {
    agentId,
    customCommand: customCommand ?? null,
  });
}

export function createTauriPtyTransport(): PtyTransport {
  return {
    async spawn({ sessionId, projectId, customDir, spec, cols, rows }) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<PtySessionInfo>("spawn_agent_pty", {
        sessionId,
        projectId,
        customDir: customDir ?? null,
        command: spec.command,
        args: spec.args,
        cols,
        rows,
        extraEnv: spec.extraEnv ?? null,
      });
    },
    async write(sessionId, data) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("write_agent_pty", { sessionId, data });
    },
    async resize(sessionId, cols, rows) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("resize_agent_pty", { sessionId, cols, rows });
    },
    async kill(sessionId) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("kill_agent_pty", { sessionId });
    },
    async onData(cb) {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<{ sessionId: string; data: string }>("agent-pty-data", (e) => cb(e.payload));
    },
    async onExit(cb) {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<{ sessionId: string; code: number }>("agent-pty-exit", (e) => cb(e.payload));
    },
  };
}

export function createWebSocketPtyTransport(token: string, port = 9877): PtyTransport {
  let ws: WebSocket | null = null;
  let connectPromise: Promise<WebSocket> | null = null;
  const dataListeners = new Set<(evt: { sessionId: string; data: string }) => void>();
  const exitListeners = new Set<(evt: { sessionId: string; code: number }) => void>();
  const pendingSpawn = new Map<string, (info: PtySessionInfo) => void>();
  const pendingCheck = new Map<string, (r: { installed: boolean; resolvedPath: string | null; error: string | null }) => void>();

  const ensureSocket = (): Promise<WebSocket> => {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
    if (connectPromise) return connectPromise;
    connectPromise = new Promise((resolve, reject) => {
      const sock = new WebSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`);
      sock.onopen = () => {
        ws = sock;
        connectPromise = null;
        resolve(sock);
      };
      sock.onerror = () => {
        connectPromise = null;
        reject(new Error(`Could not connect to local PTY bridge at ws://127.0.0.1:${port}`));
      };
      sock.onclose = () => {
        if (ws === sock) ws = null;
        connectPromise = null;
      };
      sock.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === "data") {
            dataListeners.forEach((cb) => cb({ sessionId: msg.sessionId, data: msg.data }));
          } else if (msg.type === "exit") {
            exitListeners.forEach((cb) => cb({ sessionId: msg.sessionId, code: msg.code }));
          } else if (msg.type === "checked") {
            const resolver = pendingCheck.get(msg.requestId);
            if (resolver) {
              pendingCheck.delete(msg.requestId);
              resolver({ installed: Boolean(msg.installed), resolvedPath: msg.resolvedPath ?? null, error: msg.error ?? null });
            }
          } else if (msg.type === "spawned") {
            const resolver = pendingSpawn.get(msg.sessionId);
            if (resolver) {
              pendingSpawn.delete(msg.sessionId);
              resolver({ sessionId: msg.sessionId, cwd: msg.cwd, command: msg.command });
            }
          }
        } catch {
          // ignore malformed bridge message
        }
      };
    });
    return connectPromise;
  };

  return {
    async check(command) {
      const sock = await ensureSocket();
      const requestId = `check_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingCheck.delete(requestId);
          reject(new Error("PTY bridge did not answer the binary check. Restart `pnpm pty-bridge`."));
        }, 6000);
        pendingCheck.set(requestId, (r) => {
          clearTimeout(timer);
          resolve(r);
        });
        sock.send(JSON.stringify({ type: "check", requestId, command }));
      });
    },
    async spawn({ sessionId, projectId, customDir, spec, cols, rows }) {
      const sock = await ensureSocket();
      return new Promise<PtySessionInfo>((resolve) => {
        pendingSpawn.set(sessionId, resolve);
        sock.send(
          JSON.stringify({
            type: "spawn",
            sessionId,
            projectId,
            customDir,
            command: spec.command,
            args: spec.args,
            cols,
            rows,
            extraEnv: spec.extraEnv,
          })
        );
      });
    },
    async write(sessionId, data) {
      const sock = await ensureSocket();
      sock.send(JSON.stringify({ type: "write", sessionId, data }));
    },
    async resize(sessionId, cols, rows) {
      const sock = await ensureSocket();
      sock.send(JSON.stringify({ type: "resize", sessionId, cols, rows }));
    },
    async kill(sessionId) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: "kill", sessionId }));
    },
    async onData(cb) {
      dataListeners.add(cb);
      return () => dataListeners.delete(cb);
    },
    async onExit(cb) {
      exitListeners.add(cb);
      return () => exitListeners.delete(cb);
    },
  };
}
