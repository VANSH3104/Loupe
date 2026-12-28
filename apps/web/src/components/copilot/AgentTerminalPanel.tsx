import { AgentChoiceOverlay } from "./AgentChoiceOverlay";
import { AiPlaygroundModal } from "./AiPlaygroundModal";
import { SlashSkillMenu } from "./SlashSkillMenu";
import {
  getAgentMode,
  setAgentMode,
  subscribeAgentMode,
  type PlaygroundAgentMode,
  type PlaygroundDraft,
} from "@/lib/ai/playground-store";
import { memo, useEffect, useRef, useState, useCallback } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import {
  RotateCcw,
  Plus,
  History,
  Trash2,
  Terminal as TerminalIcon,
  Settings,
  ImagePlus,
  Send,
  Maximize2,
  Minimize2,
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";
import { getStoredUserSettings } from "@/lib/ai-service";
import {
  buildCliLaunchSpec,
  checkAgentCli,
  createTauriPtyTransport,
  createWebSocketPtyTransport,
  type CliCheckResult,
  type PtyTransport,
} from "@/lib/ai/cli-agent-service";
import {
  formatTimelineSelectionContext,
  saveDataUrlAttachmentToLoupe,
  saveFileAttachmentToLoupe,
} from "@/lib/ai/agent-context-transfer";
import { getTemplatesLibraryDir, isTauriRuntime } from "@/lib/loupe-bundle-fs";
import { getCustomSaveDirectory } from "@/lib/project-store";
import { mcpBridge } from "@/lib/mcp-bridge";

export interface AgentTerminalPanelProps {
  projectId: string;
  projectName?: string;
  projectLocation?: string;
  currentTime: number;
  selectedClips: TimelineClip[];
  captureFrame?: (time?: number) => Promise<{ dataUrl?: string }>;
  onOpenSettings?: () => void;
  onToggleCollapse?: () => void;
  transportOverride?: PtyTransport;
  onCommitPlaygroundTimeline?: (
    draft: PlaygroundDraft
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onCommitPlaygroundTemplate?: (
    draft: PlaygroundDraft
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

export const LOUPE_SEND_TO_AGENT_EVENT = "loupe:send-to-agent";

export function dispatchSendToAgent(detail?: {
  note?: string;
  range?: { start: number; end: number };
  clips?: TimelineClip[];
  screenshotDataUrl?: string;
}): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LOUPE_SEND_TO_AGENT_EVENT, { detail }));
}

function resolveBrowserBridgeToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("ptyToken");
    if (fromUrl) {
      localStorage.setItem("loupe_pty_bridge_token", fromUrl);
      return fromUrl;
    }
    return localStorage.getItem("loupe_pty_bridge_token");
  } catch {
    return null;
  }
}

export const AgentTerminalPanel = memo(function AgentTerminalPanel({
  projectId,
  projectName,
  projectLocation,
  currentTime,
  selectedClips,
  captureFrame,
  onOpenSettings,
  transportOverride,
  onCommitPlaygroundTimeline,
  onCommitPlaygroundTemplate,
}: AgentTerminalPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const transportRef = useRef<PtyTransport>(
    transportOverride ??
      (isTauriRuntime()
        ? createTauriPtyTransport()
        : createWebSocketPtyTransport(resolveBrowserBridgeToken() || ""))
  );
  const sessionIdRef = useRef<string>(`loupe_pty_${projectId}`);
  const lastLaunchResumeRef = useRef<{ active: boolean; startedAt: number }>({
    active: false,
    startedAt: 0,
  });
  const activeAgentIdRef = useRef<string>("agy");

  const [status, setStatus] = useState<"starting" | "running" | "stopped" | "error">("starting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cliCheck, setCliCheck] = useState<CliCheckResult | null>(null);
  const [mcpConnected, setMcpConnected] = useState(() => mcpBridge.getStatus());
  const [rawMode, setRawMode] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [recentAttachments, setRecentAttachments] = useState<string[]>([]);
  const [agentMode, setLocalAgentMode] = useState<PlaygroundAgentMode>(getAgentMode);
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);

  useEffect(() => subscribeAgentMode(setLocalAgentMode), []);
  const [activeDisplayName, setActiveDisplayName] = useState("Agent CLI");

  useEffect(() => {
    return mcpBridge.subscribe((connected) => setMcpConnected(connected));
  }, []);

  const customDir = projectLocation
    ? projectLocation.replace(/\/[^/]+$/, "")
    : getCustomSaveDirectory();

  const startSession = useCallback(async (resumeLast = true) => {
    const term = termRef.current;
    const fit = fitRef.current;
    const transport = transportRef.current;
    const sid = `loupe_pty_${projectId}`;
    sessionIdRef.current = sid;

    if (!resumeLast) {
      await transport.kill(sid).catch(() => {});
      term?.reset();
      term?.clear();
      setCliCheck(null);
    }

    const settings = getStoredUserSettings();
    const agentId = settings.cliAgentId || "agy";
    activeAgentIdRef.current = agentId;
    const sessionMarkerKey = `loupe_cli_has_session_${projectId}_${agentId}`;

    let effectiveResume = resumeLast;
    if (!resumeLast) {
      try {
        localStorage.removeItem(sessionMarkerKey);
      } catch {
        // ignore storage errors
      }
    } else {
      let hasHistory = false;
      try {
        hasHistory = localStorage.getItem(sessionMarkerKey) === "1";
      } catch {
        // ignore storage errors
      }
      if (isTauriRuntime()) {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const diskHistory = await invoke<boolean>("has_cli_chat_history", {
            projectId,
            customDir,
            agentId,
          });
          hasHistory = diskHistory || hasHistory;
        } catch {
          // ignore invoke error
        }
      }
      if (!hasHistory) {
        effectiveResume = false;
      }
    }

    lastLaunchResumeRef.current = {
      active: effectiveResume,
      startedAt: Date.now(),
    };

    const templatesDir = (await getTemplatesLibraryDir()) ?? undefined;
    const spec = buildCliLaunchSpec({
      agentId,
      customCommand: settings.cliCustomCommand,
      templatesDir,
      resumeLast: effectiveResume,
    });
    setActiveDisplayName(spec.displayName);
    setStatus("starting");
    setErrorMsg(null);

    const check = await checkAgentCli(
      agentId,
      settings.cliCustomCommand,
      !isTauriRuntime() && resolveBrowserBridgeToken() ? transport : undefined
    );
    setCliCheck(check);

    if (!isTauriRuntime() && !transportOverride && !resolveBrowserBridgeToken()) {
      setStatus("stopped");
      term?.writeln(
        `\x1b[33m[Loupe]\x1b[0m Browser mode: run "pnpm pty-bridge" locally and open with ?ptyToken=<token> to connect ${spec.displayName}.`
      );
      return;
    }

    if (!check.installed && isTauriRuntime()) {
      setStatus("error");
      setErrorMsg(check.error || `${spec.displayName} binary not found`);
      term?.writeln(
        `\x1b[31m[Loupe]\x1b[0m ${check.error || `${spec.command} not found`}. Open Settings -> AI to configure your CLI.`
      );
      return;
    }

    try {
      fit?.fit();
      const cols = term?.cols || 80;
      const rows = term?.rows || 24;
      const info = await transport.spawn({
        sessionId: sid,
        projectId,
        customDir,
        spec,
        cols,
        rows,
      });
      setStatus("running");
      term?.writeln(
        `\x1b[32m[Loupe]\x1b[0m Started ${spec.displayName} in ${info.cwd}`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus("error");
      setErrorMsg(msg);
      term?.writeln(`\x1b[31m[Loupe Error]\x1b[0m ${msg}`);
    }
  }, [projectId, customDir, transportOverride]);

  // Mount xterm.js + ResizeObserver + PTY event streams
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: "bar",
      cursorWidth: 2,
      scrollback: 5000,
      fontSize: 12.5,
      lineHeight: 1.45,
      letterSpacing: 0.1,
      fontFamily: '"JetBrains Mono", "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: {
        background: "#0b0c11",
        foreground: "#e4e4e7",
        cursor: "#a5b4fc",
        cursorAccent: "#0b0c11",
        selectionBackground: "rgba(99, 102, 241, 0.28)",
        black: "#18181b",
        red: "#f87171",
        green: "#34d399",
        yellow: "#fbbf24",
        blue: "#60a5fa",
        magenta: "#c084fc",
        cyan: "#22d3ee",
        white: "#e4e4e7",
        brightBlack: "#71717a",
        brightRed: "#fca5a5",
        brightGreen: "#6ee7b7",
        brightYellow: "#fde68a",
        brightBlue: "#93c5fd",
        brightMagenta: "#d8b4fe",
        brightCyan: "#67e8f9",
        brightWhite: "#fafafa",
      },
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();
    termRef.current = term;
    fitRef.current = fit;

    const transport = transportRef.current;
    const dataDisp = term.onData((data) => {
      if (data.includes("\r") || data.includes("\n")) {
        setRecentAttachments((prev) => (prev.length > 0 ? [] : prev));
        try {
          localStorage.setItem(
            `loupe_cli_has_session_${projectId}_${activeAgentIdRef.current}`,
            "1"
          );
        } catch {
          // ignore storage errors
        }
      }
      void transport.write(sessionIdRef.current, data).catch(() => {});
    });

    let unsubData: (() => void) | undefined;
    let unsubExit: (() => void) | undefined;

    void transport
      .onData((evt) => {
        if (evt.sessionId === sessionIdRef.current) {
          if (
            lastLaunchResumeRef.current.active &&
            evt.data.includes("No conversation found to continue")
          ) {
            lastLaunchResumeRef.current.active = false;
            try {
              localStorage.removeItem(
                `loupe_cli_has_session_${projectId}_${activeAgentIdRef.current}`
              );
            } catch {
              // ignore storage errors
            }
            void startSession(false);
            return;
          }
          term.write(evt.data);
        }
      })
      .then((fn) => {
        unsubData = fn;
      });

    void transport
      .onExit((evt) => {
        if (evt.sessionId === sessionIdRef.current) {
          const wasResume = lastLaunchResumeRef.current.active;
          const elapsed = Date.now() - lastLaunchResumeRef.current.startedAt;
          if (wasResume && evt.code !== 0 && elapsed < 3500) {
            lastLaunchResumeRef.current.active = false;
            try {
              localStorage.removeItem(
                `loupe_cli_has_session_${projectId}_${activeAgentIdRef.current}`
              );
            } catch {
              // ignore storage errors
            }
            void startSession(false);
            return;
          }
          setStatus("stopped");
          term.writeln(`\r\n\x1b[90m[Process exited with code ${evt.code}]\x1b[0m`);
        }
      })
      .then((fn) => {
        unsubExit = fn;
      });

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    let lastCols = term.cols;
    let lastRows = term.rows;
    const refitTerminal = () => {
      if (!el || el.clientWidth < 120 || el.clientHeight < 80) return;
      try {
        fit.fit();
        if (term.rows > 0) {
          term.refresh(0, term.rows - 1);
        }
        if (
          term.cols >= 20 &&
          term.rows >= 5 &&
          (term.cols !== lastCols || term.rows !== lastRows)
        ) {
          lastCols = term.cols;
          lastRows = term.rows;
          void transport
            .resize(sessionIdRef.current, term.cols, term.rows)
            .catch(() => {});
        }
      } catch {
        // ignore resize errors before mount settles
      }
    };
    const observer = new ResizeObserver(() => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        requestAnimationFrame(refitTerminal);
      }, 60);
    });
    observer.observe(el);

    void startSession(true);

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      observer.disconnect();
      dataDisp.dispose();
      unsubData?.();
      unsubExit?.();
      void transport.kill(sessionIdRef.current).catch(() => {});
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [projectId, startSession]);

  const writeToPty = useCallback(async (text: string) => {
    try {
      await transportRef.current.write(sessionIdRef.current, text);
    } catch (err) {
      console.warn("[AgentTerminalPanel] write failed:", err);
    }
  }, []);

  const handleAttachImages = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith("image/"));
      if (imageFiles.length === 0) return;

      const refs: string[] = [];
      for (const file of imageFiles) {
        const saved = await saveFileAttachmentToLoupe(file, projectId);
        refs.push(saved.absPath || saved.relPath);
      }
      setRecentAttachments((prev) => [...prev.slice(-4), ...refs]);
      await writeToPty(`${refs.map((r) => `@${r}`).join(" ")} `);
      termRef.current?.focus();
    },
    [projectId, writeToPty]
  );

  const latestContextRef = useRef({
    projectName,
    currentTime,
    selectedClips,
    captureFrame,
  });
  latestContextRef.current = {
    projectName,
    currentTime,
    selectedClips,
    captureFrame,
  };

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const term = termRef.current;
      const fit = fitRef.current;
      const el = containerRef.current;
      if (!term || !fit || !el || el.clientWidth < 120 || el.clientHeight < 80) return;
      try {
        fit.fit();
        if (term.rows > 0) term.refresh(0, term.rows - 1);
      } catch {
        // ignore
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [rawMode, recentAttachments.length]);

  const handleSendTimelineContext = useCallback(
    async (override?: {
      note?: string;
      range?: { start: number; end: number };
      clips?: TimelineClip[];
      screenshotDataUrl?: string;
    }) => {
      const {
        projectName: curProjectName,
        currentTime: curTime,
        selectedClips: curSelectedClips,
        captureFrame: curCaptureFrame,
      } = latestContextRef.current;
      let screenshotRelPath: string | undefined;
      let screenshotAbsPath: string | null | undefined;
      const dataUrl =
        override?.screenshotDataUrl ||
        (curCaptureFrame ? (await curCaptureFrame(curTime).catch(() => undefined))?.dataUrl : undefined);
      if (dataUrl) {
        try {
          const saved = await saveDataUrlAttachmentToLoupe(
            dataUrl,
            `frame_${curTime.toFixed(2)}s`,
            projectId
          );
          screenshotRelPath = saved?.relPath;
          screenshotAbsPath = saved?.absPath;
        } catch (err) {
          console.warn("[AgentTerminalPanel] attachment save failed:", err);
        }
      }

      const contextText = formatTimelineSelectionContext({
        projectName: curProjectName,
        currentTime: curTime,
        selectedClips: override?.clips ?? curSelectedClips,
        range: override?.range,
        screenshotRelPath,
        screenshotAbsPath,
        note: override?.note,
      });

      await writeToPty(`${contextText}\n`);
      setRecentAttachments([]);
      termRef.current?.focus();
    },
    [projectId, writeToPty]
  );

  // Listen for global "Send to Agent" events from timeline / clip inspector
  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{
        note?: string;
        range?: { start: number; end: number };
        clips?: TimelineClip[];
        screenshotDataUrl?: string;
      }>;
      void handleSendTimelineContext(custom.detail);
    };
    window.addEventListener(LOUPE_SEND_TO_AGENT_EVENT, handler);
    return () => window.removeEventListener(LOUPE_SEND_TO_AGENT_EVENT, handler);
  }, [handleSendTimelineContext]);

  return (
    <div
      className={`relative flex flex-col h-full bg-[#090a0f] text-zinc-200 select-none ${
        isDragOver ? "ring-1 ring-zinc-300/60 ring-inset" : ""
      }`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setIsDragOver(true);
        }
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const files = Array.from(e.dataTransfer.files || []);
        void handleAttachImages(files);
      }}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData?.files || []);
        if (files.some((f) => f.type.startsWith("image/"))) {
          e.preventDefault();
          void handleAttachImages(files);
        }
      }}
    >
      {/* Hybrid Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#24252d] bg-[#14151a] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <TerminalIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="text-xs font-medium text-zinc-100 truncate">
            {activeDisplayName}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-mono tabular-nums ${
              status === "running"
                ? "bg-[#19221d] border-emerald-500/25 text-emerald-300"
                : status === "starting"
                  ? "bg-[#221e16] border-amber-500/25 text-amber-300"
                  : status === "error"
                    ? "bg-[#26181a] border-red-500/30 text-red-300"
                    : "bg-[#1a1c22] border-[#24252d] text-zinc-400"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status === "running"
                  ? "bg-emerald-400"
                  : status === "starting"
                    ? "bg-amber-400"
                    : status === "error"
                      ? "bg-red-400"
                      : "bg-zinc-500"
              }`}
            />
            {status}
          </span>
          <span
            className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md bg-[#0e0f13] border border-[#24252d] text-[10px] font-mono text-zinc-400"
            title={
              mcpConnected
                ? "Loupe MCP Bridge Connected (ws://127.0.0.1:9876)"
                : "Loupe MCP Bridge Waiting"
            }
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                mcpConnected ? "bg-emerald-400" : "bg-zinc-600"
              }`}
            />
            MCP
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void startSession(false)}
            title="New Chat Session"
            className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1c1e26] text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void writeToPty("/resume\r")}
            title="Switch Previous Session (/resume)"
            className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1c1e26] text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void startSession(true)}
            title="Restart & Resume Last Session"
            className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1c1e26] text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            title="Clear Terminal"
            className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1c1e26] text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-[#24252d] mx-0.5" />
          <button
            type="button"
            onClick={() => setRawMode((v) => !v)}
            title={rawMode ? "Show Hybrid Controls" : "Raw Terminal Mode"}
            className={`w-7 h-7 flex items-center justify-center rounded-md border transition cursor-pointer ${
              rawMode
                ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                : "border-transparent hover:bg-[#1c1e26] text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {rawMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Agent CLI Settings"
              className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#1c1e26] text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Error / CLI status banner if needed */}
      {errorMsg && (
        <div className="px-3 py-1.5 bg-red-950/40 border-b border-red-500/30 text-[11px] text-red-300 font-mono flex items-center justify-between gap-2">
          <span className="truncate">{errorMsg}</span>
          {cliCheck && !cliCheck.installed && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="underline text-red-200 shrink-0 cursor-pointer"
            >
              Configure CLI
            </button>
          )}
        </div>
      )}

      {/* xterm.js viewport */}
      <div className="relative flex-1 min-h-0 flex flex-col p-2 bg-[#0e0f13]">
        <div className="relative flex-1 min-h-0 w-full rounded-lg border border-[#1f212b] bg-[#0b0c11] px-2 py-1.5 overflow-hidden shadow-inner [&_.xterm]:h-full [&_.xterm-viewport]:scrollbar-thin [&_.xterm-viewport]:scrollbar-thumb-zinc-700/60 [&_.xterm-viewport]:scrollbar-track-transparent">
          <div ref={containerRef} className="w-full h-full" />
          {cliCheck && !cliCheck.installed && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center bg-[#0e0f13]/95 backdrop-blur-sm">
              <div className="w-10 h-10 rounded-xl bg-[#14151a] border border-[#24252d] flex items-center justify-center text-zinc-300 mb-3">
                <TerminalIcon className="w-4 h-4" />
              </div>
              <p className="text-xs font-semibold text-zinc-100">
                Connect a CLI agent first
              </p>
              <p className="text-[11px] text-zinc-400 mt-1 max-w-[230px]">
                {cliCheck.error || "No supported CLI (Claude, Codex, or Gemini) was found. Configure one in Settings to start."}
              </p>
              <div className="flex items-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => void startSession(false)}
                  className="h-8 px-3 rounded-lg bg-[#14151a] hover:bg-[#1c1e26] border border-[#24252d] text-zinc-200 hover:text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  Retry
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="h-8 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-[#0e0f13] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Connect CLI
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        {isDragOver && (
          <div className="absolute inset-2 rounded-lg border-2 border-dashed border-zinc-400/70 bg-[#14151a]/90 flex items-center justify-center pointer-events-none">
            <span className="text-xs font-medium text-zinc-100 flex items-center gap-1.5">
              <ImagePlus className="w-4 h-4 text-zinc-300" />
              Drop image to save to .loupe/cache/attachments/
            </span>
          </div>
        )}
      </div>

      {/* Hybrid Context & Prompt Bar (hidden in Raw Terminal Mode) */}
      {!rawMode && (
        <div className="relative border-t border-[#24252d] bg-[#14151a] px-3 py-2.5 space-y-2 shrink-0">
          <SlashSkillMenu
            open={slashMenuOpen}
            onClose={() => setSlashMenuOpen(false)}
            onSelect={(item) => {
              void writeToPty(item.promptPrefix);
              termRef.current?.focus();
            }}
          />
          {recentAttachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {recentAttachments.map((refPath) => (
                <span
                  key={refPath}
                  className="px-2 py-0.5 rounded-md bg-[#0e0f13] border border-[#24252d] text-[10px] font-mono text-zinc-400 truncate max-w-[180px]"
                  title={refPath}
                >
                  {refPath.split("/").pop()}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => void handleSendTimelineContext()}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[linear-gradient(125deg,#be185d_0%,#e11d48_45%,#ea580c_100%)] hover:brightness-110 text-[11px] font-semibold text-white shadow-[0_4px_14px_rgba(225,29,72,0.25)] transition cursor-pointer shrink-0"
                title="Capture full preview (video + text + overlays) & send selected clips/playhead to the CLI"
              >
                <Send className="w-3 h-3 text-white" />
                <span>
                  Send to Agent
                  {selectedClips.length > 0 ? ` (${selectedClips.length})` : ""}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSlashMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md border text-[11px] font-mono transition cursor-pointer shrink-0 ${
                  slashMenuOpen
                    ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                    : "bg-[#1a1c22] hover:bg-[#24252d] border-[#24252d] hover:border-[#3a3d4d] text-zinc-200"
                }`}
                title="Insert a Loupe skill or saved template (/)"
              >
                <span className="text-zinc-400">/</span>
                <span>Skills</span>
              </button>
              {selectedClips[0] && (
                <span
                  className="h-7 inline-flex items-center px-2 rounded-md bg-[#0e0f13] border border-[#24252d] text-[10px] font-mono tabular-nums text-zinc-400 truncate max-w-[140px]"
                  title={`${selectedClips[0].name} (${selectedClips[0].start.toFixed(2)}s–${(selectedClips[0].start + selectedClips[0].duration).toFixed(2)}s)`}
                >
                  {selectedClips[0].start.toFixed(1)}s–{(selectedClips[0].start + selectedClips[0].duration).toFixed(1)}s · {selectedClips[0].name}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Interactive vs Auto Mode Toggle */}
              <div
                role="group"
                aria-label="AI Agent Mode"
                className="inline-flex items-center h-7 rounded-md bg-[#0e0f13] border border-[#24252d] p-0.5"
                title={
                  agentMode === "interactive"
                    ? "Interactive Mode: shows cards and opens AI Playground before creating new assets"
                    : "Auto Mode: reuses existing presets automatically, creation disabled"
                }
              >
                {(["interactive", "auto"] as PlaygroundAgentMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAgentMode(m)}
                    className={`h-full px-2 rounded text-[10.5px] capitalize transition cursor-pointer ${
                      agentMode === m
                        ? "bg-[#24252d] text-zinc-100 font-medium"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#1a1c22] hover:bg-[#24252d] border border-[#24252d] hover:border-[#3a3d4d] text-[11px] font-medium text-zinc-200 transition cursor-pointer shrink-0">
                <ImagePlus className="w-3 h-3 text-zinc-400" />
                <span>Attach Image</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    void handleAttachImages(files);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      )}
      <AgentChoiceOverlay />
      <AiPlaygroundModal
        onCommitTimeline={onCommitPlaygroundTimeline}
        onCommitTemplate={onCommitPlaygroundTemplate}
        onSendTweak={(draft, instruction) => {
          void writeToPty(
            `Update Playground draft ${draft.draftId} ("${draft.name}"): ${instruction}. Call update_playground_draft.\n`
          );
        }}
      />
    </div>
  );
});
