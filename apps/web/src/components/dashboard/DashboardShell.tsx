import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Plus,
  Film,
  Search,
  FolderOpen,
  ArrowRight,
} from "lucide-react";
import type { ProjectMetadata, AspectRatio } from "@/types/models";

const INITIAL_PROJECTS: ProjectMetadata[] = [
  {
    id: "proj_1",
    name: "Makers Documentary",
    description: "Archival footage cut with documentary narration track.",
    aspectRatio: "16:9",
    resolution: "1080p",
    fps: 24,
    duration: 65.4,
    createdAt: "2026-11-20T10:00:00Z",
    updatedAt: "Today, 8:45 PM",
    thumbnailUrl: "https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=600&auto=format&fit=crop&q=80",
    tags: ["Documentary", "16:9"],
    isAutoSaved: true,
  },
  {
    id: "proj_2",
    name: "Neon Runner Launch",
    description: "Vertical product teaser with kinetic subtitles and jump cuts.",
    aspectRatio: "9:16",
    resolution: "4K",
    fps: 60,
    duration: 32.0,
    createdAt: "2026-11-19T14:30:00Z",
    updatedAt: "Yesterday, 3:20 PM",
    thumbnailUrl: "https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=600&auto=format&fit=crop&q=80",
    tags: ["Vertical", "9:16"],
    isAutoSaved: true,
  },
  {
    id: "proj_3",
    name: "Quantum Computing Explainer",
    description: "Multi-cam interview cut with voice isolation and chapter markers.",
    aspectRatio: "16:9",
    resolution: "1080p",
    fps: 30,
    duration: 120.0,
    createdAt: "2026-11-18T09:15:00Z",
    updatedAt: "Nov 18, 2026",
    thumbnailUrl: "https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=600&auto=format&fit=crop&q=80",
    tags: ["Interview", "16:9"],
    isAutoSaved: true,
  },
];

export function DashboardShell() {
  const [projects, setProjects] = useState<ProjectMetadata[]>(INITIAL_PROJECTS);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectAspect, setNewProjectAspect] = useState<AspectRatio>("16:9");

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;

    const newProj: ProjectMetadata = {
      id: `proj_${Date.now()}`,
      name: newProjectName.trim(),
      description: "Timeline initialized.",
      aspectRatio: newProjectAspect,
      resolution: "1080p",
      fps: 24,
      duration: 0,
      createdAt: new Date().toISOString(),
      updatedAt: "Just now",
      tags: [newProjectAspect],
      isAutoSaved: true,
    };

    setProjects((prev) => [newProj, ...prev]);
    setNewProjectName("");
    setIsCreateModalOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#090a0f] text-[#f2f2f4] overflow-y-auto p-6 select-none">
      <div className="max-w-6xl mx-auto w-full space-y-6">
        {/* Clean Pro Top Bar */}
        <div className="flex items-center justify-between border-b border-[#1b1e2a] pb-4">
          <div>
            <h1 className="text-lg font-semibold text-white tracking-tight">Projects</h1>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Select a project to open in the editor or start a new timeline.
            </p>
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

            <button
              onClick={() => alert("File browser to import .edit or XML project file")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141620] hover:bg-[#1a1e2b] border border-[#222637] text-slate-300 font-medium text-xs transition"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Open Project...</span>
            </button>

            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-md shadow-indigo-600/25 transition active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Projects Grid */}
        <div className="grid grid-cols-3 gap-5">
          {filteredProjects.map((proj) => (
            <div
              key={proj.id}
              className="group rounded-xl bg-[#0e1017] border border-[#1f2230] hover:border-[#333748] transition-all overflow-hidden flex flex-col justify-between"
            >
              {/* Thumbnail Container */}
              <Link to="/editor" className="relative aspect-video w-full bg-[#12141c] overflow-hidden block">
                {proj.thumbnailUrl ? (
                  <img
                    src={proj.thumbnailUrl}
                    alt={proj.name}
                    className="w-full h-full object-cover group-hover:scale-102 transition duration-200 opacity-85 group-hover:opacity-100"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-600">
                    <Film className="w-7 h-7" />
                  </div>
                )}

                {/* Aspect Ratio & Resolution Overlay */}
                <div className="absolute top-2 left-2 flex items-center gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-sm text-[10px] font-mono text-slate-200 border border-white/10">
                    {proj.aspectRatio}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-sm text-[10px] font-mono text-slate-300 border border-white/10">
                    {proj.resolution}
                  </span>
                </div>

                <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-sm text-[10px] font-mono text-slate-300">
                  {proj.duration > 0 ? `${proj.duration.toFixed(1)}s` : "0:00"}
                </div>
              </Link>

              {/* Details & Actions */}
              <div className="p-3.5 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <h3 className="font-semibold text-xs text-white group-hover:text-indigo-300 transition truncate">
                    {proj.name}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                    {proj.description}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-[#171a24] flex items-center justify-between text-xs">
                  <span className="text-[10px] font-mono text-slate-500">{proj.updatedAt}</span>

                  <Link
                    to="/editor"
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#161822] hover:bg-indigo-600 text-slate-200 hover:text-white font-medium text-xs transition group/btn"
                  >
                    <span>Open</span>
                    <ArrowRight className="w-3 h-3 group-hover/btn:translate-x-0.5 transition-transform" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Modal: New Project Creation */}
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-xl bg-[#0e1017] border border-[#262c3e] p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-[#1b1e2a] pb-2.5">
                <span className="text-xs font-semibold text-white">Create New Project</span>
                <button
                  onClick={() => setIsCreateModalOpen(false)}
                  className="text-slate-500 hover:text-white text-xs"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleCreateProject} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-slate-400">Project Name</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="e.g. Summer Promo Cut"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    className="w-full bg-[#12141c] border border-[#1f2230] focus:border-indigo-500 rounded-md px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none transition"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-slate-400">Aspect Ratio</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["16:9", "9:16", "1:1"] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setNewProjectAspect(ratio)}
                        className={`py-1.5 rounded text-xs font-mono border transition ${
                          newProjectAspect === ratio
                            ? "bg-indigo-600 border-indigo-400 text-white font-semibold"
                            : "bg-[#12141c] border-[#1f2230] text-slate-400 hover:text-white"
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-3 py-1 rounded text-xs text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition"
                  >
                    Create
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
