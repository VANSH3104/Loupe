import { useState, useRef, useEffect, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Send,
  X,
  Bot,
  Settings as SettingsIcon,
  Loader2,
  Cpu,
  RefreshCw,
  History,
  Plus,
  Paperclip,
  Sparkles,
  SquareDashedMousePointer,
  Pencil,
  Trash2,
  Check,
  ChevronRight,
  ChevronDown,
  Terminal,
  Eye,
  AudioLines,
  Play,
  Copy,
  Plug,
  Brain,
} from "lucide-react";
import type {
  AgentExecutionMode,
  AgentStep,
  ChatContextAttachment,
  ChatMessage,
  ChatSession,
  TimelineClip,
} from "@/types/editor";
import { getRecentAgentRunLogs } from "@/lib/ai-service";
import type { ClipTransform } from "@/types/models";
import {
  getStoredUserSettings,
  getDiscoveredModels,
  updateActiveModel,
  fetchAvailableModels,
  defaultRunRecoveryStore,
} from "@/lib/ai-service";
import { mcpBridge, type McpActivityEvent } from "@/lib/mcp-bridge";
import { groupChatSessionsByDate } from "@/lib/chat-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface CopilotPanelProps {
  messages: ChatMessage[];
  onSendMessage: (text: string, attachments?: ChatContextAttachment[]) => void;
  selectedClip?: TimelineClip | null;
  selectedClipCount?: number;
  transform?: ClipTransform;
  onUpdateTransform?: (updates: Partial<ClipTransform>) => void;
  onUpdateClipZoom?: (scale: number) => void;
  onUpdateClipMirror?: (horizontal: boolean, vertical: boolean) => void;
  onToggleCollapse?: () => void;
  isAiThinking?: boolean;
  onOpenSettings?: () => void;
  sessions?: ChatSession[];
  activeSessionId?: string | null;
  onSelectSession?: (sessionId: string) => void;
  onNewChat?: () => void;
  onRenameSession?: (sessionId: string, newTitle: string) => void;
  onDeleteSession?: (sessionId: string) => void;
  attachments?: ChatContextAttachment[];
  onRemoveAttachment?: (attachmentId: string) => void;
  onFocusAttachment?: (attachment: ChatContextAttachment) => void;
  onAttachCurrentSelection?: () => void;
  focusInputSignal?: number;
  executionMode?: AgentExecutionMode;
  onChangeExecutionMode?: (mode: AgentExecutionMode) => void;
  liveSteps?: AgentStep[];
  onAnswerClarification?: (messageId: string, answer: string) => void;
  onApplyProposedPlan?: (messageId: string) => void;
  onDiscardProposedPlan?: (messageId: string) => void;
  isCircleFrameActive?: boolean;
  onToggleCircleFrame?: () => void;
}

const QUICK_ACTIONS = [
  { label: "Trim pauses & silences", prompt: "Trim pauses and remove silences" },
  { label: "Warm cinematic grade", prompt: "Grade selected clips warm with subtle contrast" },
  { label: "Sync cuts to beat", prompt: "Sync cuts to the music beat" },
  { label: "Switch to 9:16 vertical", prompt: "Switch aspect ratio to 9:16" },
];

function StepIcon({ kind, status }: { kind: AgentStep["kind"]; status: AgentStep["status"] }) {
  if (status === "running") {
    return <Loader2 className="w-3 h-3 animate-spin text-zinc-400 shrink-0" strokeWidth={1.5} />;
  }
  if (status === "error") {
    return <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 shrink-0 mx-[3px]" />;
  }
  switch (kind) {
    case "inspect_frames":
      return <Eye className="w-3 h-3 text-zinc-500 shrink-0" strokeWidth={1.5} />;
    case "analyze_audio":
      return <AudioLines className="w-3 h-3 text-zinc-500 shrink-0" strokeWidth={1.5} />;
    case "skill":
      return <Sparkles className="w-3 h-3 text-zinc-500 shrink-0" strokeWidth={1.5} />;
    case "mcp":
      return <Plug className="w-3 h-3 text-zinc-500 shrink-0" strokeWidth={1.5} />;
    case "apply":
      return <Check className="w-3 h-3 text-zinc-400 shrink-0" strokeWidth={1.5} />;
    default:
      return <Terminal className="w-3 h-3 text-zinc-500 shrink-0" strokeWidth={1.5} />;
  }
}

function AgentStepsTrace({
  steps,
  defaultOpen = false,
  isLive = false,
  mcpConnected = false,
  mcpActivity = [],
}: {
  steps: AgentStep[];
  defaultOpen?: boolean;
  isLive?: boolean;
  mcpConnected?: boolean;
  mcpActivity?: McpActivityEvent[];
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [showRawTrace, setShowRawTrace] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!isLive) return;
    setElapsedSec(0);
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [isLive]);

  if (steps.length === 0 && !isLive) return null;

  const totalCount = steps.length;
  const activeStep = [...steps].reverse().find((s) => s.status === "running") ?? steps[steps.length - 1];
  const headerText = isLive
    ? elapsedSec > 0
      ? `Working for ${elapsedSec}s`
      : "Working"
    : totalCount === 1
      ? steps[0].label
      : `Ran ${totalCount} steps`;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mb-1.5">
      <CollapsibleTrigger className="flex items-center gap-1.5 text-[12px] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer text-left py-0.5">
        <span>{headerText}</span>
        <ChevronRight
          className={`w-3 h-3 text-zinc-500 shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
          strokeWidth={1.5}
        />
        {mcpConnected && (
          <span
            className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-500 ml-1"
            title="MCP Bridge Connected"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/90" />
            <span>MCP</span>
          </span>
        )}
      </CollapsibleTrigger>

      {isLive && !open && (
        <div className="flex items-center gap-2 pt-1.5 text-[12px] text-zinc-400">
          <Brain className="w-3.5 h-3.5 text-zinc-500 shrink-0 animate-pulse" strokeWidth={1.5} />
          <span className="truncate">{activeStep ? activeStep.label : "Thinking"}</span>
        </div>
      )}

      <CollapsibleContent className="mt-1.5 ml-1 pl-2.5 border-l border-white/[0.07] space-y-1.5">
        {steps.map((step) => (
          <div
            key={step.id}
            className="flex items-center justify-between gap-2 text-[11px] leading-snug"
          >
            <div className="flex items-center gap-2 min-w-0">
              <StepIcon kind={step.kind} status={step.status} />
              <span
                className={`truncate ${
                  step.status === "running" ? "text-zinc-200" : "text-zinc-400"
                }`}
                title={step.label}
              >
                {step.label}
              </span>
            </div>
            {step.mcpTool && (
              <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                {step.mcpTool}
              </span>
            )}
          </div>
        ))}
        {isLive && elapsedSec >= 30 && (
          <div className="pt-1 text-[10.5px] text-amber-300/90 font-mono">
            Taking longer than usual — still working...
          </div>
        )}
        {isLive && mcpConnected && mcpActivity.length > 0 && (
          <div className="pt-1 mt-1 border-t border-white/[0.05] space-y-1">
            {mcpActivity.slice(-3).map((evt) => (
              <div
                key={evt.id}
                className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80 shrink-0" />
                <span className="truncate">{evt.action}</span>
              </div>
            ))}
          </div>
        )}
        {!isLive && getRecentAgentRunLogs().length > 0 && (
          <div className="pt-1 mt-1 border-t border-white/[0.05]">
            <button
              type="button"
              onClick={() => setShowRawTrace((v) => !v)}
              className="text-[10px] font-mono text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              {showRawTrace ? "Hide raw tool trace" : "Show raw tool trace"}
            </button>
            {showRawTrace && (
              <pre className="mt-1 p-1.5 rounded bg-black/40 text-[9px] font-mono text-zinc-400 overflow-x-auto max-h-36">
                {JSON.stringify(getRecentAgentRunLogs().slice(-1)[0]?.toolTrace ?? [], null, 2)}
              </pre>
            )}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function CopilotPanel({
  messages,
  onSendMessage,
  selectedClip,
  selectedClipCount = 0,
  onToggleCollapse,
  isAiThinking = false,
  onOpenSettings,
  sessions = [],
  activeSessionId = null,
  onSelectSession,
  onNewChat,
  onRenameSession,
  onDeleteSession,
  attachments = [],
  onRemoveAttachment,
  onFocusAttachment,
  onAttachCurrentSelection,
  focusInputSignal = 0,
  executionMode = "mixed",
  onChangeExecutionMode,
  liveSteps = [],
  onAnswerClarification,
  onApplyProposedPlan,
  onDiscardProposedPlan,
  isCircleFrameActive = false,
  onToggleCircleFrame,
}: CopilotPanelProps) {
  const [promptInput, setPromptInput] = useState("");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [clarificationDrafts, setClarificationDrafts] = useState<Record<string, string>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Active provider & model
  const [modelBadge, setModelBadge] = useState<{ provider: string; model: string }>({
    provider: "openai",
    model: "auto",
  });
  const [availableModels, setAvailableModels] = useState<string[]>(["auto"]);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);

  // MCP Bridge Connection State
  const [mcpConnected, setMcpConnected] = useState(() => mcpBridge.getStatus());
  const [mcpActivity, setMcpActivity] = useState<McpActivityEvent[]>(() => mcpBridge.getRecentActivity());

  useEffect(() => {
    const unsub = mcpBridge.subscribe((connected) => {
      setMcpConnected(connected);
    });
    const unsubActivity = mcpBridge.subscribeActivity((events) => {
      setMcpActivity(events);
    });
    return () => {
      unsub();
      unsubActivity();
    };
  }, []);

  useEffect(() => {
    if (focusInputSignal > 0) {
      textareaRef.current?.focus();
    }
  }, [focusInputSignal]);

  const syncSettingsAndModels = () => {
    const s = getStoredUserSettings();
    const provider = s.aiProvider || "openai";
    const currentModel = s.modelName || (provider === "gemini" ? "gemini-2.5-flash" : "auto");
    setModelBadge({ provider, model: currentModel });
    const discovered = getDiscoveredModels(provider);
    if (!discovered.includes(currentModel) && currentModel) {
      setAvailableModels([currentModel, ...discovered]);
    } else {
      setAvailableModels(discovered.length > 0 ? discovered : ["auto"]);
    }
  };

  useEffect(() => {
    syncSettingsAndModels();
    const handleStorage = () => syncSettingsAndModels();
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const handleRefreshModels = async () => {
    if (isRefreshingModels) return;
    setIsRefreshingModels(true);
    try {
      const s = getStoredUserSettings();
      const apiKey = s.apiKey;
      const provider = s.aiProvider || "openai";
      if (!apiKey && provider !== "ollama" && provider !== "custom") {
        onOpenSettings?.();
        return;
      }
      const res = await fetchAvailableModels(
        provider,
        apiKey,
        provider === "ollama" ? s.ollamaEndpoint : s.customEndpoint
      );
      if (res.models.length > 0) {
        setAvailableModels(res.models);
      }
    } finally {
      setIsRefreshingModels(false);
    }
  };

  const handleModelValueChange = (nextModel: string) => {
    updateActiveModel(nextModel);
    setModelBadge((prev) => ({ ...prev, model: nextModel }));
  };

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, isAiThinking, liveSteps, mcpActivity]);

  const handleSend = () => {
    if ((!promptInput.trim() && attachments.length === 0) || isAiThinking) return;
    const text =
      promptInput.trim() ||
      `Apply edits to attached timeline context (${attachments.map((a) => a.label).join(", ")})`;
    onSendMessage(text, attachments);
    setPromptInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setPromptInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const groupedSessions = useMemo(
    () => groupChatSessionsByDate(sessions),
    [sessions]
  );

  const contextUsageRatio = useMemo(() => {
    const msgChars = messages.reduce((acc, m) => acc + m.text.length, 0);
    const attChars = attachments.reduce((acc, a) => acc + a.clips.length * 120 + 80, 0);
    const total = msgChars + attChars + promptInput.length;
    return Math.min(1, Math.max(0.08, total / 12000));
  }, [messages, attachments, promptInput]);

  const ringCircumference = 2 * Math.PI * 6;
  const ringOffset = ringCircumference * (1 - contextUsageRatio);

  const renderSessionGroup = (label: string, items: ChatSession[]) => {
    if (items.length === 0) return null;
    return (
      <div className="mb-2 last:mb-0">
        <div className="px-2.5 py-1 text-[10px] font-medium tracking-wider uppercase text-slate-500">
          {label}
        </div>
        <div className="space-y-0.5">
          {items.map((session) => {
            const isActive = session.id === activeSessionId;
            const isEditing = editingSessionId === session.id;
            return (
              <div
                key={session.id}
                onClick={() => {
                  if (isEditing) return;
                  onSelectSession?.(session.id);
                  setIsHistoryOpen(false);
                }}
                className={`group h-8 flex items-center justify-between gap-2 px-2.5 rounded-lg text-xs cursor-pointer transition ${
                  isActive
                    ? "bg-[#181c28] text-[#f2f2f4] border border-[#212536]"
                    : "text-slate-300 hover:bg-[#181c28]/70 hover:text-[#f2f2f4]"
                }`}
              >
                {isEditing ? (
                  <div
                    className="flex items-center gap-1 flex-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && editingTitle.trim()) {
                          onRenameSession?.(session.id, editingTitle.trim());
                          setEditingSessionId(null);
                        } else if (e.key === "Escape") {
                          setEditingSessionId(null);
                        }
                      }}
                      className="flex-1 bg-[#090a0f] border border-[#212536] rounded px-1.5 py-0.5 text-xs text-[#f2f2f4] focus:outline-none focus:border-[#8b5cf6]/60"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (editingTitle.trim()) {
                          onRenameSession?.(session.id, editingTitle.trim());
                        }
                        setEditingSessionId(null);
                      }}
                      className="p-0.5 text-[#10b981] hover:text-emerald-300"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="truncate flex-1">{session.title || "New chat"}</span>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition shrink-0">
                      {onRenameSession && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingSessionId(session.id);
                            setEditingTitle(session.title || "New chat");
                          }}
                          className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white"
                          title="Rename chat"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                      {onDeleteSession && sessions.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(session.id);
                          }}
                          className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-400"
                          title="Delete chat"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <TooltipProvider delay={250}>
      <aside className="w-full h-full flex flex-col bg-[#111214] border-l border-white/[0.08] overflow-hidden select-none text-zinc-100">
        {/* Top Header Bar: Active Chat Pill + MCP Status + Actions */}
        <div className="h-10 px-2.5 border-b border-white/[0.07] flex items-center justify-between gap-1.5 bg-[#141518] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Popover open={isHistoryOpen} onOpenChange={setIsHistoryOpen}>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 rounded-lg bg-[#12151e] hover:bg-[#181c28] border border-[#212536] text-xs font-medium text-[#f2f2f4] max-w-[160px] justify-start gap-1.5 cursor-pointer"
                    title="Switch chat session"
                  />
                }
              >
                <Bot className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" strokeWidth={1.5} />
                <span className="truncate">
                  {activeSession?.title || "Timeline Copilot"}
                </span>
                <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={1.5} />
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                className="w-80 rounded-xl border border-[#212536] bg-[#12151e]/95 backdrop-blur-md shadow-2xl p-2"
              >
                <div className="flex items-center justify-between px-2 pb-1.5">
                  <span className="text-[11px] font-medium text-slate-300">Chat History</span>
                  {onNewChat && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        onNewChat();
                        setIsHistoryOpen(false);
                      }}
                      className="h-6 px-2 text-[11px] text-[#8b5cf6] hover:text-[#f2f2f4] hover:bg-[#181c28] gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>New chat</span>
                    </Button>
                  )}
                </div>
                <Separator className="bg-[#212536] mb-1.5" />
                <ScrollArea className="max-h-72 pr-1">
                  {sessions.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">
                      No saved chat sessions yet.
                    </div>
                  ) : (
                    <>
                      {renderSessionGroup("TODAY", groupedSessions.today)}
                      {renderSessionGroup("PREVIOUS 7 DAYS", groupedSessions.previous7Days)}
                      {renderSessionGroup("OLDER", groupedSessions.older)}
                    </>
                  )}
                </ScrollArea>
              </PopoverContent>
            </Popover>

            {mcpConnected ? (
              <span
                className="inline-flex items-center gap-1.5 text-[10px] font-mono text-zinc-300 px-1.5 shrink-0"
                title="MCP Bridge Connected (ws://127.0.0.1:9876)"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>MCP</span>
              </span>
            ) : (
              <span
                className="text-[10px] font-mono text-zinc-600 px-1.5 shrink-0"
                title="MCP Bridge Standby"
              >
                MCP
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setIsHistoryOpen((o) => !o)}
                    className="text-slate-400 hover:text-[#f2f2f4] hover:bg-[#181c28] cursor-pointer"
                  />
                }
              >
                <History className="w-3.5 h-3.5" strokeWidth={1.5} />
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-[11px]">
                Chat History
              </TooltipContent>
            </Tooltip>

            {onNewChat && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={onNewChat}
                      className="text-slate-400 hover:text-[#f2f2f4] hover:bg-[#181c28] cursor-pointer"
                    />
                  }
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-[11px]">
                  New Chat
                </TooltipContent>
              </Tooltip>
            )}

            {onOpenSettings && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={onOpenSettings}
                      className="text-slate-400 hover:text-[#f2f2f4] hover:bg-[#181c28] cursor-pointer"
                    />
                  }
                >
                  <SettingsIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-[11px]">
                  AI Settings
                </TooltipContent>
              </Tooltip>
            )}

            {onToggleCollapse && (
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={onToggleCollapse}
                className="text-slate-400 hover:text-[#f2f2f4] hover:bg-[#181c28] cursor-pointer"
                title="Hide Copilot"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Button>
            )}
          </div>
        </div>

        {/* Target Context Sub-Bar */}
        {(selectedClip || selectedClipCount > 1) && (
          <div className="px-3 py-1.5 border-b border-white/[0.06] bg-[#141518] flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-zinc-500">Target</span>
              <span className="text-zinc-200 font-mono truncate max-w-[175px]">
                {selectedClipCount > 1
                  ? `${selectedClipCount} clips selected`
                  : selectedClip?.name}
              </span>
            </div>
            {selectedClipCount <= 1 && selectedClip && (
              <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                {selectedClip.duration.toFixed(1)}s
              </span>
            )}
          </div>
        )}

        {/* Messages Transcript — Simple, Box-Free Chat */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#111214]">
          <ScrollArea className="flex-1 min-h-0 h-full">
            <div className="px-4 py-4 space-y-5 text-[13px] pb-3">
              {messages.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2 text-zinc-500">
                  <div className="text-xs font-medium text-zinc-300">Timeline Copilot</div>
                  <p className="text-xs leading-relaxed">
                    Drag the timeline ruler and press{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 border border-white/[0.08] text-zinc-300 font-mono text-[10px]">
                      A
                    </kbd>{" "}
                    to attach a range, or ask for an edit.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === "user";

                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex flex-col items-end gap-1.5">
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1">
                            {msg.attachments.map((att) => (
                              <Badge
                                key={att.id}
                                variant="outline"
                                onClick={() => onFocusAttachment?.(att)}
                                className="bg-zinc-800/80 text-zinc-200 border-white/[0.1] text-[10px] font-mono tabular-nums px-2 py-0 h-5 cursor-pointer hover:bg-zinc-700"
                              >
                                <SquareDashedMousePointer className="w-2.5 h-2.5" strokeWidth={1.5} />
                                <span>{att.label}</span>
                              </Badge>
                            ))}
                          </div>
                        )}
                        <div className="max-w-[85%] rounded-2xl bg-[#222327] border border-white/[0.07] px-3.5 py-2 text-zinc-100 leading-relaxed">
                          <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className="group/msg space-y-2 text-zinc-200">
                      {msg.steps && msg.steps.length > 0 && (
                        <AgentStepsTrace
                          steps={msg.steps}
                          defaultOpen={false}
                          mcpConnected={mcpConnected}
                        />
                      )}

                      <div className="prose prose-invert prose-xs max-w-none break-words leading-relaxed text-[13px] prose-p:my-1.5 prose-headings:my-2 prose-headings:text-zinc-100 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-pre:bg-[#111216] prose-pre:border prose-pre:border-white/[0.08] prose-pre:rounded-lg prose-pre:p-2.5 prose-code:text-indigo-300 prose-code:before:content-none prose-code:after:content-none prose-a:text-indigo-400 prose-table:text-xs">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.text}
                        </ReactMarkdown>
                      </div>

                      {msg.isFallback && (
                        <div className="flex items-center gap-2.5 pt-0.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[10px] font-mono text-zinc-400">
                            <Cpu className="w-2.5 h-2.5 text-zinc-500" strokeWidth={1.5} />
                            <span>Local engine</span>
                          </span>
                          {onOpenSettings && (
                            <button
                              type="button"
                              onClick={onOpenSettings}
                              className="text-[11px] text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
                            >
                              Add API key →
                            </button>
                          )}
                        </div>
                      )}

                      {msg.runRecovery &&
                        (msg.runRecovery.status === "paused" ||
                          msg.runRecovery.status === "awaiting_reconcile") && (
                          <div className="flex items-center gap-2 pt-1 text-[11px]">
                            <span className="text-amber-300/90 font-mono">
                              Run {msg.runRecovery.status} (attempt {msg.runRecovery.attemptCount})
                            </span>
                            <button
                              type="button"
                              onClick={() => onSendMessage("Continue")}
                              className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/40 cursor-pointer"
                            >
                              Recheck
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                defaultRunRecoveryStore.endRun(msg.runRecovery!.runId);
                              }}
                              className="px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 border border-white/[0.1] cursor-pointer"
                            >
                              End task
                            </button>
                          </div>
                        )}

                      {/* Interactive Clarifying Question & User Input */}
                      {msg.clarification && (
                        <div className="pt-1 space-y-2">
                          {msg.clarification.answeredValue ? (
                            <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-mono">
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">Answered: {msg.clarification.answeredValue}</span>
                            </div>
                          ) : (
                            <>
                              {msg.clarification.options && msg.clarification.options.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {msg.clarification.options.map((opt) => (
                                    <Button
                                      key={opt.id}
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      onClick={() => onAnswerClarification?.(msg.id, opt.value)}
                                      className="h-7 px-2.5 rounded-lg bg-[#1c1d21] hover:bg-[#26272c] border-white/[0.1] text-zinc-200 text-xs cursor-pointer"
                                    >
                                      {opt.label}
                                    </Button>
                                  ))}
                                </div>
                              )}
                              {msg.clarification.allowCustomInput !== false && (
                                <div className="flex items-center gap-1.5 max-w-sm">
                                  <input
                                    type="text"
                                    value={clarificationDrafts[msg.id] ?? ""}
                                    onChange={(e) =>
                                      setClarificationDrafts((prev) => ({
                                        ...prev,
                                        [msg.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      const val = (clarificationDrafts[msg.id] ?? "").trim();
                                      if (e.key === "Enter" && val) {
                                        onAnswerClarification?.(msg.id, val);
                                        setClarificationDrafts((prev) => ({ ...prev, [msg.id]: "" }));
                                      }
                                    }}
                                    placeholder="Or type your answer..."
                                    className="flex-1 h-7 px-2.5 rounded-lg bg-[#18191c] border border-white/[0.1] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/25"
                                  />
                                  <Button
                                    type="button"
                                    size="xs"
                                    onClick={() => {
                                      const val = (clarificationDrafts[msg.id] ?? "").trim();
                                      if (!val) return;
                                      onAnswerClarification?.(msg.id, val);
                                      setClarificationDrafts((prev) => ({ ...prev, [msg.id]: "" }));
                                    }}
                                    className="h-7 px-2.5 bg-zinc-100 hover:bg-white text-zinc-900 text-xs cursor-pointer"
                                  >
                                    Reply
                                  </Button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {/* Proposed Plan Confirmation (Manual / Mixed mode) */}
                      {msg.proposedPlan && (
                        <div className="p-2.5 rounded-xl bg-[#18191c] border border-white/[0.08] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-zinc-200">
                              {msg.proposedPlan.commands.length} proposed edit
                              {msg.proposedPlan.commands.length === 1 ? "" : "s"}
                            </span>
                            {msg.proposedPlan.status !== "pending" && (
                              <Badge
                                variant="outline"
                                className={`text-[10px] px-1.5 py-0 h-4 ${
                                  msg.proposedPlan.status === "applied"
                                    ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                                    : "border-white/10 text-zinc-400"
                                }`}
                              >
                                {msg.proposedPlan.status}
                              </Badge>
                            )}
                          </div>
                          {msg.proposedPlan.status === "pending" && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="xs"
                                onClick={() => onApplyProposedPlan?.(msg.id)}
                                className="h-7 px-2.5 bg-zinc-100 hover:bg-white text-zinc-900 text-xs font-medium gap-1 cursor-pointer"
                              >
                                <Play className="w-2.5 h-2.5" />
                                <span>Apply edits</span>
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => onDiscardProposedPlan?.(msg.id)}
                                className="h-7 px-2 text-zinc-400 hover:text-zinc-200 text-xs cursor-pointer"
                              >
                                Discard
                              </Button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Quiet Copy Action */}
                      <div className="flex items-center gap-2 pt-0.5 opacity-0 group-hover/msg:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(msg.text);
                            setCopiedMsgId(msg.id);
                            setTimeout(() => setCopiedMsgId(null), 1500);
                          }}
                          className="p-1 rounded hover:bg-white/[0.06] text-zinc-500 hover:text-zinc-300 transition cursor-pointer"
                          title="Copy reply"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" strokeWidth={1.5} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              {isAiThinking && (
                <div className="py-0.5 text-zinc-400 text-xs">
                  <AgentStepsTrace
                    steps={liveSteps}
                    defaultOpen={true}
                    isLive={true}
                    mcpConnected={mcpConnected}
                    mcpActivity={mcpActivity}
                  />
                </div>
              )}

              <div ref={messagesEndRef} className="h-px" />
            </div>
          </ScrollArea>

          {/* Composer Input Box with Neutral Charcoal Palette */}
          <div className="p-2.5 border-t border-white/[0.07] bg-[#141518] shrink-0">
            <div className="flex flex-col gap-1.5 p-2 rounded-xl bg-[#1a1b1f] border border-white/[0.08] focus-within:border-white/20 transition">
              {/* Attached Timeline Selection Badges */}
              {attachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pb-1">
                  {attachments.map((att) => (
                    <Badge
                      key={att.id}
                      variant="outline"
                      onClick={() => onFocusAttachment?.(att)}
                      className="group/chip bg-[#3b82f6]/15 text-[#93c5fd] border-[#3b82f6]/30 hover:bg-[#3b82f6]/25 text-[11px] font-mono tabular-nums px-2 py-0.5 h-6 cursor-pointer transition gap-1.5"
                      title={`${att.clips.length} clip(s) · Click to locate on timeline`}
                    >
                      <SquareDashedMousePointer className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                      <span>{att.label}</span>
                      {onRemoveAttachment && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveAttachment(att.id);
                          }}
                          className="ml-0.5 opacity-60 group-hover/chip:opacity-100 hover:text-white transition cursor-pointer"
                          title="Remove attachment"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </Badge>
                  ))}
                </div>
              )}

              <Textarea
                ref={textareaRef}
                value={promptInput}
                onChange={handleTextareaInput}
                onKeyDown={handleKeyDown}
                placeholder="Ask Copilot (e.g., 'Grade this clip warm', 'Trim pauses')..."
                rows={2}
                className="min-h-[44px] max-h-28 resize-none border-0 bg-transparent dark:bg-transparent shadow-none focus-visible:ring-0 px-0.5 py-0.5 text-xs text-[#f2f2f4] placeholder:text-slate-500 leading-relaxed"
              />

              {/* Composer Footer Toolbar */}
              <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-[#212536]">
                <div className="flex items-center gap-1">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => onAttachCurrentSelection?.()}
                          className="text-slate-400 hover:text-[#f2f2f4] hover:bg-[#181c28] cursor-pointer"
                        />
                      }
                    >
                      <Paperclip className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-[11px]">
                      Attach selected timeline range or clips
                    </TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => onToggleCircleFrame?.()}
                          className={`cursor-pointer ${
                            isCircleFrameActive
                              ? "bg-amber-500/20 text-amber-300 border border-amber-400/50"
                              : "text-slate-400 hover:text-[#f2f2f4] hover:bg-[#181c28]"
                          }`}
                        />
                      }
                    >
                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-[11px]">
                      Pause &amp; draw on video frame for AI
                    </TooltipContent>
                  </Tooltip>

                  <Popover open={isQuickActionsOpen} onOpenChange={setIsQuickActionsOpen}>
                    <PopoverTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="text-slate-400 hover:text-[#8b5cf6] hover:bg-[#181c28] cursor-pointer"
                          title="AI Quick Actions"
                        />
                      }
                    >
                      <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      side="top"
                      sideOffset={8}
                      className="w-56 rounded-xl border border-[#212536] bg-[#12151e]/95 backdrop-blur-md shadow-2xl p-1"
                    >
                      <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-500">
                        Quick Actions
                      </div>
                      {QUICK_ACTIONS.map((qa) => (
                        <button
                          key={qa.label}
                          type="button"
                          onClick={() => {
                            setPromptInput(qa.prompt);
                            setIsQuickActionsOpen(false);
                            textareaRef.current?.focus();
                          }}
                          className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-[#181c28] transition cursor-pointer"
                        >
                          {qa.label}
                        </button>
                      ))}
                    </PopoverContent>
                  </Popover>

                  {/* Execution Mode Selector using shadcn ToggleGroup */}
                  {onChangeExecutionMode && (
                    <ToggleGroup
                      value={[executionMode]}
                      onValueChange={(vals) => {
                        const next = vals[vals.length - 1];
                        if (next === "auto" || next === "mixed" || next === "manual") {
                          onChangeExecutionMode(next);
                        }
                      }}
                      size="sm"
                      className="bg-[#0d0e14] border border-[#212536] p-0.5 rounded-md ml-0.5"
                    >
                      {(["auto", "mixed", "manual"] as AgentExecutionMode[]).map((m) => (
                        <ToggleGroupItem
                          key={m}
                          value={m}
                          className="h-5 px-1.5 text-[10px] capitalize rounded-sm text-slate-400 hover:text-[#f2f2f4] aria-pressed:bg-[#181c28] aria-pressed:text-[#f2f2f4] cursor-pointer"
                        >
                          {m}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )}
                </div>

                <div className="flex items-center gap-1 min-w-0">
                  <Select
                    value={modelBadge.model}
                    onValueChange={(val) => {
                      if (val) handleModelValueChange(String(val));
                    }}
                  >
                    <SelectTrigger
                      size="sm"
                      className="h-6 border-0 bg-transparent dark:bg-transparent hover:bg-[#181c28] text-[11px] font-mono text-slate-300 px-1.5 max-w-[120px] cursor-pointer"
                      title="Switch Active AI Model"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#12151e] border-[#212536] text-[#f2f2f4]">
                      {availableModels.map((m) => (
                        <SelectItem key={m} value={m} className="text-xs font-mono">
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <button
                    type="button"
                    onClick={handleRefreshModels}
                    disabled={isRefreshingModels}
                    className="p-1 rounded hover:bg-[#181c28] text-slate-400 hover:text-[#f2f2f4] transition cursor-pointer shrink-0"
                    title="Refresh models"
                  >
                    <RefreshCw
                      className={`w-2.5 h-2.5 ${isRefreshingModels ? "animate-spin text-[#8b5cf6]" : ""}`}
                    />
                  </button>

                  {/* Context Usage Ring */}
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <div className="w-5 h-5 flex items-center justify-center shrink-0 cursor-default">
                          <svg className="w-4 h-4 -rotate-90" viewBox="0 0 16 16">
                            <circle
                              cx="8"
                              cy="8"
                              r="6"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className="text-[#212536]"
                            />
                            <circle
                              cx="8"
                              cy="8"
                              r="6"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeDasharray={ringCircumference}
                              strokeDashoffset={ringOffset}
                              strokeLinecap="round"
                              className="text-[#f0b75e] transition-all duration-300"
                            />
                          </svg>
                        </div>
                      }
                    />
                    <TooltipContent side="top" className="text-[11px]">
                      Context usage: {Math.round(contextUsageRatio * 100)}%
                    </TooltipContent>
                  </Tooltip>

                  <Button
                    type="button"
                    size="icon-xs"
                    onClick={handleSend}
                    disabled={(!promptInput.trim() && attachments.length === 0) || isAiThinking}
                    className="rounded-full bg-[#f2f2f4] hover:bg-white disabled:bg-[#181c28] text-[#090a0f] disabled:text-slate-500 cursor-pointer shrink-0"
                    title="Send message"
                  >
                    <Send className="w-3 h-3" strokeWidth={1.75} />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </TooltipProvider>
  );
}
