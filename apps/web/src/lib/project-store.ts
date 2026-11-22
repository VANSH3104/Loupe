import type { TimelineClip, UploadedMedia, AspectRatio } from "@/types/editor";

export interface StudioProject {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  clips: TimelineClip[];
  uploadedMedia: UploadedMedia[];
  duration: number;
  updatedAt: string;
  createdAt: string;
  location: string;
}

const STORAGE_KEY = "ai_editor_projects_v2";
const ACTIVE_PROJECT_KEY = "ai_editor_active_project_id";
const CUSTOM_DIR_KEY = "ai_editor_custom_save_directory";
export const DEFAULT_DISK_PATH = "~/.ai-editor/projects";

export function getCustomSaveDirectory(): string {
  try {
    return localStorage.getItem(CUSTOM_DIR_KEY) || DEFAULT_DISK_PATH;
  } catch {
    return DEFAULT_DISK_PATH;
  }
}

export function setCustomSaveDirectory(dir: string) {
  try {
    localStorage.setItem(CUSTOM_DIR_KEY, dir.trim());
  } catch (err) {
    console.error("Failed to save custom directory", err);
  }
}

// Read all projects from localStorage and Tauri
export function getSavedProjects(): StudioProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

// Save project list
export function saveProjectsList(projects: StudioProject[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch (err) {
    console.error("Failed to save projects to localStorage", err);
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

// Create New Project with Name, Aspect Ratio & Custom Location
export function createNewProject(
  name: string,
  aspectRatio: AspectRatio = "16:9",
  customLocation?: string
): StudioProject {
  const projects = getSavedProjects();
  const id = `proj_${Date.now()}`;
  const baseDir = (customLocation || getCustomSaveDirectory()).replace(/\/+$/, "");
  const newProject: StudioProject = {
    id,
    name: name.trim() || "Untitled Project",
    aspectRatio,
    clips: [],
    uploadedMedia: [],
    duration: 30.0,
    createdAt: new Date().toISOString(),
    updatedAt: "Just now",
    location: `${baseDir}/${id}.json`,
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

  let updatedList: StudioProject[];
  if (existingIdx >= 0) {
    updatedList = [...projects];
    updatedList[existingIdx] = updatedProject;
  } else {
    updatedList = [updatedProject, ...projects];
  }

  saveProjectsList(updatedList);
  setActiveProjectId(project.id);

  // Sync to Tauri native disk
  saveProjectToTauriDisk(updatedProject);
}

// Delete Project
export function deleteProject(id: string) {
  const projects = getSavedProjects();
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
}

// Import Project from JSON file
export async function importProjectFromFile(file: File): Promise<StudioProject> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const id = parsed.id || `proj_${Date.now()}`;
  const importedProject: StudioProject = {
    id,
    name: parsed.name || file.name.replace(/\.[^/.]+$/, ""),
    aspectRatio: parsed.aspectRatio || "16:9",
    clips: Array.isArray(parsed.clips) ? parsed.clips : [],
    uploadedMedia: Array.isArray(parsed.uploadedMedia) ? parsed.uploadedMedia : [],
    duration: parsed.duration || 30.0,
    createdAt: parsed.createdAt || new Date().toISOString(),
    updatedAt: "Imported just now",
    location: `${DEFAULT_DISK_PATH}/${id}.json`,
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

// Native Tauri disk persistence helper
function saveProjectToTauriDisk(project: StudioProject) {
  if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
    import("@tauri-apps/api/core").then(({ invoke }) => {
      invoke("save_project_to_disk", {
        projectId: project.id,
        data: project,
      }).catch((e) => console.warn("Tauri disk save notice:", e));
    });
  }
}
