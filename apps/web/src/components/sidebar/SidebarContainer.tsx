import { MediaPanel } from "./MediaPanel";
import type { MatteBrushState } from "./MatteBrushControls";
import { StockPanel } from "./StockPanel";
import { StagePanel } from "./StagePanel";
import { MotionPanel } from "./MotionPanel";
import { MotionInspectorPanel } from "./MotionInspectorPanel";
import { TemplatesPanel } from "./TemplatesPanel";
import { EffectsPanel } from "./EffectsPanel";
import { AudioPanel } from "./AudioPanel";
import { VoicePanel } from "./VoicePanel";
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
import type { TimelineWireframeTemplate } from "@/lib/timeline-wireframe";
import type { SoundAsset } from "@/lib/sound-library";
import type { StockMediaAsset } from "@/lib/stock-media";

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
  onSaveTimelineTemplate?: (name?: string) => void;
  onApplyWireframeTemplate?: (template: TimelineWireframeTemplate) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onPreviewTextClip?: (startTime: number) => void;
  onApplyTranscriptKeepRanges?: (keepRanges: TimeRange[], reTimedCues: CaptionCue[]) => void;
  onSeekToTime?: (timeSec: number) => void;
  onAddCaptionsToTimeline?: (cues: CaptionCue[], styleId: CaptionStyleId) => void;
  onConvertCaptionsToTextClips?: (cues: CaptionCue[], styleId: CaptionStyleId) => void;
  onApplyTextStyleToAll?: (sourceClipId: string) => void;
  textLibrarySubTab?: "titles" | "effects" | "animations";
  onBrowseTextLibrary?: (subTab?: "titles" | "effects" | "animations") => void;
  onBackToInspector?: () => void;
  onRequestAi?: (text: string) => void;
  activeMatteBrush?: MatteBrushState | null;
  onChangeMatteBrush?: (brush: MatteBrushState | null) => void;
  onAddSoundAsset?: (asset: SoundAsset, addToTimeline?: boolean) => void;
  onImportStockAsset?: (asset: StockMediaAsset, addToTimeline?: boolean) => Promise<void>;
  onRecordedAudio?: (blob: Blob, durationSec: number, customName?: string) => void;
  duckDb?: number;
  onChangeDuckDb?: (db: number) => void;
  onNormalizeSelectedAudio?: () => void;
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
  onSaveTimelineTemplate,
  onApplyWireframeTemplate,
  onUpdateTextOverlay,
  onPreviewTextClip,
  onApplyTranscriptKeepRanges,
  onSeekToTime,
  onAddCaptionsToTimeline,
  onConvertCaptionsToTextClips,
  onApplyTextStyleToAll,
  textLibrarySubTab,
  onBrowseTextLibrary,
  onBackToInspector,
  onRequestAi,
  activeMatteBrush,
  onChangeMatteBrush,
  onAddSoundAsset,
  onImportStockAsset,
  setActiveTab,
  onRecordedAudio,
  duckDb,
  onChangeDuckDb,
  onNormalizeSelectedAudio,
}: SidebarContainerProps) {
  const titles: Record<SidebarTab, string> = {
    media: "Library",
    stock: "Stock Media",
    stage: "Grid",
    motion: "Camera Motion",
    inspector: "Clip Inspector",
    templates: "Templates & Skills",
    effects: "Effects",
    audio: "Fairlight Audio",
    voice: "Voice / Text-to-Speech",
    subtitles: "Subtitles & Captions",
    text: "Titles & Text",
    connectors: "AI Tools",
    settings: "Project Settings",
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#11131b] select-none">
      {/* Top Header: Hidden when an Inspector sub-view owns its own header */}
      {activeTab !== "inspector" &&
        !(activeTab === "effects" && Boolean(selectedClip?.effectConfig)) &&
        !(activeTab === "stage" && Boolean(activeStageClip)) && (
        <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center justify-between bg-[#11131b] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-sans font-semibold text-xs text-zinc-100 truncate">
              {titles[activeTab]}
            </span>
            {activeTab === "media" && (
              <span className="text-[11px] font-mono text-zinc-500">
                {mediaList.length} clips
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onToggleFullHeight && (
              <button
                type="button"
                onClick={onToggleFullHeight}
                className={`p-1.5 rounded-md transition cursor-pointer ${
                  isFullHeight
                    ? "text-zinc-100 bg-[#24252d] hover:bg-[#2c2e38]"
                    : "text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                }`}
                title={isFullHeight ? "Restore standard drawer height" : "Extend drawer to full height (span past timeline)"}
              >
                {isFullHeight ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            )}
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                title="Collapse sidebar"
              >
                <X className="w-4 h-4" />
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
        {activeTab === "stock" && (
          <StockPanel onImportStockAsset={onImportStockAsset} />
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
          inspectedMotionClip?.motionTransition && onUpdateMotionTransition ? (() => {
            const visualClips = (timelineClips || []).filter(
              (c) =>
                c.id !== inspectedMotionClip.id &&
                c.type !== "audio" &&
                c.type !== "stage" &&
                c.trackId !== "layout"
            );
            const cutStart = inspectedMotionClip.start;
            const sameTrackAdjacent = visualClips.find(
              (c) =>
                c.trackId === inspectedMotionClip.trackId &&
                Math.abs(c.start + c.duration - cutStart) <= 0.15
            );
            const anyTrackAdjacent =
              sameTrackAdjacent ??
              visualClips.find((c) => Math.abs(c.start + c.duration - cutStart) <= 0.15);
            const outgoingClip =
              anyTrackAdjacent ??
              visualClips
                .filter((c) => c.start + c.duration <= cutStart + 0.15)
                .sort((a, b) => b.start + b.duration - (a.start + a.duration))[0];
            return (
              <MotionInspectorPanel
                clip={inspectedMotionClip}
                outgoingClip={outgoingClip}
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
            );
          })() : (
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
              currentTime={currentTime || 0}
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
              onUpdateTextOverlay={onUpdateTextOverlay}
              onApplyTextStyleToAll={onApplyTextStyleToAll}
              onPreviewTextClip={onPreviewTextClip}
              onBrowseTextLibrary={onBrowseTextLibrary}
              captionStyleId={captionStyleId}
              onOpenCaptionThemes={() => setActiveTab?.("subtitles")}
              activeMatteBrush={activeMatteBrush}
              onChangeMatteBrush={onChangeMatteBrush}
              onRequestAi={onRequestAi}
            />
          )
        )}
        {activeTab === "templates" && (
          <TemplatesPanel
            hasTimelineClips={(timelineClips?.length ?? 0) > 0}
            onSaveTimelineTemplate={onSaveTimelineTemplate}
            onApplyWireframeTemplate={onApplyWireframeTemplate}
          />
        )}
        {activeTab === "effects" && (() => {
          const resolvedEffectVisualClip =
            (activeVisualClip &&
            (activeVisualClip.type === "video" || activeVisualClip.type === "image")
              ? activeVisualClip
              : null) ??
            (selectedClip &&
            (selectedClip.type === "video" || selectedClip.type === "image")
              ? selectedClip
              : null) ??
            timelineClips?.find(
              (c) =>
                (c.type === "video" || c.type === "image") &&
                (currentTime ?? 0) >= c.start &&
                (currentTime ?? 0) < c.start + c.duration
            ) ??
            timelineClips?.find((c) => c.type === "video" || c.type === "image") ??
            null;
          return (
            <EffectsPanel
              selectedTextClip={selectedTextClip}
              selectedVisualClip={resolvedEffectVisualClip}
              selectedEffectClip={
                selectedClip?.type === "effect" ||
                (selectedClip?.type === "adjustment" && Boolean(selectedClip?.effectConfig))
                  ? selectedClip
                  : null
              }
              onAddEffectClip={onAddEffectClip}
              onAddMediaClipAtClientX={onAddMediaClipAtClientX}
              onSelectClip={onSelectClip}
              onUpdateTextOverlay={onUpdateTextOverlay}
              onUpdateClip={onUpdateClip}
              onPreviewTextClip={onPreviewTextClip}
              onRequestAi={onRequestAi}
              activeMatteBrush={activeMatteBrush}
              onChangeMatteBrush={onChangeMatteBrush}
            />
          );
        })()}
        {activeTab === "audio" && (
          <AudioPanel
            onAddSoundAsset={onAddSoundAsset}
            onAddMediaClipAtClientX={onAddMediaClipAtClientX}
            onImportStockAsset={onImportStockAsset}
            onRecordedAudio={onRecordedAudio}
            duckDb={duckDb}
            onChangeDuckDb={onChangeDuckDb}
            selectedClip={selectedClip}
            onNormalizeSelectedAudio={onNormalizeSelectedAudio}
          />
        )}
        {activeTab === "voice" && (
          <VoicePanel
            currentTime={currentTime}
            captionStyleId={captionStyleId}
            onAddGeneratedAudio={onRecordedAudio}
            onAddCaptionsToTimeline={onAddCaptionsToTimeline}
          />
        )}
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
            onAddCaptionsToTimeline={onAddCaptionsToTimeline}
            onConvertCaptionsToTextClips={onConvertCaptionsToTextClips}
          />
        )}
        {activeTab === "text" && (
          <TextPanel
            selectedTextClip={selectedTextClip}
            onAddTextClip={onAddTextClip}
            onAddMediaClipAtClientX={onAddMediaClipAtClientX}
            onUpdateTextOverlay={onUpdateTextOverlay}
            onPreviewTextClip={onPreviewTextClip}
            initialSubTab={textLibrarySubTab}
            onBackToInspector={onBackToInspector}
            onRequestAi={onRequestAi}
          />
        )}
        {activeTab === "connectors" && <ConnectorsPanel />}
        {activeTab === "settings" && <SettingsPanel />}
      </div>
    </div>
  );
}
