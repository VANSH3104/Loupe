import type { TimelineClip } from "@/types";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import { resolveClipSourceTime, resolveMediaIdentity } from "@/lib/matting";
import {
  getEffectAlphaMaskCanvas,
  getFastPlayableUrl,
  getSubjectAlphaMaskCanvas,
  getTextAlphaMaskCanvas,
  preAnalyzeClipMattes,
  renderForegroundPersonMask,
} from "@/lib/subject-segmentation";
import {
  buildFramePlan,
  mergeColorGrades,
  UnifiedWebGLCompositor,
} from "@/lib/unified-webgl-compositor";

export interface StreamAudioClipPayload {
  file_path: string;
  start: number;
  duration: number;
  source_in: number;
  volume: number;
  speed: number;
  fade_in?: number | null;
  fade_out?: number | null;
}

export interface OfflineStreamExportOptions {
  clips: TimelineClip[];
  audioClips?: StreamAudioClipPayload[];
  trackOrderIds?: string[];
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoBitrateKbps: number;
  audioBitrateKbps?: number;
  codec?: string;
  tenBit?: boolean;
  hardwareAccel?: boolean;
  onProgress: (percent: number, frameIndex: number, totalFrames: number) => void;
  onFrame?: (canvas: HTMLCanvasElement, t: number) => void;
  isCancelled?: () => boolean;
}

function needsCorsAttr(url: string): boolean {
  if (!url) return false;
  if (
    url.startsWith("blob:") ||
    url.startsWith("data:") ||
    url.startsWith("asset:") ||
    url.startsWith("tauri:") ||
    url.startsWith("/")
  ) {
    return false;
  }
  try {
    const parsed = new URL(url, window.location.href);
    if (
      parsed.hostname === "asset.localhost" ||
      parsed.hostname === "tauri.localhost" ||
      parsed.origin === window.location.origin
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function waitForPaintedFrameOrThrow(
  video: HTMLVideoElement,
  minMediaTime: number,
  eps: number,
  seekRan: boolean
): Promise<void> {
  // When "seeked" already fired on a paused <video>, WebKit/Chromium have decoded the target
  // frame; awaiting rVFC on a paused element often stalls for the full timeout (~250ms/frame).
  if (seekRan) {
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    const tol = Math.max(eps * 2, 0.05);
    if (Math.abs(video.currentTime - minMediaTime) > tol) {
      throw new Error(`Frame not presented at ${minMediaTime.toFixed(3)}s`);
    }
    return;
  }

  const rvfc = (video as HTMLVideoElement & {
    requestVideoFrameCallback?: (cb: (now: number, metadata: { mediaTime: number }) => void) => number;
  }).requestVideoFrameCallback;

  if (typeof rvfc === "function") {
    const ok = await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (v: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      };
      const timer = setTimeout(() => done(false), 45);
      try {
        rvfc.call(video, (_now: number, metadata: { mediaTime: number }) => {
          done(metadata.mediaTime >= minMediaTime - Math.max(eps, 0.05));
        });
      } catch {
        done(false);
      }
    });
    if (ok) return;
  }

  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  if (Math.abs(video.currentTime - minMediaTime) > Math.max(eps * 2, 0.05)) {
    throw new Error(`Frame not presented at ${minMediaTime.toFixed(3)}s`);
  }
}

async function seekVideoDeterministically(
  video: HTMLVideoElement,
  targetTime: number,
  fps: number
): Promise<void> {
  if (!video.paused) {
    video.pause();
  }
  const duration =
    Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
  const clamped = Math.max(
    0,
    Math.min(
      targetTime,
      duration === Infinity ? targetTime : Math.max(0, duration - 0.001)
    )
  );
  if (!Number.isFinite(clamped)) return;

  const eps = 0.5 / Math.max(1, fps);
  let seekRan = false;
  if (Math.abs(video.currentTime - clamped) > eps) {
    seekRan = true;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        video.removeEventListener("seeked", onSeeked);
        video.removeEventListener("error", onError);
      };
      const onSeeked = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Video seek failed at ${clamped.toFixed(3)}s`));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Video seek timed out at ${clamped.toFixed(3)}s`));
      }, 3000);
      video.addEventListener("seeked", onSeeked, { once: true });
      video.addEventListener("error", onError, { once: true });
      try {
        video.currentTime = clamped;
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    });

    if (Math.abs(video.currentTime - clamped) > Math.max(eps * 2, 0.05)) {
      throw new Error(
        `Video seek landed at ${video.currentTime.toFixed(3)}s instead of ${clamped.toFixed(3)}s`
      );
    }
  }

  await waitForPaintedFrameOrThrow(video, clamped, eps, seekRan);

  if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        video.removeEventListener("canplay", done);
        video.removeEventListener("loadeddata", done);
        resolve();
      };
      const t = setTimeout(done, 500);
      video.addEventListener("canplay", done, { once: true });
      video.addEventListener("loadeddata", done, { once: true });
    });
  }
}

async function preloadClipMedia(
  clips: TimelineClip[],
  videoHost?: HTMLElement | null
): Promise<Map<string, HTMLVideoElement | HTMLImageElement>> {
  const mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();

  await Promise.all(
    clips.map(async (clip) => {
      const rawUrl = clip.url;
      const resolvedUrl = getFastPlayableUrl(rawUrl) || rawUrl;
      if (!resolvedUrl) return;

      if (clip.type === "image") {
        await new Promise<void>((resolve) => {
          let retried = false;
          const tryLoad = (url: string, withCors: boolean) => {
            const img = new Image();
            if (withCors) img.crossOrigin = "anonymous";
            img.onload = () => {
              mediaMap.set(clip.id, img);
              resolve();
            };
            img.onerror = () => {
              if (withCors && !retried) {
                retried = true;
                tryLoad(url, false);
              } else if (rawUrl && url !== rawUrl && !retried) {
                retried = true;
                tryLoad(rawUrl, needsCorsAttr(rawUrl));
              } else {
                resolve();
              }
            };
            img.src = url;
          };
          tryLoad(resolvedUrl, needsCorsAttr(resolvedUrl));
        });
      } else if (clip.type === "video" || !clip.type) {
        await new Promise<void>((resolve) => {
          let settled = false;
          let retried = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = setTimeout(finish, 8000);
          const tryLoad = (url: string, withCors: boolean) => {
            const vid = document.createElement("video");
            if (withCors) vid.crossOrigin = "anonymous";
            vid.muted = true;
            vid.playsInline = true;
            vid.preload = "auto";
            if (videoHost) {
              vid.style.width = "2px";
              vid.style.height = "2px";
              videoHost.appendChild(vid);
            }
            const onReady = () => {
              clearTimeout(timer);
              mediaMap.set(clip.id, vid);
              finish();
            };
            vid.onloadeddata = onReady;
            vid.oncanplay = onReady;
            vid.onerror = () => {
              if (withCors && !retried) {
                retried = true;
                tryLoad(url, false);
              } else if (rawUrl && url !== rawUrl && !retried) {
                retried = true;
                tryLoad(rawUrl, needsCorsAttr(rawUrl));
              } else {
                clearTimeout(timer);
                finish();
              }
            };
            vid.src = url;
            try {
              vid.load();
            } catch {
              // ignore
            }
          };
          tryLoad(resolvedUrl, needsCorsAttr(resolvedUrl));
        });
      }
    })
  );

  return mediaMap;
}

export async function runOfflineStreamExport(
  options: OfflineStreamExportOptions
): Promise<string> {
  const {
    clips,
    audioClips = [],
    trackOrderIds,
    captionCues,
    captionStyleId,
    outputPath,
    width,
    height,
    fps,
    durationSec,
    videoBitrateKbps,
    audioBitrateKbps = 192,
    codec = "h264",
    tenBit = false,
    hardwareAccel = true,
    onProgress,
    onFrame,
    isCancelled,
  } = options;

  // Ensure even dimensions for yuv420p
  const safeW = Math.max(2, Math.floor(width / 2) * 2);
  const safeH = Math.max(2, Math.floor(height / 2) * 2);
  const safeFps = Math.max(1, Math.min(120, Number.isFinite(fps) && fps > 0 ? fps : 30));
  const totalSec = Math.max(1 / safeFps, durationSec);
  const totalFrames = Math.max(1, Math.ceil(totalSec * safeFps));

  const { invoke } = await import("@tauri-apps/api/core");
  const { computeGrading } = await import("@/components/player/VideoPlayer");

  // Mount export <video> elements in an offscreen 2x2px host so WKWebView/Safari
  // keeps hardware video decoding active across seeks instead of freezing detached elements.
  let exportVideoHost: HTMLDivElement | null = null;
  if (typeof document !== "undefined" && document.body) {
    exportVideoHost = document.createElement("div");
    exportVideoHost.setAttribute("aria-hidden", "true");
    exportVideoHost.style.cssText =
      "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1;";
    document.body.appendChild(exportVideoHost);
  }

  const mediaMap = await preloadClipMedia(clips, exportVideoHost);

  // Also preload media referenced by stage slots (A7).
  const slotSyntheticClips: TimelineClip[] = [];
  for (const clip of clips) {
    if (clip.type !== "stage" || !clip.stageSlots?.length) continue;
    for (const slot of clip.stageSlots) {
      const slotKey = slot.clipId || slot.slotId;
      if (!slotKey || mediaMap.has(slotKey)) continue;
      const slotUrl = slot.mediaUrl;
      if (!slotUrl) continue;
      slotSyntheticClips.push({
        id: slotKey,
        name: slot.label || slotKey,
        type: slot.mediaType === "image" ? "image" : "video",
        url: slotUrl,
        start: clip.start,
        duration: clip.duration,
        trackId: slot.trackId || clip.trackId,
      } as TimelineClip);
    }
  }
  if (slotSyntheticClips.length > 0) {
    const slotMedia = await preloadClipMedia(slotSyntheticClips, exportVideoHost);
    for (const [k, v] of slotMedia.entries()) {
      mediaMap.set(k, v);
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = safeW;
  canvas.height = safeH;
  const ctx2d = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx2d) {
    throw new Error("Could not acquire 2D canvas context for offline export");
  }

  const compositor = new UnifiedWebGLCompositor(safeW, safeH);
  const maskTargetCanvas = document.createElement("canvas");
  maskTargetCanvas.width = Math.min(640, safeW);
  maskTargetCanvas.height = Math.min(360, safeH);

  // Pre-warm masks at exact export fps and resolution when any clip needs segmentation (B1).
  const hasAnyScopedFx = clips.some(
    (c) =>
      !c.disabled &&
      (c.type === "effect" || c.type === "adjustment") &&
      (c.effectConfig?.applyTo === "subject" || c.effectConfig?.applyTo === "background")
  );
  const hasAnyBehindText = clips.some(
    (c) => !c.disabled && Boolean(c.textOverlay?.behindSubject)
  );
  for (const clip of clips) {
    if (clip.disabled || clip.type !== "video") continue;
    const needsClipMask = Boolean(clip.matte?.enabled || hasAnyScopedFx || hasAnyBehindText);
    if (!needsClipMask) continue;
    const media = mediaMap.get(clip.id);
    if (!(media instanceof HTMLVideoElement) || media.videoWidth <= 0 || media.videoHeight <= 0) {
      continue;
    }
    const sourceUrl = getFastPlayableUrl(clip.url) || clip.url;
    if (!sourceUrl) continue;
    try {
      await preAnalyzeClipMattes({
        clipKey: resolveMediaIdentity(clip),
        sourceUrl,
        durationSec: clip.mediaDuration ?? clip.duration,
        fps: safeFps,
        centerTimeSec: resolveClipSourceTime(clip, clip.start + clip.duration / 2),
        direction: "forward",
        resolutionKey: `${media.videoWidth}x${media.videoHeight}`,
        engineId: clip.matte?.engine ?? "auto",
        prompts: clip.matte?.prompts,
        onProgress: (p) => {
          onProgress(Math.min(10, Math.round((p.percent || 0) * 0.1)), 0, totalFrames);
        },
      });
    } catch {
      // Fall back to on-demand per-frame segmentation if pre-warm aborts.
    }
  }

  // UnifiedWebGLCompositor.renderFrame outputs onto a top-down 2D canvas, so vflip is false.
  const sessionId = await invoke<string>("export_start", {
    config: {
      output_path: outputPath,
      width: safeW,
      height: safeH,
      fps: safeFps,
      codec,
      video_bitrate_kbps: Math.max(0, Math.round(videoBitrateKbps)),
      audio_bitrate_kbps: Math.max(64, Math.min(512, Math.round(audioBitrateKbps))),
      ten_bit: tenBit,
      vflip: false,
      hardware_accel: hardwareAccel,
      total_frames: totalFrames,
      duration_sec: totalSec,
      audio_clips: audioClips,
    },
  });

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (isCancelled?.()) {
        await invoke("export_cancel", { sessionId });
        throw new Error("Export cancelled by user");
      }

      const t = i / safeFps;
      const plan = buildFramePlan(clips, t, trackOrderIds);

      // Deterministically seek every active video clip (and stage slot videos) in parallel before mask or texture upload.
      const seekTasks: Promise<void>[] = [];
      for (const layer of plan.visualLayers) {
        if (layer.clip.type === "stage" && layer.clip.stageSlots?.length) {
          for (const slot of layer.clip.stageSlots) {
            const slotKey = slot.clipId || slot.slotId;
            const slotMedia = slotKey ? mediaMap.get(slotKey) : null;
            if (slotMedia instanceof HTMLVideoElement) {
              const slotClip = slotSyntheticClips.find((s) => s.id === slotKey) ?? layer.clip;
              seekTasks.push(seekVideoDeterministically(slotMedia, resolveClipSourceTime(slotClip, t), safeFps));
            }
          }
          continue;
        }
        const media = mediaMap.get(layer.clip.id);
        if (media instanceof HTMLVideoElement) {
          const sourceTime = resolveClipSourceTime(layer.clip, t);
          seekTasks.push(seekVideoDeterministically(media, sourceTime, safeFps));
        }
      }
      if (seekTasks.length > 0) {
        await Promise.all(seekTasks);
      }

      const primaryVisual = plan.visualLayers[0]?.clip;
      const primaryMedia = primaryVisual ? mediaMap.get(primaryVisual.id) : null;
      const hasScopedFx = plan.effectLayers.some(
        (fx) =>
          fx.clip.effectConfig?.applyTo === "subject" ||
          fx.clip.effectConfig?.applyTo === "background"
      );
      const hasBehindText = plan.textLayers.some((tx) =>
        Boolean(tx.textOverlay?.behindSubject)
      );
      const needsMask = Boolean(
        primaryVisual &&
          primaryMedia &&
          (primaryVisual.matte?.enabled || hasScopedFx || hasBehindText)
      );

      let maskReady = false;
      if (needsMask && primaryVisual && primaryMedia) {
        const allStrokes = primaryVisual.matte?.strokes ?? [];
        const matteStrokes = allStrokes.filter((s) => (s.scope ?? "matte") === "matte");
        const effectStrokes = allStrokes.filter((s) => s.scope === "effect");
        const textStrokes = allStrokes.filter((s) => s.scope === "text");
        const sourceTime = resolveClipSourceTime(primaryVisual, t);
        const maskCacheKey = resolveMediaIdentity(primaryVisual);
        maskReady = await renderForegroundPersonMask(
          primaryMedia,
          maskTargetCanvas,
          maskCacheKey,
          {
            filePath: primaryVisual.filePath || "",
            timeSec: sourceTime,
            fps: safeFps,
            mediaKey: maskCacheKey,
            clipId: primaryVisual.id,
            clipName: primaryVisual.name,
            isPlaying: false,
            previewMode: "scrub",
            quality: "export",
            matteState: primaryVisual.matte
              ? { ...primaryVisual.matte, strokes: matteStrokes }
              : undefined,
            effectStrokes,
            textStrokes,
            computeEffectMask: hasScopedFx,
            computeTextMask: hasBehindText,
          }
        );
      }

      const activeAdjustments = clips.filter(
        (c) =>
          !c.disabled &&
          c.colorGrade &&
          (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
          t >= c.start - 0.005 &&
          t < c.start + c.duration
      );
      const mergedAdjustmentGrade = activeAdjustments.reduce<any>(
        (acc, c) => (acc ? mergeColorGrades(acc, c.colorGrade) : c.colorGrade),
        undefined
      );

      compositor.renderFrame(
        canvas,
        plan,
        (clipId) => mediaMap.get(clipId) ?? null,
        (clipId) => {
          const vc = plan.visualLayers.find((l) => l.clip.id === clipId)?.clip;
          return vc?.matte?.enabled && maskReady ? getSubjectAlphaMaskCanvas() : null;
        },
        maskReady
          ? {
              effectMask: hasScopedFx ? getEffectAlphaMaskCanvas() : null,
              textInvertedMask: hasBehindText ? getTextAlphaMaskCanvas() : null,
            }
          : undefined,
        captionCues?.length ? { cues: captionCues, styleId: captionStyleId } : undefined,
        (clipId) => {
          const vc = plan.visualLayers.find((l) => l.clip.id === clipId)?.clip;
          const cg = mergedAdjustmentGrade
            ? mergeColorGrades(vc?.colorGrade, mergedAdjustmentGrade)
            : vc?.colorGrade;
          return computeGrading(cg, clipId).filterCss;
        }
      );

      if (i % 4 === 0 || i === totalFrames - 1) {
        onFrame?.(canvas, t);
      }

      // WebGL2 PBO + fenceSync async readback (2 frames in flight), with 2D getImageData fallback (B3).
      const enqueued = compositor.enqueuePboReadback(canvas, i);
      if (enqueued) {
        if (compositor.pendingReadbackCount >= 2) {
          const drained = await compositor.drainOldestPboReadback();
          if (drained) {
            await invoke("export_push_frame", drained.bytes, {
              headers: { "x-session-id": sessionId },
            });
            const pct = Math.min(99, Math.round(((drained.frameIndex + 1) / totalFrames) * 100));
            onProgress(pct, drained.frameIndex + 1, totalFrames);
          }
        }
      } else {
        const imageData = ctx2d.getImageData(0, 0, safeW, safeH);
        const rawBytes = new Uint8Array(
          imageData.data.buffer,
          imageData.data.byteOffset,
          imageData.data.byteLength
        );
        await invoke("export_push_frame", rawBytes, {
          headers: { "x-session-id": sessionId },
        });
        const pct = Math.min(99, Math.round(((i + 1) / totalFrames) * 100));
        onProgress(pct, i + 1, totalFrames);
      }
    }

    while (compositor.pendingReadbackCount > 0) {
      if (isCancelled?.()) {
        await invoke("export_cancel", { sessionId });
        throw new Error("Export cancelled by user");
      }
      const drained = await compositor.drainOldestPboReadback();
      if (drained) {
        await invoke("export_push_frame", drained.bytes, {
          headers: { "x-session-id": sessionId },
        });
        const pct = Math.min(99, Math.round(((drained.frameIndex + 1) / totalFrames) * 100));
        onProgress(pct, drained.frameIndex + 1, totalFrames);
      }
    }

    const finalPath = await invoke<string>("export_finish", { sessionId });
    onProgress(100, totalFrames, totalFrames);
    return finalPath;
  } catch (err) {
    try {
      await invoke("export_cancel", { sessionId });
    } catch {
      // Session may already be removed after finish/push failure.
    }
    throw err;
  } finally {
    compositor.disposeReadback();
    for (const [, media] of mediaMap.entries()) {
      if (media instanceof HTMLVideoElement) {
        media.pause();
        media.removeAttribute("src");
        media.load();
        media.remove();
      }
    }
    exportVideoHost?.remove();
  }
}
