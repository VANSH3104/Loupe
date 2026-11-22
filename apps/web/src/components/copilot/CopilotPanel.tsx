import { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  Crop,
  Sliders,
  Send,
  X,
  Wand2,
  MousePointerClick,
  Layers,
  Bot,
  User,
} from "lucide-react";
import type { ChatMessage, TimelineClip } from "@/types/editor";

interface CopilotPanelProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  selectedClip: TimelineClip | null;
  onUpdateClipZoom?: (scale: number) => void;
  onToggleCollapse?: () => void;
}

export function CopilotPanel({
  messages,
  onSendMessage,
  selectedClip,
  onUpdateClipZoom,
  onToggleCollapse,
}: CopilotPanelProps) {
  // Always default to chat unless explicitly clicking inspector
  const [activeTab, setActiveTab] = useState<"chat" | "inspector">("chat");
  const [promptInput, setPromptInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Auto-scroll chat to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = () => {
    const text = promptInput.trim();
    if (!text) return;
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

  return (
    <aside className="w-full h-full bg-[#0a0b10] border-l border-[#1a1c28] flex flex-col select-none text-slate-300 overflow-hidden font-sans">
      {/* Top Header */}
      <div className="h-10 px-3.5 border-b border-[#181a26] flex items-center justify-between bg-[#08090e] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1 rounded-md hover:bg-white/[0.06] text-slate-400 hover:text-white transition cursor-pointer"
              title="Collapse Panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="font-semibold text-xs text-white tracking-tight flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <span>AI Studio Copilot</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] font-mono text-emerald-400 bg-emerald-950/40 border border-emerald-500/20 px-2 py-0.5 rounded-full">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          <span>Active</span>
        </div>
      </div>

      {/* Two Permanent, Clear Tabs: Always visible! */}
      <div className="flex items-center px-3 pt-2 pb-1.5 gap-2 border-b border-[#161824] bg-[#0c0d14] shrink-0">
        <button
          onClick={() => setActiveTab("chat")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition cursor-pointer ${
            activeTab === "chat"
              ? "bg-[#181a28] text-white border border-[#2a2e44] shadow-xs"
              : "text-slate-400 hover:text-white hover:bg-white/[0.03]"
          }`}
        >
          <Bot className="w-3.5 h-3.5 text-purple-400" />
          <span>Copilot Chat</span>
        </button>

        <button
          onClick={() => setActiveTab("inspector")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition cursor-pointer ${
            activeTab === "inspector"
              ? "bg-[#181a28] text-white border border-[#2a2e44] shadow-xs"
              : "text-slate-400 hover:text-white hover:bg-white/[0.03]"
          }`}
        >
          <Sliders className="w-3.5 h-3.5 text-indigo-400" />
          <span>Clip Inspector</span>
          {selectedClip && (
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
          )}
        </button>
      </div>

      {/* TAB 1: COPILOT CHAT STREAM (Default, clean, fast) */}
      {activeTab === "chat" && (
        <div className="flex-1 flex flex-col min-h-0 bg-[#090a0f]">
          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 scrollbar-thin">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-500 space-y-2">
                <div className="w-10 h-10 rounded-2xl bg-purple-950/40 border border-purple-500/20 flex items-center justify-center text-purple-400 shadow-lg">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="text-xs font-medium text-slate-300">How can I help you edit?</div>
                <div className="text-[11px] text-slate-500 max-w-[220px] leading-relaxed">
                  Ask me to cut silences, zoom in on speech, create picture-in-picture, or split scenes.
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
                    <div className="flex items-center gap-1.5 text-[9px] font-mono text-slate-500 px-1">
                      {isUser ? (
                        <>
                          <span>You</span>
                          <User className="w-2.5 h-2.5" />
                        </>
                      ) : (
                        <>
                          <Bot className="w-2.5 h-2.5 text-purple-400" />
                          <span className="text-purple-300">AI Engine</span>
                        </>
                      )}
                      <span>•</span>
                      <span>{msg.timestamp}</span>
                    </div>

                    <div
                      className={`p-3 rounded-2xl text-xs leading-relaxed max-w-[90%] shadow-sm ${
                        isUser
                          ? "bg-[#1f2233] text-white border border-[#2d324b] rounded-tr-xs"
                          : "bg-[#121420] text-slate-200 border border-[#1e2236] rounded-tl-xs"
                      }`}
                    >
                      <div className="whitespace-pre-wrap">{msg.text}</div>

                      {msg.commands && msg.commands.length > 0 && (
                        <div className="mt-2.5 space-y-1 pt-2 border-t border-white/5">
                          {msg.commands.map((cmd, cIdx) => (
                            <div
                              key={cIdx}
                              className="text-[9.5px] font-mono text-indigo-300 bg-indigo-950/40 px-2 py-0.5 rounded-md border border-indigo-500/20 truncate"
                            >
                              ⚡ {cmd}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Fixed Bottom Input Area */}
          <div className="p-3 border-t border-[#181a26] bg-[#0c0d14] shrink-0">
            <div className="rounded-xl bg-[#141622] border border-[#23273c] focus-within:border-indigo-500/80 transition p-2 shadow-inner">
              <textarea
                ref={textareaRef}
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask AI to edit timeline (Press Enter to send)..."
                className="w-full bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none resize-none leading-relaxed font-sans"
              />

              <div className="flex items-center justify-between pt-1.5 border-t border-white/5">
                <span className="text-[9px] font-mono text-slate-500">
                  <span className="text-slate-400">Enter</span> to send • <span className="text-slate-400">Shift+Enter</span> for newline
                </span>

                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!promptInput.trim()}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-[#1a1c2a] text-white disabled:text-slate-600 transition cursor-pointer disabled:cursor-not-allowed text-xs font-medium shadow-xs shadow-indigo-600/30 active:scale-95"
                >
                  <span>Send</span>
                  <Send className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIP INSPECTOR (Only for clip details, completely separated from chat!) */}
      {activeTab === "inspector" && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
          {selectedClip ? (
            <>
              {/* Selected Clip Badge */}
              <div className="p-3 rounded-xl bg-[#121420] border border-[#1e2236] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white truncate max-w-[180px]">
                    {selectedClip.name}
                  </span>
                  <span className="text-[9px] font-mono bg-white/5 px-2 py-0.5 rounded text-slate-400 uppercase">
                    {selectedClip.trackId?.toUpperCase() || "V1"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
                  <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                    <span className="text-[9px] text-slate-500 block uppercase">Start</span>
                    <span className="text-slate-200">{selectedClip.start.toFixed(2)}s</span>
                  </div>
                  <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                    <span className="text-[9px] text-slate-500 block uppercase">Duration</span>
                    <span className="text-slate-200">{selectedClip.duration.toFixed(2)}s</span>
                  </div>
                </div>
              </div>

              {/* Transform Quick Controls */}
              {selectedClip.trackId !== "a1" && selectedClip.trackId !== "a2" && (
                <div className="p-3 rounded-xl bg-[#121420] border border-[#1e2236] space-y-2.5">
                  <span className="text-[11px] font-semibold text-slate-200 block">
                    Transform Zoom
                  </span>
                  <div className="flex items-center gap-2">
                    {[1.0, 1.25, 1.5].map((scale) => (
                      <button
                        key={scale}
                        onClick={() => onUpdateClipZoom?.(scale)}
                        className="flex-1 py-1.5 rounded-lg bg-[#181a28] hover:bg-[#22273c] border border-white/5 text-xs text-slate-300 font-mono transition cursor-pointer"
                      >
                        {scale}x
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
              <MousePointerClick className="w-8 h-8 text-slate-600" />
              <div className="text-xs font-medium text-slate-300">No Clip Selected</div>
              <div className="text-[11px] text-slate-500 max-w-[200px]">
                Click any clip or AI Region on the timeline to inspect its parameters.
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
