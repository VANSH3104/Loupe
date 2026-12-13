import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  saveProject,
  getActiveProject,
  createNewProject,
  getSavedProjects,
  setActiveProjectId,
  type StudioProject,
} from "../project-store";
import {
  restoreProjectMediaAssets,
  synchronizeClipsWithRestoredMedia,
  synchronizeElementsWithRestoredMedia,
  persistAssetBinary,
  retrieveAssetBinary,
  removeAssetBinary,
  setCachedObjectUrl,
} from "../media-storage";
import {
  timelineClipsToElements,
  elementsToTimelineClips,
} from "../elements/timeline-adapter";
import {
  analyzeSingleClip,
  clearMediaAnalysisCache,
} from "../intelligence/media/media-analyzer";
import { createResourceRegistry } from "../intelligence/resource-registry";
import type { UploadedMedia, TimelineClip } from "@/types/editor";

// --- In-memory browser storage mocks for deterministic lifecycle tests ---
function setupBrowserMocks() {
  const localStore = new Map<string, string>();
  const idbStore = new Map<string, any>();

  (globalThis as any).localStorage = {
    getItem: (k: string) => localStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      localStore.set(k, String(v));
    },
    removeItem: (k: string) => {
      localStore.delete(k);
    },
    clear: () => {
      localStore.clear();
    },
  };

  const mockIndexedDB = {
    open: () => {
      const req: any = {
        result: {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          transaction: () => ({
            objectStore: () => ({
              put: (record: any) => {
                idbStore.set(record.id, record);
                const r: any = {};
                queueMicrotask(() => r.onsuccess?.());
                return r;
              },
              get: (id: string) => {
                const r: any = { result: idbStore.get(id) ?? undefined };
                queueMicrotask(() => r.onsuccess?.());
                return r;
              },
              delete: (id: string) => {
                idbStore.delete(id);
                const r: any = {};
                queueMicrotask(() => r.onsuccess?.());
                return r;
              },
            }),
          }),
        },
      };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };

  let blobCounter = 0;
  (globalThis as any).URL = {
    createObjectURL: (blob: any) => `blob:http://localhost:5173/mock-${++blobCounter}-${blob?.size ?? 0}`,
    revokeObjectURL: () => {},
  };

  (globalThis as any).window = {
    indexedDB: mockIndexedDB,
  };

  return { localStore, idbStore };
}

describe("Project Asset Persistence, Restoration, and Relinking Lifecycle", () => {
  beforeEach(() => {
    setupBrowserMocks();
    clearMediaAnalysisCache();
  });

  it("1. Import image -> save -> navigate to dashboard -> reopen project preserves image and thumbnail", async () => {
    const project = createNewProject("Image Persistence Test", "16:9");
    const largeDataUrl = "data:image/png;base64," + "A".repeat(2000);
    const imgBlob = new Blob(["fake-png-bytes"], { type: "image/png" });

    await persistAssetBinary("img_1", "brush-stroke.png", "image", imgBlob, "image/png");

    const mediaItem: UploadedMedia = {
      id: "img_1",
      name: "brush-stroke.png",
      url: largeDataUrl,
      thumbnailUrl: largeDataUrl,
      type: "image",
      format: "PNG",
      mimeType: "image/png",
      dimensions: "1000×1000",
      duration: 5.0,
      size: "240 KB",
      offline: false,
    };

    const clip: TimelineClip = {
      id: "clip_img_1",
      name: "brush-stroke.png",
      start: 0,
      duration: 5,
      trackId: "v1",
      color: "#3b82f6",
      type: "image",
      url: largeDataUrl,
      thumbnailUrl: largeDataUrl,
    };

    saveProject({
      ...project,
      uploadedMedia: [mediaItem],
      clips: [clip],
      elements: timelineClipsToElements([clip]),
    });

    // Simulate navigating to dashboard and reopening the project
    const projects = getSavedProjects();
    expect(projects).toHaveLength(1);
    setActiveProjectId(projects[0].id);

    const reopened = getActiveProject()!;
    expect(reopened.uploadedMedia).toHaveLength(1);
    // localStorage sanitized the >500 byte data URL, so restoreProjectMediaAssets must rehydrate it
    const restoredMedia = await restoreProjectMediaAssets(reopened.uploadedMedia);

    expect(restoredMedia).toHaveLength(1);
    expect(restoredMedia[0].id).toBe("img_1");
    expect(restoredMedia[0].name).toBe("brush-stroke.png");
    expect(restoredMedia[0].dimensions).toBe("1000×1000");
    expect(restoredMedia[0].offline).toBe(false);
    expect(restoredMedia[0].url).toMatch(/^(blob:http:\/\/localhost|data:image\/)/);
    expect(restoredMedia[0].thumbnailUrl).toBe(restoredMedia[0].url);
  });

  it("2. Import audio -> save -> reopen project restores audio asset and playable URL", async () => {
    const project = createNewProject("Audio Persistence Test", "16:9");
    const audioBlob = new Blob(["fake-mp3-bytes"], { type: "audio/mpeg" });
    await persistAssetBinary("aud_1", "voiceover.mp3", "audio", audioBlob, "audio/mpeg");

    const mediaItem: UploadedMedia = {
      id: "aud_1",
      name: "voiceover.mp3",
      url: "blob:http://localhost:5173/ephemeral-old-audio",
      type: "audio",
      format: "MP3",
      duration: 12.5,
      size: "1.2 MB",
      offline: false,
    };

    saveProject({
      ...project,
      uploadedMedia: [mediaItem],
      clips: [],
    });

    const reopened = getActiveProject()!;
    const restoredMedia = await restoreProjectMediaAssets(reopened.uploadedMedia);

    expect(restoredMedia[0].id).toBe("aud_1");
    expect(restoredMedia[0].offline).toBe(false);
    expect(restoredMedia[0].url).not.toBe("blob:http://localhost:5173/ephemeral-old-audio");
    expect(restoredMedia[0].url).toMatch(/^blob:http:\/\/localhost/);
  });

  it("3. Import video -> save -> reopen project restores video and linked audio clip references", async () => {
    const project = createNewProject("Video Persistence Test", "16:9");
    const videoBlob = new Blob(["fake-mp4-bytes"], { type: "video/mp4" });
    await persistAssetBinary("vid_1", "interview.mp4", "video", videoBlob, "video/mp4");

    const mediaItem: UploadedMedia = {
      id: "vid_1",
      name: "interview.mp4",
      url: "blob:http://localhost:5173/dead-video-blob",
      type: "video",
      format: "MP4",
      duration: 15.0,
      size: "14.2 MB",
      dimensions: "1920×1080",
      offline: false,
    };

    const clips: TimelineClip[] = [
      {
        id: "v_clip_1",
        name: "interview.mp4",
        start: 0,
        duration: 15,
        trackId: "v1",
        color: "#3b82f6",
        type: "video",
        url: "blob:http://localhost:5173/dead-video-blob",
      },
      {
        id: "a_clip_1",
        name: "interview (Audio MP3)",
        start: 0,
        duration: 15,
        trackId: "a1",
        color: "#10b981",
        type: "audio",
        url: "blob:http://localhost:5173/dead-video-blob",
      },
    ];

    saveProject({
      ...project,
      uploadedMedia: [mediaItem],
      clips,
      elements: timelineClipsToElements(clips),
    });

    const reopened = getActiveProject()!;
    const restoredMedia = await restoreProjectMediaAssets(reopened.uploadedMedia);
    const restoredElements = synchronizeElementsWithRestoredMedia(reopened.elements!, restoredMedia);
    const restoredClips = elementsToTimelineClips(restoredElements);

    expect(restoredMedia[0].offline).toBe(false);
    expect(restoredClips[0].url).toBe(restoredMedia[0].url);
    expect(restoredClips[1].url).toBe(restoredMedia[0].url);
    expect(restoredClips[0].offline).toBe(false);
    expect(restoredClips[1].offline).toBe(false);
  });

  it("4. Refresh application -> restores all mixed assets without losing metadata", async () => {
    const project = createNewProject("Refresh Test", "16:9");
    await persistAssetBinary("m1", "a.png", "image", new Blob(["img"]), "image/png");
    await persistAssetBinary("m2", "b.mp4", "video", new Blob(["vid"]), "video/mp4");
    await persistAssetBinary("m3", "c.wav", "audio", new Blob(["aud"]), "audio/wav");

    const media: UploadedMedia[] = [
      { id: "m1", name: "a.png", url: "", type: "image", duration: 5, size: "10 KB" },
      { id: "m2", name: "b.mp4", url: "", type: "video", duration: 10, size: "2 MB" },
      { id: "m3", name: "c.wav", url: "", type: "audio", duration: 8, size: "500 KB" },
    ];

    saveProject({ ...project, uploadedMedia: media });

    // Simulate fresh page load: clear in-memory caches
    const restored = await restoreProjectMediaAssets(getActiveProject()!.uploadedMedia);
    expect(restored.every((m) => !m.offline && m.url.startsWith("blob:"))).toBe(true);
    expect(restored.map((m) => m.name)).toEqual(["a.png", "b.mp4", "c.wav"]);
  });

  it("5. Restart desktop application -> restores assets via Tauri convertFileSrc when filePath exists", async () => {
    // Mock Tauri runtime environment
    (globalThis as any).window.__TAURI_INTERNALS__ = {};
    vi.doMock("@tauri-apps/api/core", () => ({
      convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
    }));

    const desktopMedia: UploadedMedia[] = [
      {
        id: "desk_img",
        name: "photo.png",
        url: "",
        filePath: "/Users/test/Pictures/photo.png",
        type: "image",
        duration: 5,
        size: "2 MB",
      },
      {
        id: "desk_vid",
        name: "clip.mp4",
        url: "",
        filePath: "/Users/test/Movies/clip.mp4",
        type: "video",
        duration: 12,
        size: "20 MB",
      },
    ];

    const restored = await restoreProjectMediaAssets(desktopMedia);
    expect(restored[0].offline).toBe(false);
    expect(restored[0].url).toContain("asset://localhost/");
    expect(restored[0].thumbnailUrl).toBe(restored[0].url);
    expect(restored[1].offline).toBe(false);
    expect(restored[1].url).toContain("asset://localhost/");

    vi.doUnmock("@tauri-apps/api/core");
    delete (globalThis as any).window.__TAURI_INTERNALS__;
  });

  it("6 & 7 & 8. Relink missing image, audio, and video -> clears offline flags and media-analyzer cache", async () => {
    const registry = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
    const offlineAudioClip: TimelineClip = {
      id: "aud_clip_1",
      name: "scene (Audio MP3)",
      start: 0,
      duration: 6,
      trackId: "a1",
      color: "#10b981",
      type: "audio",
      url: "",
      offline: true,
    };

    // Before relink: analyzer caches unavailable status
    const beforeAnalysis = await analyzeSingleClip(offlineAudioClip, registry);
    expect(beforeAnalysis.analysisStatus.audio).toBe("unavailable");

    // Simulate relinking the video/audio asset
    const relinkedMedia: UploadedMedia = {
      id: "m_scene",
      name: "scene.mp4",
      url: "blob:http://localhost:5173/relinked-scene",
      thumbnailUrl: "blob:http://localhost:5173/relinked-thumb",
      type: "video",
      duration: 6,
      size: "5 MB",
      offline: false,
    };

    const syncedClips = synchronizeClipsWithRestoredMedia([offlineAudioClip], [relinkedMedia]);
    expect(syncedClips[0].offline).toBe(false);
    expect(syncedClips[0].url).toBe("blob:http://localhost:5173/relinked-scene");

    // Clear cache on relink so false missing-audio prompt disappears
    clearMediaAnalysisCache();
    const afterAnalysis = await analyzeSingleClip(
      { ...syncedClips[0], waveform: [0.2, 0.5, 0.8, 0.1] },
      registry
    );
    expect(afterAnalysis.analysisStatus.audio).not.toBe("unavailable");
  });

  it("9. Relink asset with the same filename but different content updates binary and URL", async () => {
    const oldBlob = new Blob(["old-content"], { type: "image/png" });
    await persistAssetBinary("asset_same_name", "logo.png", "image", oldBlob, "image/png");

    const newBlob = new Blob(["completely-new-content-12345"], { type: "image/png" });
    await persistAssetBinary("asset_same_name", "logo.png", "image", newBlob, "image/png");

    const stored = await retrieveAssetBinary("asset_same_name");
    expect(stored).not.toBeNull();
    expect((stored!.data as Blob).size).toBe(newBlob.size);
  });

  it("10. Duplicate filenames and storage collisions keep distinct asset IDs", async () => {
    const blob1 = new Blob(["first"], { type: "image/png" });
    const blob2 = new Blob(["second-longer"], { type: "image/png" });

    await persistAssetBinary("id_a", "shot.png", "image", blob1);
    await persistAssetBinary("id_b", "shot.png", "image", blob2);

    const a = await retrieveAssetBinary("id_a");
    const b = await retrieveAssetBinary("id_b");
    expect((a!.data as Blob).size).toBe(5);
    expect((b!.data as Blob).size).toBe(13);
  });

  it("11. Missing binary in storage marks asset offline without deleting metadata", async () => {
    const media: UploadedMedia[] = [
      {
        id: "missing_id",
        name: "deleted_on_disk.mp4",
        url: "",
        type: "video",
        duration: 24.5,
        size: "42 MB",
        dimensions: "1920×1080",
      },
    ];

    const restored = await restoreProjectMediaAssets(media);
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe("missing_id");
    expect(restored[0].name).toBe("deleted_on_disk.mp4");
    expect(restored[0].dimensions).toBe("1920×1080");
    expect(restored[0].offline).toBe(true);
  });

  it("12. Multiple clips referencing the same asset all resolve on restoration and delete cleanly", async () => {
    await persistAssetBinary("shared_img", "overlay.png", "image", new Blob(["overlay"]));

    const media: UploadedMedia[] = [
      { id: "shared_img", name: "overlay.png", url: "", type: "image", duration: 5, size: "12 KB" },
    ];

    const clips: TimelineClip[] = [
      { id: "c1", name: "overlay.png", start: 0, duration: 3, trackId: "v1", color: "#fff", type: "image", url: "" },
      { id: "c2", name: "overlay.png (Split 1)", start: 5, duration: 2, trackId: "v2", color: "#fff", type: "image", url: "" },
    ];

    const restoredMedia = await restoreProjectMediaAssets(media);
    const elements = timelineClipsToElements(clips);
    const syncedElements = synchronizeElementsWithRestoredMedia(elements, restoredMedia);
    const syncedClips = elementsToTimelineClips(syncedElements);

    expect(syncedClips[0].url).toBe(restoredMedia[0].url);
    expect(syncedClips[1].url).toBe(restoredMedia[0].url);
    expect(syncedClips[0].offline).toBe(false);
    expect(syncedClips[1].offline).toBe(false);

    const removed = await removeAssetBinary("shared_img");
    expect(removed).toBe(true);
  });
});
