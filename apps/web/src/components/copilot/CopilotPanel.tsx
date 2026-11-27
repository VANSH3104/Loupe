import { useState, useRef, useEffect } from "react";
import {
  Send,
  X,
  Bot,
  User,
  Settings as SettingsIcon,
  Loader2,
  Cpu,
  RefreshCw,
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
  selectedClip?: TimelineClip | null;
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
  onToggleCollapse,
  isAiThinking = false,
  onOpenSettings,
}: CopilotPanelProps) {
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

  const handleModelSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextModel = e.target.value;
    updateActiveModel(nextModel);
    setModelBadge((prev) => ({ ...prev, model: nextModel }));
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isAiThinking]);

  const handleSend = () => {
    if (!promptInput.trim() || isAiThinking) return;
    onSendMessage(promptInput.trim());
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

  return (
    <aside className="w-full h-full flex flex-col bg-[#08090e] border-l border-[#161822] overflow-hidden select-none">
      {/* Top Header: Timeline Copilot */}
      <div className="flex flex-col border-b border-[#161822] bg-[#0c0d14] shrink-0">
        <div className="flex items-center justify-between px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-white tracking-tight flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5 text-indigo-400" />
              <span>Timeline Copilot</span>
            </span>

            {/* MCP Live Status Pill */}
            <div
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono border transition ${
                mcpConnected
                  ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30"
                  : "bg-slate-900/60 text-slate-500 border-slate-700/40"
              }`}
              title={
                mcpConnected
                  ? "MCP Server Connected: External agents can control this editor via JSON-RPC"
                  : "MCP Server Standby: Launch via `pnpm mcp:server` or connect in settings"
              }
            >
              <Cpu className="w-2.5 h-2.5" />
              <span>{mcpConnected ? "MCP Active" : "MCP Idle"}</span>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="p-1 rounded text-slate-500 hover:text-slate-300 hover:bg-white/[0.04] transition cursor-pointer"
                title="AI Settings & API Keys"
              >
                <SettingsIcon className="w-3.5 h-3.5" />
              </button>
            )}

            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className="p-1 rounded text-slate-500 hover:text-slate-300 hover:bg-white/[0.04] transition cursor-pointer"
                title="Collapse Panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Selected Clip Context Pill (if a clip or region is selected) */}
        {selectedClip && (
          <div className="px-3 pb-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400">
            <div className="flex items-center gap-1 truncate max-w-[190px]">
              <span className="text-slate-500">Target:</span>
              <span className="text-indigo-300 font-medium truncate">{selectedClip.name}</span>
            </div>
            <span className="text-slate-500 shrink-0">{selectedClip.duration.toFixed(1)}s</span>
          </div>
        )}

        {/* Model Selector Bar */}
        <div className="flex items-center justify-between px-3 py-1 bg-[#090a10] border-t border-[#161822]">
          <span className="text-[10px] text-slate-500 font-medium">Model:</span>
          <button
            type="button"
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

      {/* COPILOT CHAT STREAM */}
      <div className="flex-1 flex flex-col min-h-0 bg-[#08090e]">
        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 scrollbar-thin">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-500 space-y-2">
              <div className="w-9 h-9 rounded-xl bg-[#12141e] border border-[#202538] flex items-center justify-center text-slate-400">
                <Bot className="w-4 h-4" />
              </div>
              <div className="text-xs font-medium text-slate-300">Timeline Copilot</div>
              <div className="text-[11px] text-slate-500 max-w-[220px] leading-relaxed">
                Type instructions to cut silences, reframe video, apply color grade, add grid layouts, or edit clips.
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex gap-2 text-xs leading-relaxed select-text ${
                    isUser ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-slate-300 ${
                      isUser
                        ? "bg-indigo-600 text-white"
                        : "bg-[#181a28] border border-white/10"
                    }`}
                  >
                    {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5 text-indigo-400" />}
                  </div>

                  <div
                    className={`max-w-[85%] rounded-xl px-3 py-2 ${
                      isUser
                        ? "bg-indigo-600/90 text-white shadow-xs"
                        : "bg-[#12141f] border border-[#1d2030] text-slate-200"
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    {msg.timestamp && (
                      <span className="block text-[9px] text-slate-400 mt-1 opacity-70 text-right">
                        {msg.timestamp}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {isAiThinking && (
            <div className="flex items-center gap-2 p-2 rounded-lg bg-[#12141f] border border-[#1d2030] text-indigo-300 text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Analyzing timeline and generating edits...</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="p-2.5 border-t border-[#161822] bg-[#0c0d14] shrink-0">
          <div className="flex flex-col gap-1.5 p-1.5 rounded-xl bg-[#12141f] border border-[#202336] focus-within:border-indigo-500/50 focus-within:ring-1 focus-within:ring-indigo-500/30 transition">
            <textarea
              ref={textareaRef}
              value={promptInput}
              onChange={handleTextareaInput}
              onKeyDown={handleKeyDown}
              placeholder="Ask Copilot (e.g., 'Grade this clip warm', 'Add side by side layout', 'Split clip at 2s')..."
              rows={1}
              className="w-full bg-transparent resize-none text-xs text-white placeholder-slate-500 focus:outline-none max-h-28 scrollbar-thin px-1 py-0.5 leading-relaxed"
            />

            <div className="flex items-center justify-between pt-1 border-t border-[#181a28]">
              {/* Quick Model Switch Dropdown */}
              <div className="flex items-center gap-1 min-w-0">
                <select
                  value={modelBadge.model}
                  onChange={handleModelSelect}
                  className="bg-[#181a28] border border-[#252838] text-[10px] text-slate-300 font-mono rounded px-1.5 py-0.5 focus:outline-none cursor-pointer max-w-[130px] truncate"
                  title="Switch Active AI Model"
                >
                  {availableModels.map((m) => (
                    <option key={m} value={m} className="bg-[#12141d] text-white">
                      {m}
                    </option>
                  ))}
                </select>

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
    </aside>
  );
}
