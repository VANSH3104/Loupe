import { useState, useRef } from "react";
import {
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  Check,
  ExternalLink,
  Sparkles,
} from "lucide-react";
import { ColorWheels } from "./ColorWheels";
import { ColorCurves } from "./ColorCurves";
import { ColorSlider } from "./ColorSlider";
import type { ClipColorGrade, ColorWheelValue } from "@/types/editor";

interface GradePanelProps {
  grade: ClipColorGrade;
  onChangeGrade: (updated: Partial<ClipColorGrade>) => void;
  onCommit: () => void;
  onNavigateToLuts?: () => void;
}

interface LookPreset {
  id: string;
  name: string;
  category: "Cinematic" | "Film" | "Creative" | "Vintage";
  thumbnail: string;
  grade: Partial<ClipColorGrade>;
}

const LOOK_PRESETS: LookPreset[] = [
  {
    id: "cinematic",
    name: "Cinematic",
    category: "Cinematic",
    // Mountain landscape with cinematic contrast & cyan sky
    thumbnail:
      "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=260&q=80",
    grade: {
      presetName: "Cinematic",
      exposure: -0.15,
      contrast: 25,
      highlights: -15,
      shadows: 10,
      temperature: -4,
      tint: 2,
      saturation: 15,
      vibrance: 20,
      lutName: "Cinematic Teal",
      lift: { x: -0.05, y: 0.05, luma: -0.02 },
      gamma: { x: 0.02, y: -0.02, luma: 0.02 },
      gain: { x: 0.08, y: -0.04, luma: 0.1 },
    },
  },
  {
    id: "teal-orange",
    name: "Teal & Orange",
    category: "Cinematic",
    // Warm sunlit peaks with deep teal shadows
    thumbnail:
      "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=260&q=80",
    grade: {
      presetName: "Teal & Orange",
      exposure: -0.1,
      contrast: 35,
      highlights: -20,
      shadows: 15,
      temperature: 12,
      tint: -2,
      saturation: 30,
      vibrance: 25,
      lutName: "Teal & Orange",
      lift: { x: -0.12, y: 0.08, luma: -0.04 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.15, y: -0.08, luma: 0.18 },
    },
  },
  {
    id: "golden-hour",
    name: "Golden Hour",
    category: "Creative",
    // Warm rich sunset meadow
    thumbnail:
      "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=260&q=80",
    grade: {
      presetName: "Golden Hour",
      exposure: 0.1,
      contrast: 20,
      highlights: -10,
      shadows: 20,
      temperature: 24,
      tint: 4,
      saturation: 35,
      vibrance: 30,
      lutName: "Golden Hour",
      lift: { x: 0.04, y: -0.02, luma: 0.02 },
      gamma: { x: 0.08, y: -0.04, luma: 0.05 },
      gain: { x: 0.18, y: -0.06, luma: 0.12 },
    },
  },
  {
    id: "moody",
    name: "Moody",
    category: "Film",
    // Cool dark misty mountain pine forest
    thumbnail:
      "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=260&q=80",
    grade: {
      presetName: "Moody",
      exposure: -0.35,
      contrast: 40,
      highlights: -30,
      shadows: 5,
      temperature: -14,
      tint: -4,
      saturation: -15,
      vibrance: 10,
      lutName: "Moody Noir",
      lift: { x: -0.08, y: 0.06, luma: -0.08 },
      gamma: { x: -0.02, y: 0.02, luma: -0.02 },
      gain: { x: -0.04, y: 0.08, luma: 0.05 },
    },
  },
  {
    id: "film-stock",
    name: "Film Stock",
    category: "Film",
    // Classic 35mm warm analog tones
    thumbnail:
      "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
    grade: {
      presetName: "Film Stock",
      exposure: 0.0,
      contrast: 18,
      highlights: -12,
      shadows: 18,
      temperature: 8,
      tint: 6,
      saturation: 20,
      vibrance: 15,
      lutName: "Kodak Portra 400",
      lift: { x: 0.02, y: 0.02, luma: 0.04 },
      gamma: { x: 0.04, y: 0.02, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.08 },
    },
  },
  {
    id: "vintage",
    name: "Vintage",
    category: "Vintage",
    thumbnail:
      "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?auto=format&fit=crop&w=260&q=80",
    grade: {
      presetName: "Vintage",
      exposure: 0.05,
      contrast: -10,
      highlights: -25,
      shadows: 30,
      temperature: 15,
      tint: 8,
      saturation: -10,
      vibrance: 5,
      lutName: "CineStill 800T",
      lift: { x: 0.05, y: -0.04, luma: 0.06 },
      gamma: { x: 0.02, y: 0.04, luma: 0.02 },
      gain: { x: 0.08, y: -0.05, luma: 0.05 },
    },
  },
];

export function GradePanel({
  grade,
  onChangeGrade,
  onCommit,
  onNavigateToLuts,
}: GradePanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [basicsOpen, setBasicsOpen] = useState(true);
  const [hslOpen, setHslOpen] = useState(false);
  const [colorMatchOpen, setColorMatchOpen] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);

  const carouselRef = useRef<HTMLDivElement | null>(null);

  const filteredLooks = LOOK_PRESETS.filter(
    (l) => selectedCategory === "All" || l.category === selectedCategory
  );

  const handleApplyLook = (preset: LookPreset) => {
    onChangeGrade({
      ...preset.grade,
      presetName: preset.name,
    });
    onCommit();
  };

  const scrollCarouselRight = () => {
    carouselRef.current?.scrollBy({ left: 160, behavior: "smooth" });
  };

  // Safe defaults
  const lift: ColorWheelValue = grade.lift || { x: 0, y: 0, luma: grade.liftLuma || 0 };
  const gamma: ColorWheelValue = grade.gamma || { x: 0, y: 0, luma: grade.gammaLuma || 0 };
  const gain: ColorWheelValue = grade.gain || { x: 0, y: 0, luma: grade.gainLuma || 0 };

  return (
    <div className="flex-1 flex flex-col gap-3 p-3 overflow-y-auto pr-2 scrollbar-thin select-none">
      {/* 1. LOOKS CAROUSEL SECTION */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <span className="text-xs font-semibold text-slate-200 mr-1">Looks</span>
            {(["All", "Cinematic", "Film", "Creative", "Vintage"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition cursor-pointer shrink-0 ${
                  selectedCategory === cat
                    ? "bg-purple-600 text-white shadow-xs"
                    : "bg-[#141724] hover:bg-[#1f2438] text-slate-400 hover:text-slate-200"
                }`}
              >
                {cat}
              </button>
            ))}
            <button
              type="button"
              onClick={scrollCarouselRight}
              className="p-1 rounded-full bg-[#141724] hover:bg-[#1f2438] text-slate-400 hover:text-white transition cursor-pointer shrink-0"
              title="Next looks"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          {onNavigateToLuts && (
            <button
              type="button"
              onClick={onNavigateToLuts}
              className="flex items-center gap-1 text-[10px] font-medium text-purple-400 hover:text-purple-300 transition shrink-0 cursor-pointer"
            >
              <span>More Looks</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        {/* Thumbnail Cards Row */}
        <div
          ref={carouselRef}
          className="flex items-center gap-2 overflow-x-auto scrollbar-none py-1 scroll-smooth"
        >
          {filteredLooks.map((look) => {
            const isSelected = grade.presetName === look.name;
            return (
              <button
                key={look.id}
                type="button"
                onClick={() => handleApplyLook(look)}
                className={`flex flex-col rounded-lg overflow-hidden shrink-0 w-28 border transition-all text-left cursor-pointer group relative ${
                  isSelected
                    ? "border-purple-500 shadow-lg shadow-purple-500/20 ring-1 ring-purple-500"
                    : "border-[#1e2336] hover:border-[#2f354f] bg-[#0c0e17]"
                }`}
              >
                {/* 16:9 Image Thumbnail */}
                <div className="w-full aspect-video relative bg-[#090b10] overflow-hidden">
                  <img
                    src={look.thumbnail}
                    alt={look.name}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  {isSelected && (
                    <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center shadow-md">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </div>
                  )}
                </div>

                {/* Name Label */}
                <div className="p-1.5 bg-[#0f111a] flex items-center justify-between">
                  <span className="text-[10px] font-medium text-slate-200 truncate leading-tight">
                    {look.name}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. COLOR WHEELS */}
      <ColorWheels
        lift={lift}
        gamma={gamma}
        gain={gain}
        onChangeLift={(val) => onChangeGrade({ lift: val })}
        onChangeGamma={(val) => onChangeGrade({ gamma: val })}
        onChangeGain={(val) => onChangeGrade({ gain: val })}
        onCommit={onCommit}
      />

      {/* 3. SPLINE CURVES */}
      <ColorCurves
        curves={grade.curves}
        onChangeCurve={(channel, points) => {
          onChangeGrade({
            curves: {
              ...(grade.curves || {}),
              [channel]: points,
            },
          });
        }}
        onCommit={onCommit}
      />

      {/* 4. BASICS SECTION (2-Column Sliders) */}
      <div className="flex flex-col rounded-xl bg-[#0f111a] border border-[#1b1f2e] overflow-hidden">
        <button
          type="button"
          onClick={() => setBasicsOpen((prev) => !prev)}
          className="flex items-center justify-between p-2.5 text-xs font-semibold text-slate-200 hover:bg-[#141724] transition cursor-pointer"
        >
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-purple-400" />
            <span>Basics</span>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
              basicsOpen ? "" : "-rotate-90"
            }`}
          />
        </button>

        {basicsOpen && (
          <div className="p-2.5 pt-1 border-t border-[#1b1f2e] grid grid-cols-2 gap-x-4 gap-y-2.5">
            {/* Left Column */}
            <ColorSlider
              label="Exposure"
              value={grade.exposure ?? 0}
              min={-5}
              max={5}
              step={0.05}
              format={(v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2))}
              onChange={(v) => onChangeGrade({ exposure: v })}
              onChangeEnd={onCommit}
            />

            {/* Right Column: Temperature */}
            <ColorSlider
              label="Temperature"
              value={grade.temperature ?? 0}
              min={-100}
              max={100}
              step={1}
              gradient="temperature"
              onChange={(v) => onChangeGrade({ temperature: v })}
              onChangeEnd={onCommit}
            />

            {/* Left Column: Contrast */}
            <ColorSlider
              label="Contrast"
              value={grade.contrast ?? 0}
              min={-100}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ contrast: v })}
              onChangeEnd={onCommit}
            />

            {/* Right Column: Tint */}
            <ColorSlider
              label="Tint"
              value={grade.tint ?? 0}
              min={-100}
              max={100}
              step={1}
              gradient="tint"
              onChange={(v) => onChangeGrade({ tint: v })}
              onChangeEnd={onCommit}
            />

            {/* Left Column: Highlights */}
            <ColorSlider
              label="Highlights"
              value={grade.highlights ?? 0}
              min={-100}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ highlights: v })}
              onChangeEnd={onCommit}
            />

            {/* Right Column: Saturation */}
            <ColorSlider
              label="Saturation"
              value={grade.saturation ?? 100}
              min={-100}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ saturation: v })}
              onChangeEnd={onCommit}
            />

            {/* Left Column: Shadows */}
            <ColorSlider
              label="Shadows"
              value={grade.shadows ?? 0}
              min={-100}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ shadows: v })}
              onChangeEnd={onCommit}
            />

            {/* Right Column: Vibrance */}
            <ColorSlider
              label="Vibrance"
              value={grade.vibrance ?? 0}
              min={-100}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ vibrance: v })}
              onChangeEnd={onCommit}
            />
          </div>
        )}
      </div>

      {/* 5. COLLAPSIBLE ACCORDION: HSL */}
      <div className="flex flex-col rounded-xl bg-[#0f111a] border border-[#1b1f2e] overflow-hidden">
        <button
          type="button"
          onClick={() => setHslOpen((p) => !p)}
          className="flex items-center justify-between p-2.5 text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#141724] transition cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full border border-purple-400 flex items-center justify-center">
              <div className="w-1 h-1 rounded-full bg-purple-400" />
            </div>
            <span>HSL</span>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${hslOpen ? "" : "-rotate-90"}`}
          />
        </button>

        {hslOpen && (
          <div className="p-3 border-t border-[#1b1f2e] space-y-2 text-[11px] text-slate-400">
            <div className="flex items-center justify-between">
              <span>Hue Target</span>
              <div className="flex items-center gap-1.5">
                {["#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7"].map(
                  (dotHex, idx) => (
                    <button
                      key={idx}
                      type="button"
                      style={{ background: dotHex }}
                      className="w-3.5 h-3.5 rounded-full border border-black/40 hover:scale-125 transition cursor-pointer shadow-xs"
                      title={dotHex}
                    />
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 6. COLLAPSIBLE ACCORDION: Color Match */}
      <div className="flex flex-col rounded-xl bg-[#0f111a] border border-[#1b1f2e] overflow-hidden">
        <button
          type="button"
          onClick={() => setColorMatchOpen((p) => !p)}
          className="flex items-center justify-between p-2.5 text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#141724] transition cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-3 h-3 text-purple-400" />
            <span>Color Match</span>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
              colorMatchOpen ? "" : "-rotate-90"
            }`}
          />
        </button>

        {colorMatchOpen && (
          <div className="p-3 border-t border-[#1b1f2e] space-y-2 text-[11px] text-slate-400">
            <p className="text-[10px] text-slate-500">
              Match this clip's lighting and tone with another clip on the timeline or an uploaded reference image.
            </p>
            <button
              type="button"
              className="w-full py-1.5 rounded-lg bg-[#161928] hover:bg-purple-600 hover:text-white text-slate-300 border border-[#252a42] text-[10px] font-medium transition cursor-pointer"
            >
              Match Selected Timeline Clip
            </button>
          </div>
        )}
      </div>

      {/* 7. COLLAPSIBLE ACCORDION: Effects */}
      <div className="flex flex-col rounded-xl bg-[#0f111a] border border-[#1b1f2e] overflow-hidden">
        <button
          type="button"
          onClick={() => setEffectsOpen((p) => !p)}
          className="flex items-center justify-between p-2.5 text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#141724] transition cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-3 h-3 text-purple-400" />
            <span>Effects</span>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
              effectsOpen ? "" : "-rotate-90"
            }`}
          />
        </button>

        {effectsOpen && (
          <div className="p-3 border-t border-[#1b1f2e] space-y-2.5">
            <ColorSlider
              label="Vignette"
              value={grade.vignette ?? 0}
              min={0}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ vignette: v })}
              onChangeEnd={onCommit}
            />
            <ColorSlider
              label="Film Grain"
              value={grade.filmGrain ?? 0}
              min={0}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ filmGrain: v })}
              onChangeEnd={onCommit}
            />
            <ColorSlider
              label="Halation"
              value={grade.halation ?? 0}
              min={0}
              max={100}
              step={1}
              onChange={(v) => onChangeGrade({ halation: v })}
              onChangeEnd={onCommit}
            />
          </div>
        )}
      </div>
    </div>
  );
}
