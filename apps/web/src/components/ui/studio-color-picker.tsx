import { useCallback, useEffect, useRef, useState } from "react";

interface StudioColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  onClear?: () => void;
  swatches?: string[];
  compact?: boolean;
}

const DEFAULT_SWATCHES = [
  "#FFFFFF",
  "#E4E4E7",
  "#FACC15",
  "#FB923C",
  "#F43F5E",
  "#38BDF8",
  "#34D399",
  "#09090B",
];

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.slice(0, 6).padEnd(6, "0");
  const r = parseInt(full.slice(0, 2), 16) / 255 || 0;
  const g = parseInt(full.slice(2, 4), 16) / 255 || 0;
  const b = parseInt(full.slice(4, 6), 16) / 255 || 0;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (n: number) =>
    Math.round(clamp01(n + m) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function StudioColorPicker({
  value,
  onChange,
  onClear,
  swatches = DEFAULT_SWATCHES,
  compact = false,
}: StudioColorPickerProps) {
  const [hsv, setHsv] = useState(() => hexToHsv(value || "#FFFFFF"));
  const [hexDraft, setHexDraft] = useState((value || "#FFFFFF").toUpperCase());
  const svRef = useRef<HTMLDivElement | null>(null);
  const hueRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (/^#[0-9a-f]{6}$/i.test(value || "")) {
      setHsv(hexToHsv(value));
      setHexDraft(value.toUpperCase());
    }
  }, [value]);

  const startSvDrag = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = svRef.current;
      if (!el) return;

      const update = (clientX: number, clientY: number) => {
        const rect = el.getBoundingClientRect();
        const s = clamp01((clientX - rect.left) / Math.max(1, rect.width));
        const v = clamp01(1 - (clientY - rect.top) / Math.max(1, rect.height));
        setHsv((prev) => {
          const next = { ...prev, s, v };
          const hex = hsvToHex(next.h, next.s, next.v);
          setHexDraft(hex);
          onChange(hex);
          return next;
        });
      };

      update(e.clientX, e.clientY);
      const onMove = (ev: PointerEvent) => update(ev.clientX, ev.clientY);
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [onChange]
  );

  const startHueDrag = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = hueRef.current;
      if (!el) return;

      const update = (clientX: number) => {
        const rect = el.getBoundingClientRect();
        const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
        const h = ratio * 360;
        setHsv((prev) => {
          const next = { ...prev, h };
          const hex = hsvToHex(next.h, next.s, next.v);
          setHexDraft(hex);
          onChange(hex);
          return next;
        });
      };

      update(e.clientX);
      const onMove = (ev: PointerEvent) => update(ev.clientX);
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [onChange]
  );

  const hueColor = hsvToHex(hsv.h, 1, 1);

  return (
    <div className="space-y-2 select-none">
      {/* 2D Saturation / Value Plane */}
      <div
        ref={svRef}
        onPointerDown={startSvDrag}
        style={{ backgroundColor: hueColor }}
        className={`relative w-full rounded-lg overflow-hidden cursor-crosshair border border-white/10 ${
          compact ? "h-20" : "h-24"
        }`}
      >
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(to right, #fff, transparent)" }}
        />
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(to top, #000, transparent)" }}
        />
        <div
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: value || "#FFFFFF",
          }}
          className="absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)] pointer-events-none"
        />
      </div>

      {/* Hue Slider */}
      <div
        ref={hueRef}
        onPointerDown={startHueDrag}
        style={{
          background:
            "linear-gradient(to right, #ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)",
        }}
        className="relative w-full h-2.5 rounded-full cursor-pointer border border-white/10"
      >
        <div
          style={{ left: `${(hsv.h / 360) * 100}%` }}
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border border-black/40 shadow-sm pointer-events-none"
        />
      </div>

      {/* Curated Swatches */}
      <div className="flex items-center justify-between gap-1">
        {swatches.map((swatch) => {
          const active = (value || "").toUpperCase() === swatch.toUpperCase();
          return (
            <button
              key={swatch}
              type="button"
              onClick={() => onChange(swatch)}
              className={`w-4 h-4 rounded-md border transition cursor-pointer ${
                active ? "border-white scale-110 ring-1 ring-white/40" : "border-white/15 hover:scale-105"
              }`}
              style={{ backgroundColor: swatch }}
            />
          );
        })}
      </div>

      {/* Hex Input + Optional Clear */}
      <div className="flex items-center gap-1.5">
        <div className="flex-1 flex items-center gap-1.5 h-7 rounded-md bg-[#0b0c10] border border-white/[0.08] px-2">
          <span
            className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
            style={{ backgroundColor: value || "transparent" }}
          />
          <input
            type="text"
            value={hexDraft}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              const v = e.target.value;
              setHexDraft(v);
              if (/^#[0-9a-f]{6}$/i.test(v)) {
                onChange(v.toUpperCase());
              }
            }}
            className="w-full bg-transparent text-[11px] font-mono text-zinc-200 focus:outline-none uppercase"
            maxLength={7}
          />
        </div>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[10px] text-zinc-300 hover:text-white transition cursor-pointer shrink-0"
          >
            Off
          </button>
        )}
      </div>
    </div>
  );
}
