import type {
  TimelineClip,
  UploadedMedia,
  AspectRatio,
  TimelineComment,
} from "@/types/editor";
import type { CaptionCue, TranscriptWord, CaptionStyleId } from "./captions-engine";
import { normalizeStageSlot } from "./stage-presets";
import { buildLoupeBundle } from "./loupe-bundle";
import { buildBundleMcpConfigFiles } from "./ai/cli-mcp-adapters";
import { isBrowserLoupeFsAvailable, writeLoupeText } from "./loupe-bundle-fs";

import type { CreativeElement } from "./elements/element-types";
import { deserializeProject } from "./elements/project-serialization";
import { persistAssetBinary } from "./media-storage";
import { skillPackRegistry } from "./skills/skill-pack-registry";

export interface StudioProject {
  schemaVersion?: number;
  revision?: number;
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  clips: TimelineClip[];
  elements?: CreativeElement[];
  uploadedMedia: UploadedMedia[];
  captionCues?: CaptionCue[];
  transcriptWords?: TranscriptWord[];
  captionStyleId?: CaptionStyleId;
  timelineComments?: TimelineComment[];
  duration: number;
  updatedAt: string;
  createdAt: string;
  location: string;
}

const STORAGE_KEY = "ai_editor_projects_v2";
const ACTIVE_PROJECT_KEY = "ai_editor_active_project_id";
const CUSTOM_DIR_KEY = "ai_editor_custom_save_directory";
export const DEFAULT_DISK_PATH = "~/.loupe/projects";

export function getCustomSaveDirectory(): string {
  try {
    const saved = localStorage.getItem(CUSTOM_DIR_KEY);
    if (!saved || saved === "~/.ai-editor/projects") return DEFAULT_DISK_PATH;
    return saved;
  } catch {
    return DEFAULT_DISK_PATH;
  }
}

export function setCustomSaveDirectory(dir: string) {
  try {
    const normalized = dir.trim().replace(/\/+$/, "");
    if (!normalized) return;
    localStorage.setItem(CUSTOM_DIR_KEY, normalized);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("loupe-save-dir-changed", { detail: normalized }));
    }
  } catch (err) {
    console.error("Failed to save custom directory", err);
  }
}

// Read all projects from localStorage and Tauri
export function getSavedProjects(): StudioProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      let proj: StudioProject;
      try {
        const result = deserializeProject(item);
        proj = result.errors.length > 0 ? (item as StudioProject) : result.project;
      } catch {
        proj = item as StudioProject;
      }
      if (proj && Array.isArray(proj.uploadedMedia)) {
        proj.uploadedMedia = proj.uploadedMedia.filter(
          (m) =>
            !m.id?.includes("78833049") &&
            !m.url?.includes("78833049") &&
            !m.name?.includes("78833049")
        );
      }
      if (proj && Array.isArray(proj.clips)) {
        proj.clips = proj.clips.map((c) => {
          if (c.stageSlots && Array.isArray(c.stageSlots)) {
            return {
              ...c,
              stageSlots: c.stageSlots.map((s) => normalizeStageSlot(s)),
            };
          }
          return c;
        });
      }
      return proj;
    });
  } catch {
    return [];
  }
}

export function sanitizeProjectForStorage(p: StudioProject): StudioProject {
  const stripDataUrl = (val: string | undefined, maxLen = 500): string | undefined => {
    if (val && val.startsWith("data:") && val.length > maxLen) {
      return undefined;
    }
    return val;
  };

  return {
    ...p,
    clips: (p.clips || []).map((c) => {
      // Waveform float arrays, inline data: URLs, and multi-MB .cube LUT strings blow past localStorage's ~5MB quota
      const { waveform: _waveform, ...rest } = c;
      let nextUrl = rest.url;
      if (nextUrl && nextUrl.startsWith("data:") && nextUrl.length > 500) {
        void persistAssetBinary(rest.id, rest.name, rest.type === "audio" ? "audio" : rest.type === "image" ? "image" : "video", nextUrl);
        nextUrl = "";
      }
      const nextColorGrade = rest.colorGrade?.lutCubeData && rest.colorGrade.lutCubeData.length > 2000
        ? { ...rest.colorGrade, lutCubeData: undefined }
        : rest.colorGrade;
      const nextStageSlots = rest.stageSlots?.map((s) => ({
        ...s,
        thumbnailUrl: stripDataUrl((s as any).thumbnailUrl, 500),
      }));
      const nextSceneConfig =
        rest.type === "scene" &&
        rest.sceneConfig &&
        rest.sceneConfig.paramsSchema.length > 0 &&
        skillPackRegistry.getTemplate(rest.sceneConfig.templateRef.templateId)
          ? { ...rest.sceneConfig, paramsSchema: [] }
          : rest.sceneConfig;
      return {
        ...rest,
        url: nextUrl,
        thumbnailUrl: stripDataUrl(rest.thumbnailUrl, 1000),
        colorGrade: nextColorGrade,
        ...(nextSceneConfig ? { sceneConfig: nextSceneConfig } : {}),
        ...(nextStageSlots ? { stageSlots: nextStageSlots } : {}),
      };
    }),
    uploadedMedia: (p.uploadedMedia || [])
      .filter(
        (m) =>
          !m.id?.includes("78833049") &&
          !m.url?.includes("78833049") &&
          !m.name?.includes("78833049")
      )
      .map((m) => {
        let url = m.url;
        let thumbnailUrl = m.thumbnailUrl;
        // Do not duplicate large base64 data strings into localStorage; ensure IndexedDB backup first
        if (url && url.startsWith("data:") && url.length > 500) {
          void persistAssetBinary(m.id, m.name, m.type, url, m.mimeType);
          url = "";
        }
        if (thumbnailUrl && thumbnailUrl.startsWith("data:") && thumbnailUrl.length > 1000) {
          thumbnailUrl = undefined;
        }
        return {
          ...m,
          url,
          thumbnailUrl,
        };
      }),
  };
}

// Save project list
export function saveProjectsList(projects: StudioProject[]) {
  try {
    const sanitized = projects.map(sanitizeProjectForStorage);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch (err: any) {
    if (err?.name === "QuotaExceededError" || err?.message?.includes("quota")) {
      try {
        // Fallback 1: Keep only the 3 most recent projects
        const recent = projects.slice(0, 3).map(sanitizeProjectForStorage);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(recent));
        return;
      } catch {
        try {
          // Fallback 2: Keep only current project without uploadedMedia
          const minimal = projects.slice(0, 1).map((p) => ({
            ...sanitizeProjectForStorage(p),
            uploadedMedia: [],
          }));
          localStorage.setItem(STORAGE_KEY, JSON.stringify(minimal));
          return;
        } catch {
          try {
            // Fallback 3: Bare project metadata so localStorage never throws QuotaExceededError
            const bare = projects.slice(0, 1).map((p) => ({
              id: p.id,
              name: p.name,
              aspectRatio: p.aspectRatio,
              duration: p.duration,
              createdAt: p.createdAt,
              updatedAt: p.updatedAt,
              location: p.location,
              clips: [],
              uploadedMedia: [],
            }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(bare));
            return;
          } catch {
            return;
          }
        }
      }
    }
    console.warn("Storage notice (non-fatal):", err);
  }
}

// Get Active Project
export function getActiveProject(): StudioProject | null {
  const projects = getSavedProjects();
  if (projects.length === 0) return null;
  const activeId = localStorage.getItem(ACTIVE_PROJECT_KEY);
  if (activeId) {
    const found = projects.find((p) => p.id === activeId);
    if (found) return found;
  }
  return projects[0];
}

// Set Active Project ID
export function setActiveProjectId(id: string) {
  localStorage.setItem(ACTIVE_PROJECT_KEY, id);
}

function toProjectSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "untitled-project";
}

// Create New Project with Name, Aspect Ratio & Custom Location
export function createNewProject(
  name: string,
  aspectRatio: AspectRatio = "16:9",
  customLocation?: string
): StudioProject {
  const projects = getSavedProjects();
  const displayName = name.trim() || "Untitled Project";
  const baseSlug = toProjectSlug(displayName);
  let id = baseSlug;
  for (let n = 2; projects.some((p) => p.id === id); n++) {
    id = `${baseSlug}-${n}`;
  }
  const baseDir = (customLocation || getCustomSaveDirectory()).replace(/\/+$/, "");
  const newProject: StudioProject = {
    id,
    name: displayName,
    aspectRatio,
    clips: [],
    uploadedMedia: [],
    duration: 30.0,
    createdAt: new Date().toISOString(),
    updatedAt: "Just now",
    location: `${baseDir}/${id}.loupe`,
  };

  const updated = [newProject, ...projects];
  saveProjectsList(updated);
  setActiveProjectId(id);

  // Sync to Tauri native disk if available
  saveProjectToTauriDisk(newProject);

  return newProject;
}

// Save or Update an Existing Project
export function saveProject(project: StudioProject) {
  const projects = getSavedProjects();
  const existingIdx = projects.findIndex((p) => p.id === project.id);
  const updatedProject = {
    ...project,
    updatedAt: "Just now",
    duration: project.clips.length > 0
      ? Math.max(5, Number((Math.max(...project.clips.map((c) => c.start + c.duration)) + 2).toFixed(2)))
      : 30.0,
  };

  const sanitizedActive = sanitizeProjectForStorage(updatedProject);
  let updatedList: StudioProject[];
  if (existingIdx >= 0) {
    updatedList = [...projects];
    updatedList[existingIdx] = sanitizedActive;
  } else {
    updatedList = [sanitizedActive, ...projects];
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedList));
  } catch {
    saveProjectsList(updatedList);
  }
  setActiveProjectId(project.id);

  // Sync to Tauri native disk
  saveProjectToTauriDisk(updatedProject);
  saveProjectToBrowserBundle(updatedProject);
}

/**
 * Browser (Vite dev) mode: writes the same bundle files Tauri writes into the
 * dev server's .loupe folder, so timeline.tsx two-way sync and MCP agents see
 * the open project. Each file is an atomic write on the server.
 */
function saveProjectToBrowserBundle(project: StudioProject) {
  if (!isBrowserLoupeFsAvailable()) return;
  const bundle = buildLoupeBundle(project, { revision: project.revision });
  void Promise.all(
    Object.entries(bundle.files).map(async ([relPath, content]) => {
      const written = await writeLoupeText(relPath, content);
      if (written === null) throw new Error(`could not write ${relPath}`);
    })
  ).catch((err) => console.error("[project-store] browser .loupe bundle save failed:", err));
}

// Delete Project (UI + .loupe bundle on disk)
export async function deleteProject(id: string, locationHint?: string): Promise<void> {
  const projects = getSavedProjects();
  const target = projects.find((p) => p.id === id);
  const filtered = projects.filter((p) => p.id !== id);
  saveProjectsList(filtered);
  const activeId = localStorage.getItem(ACTIVE_PROJECT_KEY);
  if (activeId === id) {
    if (filtered.length > 0) {
      setActiveProjectId(filtered[0].id);
    } else {
      localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }
  }
  if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
    const loc = locationHint || target?.location;
    const customDir = loc ? loc.replace(/\/[^/]+$/, "") : getCustomSaveDirectory();
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const removed = await invoke<boolean>("delete_project_from_disk", {
        projectId: id,
        customDir,
      });
      if (!removed) {
        // Also clean up from default Tauri app storage dir if stored there
        await invoke<boolean>("delete_project_from_disk", {
          projectId: id,
          customDir: null,
        });
      }
    } catch (e) {
      console.warn("Tauri disk delete notice:", e);
    }
  }
}

// Import Project from JSON file
export async function importProjectFromFile(file: File): Promise<StudioProject> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const id = parsed.id || `proj_${Date.now()}`;
  const nativeFilePath = (file as any).path as string | undefined;
  const nativeBundleLoc = nativeFilePath?.endsWith("project.json")
    ? nativeFilePath.replace(/\/project\.json$/, "")
    : undefined;
  const importedProject: StudioProject = {
    id,
    name: parsed.name || file.name.replace(/\.[^/.]+$/, ""),
    aspectRatio: parsed.aspectRatio || "16:9",
    clips: Array.isArray(parsed.clips) ? parsed.clips : [],
    uploadedMedia: Array.isArray(parsed.uploadedMedia) ? parsed.uploadedMedia : [],
    duration: parsed.duration || 30.0,
    createdAt: parsed.createdAt || new Date().toISOString(),
    updatedAt: "Imported just now",
    location: nativeBundleLoc || parsed.location || `${getCustomSaveDirectory()}/${id}.loupe`,
  };

  const projects = getSavedProjects();
  const existingIdx = projects.findIndex((p) => p.id === id);
  if (existingIdx >= 0) {
    projects[existingIdx] = importedProject;
    saveProjectsList(projects);
  } else {
    saveProjectsList([importedProject, ...projects]);
  }

  setActiveProjectId(id);
  saveProjectToTauriDisk(importedProject);
  return importedProject;
}

let cachedTemplatesDir: string | undefined;
let cachedMcpServerPath: string | undefined;
let envPathsPromise: Promise<void> | null = null;

function ensureBundleEnvPaths(): Promise<void> {
  if (envPathsPromise) return envPathsPromise;
  if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) {
    return Promise.resolve();
  }
  envPathsPromise = import("@tauri-apps/api/core")
    .then(async ({ invoke }) => {
      const [tDir, mcpPath] = await Promise.all([
        invoke<string>("get_templates_library_dir").catch(() => ""),
        invoke<string | null>("resolve_mcp_server_path").catch(() => null),
      ]);
      if (tDir) cachedTemplatesDir = tDir;
      if (mcpPath) cachedMcpServerPath = mcpPath;
    })
    .catch(() => {});
  return envPathsPromise;
}

// Native Tauri disk persistence helper (.loupe folder bundle)
function saveProjectToTauriDisk(project: StudioProject) {
  if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
    const customDir = project.location
      ? project.location.replace(/\/[^/]+$/, "")
      : getCustomSaveDirectory();
    void ensureBundleEnvPaths().then(() => {
      const extraFiles = cachedMcpServerPath
        ? buildBundleMcpConfigFiles(cachedMcpServerPath)
        : undefined;
      const bundle = buildLoupeBundle(project, {
        revision: project.revision,
        templatesDir: cachedTemplatesDir,
        extraFiles,
      });
      return import("@tauri-apps/api/core").then(({ invoke }) =>
        invoke("save_project_to_disk", {
          projectId: project.id,
          data: {
            format: "loupe-project",
            version: 1,
            ...project,
          },
          customDir,
          directories: bundle.directories,
          files: bundle.files,
        }).catch((e) => console.warn("Tauri disk save notice:", e))
      );
    });
  }
}

export async function listProjectsFromTauriDisk(): Promise<StudioProject[]> {
  if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) {
    return [];
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const res = await invoke<any[]>("list_saved_projects", {
      customDir: getCustomSaveDirectory(),
    });
    if (!Array.isArray(res)) return [];
    return res
      .filter((d) => d && typeof d === "object" && typeof d.id === "string")
      .map((d) => {
        const parsed = deserializeProject(d);
        return parsed.errors.length === 0 ? parsed.project : (d as StudioProject);
      });
  } catch {
    return [];
  }
}

export async function loadProjectFromTauriDisk(
  projectId: string,
  customDir?: string
): Promise<StudioProject | null> {
  if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) {
    return null;
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const data = await invoke<any>("load_project_from_disk", {
      projectId,
      customDir: customDir || getCustomSaveDirectory(),
    });
    if (!data || typeof data !== "object") return null;
    const result = deserializeProject(data);
    return result.errors.length === 0 ? result.project : (data as StudioProject);
  } catch {
    return null;
  }
}
