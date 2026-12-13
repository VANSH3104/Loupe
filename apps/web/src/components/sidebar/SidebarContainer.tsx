import { MediaPanel } from "./MediaPanel";
import { StagePanel } from "./StagePanel";
import { MotionPanel } from "./MotionPanel";
import { MotionInspectorPanel } from "./MotionInspectorPanel";
import { TemplatesPanel } from "./TemplatesPanel";
import { EffectsPanel } from "./EffectsPanel";
import { AudioPanel } from "./AudioPanel";
import { SubtitlesPanel } from "./SubtitlesPanel";
import { TextPanel } from "./TextPanel";
import { ConnectorsPanel } from "./ConnectorsPanel";
import { SettingsPanel } from "./SettingsPanel";
import { ClipInspectorPanel } from "./ClipInspectorPanel";
import { ElementInspectorPanel } from "./ElementInspectorPanel";
import type { CreativeElement } from "@/lib/elements";
import type {
  CaptionCue,
  CaptionStyleId,
  TimeRange,
  TitleCardPreset,
  TranscriptWord,
} from "@/lib/captions-engine";
import type { VideoEffectPreset } from "@/lib/video-effects-registry";
import type { ClipTransform } from "@/types/models";
import { X, Maximize2, Minimize2 } from "lucide-react";
import type {
  SidebarTab,
  UploadedMedia,
  AspectRatio,
  TimelineClip,
  TimelineTrack,
  StagePreset,
  StageSlot,
} from "@/types/editor";

interface SidebarContainerProps {
  activeTab: SidebarTab;
  setActiveTab?: (tab: SidebarTab) => void;
  mediaList: UploadedMedia[];
  activeMediaUrl: string | null;
  onSelectMedia: (m: UploadedMedia) => void;
  onUploadFiles: (files: FileList | null) => void;
  onDeleteMedia: (id: string) => void;
  onAddToTimeline?: (m: UploadedMedia) => void;
  onAddMediaClipAtClientX?: (m: UploadedMedia, trackId: string, clientX: number) => void;
  onDropMediaOnCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void;
  onToggleCollapse?: () => void;
  isFullHeight?: boolean;
  onToggleFullHeight?: () => void;
  onRelinkMedia?: (mediaId: string, file: File) => void;
  onRelinkFolder?: (files: FileList | null) => void;
  aspectRatio: AspectRatio;
  setAspectRatio: (aspect: AspectRatio) => void;
  selectedClip?: TimelineClip | null;
  onUpdateColorGrade?: (grade: any) => void;
  timelineClips?: TimelineClip[];
  tracks?: TimelineTrack[];
  currentTime?: number;
  onApplyStageNode?: (preset: StagePreset, slots: StageSlot[], duration?: number) => void;
  onApplyCameraMotion?: (motion: any) => void;
  inspectedMotionClip?: TimelineClip | null;
  onUpdateMotionTransition?: (clipId: string, patch: any) => void;
  onApplyMotionToAllCuts?: (motion: any, trackId: string) => void;
  onRemoveMotionTransition?: (clipId: string) => void;
  onCloseMotionInspector?: () => void;
  onCloseInspector?: () => void;
  onUpdateStageSlots?: (clipId: string, slots: StageSlot[], presetId?: string, presetName?: string, recordUndo?: boolean) => void;
  onAssignMediaToSlotTrack?: (stageClipId: string, slotId: string, media: { name: string; url: string; type?: "video" | "image"; id?: string }) => void;
  activeStageClip?: TimelineClip | null;
  selectedSlotIds?: string[];
  onSelectSlotIds?: (ids: string[]) => void;
  transform?: ClipTransform;
  onUpdateTransform?: (updates: Partial<ClipTransform>) => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  onSplitClip?: (clipId: string) => void;
  onDeleteClip?: (clipId: string) => void;
  onDuplicateClip?: (clipId: string) => void;
  onSelectClip?: (id: string) => void;
  selectedElement?: CreativeElement | null;
  creativeElements?: readonly CreativeElement[];
  onUpdateElement?: (id: string, patch: Partial<CreativeElement>, recordUndo?: boolean) => void;
  onDeleteElement?: (id: string) => void;
  onDuplicateElement?: (id: string) => void;
  onUngroupElement?: (groupId: string) => void;
  onReparentElement?: (elementId: string, newParentId: string | null) => void;
  onReorderElement?: (elementId: string, deltaLayer: number) => void;
  activeVisualClip?: TimelineClip | null;
  selectedTextClip?: TimelineClip | null;
  captionCues?: CaptionCue[];
  transcriptWords?: TranscriptWord[];
  captionStyleId?: CaptionStyleId;
  onChangeCaptionStyle?: (styleId: CaptionStyleId) => void;
  onSetTranscriptData?: (words: TranscriptWord[], cues: CaptionCue[]) => void;
  onAddTextClip?: (preset: TitleCardPreset) => void;
  onAddEffectClip?: (preset: VideoEffectPreset) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onPreviewTextClip?: (startTime: number) => void;
  onApplyTranscriptKeepRanges?: (keepRanges: TimeRange[], reTimedCues: CaptionCue[]) => void;
  onSeekToTime?: (timeSec: number) => void;
  onConvertCaptionsToTextClips?: (cues: CaptionCue[], styleId: CaptionStyleId) => void;
  onApplyTextStyleToAll?: (sourceClipId: string) => void;
  onDeleteTextClip?: (clipId: string) => void;
  onRequestAi?: (text: string) => void;
}

export function SidebarContainer({
  activeTab,
  mediaList,
  activeMediaUrl,
  onSelectMedia,
  onUploadFiles,
  onDeleteMedia,
  onAddToTimeline,
  onAddMediaClipAtClientX,
  onDropMediaOnCanvas,
  onToggleCollapse,
  isFullHeight = false,
  onToggleFullHeight,
  onRelinkMedia,
  onRelinkFolder,
  aspectRatio,
  setAspectRatio,
  selectedClip,
  onUpdateColorGrade,
  timelineClips,
  tracks,
  currentTime,
  onApplyStageNode,
  onApplyCameraMotion,
  inspectedMotionClip,
  onUpdateMotionTransition,
  onApplyMotionToAllCuts,
  onRemoveMotionTransition,
  onCloseMotionInspector,
  onCloseInspector,
  onUpdateStageSlots,
  onAssignMediaToSlotTrack,
  activeStageClip,
  selectedSlotIds,
  onSelectSlotIds,
  transform,
  onUpdateTransform,
  onUpdateClip,
  onSplitClip,
  onDeleteClip,
  onDuplicateClip,
  onSelectClip,
  selectedElement,
  creativeElements,
  onUpdateElement,
  onDeleteElement,
  onDuplicateElement,
  onUngroupElement,
  onReparentElement,
  onReorderElement,
  activeVisualClip,
  selectedTextClip,
  captionCues,
  transcriptWords,
  captionStyleId,
  onChangeCaptionStyle,
  onSetTranscriptData,
  onAddTextClip,
  onAddEffectClip,
  onUpdateTextOverlay,
  onPreviewTextClip,
  onApplyTranscriptKeepRanges,
  onSeekToTime,
  onConvertCaptionsToTextClips,
  onApplyTextStyleToAll,
  onDeleteTextClip,
  onRequestAi,
}: SidebarContainerProps) {
  const titles: Record<SidebarTab, string> = {
    media: "Library",
    stage: "Grid",
    motion: "Camera Motion",
    inspector: "Clip Inspector",
    templates: "Timeline Presets",
    effects: "Effects",
    color: "Color Grading & Wheels",
    audio: "Fairlight Audio",
    subtitles: "Subtitles & Captions",
    text: "Titles & Text",
    connectors: "AI Tools",
    settings: "Project Settings",
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#11131b] select-none">
      {/* Top Header: Hidden for Clip Inspector so Inspector owns the top bar matching Image 1 & 2 */}
      {activeTab !== "inspector" && (
        <div className="h-10 px-3.5 border-b border-[#1f2230] flex items-center justify-between bg-[#0e1017] shrink-0">
          <span className="font-semibold text-xs tracking-wide text-white uppercase font-mono">
            {titles[activeTab]}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-slate-500">
              {activeTab === "media" ? `${mediaList.length} clips` : null}
            </span>
            {onToggleFullHeight && (
              <button
                onClick={onToggleFullHeight}
                className={`p-1 rounded transition cursor-pointer ${
                  isFullHeight
                    ? "text-indigo-400 bg-indigo-500/15 hover:bg-indigo-500/25"
                    : "text-slate-400 hover:text-white hover:bg-white/[0.08]"
                }`}
                title={isFullHeight ? "Restore standard drawer height" : "Extend drawer to full height (span past timeline)"}
              >
                {isFullHeight ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            {onToggleCollapse && (
              <button
                onClick={onToggleCollapse}
                className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
                title="Close drawer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === "media" && (
          <MediaPanel
            mediaList={mediaList}
            activeMediaUrl={activeMediaUrl}
            onSelectMedia={onSelectMedia}
            onUploadFiles={onUploadFiles}
            onDeleteMedia={onDeleteMedia}
            onAddToTimeline={onAddToTimeline}
            onAddMediaClipAtClientX={onAddMediaClipAtClientX}
            onDropMediaOnCanvas={onDropMediaOnCanvas}
            onRelinkMedia={onRelinkMedia}
            onRelinkFolder={onRelinkFolder}
            timelineClips={timelineClips}
          />
        )}
        {activeTab === "stage" && (
          <StagePanel
            mediaList={mediaList}
            clips={timelineClips || []}
            tracks={tracks || []}
            currentTime={currentTime || 0}
            onApplyStageNode={onApplyStageNode || (() => {})}
            onCloseInspector={onCloseInspector}
            onUpdateStageSlots={onUpdateStageSlots}
            onAssignMediaToSlotTrack={onAssignMediaToSlotTrack}
            onUploadMedia={onUploadFiles}
            activeStageClip={activeStageClip}
            selectedSlotIds={selectedSlotIds}
            onSelectSlotIds={onSelectSlotIds}
          />
        )}
        {activeTab === "motion" && (
          inspectedMotionClip?.motionTransition && onUpdateMotionTransition ? (
            <MotionInspectorPanel
              clip={inspectedMotionClip}
              trackName={tracks?.find((t) => t.id === inspectedMotionClip.trackId)?.name || "Track"}
              totalCutCount={
                (timelineClips || []).filter(
                  (c) =>
                    c.type !== "audio" &&
                    c.type !== "stage" &&
                    c.trackId === inspectedMotionClip.trackId
                ).length
              }
              onUpdateMotion={onUpdateMotionTransition}
              onApplyToAllCuts={onApplyMotionToAllCuts || (() => {})}
              onRemoveMotion={onRemoveMotionTransition || (() => {})}
              onClose={onCloseMotionInspector || (() => {})}
            />
          ) : (
            <MotionPanel onApplyCameraMotion={onApplyCameraMotion} onRequestAi={onRequestAi} />
          )
        )}
        {activeTab === "inspector" && (
          selectedElement &&
          (["shape", "group", "composition"] as string[]).includes(selectedElement.type) &&
          !(selectedElement.metadata as Record<string, unknown> | undefined)?.stagePresetId &&
          selectedClip?.type !== "stage" &&
          !selectedClip?.stageSlots &&
          onUpdateElement ? (
            <ElementInspectorPanel
              element={selectedElement}
              allElements={creativeElements ?? []}
              onUpdateElement={onUpdateElement}
              onDeleteElement={onDeleteElement ?? (() => {})}
              onDuplicateElement={onDuplicateElement ?? (() => {})}
              onUngroupElement={onUngroupElement ?? (() => {})}
              onReparentElement={onReparentElement ?? (() => {})}
              onReorderElement={onReorderElement ?? (() => {})}
              onClose={onCloseInspector}
            />
          ) : (
            <ClipInspectorPanel
              selectedClip={selectedClip || null}
              clips={timelineClips}
              onSelectClip={onSelectClip}
              transform={transform}
              onUpdateTransform={onUpdateTransform}
              onUpdateClip={onUpdateClip}
              onUpdateColorGrade={onUpdateColorGrade}
              onSplitClip={onSplitClip}
              onDeleteClip={onDeleteClip}
              onDuplicateClip={onDuplicateClip}
              onClose={onCloseInspector}
              isExpanded={isFullHeight}
              onToggleExpand={onToggleFullHeight}
            />
          )
        )}
        {activeTab === "templates" && (
          <TemplatesPanel currentAspect={aspectRatio} onSelectAspect={setAspectRatio} />
        )}
        {activeTab === "effects" && (
          <EffectsPanel
            selectedTextClip={selectedTextClip}
            selectedVisualClip={activeVisualClip || selectedClip || null}
            selectedEffectClip={selectedClip?.type === "effect" ? selectedClip : null}
            onAddEffectClip={onAddEffectClip}
            onAddMediaClipAtClientX={onAddMediaClipAtClientX}
            onSelectClip={onSelectClip}
            onUpdateTextOverlay={onUpdateTextOverlay}
            onUpdateClip={onUpdateClip}
            onPreviewTextClip={onPreviewTextClip}
            onRequestAi={onRequestAi}
          />
        )}
        {activeTab === "audio" && <AudioPanel />}
        {activeTab === "subtitles" && (
          <SubtitlesPanel
            activeClip={
              (activeVisualClip?.filePath ? activeVisualClip : null) ??
              (selectedClip?.filePath ? selectedClip : null) ??
              timelineClips?.find(
                (c) => Boolean(c.filePath) && (c.type === "video" || c.type === "audio")
              ) ??
              activeVisualClip ??
              selectedClip ??
              timelineClips?.find((c) => c.type === "video" || c.type === "audio") ??
              null
            }
            currentTime={currentTime}
            captionCues={captionCues}
            transcriptWords={transcriptWords}
            captionStyleId={captionStyleId}
            onChangeCaptionStyle={onChangeCaptionStyle}
            onSetTranscriptData={onSetTranscriptData}
            onApplyTranscriptKeepRanges={onApplyTranscriptKeepRanges}
            onSeekToTime={onSeekToTime}
            onConvertCaptionsToTextClips={onConvertCaptionsToTextClips}
          />
        )}
        {activeTab === "text" && (
          <TextPanel
            currentTime={currentTime}
            selectedTextClip={selectedTextClip}
            activeVisualClip={activeVisualClip}
            onUpdateClip={onUpdateClip}
            onAddTextClip={onAddTextClip}
            onAddMediaClipAtClientX={onAddMediaClipAtClientX}
            onUpdateTextOverlay={onUpdateTextOverlay}
            onPreviewTextClip={onPreviewTextClip}
            onApplyTextStyleToAll={onApplyTextStyleToAll}
            onDeleteTextClip={onDeleteTextClip}
            onRequestAi={onRequestAi}
          />
        )}
        {activeTab === "connectors" && <ConnectorsPanel />}
        {activeTab === "settings" && <SettingsPanel />}
      </div>
    </div>
  );
}
