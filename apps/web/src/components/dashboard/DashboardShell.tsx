import { useState, useRef, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Plus,
  Film,
  Search,
  FolderOpen,
  ArrowRight,
  Trash2,
  HardDrive,
  Calendar,
} from "lucide-react";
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

  return (
    <div className="flex-1 flex flex-col bg-[#090a0f] text-[#f2f2f4] overflow-y-auto p-6 select-none font-sans">
      <div className="max-w-6xl mx-auto w-full space-y-6">
        {/* Hidden File Input for Open Project */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileInputChange}
          accept=".json,.edit"
          className="hidden"
        />

        {/* Clean Pro Desktop Action Bar */}
        <div className="flex items-center justify-between border-b border-[#1b1e2a] pb-4">
          <div>
            <h1 className="text-lg font-semibold text-white tracking-tight">Projects Library</h1>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400 font-mono">
              <HardDrive className="w-3 h-3 text-indigo-400" />
              <span>Storage location:</span>
              <button
                type="button"
                onClick={handlePickLibraryFolder}
                className="text-slate-300 bg-[#141622] hover:bg-[#1a1e2b] px-1.5 py-0.5 rounded border border-white/5 transition cursor-pointer"
                title="Click to choose your projects folder or a .loupe bundle"
              >
                {projectLocation}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder="Search projects..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-56 bg-[#11131b] border border-[#1f2230] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
              />
            </div>

            {/* Open Project or .loupe Folder from Disk */}
            <button
              onClick={handlePickLibraryFolder}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141620] hover:bg-[#1a1e2b] border border-[#222637] text-slate-300 hover:text-white font-medium text-xs transition cursor-pointer"
              title="Open a .loupe project folder or scan a projects directory"
            >
              <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
              <span>Open Folder...</span>
            </button>

            {/* New Project Button */}
            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-md shadow-indigo-600/25 transition active:scale-[0.98] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Projects Grid or Clean Empty State */}
        {filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 rounded-2xl border border-dashed border-[#1f2232] bg-[#0c0d14] text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-lg">
              <Film className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">No saved projects found</h3>
              <p className="text-xs text-slate-400 max-w-sm">
                Create a new project with your chosen title, aspect ratio and disk location to start editing.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setIsCreateModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-md shadow-indigo-600/30 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create New Project</span>
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141622] hover:bg-[#1a1e2d] border border-[#222638] text-slate-300 font-medium text-xs transition cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Browse Project File...</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-5">
            {filteredProjects.map((proj) => (
              <div
                key={proj.id}
                onClick={() => handleOpenExistingProject(proj)}
                className="group rounded-xl bg-[#0e1017] border border-[#1f2230] hover:border-indigo-500/50 transition-all overflow-hidden flex flex-col justify-between cursor-pointer shadow-md hover:shadow-indigo-500/10"
              >
                {/* Thumbnail Container */}
                <div className="relative aspect-video w-full bg-[#12141c] overflow-hidden flex items-center justify-center">
                  {proj.clips.find((c) => c.url)?.url ? (
                    <img
                      src={proj.clips.find((c) => c.url)?.url}
                      alt={proj.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300 opacity-80 group-hover:opacity-100"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-600 bg-gradient-to-br from-[#10121c] to-[#0a0b10]">
                      <Film className="w-8 h-8 text-slate-600 group-hover:text-indigo-400 transition" />
                      <span className="text-[10px] font-mono text-slate-500 mt-2">
                        {proj.clips.length} clip{proj.clips.length === 1 ? "" : "s"}
                      </span>
                    </div>
                  )}

                  {/* Badges */}
                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-sm text-[10px] font-mono text-slate-200 border border-white/10">
                      {proj.aspectRatio}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-sm text-[10px] font-mono text-indigo-300 border border-white/10">
                      {proj.clips.length} tracks
                    </span>
                  </div>

                  <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-sm text-[10px] font-mono text-slate-300">
                    {proj.duration > 0 ? `${proj.duration.toFixed(1)}s` : "0:00"}
                  </div>
                </div>

                {/* Details & Actions */}
                <div className="p-3.5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <h3 className="font-semibold text-xs text-white group-hover:text-indigo-300 transition truncate">
                      {proj.name}
                    </h3>
                    <p className="text-[10px] font-mono text-slate-500 mt-0.5 truncate" title={proj.location}>
                      {proj.location}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-[#171a24] flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1 text-[10px] font-mono text-slate-500">
                      <Calendar className="w-3 h-3" />
                      <span>{proj.updatedAt}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={(e) => handleDeleteProject(e, proj.id)}
                        className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <div className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#161822] group-hover:bg-indigo-600 text-slate-200 group-hover:text-white font-medium text-xs transition">
                        <span>Open</span>
                        <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Modal: New Project Creation with Name & Details */}
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#0e1017] border border-[#262c3e] p-6 shadow-2xl space-y-5 animate-in fade-in duration-150">
              <div className="flex items-center justify-between border-b border-[#1b1e2a] pb-3">
                <div>
                  <span className="text-sm font-semibold text-white">Create New Project</span>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Configure your project parameters and target disk location.
                  </p>
                </div>
                <button
                  onClick={() => setIsCreateModalOpen(false)}
                  className="text-slate-400 hover:text-white p-1 rounded transition text-xs"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleCreateProject} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-slate-300">Project Name</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="e.g. YouTube Podcast Cut #1"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    className="w-full bg-[#12141c] border border-[#222738] focus:border-indigo-500 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none transition"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-slate-300">Aspect Ratio</label>
                  <div className="grid grid-cols-4 gap-2">
                    {(["16:9", "9:16", "1:1", "21:9"] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setNewProjectAspect(ratio)}
                        className={`py-2 rounded-lg text-xs font-mono border transition cursor-pointer ${
                          newProjectAspect === ratio
                            ? "bg-indigo-600 border-indigo-400 text-white font-semibold shadow-xs"
                            : "bg-[#12141c] border-[#1f2230] text-slate-400 hover:text-white"
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Save Location (Clean macOS/Desktop Style) */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-slate-300">Where</label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center gap-2 bg-[#12141c] border border-[#222738] focus-within:border-indigo-500 rounded-lg px-2.5 py-1.5 transition">
                      <FolderOpen className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <input
                        type="text"
                        value={projectLocation}
                        onChange={(e) => setProjectLocation(e.target.value)}
                        placeholder="~/.ai-editor/projects"
                        className="w-full bg-transparent text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
                          try {
                            const { invoke } = await import("@tauri-apps/api/core");
                            const chosen = await invoke<string | null>("pick_directory", {
                              defaultPath: projectLocation,
                            });
                            if (chosen) {
                              setProjectLocation(chosen);
                              setCustomSaveDirectory(chosen);
                            }
                          } catch (err) {
                            console.warn("Folder picker failed:", err);
                          }
                        }
                      }}
                      className="bg-[#151722] hover:bg-[#1a1d2c] border border-[#262c3e] text-slate-200 text-xs rounded-lg px-2.5 py-2 transition cursor-pointer shrink-0"
                    >
                      Browse...
                    </button>
                    <select
                      value={projectLocation}
                      onChange={(e) => setProjectLocation(e.target.value)}
                      className="bg-[#151722] hover:bg-[#1a1d2c] border border-[#262c3e] text-slate-300 text-xs rounded-lg px-2.5 py-2 focus:outline-none transition cursor-pointer"
                    >
                      <option value={DEFAULT_DISK_PATH}>Default</option>
                      <option value="~/Movies/Projects">Movies</option>
                      <option value="~/Documents/Projects">Documents</option>
                      <option value="~/Desktop/Projects">Desktop</option>
                    </select>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#1b1e2a]">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-md shadow-indigo-600/30 transition cursor-pointer"
                  >
                    Create & Open Timeline
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
