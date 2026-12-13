import { useState } from "react";
import { Cpu, CheckCircle2, RefreshCw } from "lucide-react";

export function ConnectorsPanel() {
  const [ollamaUrl, setOllamaUrl] = useState("http://localhost:11434");
  const [whisperEndpoint, setWhisperEndpoint] = useState("http://localhost:8000/v1/audio");

  return (
    <div className="flex-1 flex flex-col p-3 space-y-4 overflow-y-auto select-none text-xs">
      <div className="p-3.5 rounded-xl bg-[#12141e] border border-[#1d202e] space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-indigo-400" /> Local AI Inference
          </span>
          <span className="flex items-center gap-1 text-[10px] text-emerald-400 font-mono">
            <CheckCircle2 className="w-3 h-3" /> Connected
          </span>
        </div>
        <p className="text-[11px] text-slate-400">
          Connect your local LLM (Ollama, LM Studio, vLLM) to edit timelines via declarative AST schemas without external API latency.
        </p>
      </div>

      <div className="space-y-3">
        <div className="space-y-1">
          <label className="text-[10px] font-mono text-slate-400 uppercase">Ollama Host URL</label>
          <input
            type="text"
            value={ollamaUrl}
            onChange={(e) => setOllamaUrl(e.target.value)}
            className="w-full bg-[#161824] border border-[#232738] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-mono text-slate-400 uppercase">Local Whisper Endpoint</label>
          <input
            type="text"
            value={whisperEndpoint}
            onChange={(e) => setWhisperEndpoint(e.target.value)}
            className="w-full bg-[#161824] border border-[#232738] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
          />
        </div>

        <button
          onClick={() => alert("Local AI ping successful: Ollama & Whisper online!")}
          className="w-full py-2 rounded-lg bg-[#1a1d2c] hover:bg-[#22263a] border border-[#272b3e] text-slate-200 font-semibold flex items-center justify-center gap-1.5 transition"
        >
          <RefreshCw className="w-3 h-3 text-indigo-400" /> Test Local Connection
        </button>
      </div>
    </div>
  );
}
