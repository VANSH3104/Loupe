import { useState, useRef, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Plus,
  Film,
  Search,
  FolderOpen,
  ArrowRight,
  Trash2,
  Folder,
  Clock,
  Layers,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AspectRatio } from "@/types/editor";
import {
  getSavedProjects,
  createNewProject,
  setActiveProjectId,
  saveProject,
  deleteProject,
  importProjectFromFile,
  getCustomSaveDirectory,
  setCustomSaveDirectory,
  listProjectsFromTauriDisk,
  loadProjectFromTauriDisk,
  DEFAULT_DISK_PATH,
  type StudioProject,
} from "@/lib/project-store";

export function DashboardShell() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectAspect, setNewProjectAspect] = useState<AspectRatio>("16:9");
  const [projectLocation, setProjectLocation] = useState(getCustomSaveDirectory());

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load real saved projects (localStorage + .loupe disk bundles)
  const refreshProjects = () => {
    const list = getSavedProjects();
    setProjects(list);
    void listProjectsFromTauriDisk().then((diskList) => {
      if (diskList.length === 0) return;
      setProjects((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        for (const dp of diskList) {
          if (!byId.has(dp.id)) {
            byId.set(dp.id, dp);
          }
        }
        return Array.from(byId.values());
      });
    });
  };

  useEffect(() => {
    refreshProjects();
  }, []);

  // Listen to native macOS / OS menu actions
  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
      import("@tauri-apps/api/event").then(({ listen }) => {
        const unlisten = listen<string>("menu_action", (event) => {
          if (event.payload === "new_project") {
            setIsCreateModalOpen(true);
          } else if (event.payload === "open_project") {
            fileInputRef.current?.click();
          } else if (event.payload === "view_settings") {
            navigate({ to: "/settings" });
          } else if (event.payload === "view_editor") {
            navigate({ to: "/editor" });
          }
        });
        return () => {
          unlisten.then((fn) => fn());
        };
      });
    }
  }, [navigate]);

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;

    const chosenLoc = projectLocation.trim();
    if (chosenLoc) {
      setCustomSaveDirectory(chosenLoc);
    }
    createNewProject(newProjectName.trim(), newProjectAspect, chosenLoc);
    refreshProjects();
    setIsCreateModalOpen(false);
    setNewProjectName("");
    navigate({ to: "/editor" });
  };

  const handleOpenExistingProject = (proj: StudioProject) => {
    if (!getSavedProjects().some((p) => p.id === proj.id)) {
      saveProject(proj);
    }
    setActiveProjectId(proj.id);
    navigate({ to: "/editor" });
  };

  const handleDeleteProject = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const target = projects.find((p) => p.id === id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    await deleteProject(id, target?.location);
    refreshProjects();
  };

  const handlePickLibraryFolder = async () => {
    if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const chosen = await invoke<string | null>("pick_directory", {
        defaultPath: projectLocation,
      });
      if (!chosen) return;
      if (chosen.endsWith(".loupe")) {
        const parts = chosen.split("/");
        const folderName = parts.pop() || "";
        const parentDir = parts.join("/") || "/";
        const projId = folderName.replace(/\.loupe$/, "");
        const loaded = await loadProjectFromTauriDisk(projId, parentDir);
        if (loaded) {
          saveProject({ ...loaded, location: chosen });
          setActiveProjectId(loaded.id);
          navigate({ to: "/editor" });
          return;
        }
      }
      setCustomSaveDirectory(chosen);
      setProjectLocation(chosen);
      refreshProjects();
    } catch (err) {
      console.warn("Folder picker failed:", err);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      await importProjectFromFile(files[0]);
      refreshProjects();
      navigate({ to: "/editor" });
    } catch (err) {
      alert("Failed to import project file. Please choose a valid .json project.");
    }
  };

  const shortFolderName =
    projectLocation.replace(/\/+$/, "").split("/").filter(Boolean).pop() || "Projects";

  const renderAspectFrame = (ratio: AspectRatio) => {
    const dims =
      ratio === "9:16"
        ? "w-7 h-12"
        : ratio === "1:1"
          ? "w-10 h-10"
          : ratio === "21:9"
            ? "w-14 h-6"
            : "w-12 h-7";
    return (
      <div className={`${dims} rounded border border-white/15 bg-white/[0.03] flex items-center justify-center`}>
        <span className="text-[9px] font-mono text-zinc-500">{ratio}</span>
      </div>
    );
  };

  return (
    <div
      className="flex-1 flex flex-col bg-[#0e0f13] text-zinc-100 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 select-none font-sans relative"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 80% 45% at 50% -10%, rgba(255,255,255,0.045), transparent 70%), linear-gradient(to right, rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 48px 48px, 48px 48px",
      }}
    >
      <div className="max-w-6xl mx-auto w-full space-y-6">
        {/* Hidden File Input for Open Project */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileInputChange}
          accept=".json,.edit"
          className="hidden"
        />

        {/* Header & Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#24252d] pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold text-zinc-100 tracking-tight">
                Projects
              </h1>
              <span className="px-2 py-0.5 rounded-md bg-[#14151a] border border-[#24252d] text-[11px] font-mono text-zinc-400 tabular-nums">
                {projects.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <span>Saved in</span>
              <button
                type="button"
                onClick={handlePickLibraryFolder}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#14151a] hover:bg-[#1c1e26] border border-[#24252d] text-zinc-200 text-[11px] font-medium transition-colors cursor-pointer"
                title={`Library folder: ${projectLocation}`}
              >
                <Folder className="w-3 h-3 text-zinc-400" />
                <span>{shortFolderName}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search projects"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-56 h-8 bg-[#14151a] border border-[#24252d] rounded-lg pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-400 transition-colors"
              />
            </div>

            {/* Open Project or .loupe Folder from Disk */}
            <button
              type="button"
              onClick={handlePickLibraryFolder}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#181920] hover:bg-[#22242e] border border-[#2a2c38] text-zinc-200 hover:text-white font-medium text-xs transition-colors cursor-pointer"
              title="Open a .loupe project folder or scan a projects directory"
            >
              <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
              <span>Open Folder</span>
            </button>

            {/* New Project Button */}
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-[#0e0f13] font-semibold text-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Projects Grid or Clean Empty State */}
        {filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 sm:p-16 rounded-2xl border border-dashed border-[#24252d] bg-[#14151a]/70 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[#181920] border border-[#2a2c38] flex items-center justify-center text-zinc-300">
              <Film className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-zinc-100">No projects yet</h3>
              <p className="text-xs text-zinc-400 max-w-sm">
                Create a new timeline with your preferred aspect ratio or open an existing project folder.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-zinc-100 hover:bg-white text-[#0e0f13] font-semibold text-xs transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Project</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#181920] hover:bg-[#22242e] border border-[#2a2c38] text-zinc-200 font-medium text-xs transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
                <span>Browse File</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredProjects.map((proj) => {
              const firstMedia = proj.clips.find(
                (c) => (c.type === "video" || c.type === "image") && (c.url || c.thumbnailUrl)
              );
              const isVideoMedia = firstMedia?.type === "video" && Boolean(firstMedia.url);
              const thumbUrl = firstMedia?.thumbnailUrl || firstMedia?.url;
              const formattedDuration =
                proj.duration > 0 ? `${proj.duration.toFixed(1)}s` : "0:00";
              return (
                <div
                  key={proj.id}
                  onClick={() => handleOpenExistingProject(proj)}
                  onMouseEnter={(e) => {
                    const vid = e.currentTarget.querySelector("video");
                    if (vid) void vid.play().catch(() => {});
                  }}
                  onMouseLeave={(e) => {
                    const vid = e.currentTarget.querySelector("video");
                    if (vid) {
                      vid.pause();
                      vid.currentTime = 0;
                    }
                  }}
                  className="group rounded-2xl bg-[#14151a] border border-[#24252d] hover:border-[#3a3d4d] transition-all overflow-hidden flex flex-col justify-between cursor-pointer"
                >
                  {/* Thumbnail Container */}
                  <div className="relative aspect-video w-full bg-[#0b0c10] overflow-hidden flex items-center justify-center border-b border-[#24252d]">
                    {isVideoMedia && firstMedia?.url ? (
                      <video
                        src={firstMedia.url}
                        poster={firstMedia.thumbnailUrl}
                        muted
                        loop
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300 opacity-90 group-hover:opacity-100 pointer-events-none"
                      />
                    ) : thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={proj.name}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300 opacity-90 group-hover:opacity-100"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#101116]">
                        {renderAspectFrame(proj.aspectRatio)}
                      </div>
                    )}

                    {/* Subtle gradient legibility scrim */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/70 to-transparent" />

                    {/* Top-left Aspect Badge */}
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-[#0e0f13]/85 backdrop-blur-sm text-[10px] font-mono text-zinc-200 border border-white/10">
                      {proj.aspectRatio}
                    </span>

                    {/* Bottom Metadata */}
                    <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between text-[10px] font-mono text-zinc-300">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0e0f13]/80 border border-white/10">
                        <Layers className="w-2.5 h-2.5 text-zinc-400" />
                        {proj.clips.length} clip{proj.clips.length === 1 ? "" : "s"}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#0e0f13]/80 border border-white/10 tabular-nums">
                        {formattedDuration}
                      </span>
                    </div>
                  </div>

                  {/* Details & Actions */}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h3 className="font-semibold text-sm text-zinc-100 group-hover:text-white transition-colors truncate">
                        {proj.name}
                      </h3>
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <Clock className="w-3 h-3 text-zinc-500 shrink-0" />
                        <span className="truncate">Updated {proj.updatedAt}</span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#20222b] flex items-center justify-between">
                      <button
                        type="button"
                        onClick={(e) => handleDeleteProject(e, proj.id)}
                        className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#1c1e26] border border-[#2c2e3a] group-hover:bg-zinc-100 group-hover:border-zinc-100 text-zinc-200 group-hover:text-[#0e0f13] font-medium text-xs transition-colors">
                        <span>Open</span>
                        <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Modal: New Project Creation */}
        <Dialog open={isCreateModalOpen} onOpenChange={setIsCreateModalOpen}>
          <DialogContent
            showCloseButton={false}
            className="bg-[#14151a] border border-[#24252d] text-zinc-100 ring-0 sm:max-w-md p-5"
          >
            <form onSubmit={handleCreateProject} className="space-y-4">
              <DialogHeader className="border-b border-[#24252d] pb-3">
                <DialogTitle className="text-sm font-semibold text-zinc-100">
                  Create New Project
                </DialogTitle>
                <DialogDescription className="text-xs text-zinc-400">
                  Choose a title, aspect ratio, and library folder.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-300">Project Name</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. YouTube Podcast Cut #1"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  className="w-full bg-[#0e0f13] border border-[#24252d] focus:border-zinc-400 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-300">Aspect Ratio</label>
                <div className="grid grid-cols-4 gap-2">
                  {(["16:9", "9:16", "1:1", "21:9"] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setNewProjectAspect(ratio)}
                      className={`py-2 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                        newProjectAspect === ratio
                          ? "bg-zinc-100 border-zinc-100 text-[#0e0f13] font-semibold"
                          : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-100 hover:border-[#343642]"
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-300">Where</label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center gap-2 bg-[#0e0f13] border border-[#24252d] focus-within:border-zinc-400 rounded-lg px-2.5 py-1.5 transition-colors">
                    <FolderOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="text"
                      value={projectLocation}
                      onChange={(e) => setProjectLocation(e.target.value)}
                      placeholder="~/.ai-editor/projects"
                      className="w-full bg-transparent text-xs font-mono text-zinc-200 placeholder-zinc-500 focus:outline-none"
                    />
                  </div>
                  <select
                    value={projectLocation}
                    onChange={(e) => setProjectLocation(e.target.value)}
                    className="bg-[#181920] hover:bg-[#22242e] border border-[#2a2c38] text-zinc-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none transition-colors cursor-pointer"
                  >
                    <option value={DEFAULT_DISK_PATH}>Default</option>
                    <option value="~/Movies/Projects">Movies</option>
                    <option value="~/Documents/Projects">Documents</option>
                    <option value="~/Desktop/Projects">Desktop</option>
                  </select>
                </div>
              </div>

              <DialogFooter className="pt-3 border-t border-[#24252d] flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="h-8 px-3 rounded-lg bg-[#1c1e26] border border-[#2f323f] text-xs font-medium text-zinc-200 hover:bg-[#262934] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded-lg bg-zinc-100 hover:bg-white text-[#0e0f13] font-semibold text-xs transition-colors cursor-pointer"
                >
                  Create &amp; Open
                </button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
