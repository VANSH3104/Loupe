import { useRef } from "react";
import { Download, Upload } from "lucide-react";

export interface LibraryJsonButtonsProps {
  /** Receives the raw file text; invalid JSON should throw and is ignored. */
  onImport: (rawJson: string) => void;
  exportJson: () => string;
  exportFileName: string;
  importTitle: string;
  exportTitle: string;
}

const BUTTON_CLASS =
  "h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer";

export function LibraryJsonButtons({
  onImport,
  exportJson,
  exportFileName,
  importTitle,
  exportTitle,
}: LibraryJsonButtonsProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = () => {
    const blob = new Blob([exportJson()], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            onImport(await file.text());
          } catch {
            // ignore invalid JSON
          }
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        title={importTitle}
        className={BUTTON_CLASS}
      >
        <Upload className="w-3 h-3" />
      </button>
      <button type="button" onClick={handleExport} title={exportTitle} className={BUTTON_CLASS}>
        <Download className="w-3 h-3" />
      </button>
    </>
  );
}
