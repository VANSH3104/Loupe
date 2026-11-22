import { useState } from "react";
import {
  Sparkles,
  Crop,
  ChevronDown,
  ChevronRight,
  ArrowUp,
  X,
  Wand2,
  MousePointerClick,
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
  // If a clip is selected, default to 'design'; otherwise default to 'assistant'
  const [activeTab, setActiveTab] = useState<"design" | "effects" | "assistant">("assistant");
  const [promptInput, setPromptInput] = useState("");

  // Inspector card states
  const [animationType, setAnimationType] = useState<"none" | "pan" | "zoom">("none");
  const [overlayEnabled, setOverlayEnabled] = useState(false);
  const [colorAdjustEnabled, setColorAdjustEnabled] = useState(false);
  const [colorExpanded, setColorExpanded] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim()) return;
    onSendMessage(promptInput);
    setPromptInput("");
  };

  return (
    <aside className="w-full h-full bg-[#0d0e15] flex flex-col select-none text-slate-300">
      {/* Top Header: Close X + Dynamic Clip Title or Assistant */}
      <div className="h-10 px-3.5 border-b border-[#1c1f2b] flex items-center justify-between bg-[#0a0b10]">
        <div className="flex items-center gap-2 min-w-0">
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
              title="Close Panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <span
            className="font-medium text-[11px] text-slate-200 truncate max-w-[200px]"
            title={selectedClip ? selectedClip.name : "Inspector & Assistant"}
          >
            {selectedClip ? selectedClip.name : "Inspector & Assistant"}
          </span>
        </div>

        <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          Ready
        </span>
      </div>

      {/* Tabs: Design & Effects ONLY appear when a real clip is selected! */}
      <div className="flex items-center px-3.5 pt-2 pb-2 gap-4 border-b border-[#1a1c26] text-xs">
        {selectedClip ? (
          <>
            <button
              onClick={() => setActiveTab("design")}
              className={`pb-1 transition font-medium cursor-pointer ${
                activeTab === "design"
                  ? "text-white border-b-2 border-indigo-400 font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Design
            </button>
            <button
              onClick={() => setActiveTab("effects")}
              className={`pb-1 transition font-medium cursor-pointer ${
                activeTab === "effects"
                  ? "text-white border-b-2 border-indigo-400 font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Effects
            </button>
          </>
        ) : null}

        <button
          onClick={() => setActiveTab("assistant")}
          className={`pb-1 transition font-medium cursor-pointer flex items-center gap-1.5 ${
            activeTab === "assistant" || !selectedClip
              ? "text-indigo-400 border-b-2 border-indigo-400 font-semibold"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Sparkles className="w-3 h-3 text-indigo-400" />
          <span>AI Assistant</span>
        </button>
      </div>

      {/* Main Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* If no clip is selected and user tries to see Design/Effects */}
        {!selectedClip && activeTab !== "assistant" && (
          <div className="text-center py-12 px-4 text-slate-500 text-xs flex flex-col items-center justify-center">
            <div className="w-10 h-10 rounded-full bg-white/[0.03] border border-white/5 flex items-center justify-center mb-3 text-slate-400">
              <MousePointerClick className="w-5 h-5" />
            </div>
            <div className="text-slate-300 font-medium text-xs mb-1">No Clip Selected</div>
            <div className="text-[11px] text-slate-500 max-w-[200px]">
              Click any clip on the canvas or timeline to view and adjust its Design & Effects.
            </div>
          </div>
        )}

        {/* DESIGN TAB - ONLY SHOWN WHEN REAL CLIP IS SELECTED */}
        {selectedClip && activeTab === "design" && (
          <>
            {/* SPECIALIZED CARD: AI Region Box Controller */}
            {selectedClip.trackId === "ai1" && (
              <div className="rounded-xl bg-gradient-to-br from-purple-950/60 to-indigo-950/40 border border-purple-500/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-purple-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    AI Action Box
                  </span>
                  <span className="text-[9px] font-mono text-purple-300 bg-purple-900/60 px-1.5 py-0.5 rounded border border-purple-500/30">
                    {selectedClip.start.toFixed(1)}s – {(selectedClip.start + selectedClip.duration).toFixed(1)}s
                  </span>
                </div>
                <p className="text-[10px] text-slate-300 leading-relaxed">
                  Drag & resize this box over any speech or scene. Tell AI what to apply specifically to this area:
                </p>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onSendMessage(
                        `Cut silences inside range ${selectedClip.start.toFixed(1)}s to ${(selectedClip.start + selectedClip.duration).toFixed(1)}s`
                      )
                    }
                    className="px-2 py-1.5 rounded-lg bg-purple-900/30 hover:bg-purple-800/40 border border-purple-500/30 text-purple-200 hover:text-white text-[10px] font-medium transition cursor-pointer text-left flex items-center gap-1"
                  >
                    <span>✂️</span>
                    <span className="truncate">Cut Silences</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSendMessage(
                        `Apply dynamic zoom inside range ${selectedClip.start.toFixed(1)}s to ${(selectedClip.start + selectedClip.duration).toFixed(1)}s`
                      )
                    }
                    className="px-2 py-1.5 rounded-lg bg-purple-900/30 hover:bg-purple-800/40 border border-purple-500/30 text-purple-200 hover:text-white text-[10px] font-medium transition cursor-pointer text-left flex items-center gap-1"
                  >
                    <span>🔍</span>
                    <span className="truncate">Zoom In Here</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSendMessage(
                        `Make picture in picture for range ${selectedClip.start.toFixed(1)}s to ${(selectedClip.start + selectedClip.duration).toFixed(1)}s`
                      )
                    }
                    className="px-2 py-1.5 rounded-lg bg-purple-900/30 hover:bg-purple-800/40 border border-purple-500/30 text-purple-200 hover:text-white text-[10px] font-medium transition cursor-pointer text-left flex items-center gap-1"
                  >
                    <span>🪟</span>
                    <span className="truncate">PiP Overlay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSendMessage(
                        `Mirror video for range ${selectedClip.start.toFixed(1)}s to ${(selectedClip.start + selectedClip.duration).toFixed(1)}s`
                      )
                    }
                    className="px-2 py-1.5 rounded-lg bg-purple-900/30 hover:bg-purple-800/40 border border-purple-500/30 text-purple-200 hover:text-white text-[10px] font-medium transition cursor-pointer text-left flex items-center gap-1"
                  >
                    <span>↔️</span>
                    <span className="truncate">Mirror Video</span>
                  </button>
                </div>
              </div>
            )}

            {/* CARD 1: Selected Media Info & Controls */}
            <div className="rounded-xl bg-[#13151f] border border-[#202332] p-3 space-y-3">
              <span className="text-[11px] font-semibold text-slate-200 block">
                {selectedClip.type === "image" ? "Image Clip" : selectedClip.type === "audio" ? "Audio Clip" : "Video Clip"}
              </span>

              <div className="flex items-center gap-3">
                {/* Real Clip Thumbnail */}
                <div className="w-14 h-14 rounded-lg bg-black border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                  {selectedClip.url ? (
                    selectedClip.type === "image" ? (
                      <img
                        src={selectedClip.url}
                        alt={selectedClip.name}
                        className="w-full h-full object-contain p-1"
                      />
                    ) : (
                      <video
                        src={selectedClip.url}
                        className="w-full h-full object-cover pointer-events-none"
                      />
                    )
                  ) : (
                    <div className="w-full h-full bg-slate-900 flex items-center justify-center text-slate-500 text-[10px] font-mono">
                      CLIP
                    </div>
                  )}
                </div>

                {/* Crop & Remove BG buttons */}
                <div className="flex-1 flex gap-2">
                  <button
                    onClick={() => {
                      onSendMessage(`Crop clip "${selectedClip.name}" to center focus`);
                    }}
                    className="flex-1 py-1.5 px-2 rounded-lg bg-[#1a1d2c] hover:bg-[#22263a] border border-[#272c40] text-slate-200 hover:text-white text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Crop className="w-3 h-3 text-slate-400" />
                    <span>Crop</span>
                  </button>

                  <button
                    onClick={() => {
                      onSendMessage(`Remove background for "${selectedClip.name}"`);
                    }}
                    className="flex-1 py-1.5 px-2 rounded-lg bg-[#1a1d2c] hover:bg-[#22263a] border border-[#272c40] text-slate-200 hover:text-white text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3 text-emerald-400" />
                    <span>Remove BG</span>
                  </button>
                </div>
              </div>

              {/* Detach Background Button */}
              <button
                onClick={() => {
                  onSendMessage(`Detach background from clip "${selectedClip.name}"`);
                }}
                className="w-full py-2 rounded-lg bg-[#181a26] hover:bg-[#1f2233] border border-[#262b3d] text-slate-200 hover:text-white text-[11px] font-medium transition cursor-pointer text-center"
              >
                Detach Background
              </button>

              {/* Animation Segmented Control */}
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-400">Animation</span>
                <div className="flex items-center bg-[#0d0e15] p-0.5 rounded-lg border border-[#202434] text-[10px]">
                  {(["none", "pan", "zoom"] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => {
                        setAnimationType(mode);
                        if (mode === "zoom" && onUpdateClipZoom) onUpdateClipZoom(1.25);
                        if (mode === "none" && onUpdateClipZoom) onUpdateClipZoom(1.0);
                        if (mode === "pan") {
                          onSendMessage(`Add smooth Ken Burns pan animation to "${selectedClip.name}"`);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md capitalize transition cursor-pointer font-medium ${
                        animationType === mode
                          ? "bg-[#252a3d] text-white shadow-xs"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {mode === "none" ? "None" : mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* CARD 2: Overlay Switch */}
            <div className="rounded-xl bg-[#13151f] border border-[#202332] p-3 flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-200">Overlay Mode</span>
              <button
                onClick={() => setOverlayEnabled(!overlayEnabled)}
                className={`w-9 h-5 rounded-full p-0.5 transition cursor-pointer ${
                  overlayEnabled ? "bg-indigo-600" : "bg-slate-700"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white shadow-md transform transition ${
                    overlayEnabled ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {/* CARD 3: Color Adjustment Accordion */}
            <div className="rounded-xl bg-[#13151f] border border-[#202332] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div
                  onClick={() => setColorExpanded(!colorExpanded)}
                  className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-slate-200 hover:text-white"
                >
                  {colorExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Color Adjustment</span>
                </div>

                <button
                  onClick={() => setColorAdjustEnabled(!colorAdjustEnabled)}
                  className={`w-9 h-5 rounded-full p-0.5 transition cursor-pointer ${
                    colorAdjustEnabled ? "bg-indigo-600" : "bg-slate-700"
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow-md transform transition ${
                      colorAdjustEnabled ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {colorExpanded && (
                <div className="space-y-2.5 pt-2 border-t border-white/5">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Brightness</span>
                      <span className="font-mono">{brightness}%</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="150"
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full h-1 bg-slate-700 rounded appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Contrast</span>
                      <span className="font-mono">{contrast}%</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="150"
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full h-1 bg-slate-700 rounded appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Saturation</span>
                      <span className="font-mono">{saturation}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="200"
                      value={saturation}
                      onChange={(e) => setSaturation(Number(e.target.value))}
                      className="w-full h-1 bg-slate-700 rounded appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* CARD 4: Real Clip Duration */}
            <div className="rounded-xl bg-[#13151f] border border-[#202332] p-3 flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-200">Duration</span>
              <div className="flex items-center gap-1.5 bg-[#0d0e15] px-2.5 py-1 rounded-lg border border-[#202434] text-xs font-mono text-white">
                <span>{selectedClip.duration.toFixed(1)}</span>
                <span className="text-slate-500">s</span>
              </div>
            </div>
          </>
        )}

        {/* EFFECTS TAB - ONLY SHOWN WHEN REAL CLIP IS SELECTED */}
        {selectedClip && activeTab === "effects" && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-[#13151f] border border-[#202332] p-3 space-y-2">
              <span className="text-[11px] font-semibold text-slate-200 block">Grading & LUTs</span>
              <div className="grid grid-cols-2 gap-2 pt-1">
                {["Kodak 2383", "Teal & Orange", "Monochrome Film", "Fuji Eterna"].map((effect) => (
                  <button
                    key={effect}
                    onClick={() => {
                      onSendMessage(`Apply ${effect} color grade to "${selectedClip.name}"`);
                    }}
                    className="p-2.5 rounded-lg bg-[#181a26] hover:bg-indigo-950/30 border border-[#262b3d] hover:border-indigo-500/50 text-[11px] text-slate-300 text-left transition cursor-pointer"
                  >
                    {effect}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#13151f] border border-[#202332] p-3 space-y-2">
              <span className="text-[11px] font-semibold text-slate-200 block">Motion & Camera</span>
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span>Subtle Camera Shake</span>
                <input
                  type="checkbox"
                  onChange={(e) => {
                    if (e.target.checked) {
                      onSendMessage(`Enable handheld camera motion on "${selectedClip.name}"`);
                    }
                  }}
                  className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* ASSISTANT TAB - ALWAYS ACCESSIBLE */}
        {(activeTab === "assistant" || !selectedClip) && (
          <div className="flex flex-col h-full space-y-3">
            {/* Quick AI Presets */}
            <div className="space-y-1.5">
              <span className="text-[10px] uppercase font-mono text-slate-400 tracking-wider">Quick AI Actions</span>
              <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => onSendMessage("Cut all silences and dead air")}
                  className="px-2 py-1.5 rounded-lg bg-[#161824] hover:bg-[#202436] border border-white/5 hover:border-indigo-500/30 text-slate-300 hover:text-white transition cursor-pointer text-left flex items-center gap-1.5"
                >
                  <span>✂️</span>
                  <span className="truncate font-medium">Remove Silences</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendMessage("Make picture in picture bottom right")}
                  className="px-2 py-1.5 rounded-lg bg-[#161824] hover:bg-[#202436] border border-white/5 hover:border-indigo-500/30 text-slate-300 hover:text-white transition cursor-pointer text-left flex items-center gap-1.5"
                >
                  <span>🪟</span>
                  <span className="truncate font-medium">PiP Overlay</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendMessage("Mirror clip horizontally")}
                  className="px-2 py-1.5 rounded-lg bg-[#161824] hover:bg-[#202436] border border-white/5 hover:border-indigo-500/30 text-slate-300 hover:text-white transition cursor-pointer text-left flex items-center gap-1.5"
                >
                  <span>↔️</span>
                  <span className="truncate font-medium">Mirror / Flip</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendMessage("Add smooth Ken Burns dynamic zoom")}
                  className="px-2 py-1.5 rounded-lg bg-[#161824] hover:bg-[#202436] border border-white/5 hover:border-indigo-500/30 text-slate-300 hover:text-white transition cursor-pointer text-left flex items-center gap-1.5"
                >
                  <span>🔍</span>
                  <span className="truncate font-medium">Ken Burns Zoom</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 text-xs pr-0.5">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-2.5 rounded-xl border text-[11px] leading-relaxed ${
                    msg.role === "user"
                      ? "bg-[#181a26] border-[#262b3d] text-slate-200 ml-4"
                      : "bg-[#13151f] border-[#202332] text-slate-300"
                  }`}
                >
                  <div className="text-[9px] font-mono text-slate-500 mb-1 flex items-center justify-between">
                    <span>{msg.role === "assistant" ? "AI Studio Engine" : "You"}</span>
                    <span>{msg.timestamp}</span>
                  </div>
                  <div>{msg.text}</div>
                  {msg.commands && msg.commands.length > 0 && (
                    <div className="mt-2 space-y-1 pt-1.5 border-t border-white/5">
                      {msg.commands.map((cmd, cIdx) => (
                        <div
                          key={cIdx}
                          className="text-[9.5px] font-mono text-indigo-400 bg-indigo-950/40 px-1.5 py-0.5 rounded border border-indigo-500/20 truncate"
                        >
                          ▶ {cmd}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="pt-2">
              <div className="rounded-xl bg-[#13151f] border border-[#202332] focus-within:border-indigo-500/60 p-2">
                <textarea
                  rows={2}
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder="Ask agent: 'Remove silences', 'Make PiP', 'Mirror', 'Zoom in'..."
                  className="w-full bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none resize-none"
                />
                <div className="flex items-center justify-between pt-1 border-t border-white/5">
                  <span className="text-[9px] font-mono text-emerald-400">● AI Command Engine Active</span>
                  <button
                    type="submit"
                    disabled={!promptInput.trim()}
                    className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 transition cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </aside>
  );
}
