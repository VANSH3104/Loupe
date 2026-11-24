import { useState, useRef, useEffect } from "react";
import {
  Sliders,
  Send,
  X,
  MessageSquare,
  SlidersHorizontal,
  Bot,
  User,
  FlipHorizontal,
  FlipVertical,
  Settings as SettingsIcon,
  Loader2,
  Cpu,
  RefreshCw,
  Link2,
  Unlink,
  RotateCcw,
  Move,
  ArrowLeftRight,
  ArrowUpDown,
} from "lucide-react";
import type { ChatMessage, TimelineClip } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import {
  getStoredUserSettings,
  getDiscoveredModels,
  updateActiveModel,
  fetchAvailableModels,
} from "@/lib/ai-service";
import { mcpBridge } from "@/lib/mcp-bridge";

interface CopilotPanelProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  selectedClip: TimelineClip | null;
  transform?: ClipTransform;
  onUpdateTransform?: (updates: Partial<ClipTransform>) => void;
  onUpdateClipZoom?: (scale: number) => void;
  onUpdateClipMirror?: (horizontal: boolean, vertical: boolean) => void;
  onToggleCollapse?: () => void;
  isAiThinking?: boolean;
  onOpenSettings?: () => void;
}

export function CopilotPanel({
  messages,
  onSendMessage,
  selectedClip,
  transform,
  onUpdateTransform,
  onUpdateClipZoom,
  onUpdateClipMirror,
  onToggleCollapse,
  isAiThinking = false,
  onOpenSettings,
}: CopilotPanelProps) {
  const [activeTab, setActiveTab] = useState<"chat" | "inspector">("chat");
  const [isAspectLocked, setIsAspectLocked] = useState(true);
  const [promptInput, setPromptInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Active provider & model
  const [modelBadge, setModelBadge] = useState<{ provider: string; model: string }>({
    provider: "openai",
    model: "gpt-4o",
  });
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);

  // MCP Bridge Connection State
  const [mcpConnected, setMcpConnected] = useState(() => mcpBridge.getStatus());

  useEffect(() => {
    const unsub = mcpBridge.subscribe((connected) => {
      setMcpConnected(connected);
    });
    return () => {
      unsub();
    };
  }, []);

  const syncSettingsAndModels = () => {
    const s = getStoredUserSettings();
    const provider = s.aiProvider || "openai";
    const currentModel = s.modelName || (provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o");
    setModelBadge({ provider, model: currentModel });
    const discovered = getDiscoveredModels(provider);
    if (!discovered.includes(currentModel) && currentModel) {
      setAvailableModels([currentModel, ...discovered]);
    } else {
      setAvailableModels(discovered);
    }
  };

  useEffect(() => {
    syncSettingsAndModels();
    const handleStorage = () => syncSettingsAndModels();
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [messages]);

  const handleModelSelect = (newModel: string) => {
    updateActiveModel(newModel);
    setModelBadge((prev) => ({ ...prev, model: newModel }));
  };

  const handleRefreshModels = async () => {
    setIsRefreshingModels(true);
    const s = getStoredUserSettings();
    const provider = s.aiProvider || "openai";
    const apiKey = s.apiKey?.trim();
    const endpoint = provider === "custom" ? s.customEndpoint : s.ollamaEndpoint;
    const res = await fetchAvailableModels(provider, apiKey, endpoint);
    if (res.success && res.models.length > 0) {
      setAvailableModels(res.models);
    }
    setIsRefreshingModels(false);
  };

  // Automatically scroll chat on new message or thinking state
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isAiThinking]);

  const handleSend = () => {
    const text = promptInput.trim();
    if (!text || isAiThinking) return;
    onSendMessage(text);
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

  const formatSMPTE = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}.${ms
      .toString()
      .padStart(2, "0")}`;
  };

  const isSelectedRegion = Boolean(
    selectedClip &&
    (selectedClip.name?.toLowerCase().includes("region") || (selectedClip.trackId === "v2" && !selectedClip.url))
  );

  return (
    <aside className="w-full h-full bg-[#0a0b10] border-l border-[#191b26] flex flex-col select-none text-slate-300 overflow-hidden font-sans">
      {/* Top Bar - Clean, Pro NLE Header */}
      <div className="h-10 px-3.5 border-b border-[#181a24] flex items-center justify-between bg-[#08090e] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1 rounded hover:bg-white/[0.06] text-slate-400 hover:text-white transition cursor-pointer"
              title="Collapse Panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="font-semibold text-xs text-slate-100 tracking-tight flex items-center gap-1.5">
            <Bot className="w-3.5 h-3.5 text-indigo-400" />
            <span>Copilot</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* MCP Bridge Status Pill */}
          <div
            className="flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded border transition"
            style={{
              backgroundColor: mcpConnected ? "rgba(16, 185, 129, 0.12)" : "rgba(100, 116, 139, 0.08)",
              borderColor: mcpConnected ? "rgba(16, 185, 129, 0.35)" : "rgba(100, 116, 139, 0.2)",
              color: mcpConnected ? "#34d399" : "#94a3b8",
            }}
            title={
              mcpConnected
                ? "MCP Bridge Connected (127.0.0.1:9876) • Claude Code & Agents live"
                : "MCP Bridge Ready on 127.0.0.1:9876 • Run 'pnpm mcp' to connect Claude Code / agents"
            }
          >
            <span className={`w-1.5 h-1.5 rounded-full ${mcpConnected ? "bg-emerald-400 animate-pulse" : "bg-slate-500"}`} />
            <span>{mcpConnected ? "MCP LIVE" : "MCP"}</span>
          </div>

          {/* Model Badge with Direct Settings Link */}
          <button
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 hover:text-slate-200 bg-[#12141d] hover:bg-[#181b26] border border-[#222638] px-2 py-0.5 rounded transition cursor-pointer max-w-[150px] truncate"
            title="Click to configure AI Model in Settings"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80 shrink-0" />
            <span className="capitalize shrink-0">{modelBadge.provider}:</span>
            <span className="text-slate-200 font-medium truncate">{modelBadge.model}</span>
            <SettingsIcon className="w-2.5 h-2.5 text-slate-500 ml-0.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* Segmented Control: Chat vs Inspector */}
      <div className="flex items-center p-1.5 gap-1 border-b border-[#161822] bg-[#0c0d14] shrink-0">
        <button
          onClick={() => setActiveTab("chat")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1 px-3 rounded text-xs font-medium transition cursor-pointer ${
            activeTab === "chat"
              ? "bg-[#181a28] text-white border border-[#25293d] shadow-xs"
              : "text-slate-400 hover:text-white hover:bg-white/[0.02]"
          }`}
        >
          <MessageSquare className="w-3 h-3 text-slate-400" />
          <span>Chat</span>
        </button>

        <button
          onClick={() => setActiveTab("inspector")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1 px-3 rounded text-xs font-medium transition cursor-pointer ${
            activeTab === "inspector"
              ? "bg-[#181a28] text-white border border-[#25293d] shadow-xs"
              : "text-slate-400 hover:text-white hover:bg-white/[0.02]"
          }`}
        >
          <Sliders className="w-3 h-3 text-slate-400" />
          <span>Inspector</span>
          {selectedClip && (
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
          )}
        </button>
      </div>

      {/* TAB 1: COPILOT CHAT STREAM */}
      {activeTab === "chat" && (
        <div className="flex-1 flex flex-col min-h-0 bg-[#08090e]">
          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 scrollbar-thin">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-500 space-y-2">
                <div className="w-9 h-9 rounded-xl bg-[#12141e] border border-[#202538] flex items-center justify-center text-slate-400">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="text-xs font-medium text-slate-300">Timeline Copilot Ready</div>
                <div className="text-[11px] text-slate-500 max-w-[220px] leading-relaxed">
                  Type instructions to cut silences, reframe video, apply zoom, or split scenes.
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? "items-end" : "items-start"} space-y-1`}
                  >
                    <div className="flex items-center gap-1 text-[9px] font-mono text-slate-500 px-1">
                      {isUser ? (
                        <>
                          <span>You</span>
                          <User className="w-2.5 h-2.5 text-slate-400" />
                        </>
                      ) : (
                        <>
                          <Bot className="w-2.5 h-2.5 text-indigo-400" />
                          <span className="text-slate-300">Copilot</span>
                        </>
                      )}
                      <span>•</span>
                      <span>{msg.timestamp}</span>
                    </div>

                    <div
                      className={`p-2.5 rounded-lg text-xs leading-relaxed max-w-[92%] ${
                        isUser
                          ? "bg-[#1c2030] text-slate-100 border border-[#2a3048]"
                          : "bg-[#11131c] text-slate-200 border border-[#1b1f2e]"
                      }`}
                    >
                      <div className="whitespace-pre-wrap">{msg.text}</div>

                      {msg.commands && msg.commands.length > 0 && (
                        <div className="mt-2 space-y-1 pt-2 border-t border-white/[0.06]">
                          {msg.commands.map((cmd, cIdx) => (
                            <div
                              key={cIdx}
                              className="text-[9.5px] font-mono text-emerald-400 bg-emerald-950/30 px-2 py-0.5 rounded border border-emerald-500/20 truncate"
                            >
                              {cmd}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Subtle Thinking State */}
            {isAiThinking && (
              <div className="flex flex-col items-start space-y-1">
                <div className="flex items-center gap-1 text-[9px] font-mono text-slate-500 px-1">
                  <Bot className="w-2.5 h-2.5 text-indigo-400" />
                  <span className="text-slate-300">Copilot</span>
                </div>
                <div className="p-2.5 rounded-lg text-xs bg-[#11131c] text-slate-300 border border-[#1b1f2e] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                  <span className="font-mono text-[11px] text-slate-400">Analyzing sequence...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Clean Input Area with Model Selection Under Chat */}
          <div className="p-2.5 border-t border-[#181a24] bg-[#0c0d14] shrink-0 pb-4 space-y-2">
            {/* Context Scope Indicator (Prompt Focused, No Quick Actions) */}
            {selectedClip && (
              <div className="px-2.5 py-1.5 rounded-md bg-[#12141d] border border-white/5 flex items-center justify-between text-[10.5px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                  <span className="text-slate-400">Target Scope:</span>
                  <span className="text-slate-200 font-medium truncate max-w-[130px]">{selectedClip.name}</span>
                  <span className="text-[9px] font-mono text-slate-500 uppercase px-1 py-0.5 bg-white/5 rounded">
                    {selectedClip.type === "audio" ? "Audio A1" : isSelectedRegion ? "Region Span" : "Video V1"}
                  </span>
                </div>
                <span className="font-mono text-[9.5px] text-slate-400 shrink-0">
                  {selectedClip.start.toFixed(1)}s - {(selectedClip.start + selectedClip.duration).toFixed(1)}s
                </span>
              </div>
            )}

            <div className="rounded-lg bg-[#12141e] border border-[#202538] focus-within:border-indigo-500/80 transition p-2 space-y-2">
              <textarea
                ref={textareaRef}
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isAiThinking}
                placeholder={
                  isSelectedRegion
                    ? `Ask Copilot what to do in ${selectedClip?.name} (Enter to send)...`
                    : "Ask Copilot to edit (Enter to send, Shift+Enter newline)..."
                }
                className="w-full bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none resize-none leading-relaxed font-sans"
              />

              {/* Dynamic Model Selector Under Chat */}
              <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06] gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <Cpu className="w-3 h-3 text-indigo-400 shrink-0" />
                  <div className="relative flex-1 min-w-0">
                    <select
                      value={modelBadge.model}
                      onChange={(e) => handleModelSelect(e.target.value)}
                      className="w-full bg-[#161826] hover:bg-[#1a1e30] border border-[#22273c] hover:border-[#353d5c] rounded px-2 py-0.5 text-[10.5px] font-mono text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer truncate"
                      title="Select active model discovered from connected API"
                    >
                      {availableModels.map((m) => (
                        <option key={m} value={m} className="bg-[#12141e] text-slate-200">
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={handleRefreshModels}
                    disabled={isRefreshingModels}
                    className="p-1 rounded hover:bg-white/[0.06] text-slate-400 hover:text-white transition cursor-pointer shrink-0"
                    title="Refresh / Discover models from connected API"
                  >
                    <RefreshCw className={`w-2.5 h-2.5 ${isRefreshingModels ? "animate-spin text-indigo-400" : ""}`} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!promptInput.trim() || isAiThinking}
                  className="flex items-center gap-1 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:bg-[#181a24] text-white disabled:text-slate-600 transition cursor-pointer disabled:cursor-not-allowed text-xs font-medium active:scale-95 shrink-0"
                >
                  <span>Send</span>
                  <Send className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIP INSPECTOR (Precision NLE Parameter Panel) */}
      {activeTab === "inspector" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-[#08090e]">
          {selectedClip ? (
            isSelectedRegion ? (
              /* DEDICATED AI SCOPED REGION INSPECTOR */
              <div className="space-y-3">
                {/* Region Metadata Block */}
                <div className="p-3 rounded-lg bg-[#11131c] border border-indigo-500/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{selectedClip.name}</span>
                    </span>
                    <span className="text-[9px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded uppercase">
                      AI Region
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-xs font-mono pt-1">
                    <div className="p-1.5 rounded bg-black/40 border border-white/5">
                      <span className="text-[8.5px] text-slate-500 block uppercase">Start</span>
                      <span className="text-slate-200">{formatSMPTE(selectedClip.start)}</span>
                    </div>
                    <div className="p-1.5 rounded bg-black/40 border border-white/5">
                      <span className="text-[8.5px] text-slate-500 block uppercase">Duration</span>
                      <span className="text-slate-200">{selectedClip.duration.toFixed(2)}s</span>
                    </div>
                    <div className="p-1.5 rounded bg-black/40 border border-white/5">
                      <span className="text-[8.5px] text-slate-500 block uppercase">End</span>
                      <span className="text-slate-200">{formatSMPTE(selectedClip.start + selectedClip.duration)}</span>
                    </div>
                  </div>
                </div>

                {/* AI Range Prompt Guidelines */}
                <div className="p-3 rounded-lg bg-[#11131c] border border-[#1d2130] space-y-2">
                  <div className="text-xs font-semibold text-slate-200">
                    Prompt-Driven Regional Directives
                  </div>
                  <div className="text-[11px] text-slate-400 leading-relaxed space-y-1.5">
                    <p>
                      Any instruction entered in the <span className="text-indigo-300 font-medium">Chat</span> tab while this region is active will automatically target the video/audio within <span className="font-mono text-slate-300">{selectedClip.start.toFixed(1)}s - {(selectedClip.start + selectedClip.duration).toFixed(1)}s</span>.
                    </p>
                    <div className="p-2 rounded bg-black/30 border border-white/5 space-y-1 font-mono text-[10px] text-slate-300">
                      <div className="text-indigo-400 font-sans font-medium text-[10.5px]">Example test prompts:</div>
                      <div>• &quot;zoom this frame to 150&quot;</div>
                      <div>• &quot;cut silence in this region&quot;</div>
                      <div>• &quot;mirror video horizontally&quot;</div>
                      <div>• &quot;picture in picture top-right&quot;</div>
                    </div>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#0e1017] border border-white/5 text-[11px] text-slate-400 leading-relaxed">
                  💡 <span className="text-slate-200 font-medium">Tip:</span> Resize this region by dragging its edges on the timeline to target any exact sequence.
                </div>
              </div>
            ) : (
              <>
                {/* Clip Metadata Block */}
                <div className="p-2.5 rounded-lg bg-[#11131c] border border-[#1d2130] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white truncate max-w-[180px]">
                      {selectedClip.name}
                    </span>
                    <span className="text-[9px] font-mono bg-white/5 px-2 py-0.5 rounded text-slate-400 uppercase">
                      {selectedClip.trackId?.toUpperCase() || "V1"}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-xs font-mono pt-1">
                    <div className="p-1.5 rounded bg-black/40 border border-white/5">
                      <span className="text-[8.5px] text-slate-500 block uppercase">In</span>
                      <span className="text-slate-200">{formatSMPTE(selectedClip.start)}</span>
                    </div>
                    <div className="p-1.5 rounded bg-black/40 border border-white/5">
                      <span className="text-[8.5px] text-slate-500 block uppercase">Dur</span>
                      <span className="text-slate-200">{selectedClip.duration.toFixed(2)}s</span>
                    </div>
                    <div className="p-1.5 rounded bg-black/40 border border-white/5">
                      <span className="text-[8.5px] text-slate-500 block uppercase">Out</span>
                      <span className="text-slate-200">{formatSMPTE(selectedClip.start + selectedClip.duration)}</span>
                    </div>
                  </div>
                </div>

                {/* Transform & Geometry Inspector */}
                {selectedClip.trackId !== "a1" && selectedClip.trackId !== "a2" && (
                  <div className="p-3 rounded-lg bg-[#11131c] border border-[#1d2130] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Move className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Transform & Geometry</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTransform?.({
                            positionX: 0,
                            positionY: 0,
                            scale: 1.0,
                            scaleX: 1.0,
                            scaleY: 1.0,
                            rotation: 0,
                            opacity: 1.0,
                          });
                          onUpdateClipZoom?.(1.0);
                        }}
                        className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 transition cursor-pointer"
                        title="Reset all transform parameters"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        <span>Reset</span>
                      </button>
                    </div>

                    {/* Scale Controls */}
                    <div className="space-y-2 pt-1 border-t border-white/5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-300">Dimensions & Scale</span>
                        <button
                          type="button"
                          onClick={() => setIsAspectLocked(!isAspectLocked)}
                          className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono transition cursor-pointer ${
                            isAspectLocked
                              ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/40"
                              : "bg-white/5 text-slate-400 hover:text-white border border-white/10"
                          }`}
                          title={isAspectLocked ? "Aspect ratio locked (Proportional)" : "Aspect ratio unlocked (Independent X/Y)"}
                        >
                          {isAspectLocked ? <Link2 className="w-2.5 h-2.5" /> : <Unlink className="w-2.5 h-2.5" />}
                          <span>{isAspectLocked ? "Locked" : "Free X/Y"}</span>
                        </button>
                      </div>

                      {isAspectLocked ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                            <span>Uniform Scale</span>
                            <span className="text-indigo-300">
                              {(transform?.scale ?? 1.0).toFixed(2)}x
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0.1"
                            max="3.0"
                            step="0.05"
                            value={transform?.scale ?? 1.0}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              onUpdateTransform?.({ scale: val, scaleX: val, scaleY: val });
                              onUpdateClipZoom?.(val);
                            }}
                            className="w-full accent-indigo-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                          />
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {/* Scale X (Width) */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                              <span className="flex items-center gap-1">
                                <ArrowLeftRight className="w-3 h-3 text-indigo-400" />
                                <span>Scale X (Width)</span>
                              </span>
                              <span className="text-indigo-300">
                                {(transform?.scaleX ?? transform?.scale ?? 1.0).toFixed(2)}x
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.1"
                              max="3.0"
                              step="0.05"
                              value={transform?.scaleX ?? transform?.scale ?? 1.0}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                onUpdateTransform?.({ scaleX: val });
                              }}
                              className="w-full accent-indigo-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                            />
                          </div>

                          {/* Scale Y (Height) */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                              <span className="flex items-center gap-1">
                                <ArrowUpDown className="w-3 h-3 text-purple-400" />
                                <span>Scale Y (Height)</span>
                              </span>
                              <span className="text-purple-300">
                                {(transform?.scaleY ?? transform?.scale ?? 1.0).toFixed(2)}x
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.1"
                              max="3.0"
                              step="0.05"
                              value={transform?.scaleY ?? transform?.scale ?? 1.0}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                onUpdateTransform?.({ scaleY: val });
                              }}
                              className="w-full accent-purple-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                            />
                          </div>
                        </div>
                      )}

                      {/* Quick Scale Presets */}
                      <div className="grid grid-cols-4 gap-1 pt-1">
                        {[0.5, 1.0, 1.5, 2.0].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              onUpdateTransform?.({ scale: s, scaleX: s, scaleY: s });
                              onUpdateClipZoom?.(s);
                            }}
                            className={`py-1 rounded border text-[10px] font-mono transition cursor-pointer ${
                              (transform?.scale ?? 1.0) === s
                                ? "bg-indigo-600/40 border-indigo-500 text-white"
                                : "bg-[#181a28] hover:bg-[#222638] border-white/5 text-slate-300"
                            }`}
                          >
                            {s}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Position (X / Y) */}
                    <div className="space-y-2 pt-2 border-t border-white/5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-300">Position</span>
                        <button
                          type="button"
                          onClick={() => onUpdateTransform?.({ positionX: 0, positionY: 0 })}
                          className="text-[10px] font-mono text-slate-400 hover:text-white transition cursor-pointer"
                        >
                          Center (0,0)
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                            <span>X (%)</span>
                            <span className="text-slate-200">{transform?.positionX ?? 0}%</span>
                          </div>
                          <input
                            type="range"
                            min="-100"
                            max="100"
                            step="1"
                            value={transform?.positionX ?? 0}
                            onChange={(e) => onUpdateTransform?.({ positionX: parseInt(e.target.value, 10) })}
                            className="w-full accent-indigo-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                            <span>Y (%)</span>
                            <span className="text-slate-200">{transform?.positionY ?? 0}%</span>
                          </div>
                          <input
                            type="range"
                            min="-100"
                            max="100"
                            step="1"
                            value={transform?.positionY ?? 0}
                            onChange={(e) => onUpdateTransform?.({ positionY: parseInt(e.target.value, 10) })}
                            className="w-full accent-indigo-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Rotation */}
                    <div className="space-y-1.5 pt-2 border-t border-white/5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-300">Rotation</span>
                        <span className="font-mono text-slate-400 text-[10px]">
                          {Math.round(transform?.rotation ?? 0)}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-180"
                        max="180"
                        step="1"
                        value={transform?.rotation ?? 0}
                        onChange={(e) => onUpdateTransform?.({ rotation: parseInt(e.target.value, 10) })}
                        className="w-full accent-indigo-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                      />
                      <div className="flex items-center gap-1 pt-0.5">
                        {[0, 90, 180, -90].map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            onClick={() => onUpdateTransform?.({ rotation: deg })}
                            className="flex-1 py-0.5 rounded bg-[#181a28] hover:bg-[#222638] border border-white/5 text-[9px] font-mono text-slate-400 hover:text-white transition cursor-pointer"
                          >
                            {deg}°
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Opacity */}
                    <div className="space-y-1.5 pt-2 border-t border-white/5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-300">Opacity</span>
                        <span className="font-mono text-slate-400 text-[10px]">
                          {Math.round((transform?.opacity ?? 1.0) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={transform?.opacity ?? 1.0}
                        onChange={(e) => onUpdateTransform?.({ opacity: parseFloat(e.target.value) })}
                        className="w-full accent-indigo-500 h-1 bg-[#1e2230] rounded-lg appearance-none cursor-pointer"
                      />
                    </div>

                    {/* Orientation Flips */}
                    <div className="pt-2 border-t border-white/5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateClipMirror?.(
                            !selectedClip.transform?.mirror?.horizontal,
                            selectedClip.transform?.mirror?.vertical || false
                          )
                        }
                        className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#181a28] hover:bg-[#222638] border border-white/5 text-xs text-slate-300 transition cursor-pointer"
                      >
                        <FlipHorizontal className="w-3.5 h-3.5 text-slate-400" />
                        <span>Flip H</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateClipMirror?.(
                            selectedClip.transform?.mirror?.horizontal || false,
                            !selectedClip.transform?.mirror?.vertical
                          )
                        }
                        className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#181a28] hover:bg-[#222638] border border-white/5 text-xs text-slate-300 transition cursor-pointer"
                      >
                        <FlipVertical className="w-3.5 h-3.5 text-slate-400" />
                        <span>Flip V</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
              <SlidersHorizontal className="w-7 h-7 text-slate-600" />
              <div className="text-xs font-medium text-slate-300">No Clip Selected</div>
              <div className="text-[11px] text-slate-500 max-w-[200px]">
                Click any clip or region on the timeline to inspect parameters.
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
