import { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  FileVideo,
  Plus,
  Download,
  Loader2,
  Video,
  Image as ImageIcon,
  Play,
  Eye,
  X,
} from "lucide-react";
import {
  getStockPanelSession,
  searchStockMedia,
  updateStockPanelSession,
  type StockMediaAsset,
  type StockMediaCategory,
} from "@/lib/stock-media";

const STOCK_QUICK_PICKS = ["Nature", "City", "Space", "Abstract", "Tech", "Ocean"] as const;
const DEFAULT_STOCK_DISCOVERY_QUERY = "cinematic";

interface StockPanelProps {
  onImportStockAsset?: (asset: StockMediaAsset, addToTimeline?: boolean) => Promise<void>;
}

export function StockPanel({ onImportStockAsset }: StockPanelProps) {
  const initialSession = getStockPanelSession();
  const [stockQuery, setStockQuery] = useState(initialSession.query);
  const [stockCategory, setStockCategory] = useState<"all" | "video" | "images">(initialSession.category);
  const [stockResults, setStockResults] = useState<StockMediaAsset[]>(initialSession.results);
  const [stockLoading, setStockLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(initialSession.page);
  const [hasMore, setHasMore] = useState(initialSession.hasMore);
  const [importingStockId, setImportingStockId] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<StockMediaAsset | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);

  const handleImportAsset = useCallback(
    async (asset: StockMediaAsset, addToTimeline: boolean) => {
      if (!onImportStockAsset) return;
      setImportingStockId(asset.id);
      try {
        await onImportStockAsset(asset, addToTimeline);
      } finally {
        setImportingStockId(null);
      }
    },
    [onImportStockAsset]
  );

  // Close preview modal on Escape
  useEffect(() => {
    if (!previewAsset) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewAsset(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewAsset]);

  const getCats = useCallback(
    (): StockMediaCategory[] =>
      stockCategory === "all" ? ["video", "images"] : [stockCategory],
    [stockCategory]
  );

  // Sync query & category to module-level session
  useEffect(() => {
    updateStockPanelSession({ query: stockQuery, category: stockCategory });
  }, [stockQuery, stockCategory]);

  // Restore scrollTop on mount
  useEffect(() => {
    const el = scrollRootRef.current;
    if (!el) return;
    const saved = getStockPanelSession().scrollTop;
    if (saved > 0) {
      el.scrollTop = saved;
    }
  }, []);

  // Initial debounced search (page 1)
  useEffect(() => {
    const effectiveQuery = stockQuery.trim() || DEFAULT_STOCK_DISCOVERY_QUERY;
    const searchKey = `${effectiveQuery.toLowerCase()}::${stockCategory}`;
    const session = getStockPanelSession();
    if (session.lastSearchKey === searchKey && session.results.length > 0) {
      return;
    }

    const reqId = ++requestIdRef.current;
    const timer = window.setTimeout(async () => {
      setStockLoading(true);
      setPage(1);
      try {
        const res = await searchStockMedia({
          query: effectiveQuery,
          categories: getCats(),
          limit: 60,
          page: 1,
        });
        if (reqId !== requestIdRef.current) return;
        const nextHasMore = res.assets.length > 0;
        setStockResults(res.assets);
        setHasMore(nextHasMore);
        updateStockPanelSession({
          results: res.assets,
          page: 1,
          hasMore: nextHasMore,
          lastSearchKey: searchKey,
        });
      } finally {
        if (reqId === requestIdRef.current) {
          setStockLoading(false);
        }
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [stockQuery, stockCategory, getCats]);

  const loadNextPage = useCallback(async () => {
    const effectiveQuery = stockQuery.trim() || DEFAULT_STOCK_DISCOVERY_QUERY;
    if (stockLoading || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    const reqId = requestIdRef.current;
    setLoadingMore(true);
    try {
      const res = await searchStockMedia({
        query: effectiveQuery,
        categories: getCats(),
        limit: 60,
        page: nextPage,
      });
      if (reqId !== requestIdRef.current) return;
      if (res.assets.length === 0) {
        setHasMore(false);
        updateStockPanelSession({ hasMore: false });
      } else {
        setStockResults((prev) => {
          const seen = new Set(prev.map((a) => a.id));
          const unique = res.assets.filter((a) => !seen.has(a.id));
          const nextResults = [...prev, ...unique];
          const nextHasMore = unique.length > 0;
          if (!nextHasMore) setHasMore(false);
          updateStockPanelSession({
            results: nextResults,
            page: nextPage,
            hasMore: nextHasMore,
          });
          return nextResults;
        });
        setPage(nextPage);
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoadingMore(false);
      }
    }
  }, [stockQuery, stockLoading, loadingMore, hasMore, page, getCats]);

  // Infinite scroll observer
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = scrollRootRef.current;
    if (!sentinel || !root || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadNextPage();
        }
      },
      { root, rootMargin: "200px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadNextPage]);

  return (
    <div className="relative flex-1 flex flex-col p-3 space-y-2.5 overflow-hidden select-none bg-[#090a10]">
      <div className="relative shrink-0">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={stockQuery}
          onChange={(e) => setStockQuery(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Search stock videos & images..."
          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0e0f13] border border-[#24252d] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-400 transition-colors"
        />
      </div>

      <div className="flex items-center gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] text-[10px] shrink-0">
        {(
          [
            { id: "all", label: "All" },
            { id: "video", label: "Videos" },
            { id: "images", label: "Images" },
          ] as const
        ).map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setStockCategory(c.id)}
            className={`flex-1 py-1 rounded-md font-medium transition cursor-pointer ${
              stockCategory === c.id
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1 shrink-0">
        {STOCK_QUICK_PICKS.map((chip) => {
          const active = stockQuery.trim().toLowerCase() === chip.toLowerCase();
          return (
            <button
              key={chip}
              type="button"
              onClick={() => setStockQuery(active ? "" : chip)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition cursor-pointer ${
                active
                  ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                  : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200 hover:border-[#323544]"
              }`}
            >
              {chip}
            </button>
          );
        })}
      </div>

      <div
        ref={scrollRootRef}
        onScroll={(e) => updateStockPanelSession({ scrollTop: e.currentTarget.scrollTop })}
        className="flex-1 overflow-y-auto pr-1 custom-scrollbar"
      >
        {stockLoading ? (
          <div className="py-12 text-center text-xs text-zinc-400">
            Searching all providers...
          </div>
        ) : stockResults.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500 px-3">
            {stockQuery.trim()
              ? "No matching stock media found."
              : "Search NASA, Wikimedia, Openverse, Coverr, Pexels, Pixabay, and Unsplash."}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {stockResults.map((asset) => {
                const busy = importingStockId === asset.id;
                const isVideo = asset.category === "video";
                const durationLabel =
                  isVideo && typeof asset.duration === "number" && asset.duration > 0
                    ? `Video · ${Math.round(asset.duration)}s`
                    : isVideo
                      ? "Video"
                      : "Image";
                return (
                  <div
                    key={asset.id}
                    className="rounded-xl bg-[#14151a] border border-[#24252d] overflow-hidden flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewAsset(asset)}
                      aria-label={`Preview ${asset.title}`}
                      className="group aspect-video w-full bg-[#0b0d12] relative flex items-center justify-center overflow-hidden cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                    >
                      {asset.thumbnailUrl ? (
                        <img
                          src={asset.thumbnailUrl}
                          alt={asset.title}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : isVideo ? (
                        <FileVideo className="w-6 h-6 text-zinc-500" />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-zinc-500" />
                      )}
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono text-zinc-200 uppercase">
                        {asset.source}
                      </span>
                      <span
                        className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-medium inline-flex items-center gap-1 backdrop-blur-xs ${
                          isVideo
                            ? "bg-sky-500/20 border border-sky-400/35 text-sky-200"
                            : "bg-amber-500/20 border border-amber-400/35 text-amber-200"
                        }`}
                      >
                        {isVideo ? (
                          <Video className="w-2.5 h-2.5" />
                        ) : (
                          <ImageIcon className="w-2.5 h-2.5" />
                        )}
                        {durationLabel}
                      </span>
                      <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="w-8 h-8 rounded-full bg-black/75 border border-white/15 text-zinc-100 flex items-center justify-center">
                          {isVideo ? (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </span>
                      </span>
                    </button>

                    <div className="p-2 space-y-1.5 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="text-[11px] font-medium text-zinc-100 truncate">
                          {asset.title}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-400 truncate">
                          {asset.license || "CC0"}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          disabled={busy || !asset.downloadUrl}
                          onClick={() => void handleImportAsset(asset, false)}
                          className="py-1 px-1.5 rounded bg-[#1c1e26] hover:bg-[#262934] border border-[#2f323f] disabled:opacity-40 text-[10px] font-medium text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
                          title="Download to Library"
                        >
                          <Download className="w-3 h-3" />
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={busy || !asset.downloadUrl}
                          onClick={() => void handleImportAsset(asset, true)}
                          className="py-1 px-1.5 rounded bg-zinc-200 hover:bg-white disabled:opacity-40 text-[10px] font-semibold text-zinc-950 flex items-center justify-center gap-1 cursor-pointer"
                          title="Download & Add to Timeline"
                        >
                          <Plus className="w-3 h-3" />
                          Timeline
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div ref={sentinelRef} className="py-4 flex items-center justify-center">
              {loadingMore && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Loading more...
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {previewAsset && (
        <div
          className="absolute inset-x-2 top-2 z-50 rounded-xl bg-[#111218] border border-[#2f323f] shadow-2xl overflow-hidden flex flex-col"
          role="dialog"
          aria-label={`Preview ${previewAsset.title}`}
        >
          <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[#24252d]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-[#1c1e26] border border-[#2f323f] text-[9px] font-mono text-zinc-300 uppercase shrink-0">
                {previewAsset.source}
              </span>
              <h3 className="text-[11px] font-medium text-zinc-100 truncate">
                {previewAsset.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setPreviewAsset(null)}
              aria-label="Close preview"
              className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1c1e26] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-2 bg-[#090a10] flex items-center justify-center">
            {previewAsset.category === "video" ? (
              previewAsset.previewUrl || previewAsset.downloadUrl ? (
                  <video
                    src={previewAsset.previewUrl || previewAsset.downloadUrl}
                    poster={previewAsset.thumbnailUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    onCanPlay={(e) => {
                      const el = e.currentTarget;
                      if (el.paused) {
                        el.play().catch(() => {
                          el.muted = true;
                          el.play().catch(() => {});
                        });
                      }
                    }}
                    className="w-full max-h-[180px] rounded-lg bg-black object-contain"
                  />
              ) : (
                <div className="py-8 text-[11px] text-zinc-400">
                  No preview video URL available.
                </div>
              )
            ) : previewAsset.previewUrl ||
              previewAsset.downloadUrl ||
              previewAsset.thumbnailUrl ? (
              <img
                src={
                  previewAsset.previewUrl ||
                  previewAsset.downloadUrl ||
                  previewAsset.thumbnailUrl
                }
                alt={previewAsset.title}
                className="w-full max-h-[180px] object-contain rounded-lg bg-black"
              />
            ) : (
              <div className="py-8 text-[11px] text-zinc-400">
                No preview image URL available.
              </div>
            )}
          </div>

          <div className="px-2.5 py-1.5 border-t border-[#24252d] flex items-center justify-between gap-2 bg-[#111218]">
            <span className="text-[10px] font-mono text-zinc-400 truncate">
              {previewAsset.license || "CC0"}
              {typeof previewAsset.duration === "number" && previewAsset.duration > 0
                ? ` · ${Math.round(previewAsset.duration)}s`
                : ""}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={
                  importingStockId === previewAsset.id ||
                  !previewAsset.downloadUrl
                }
                onClick={() => void handleImportAsset(previewAsset, false)}
                className="py-1 px-2 rounded-md bg-[#1c1e26] hover:bg-[#262934] border border-[#2f323f] disabled:opacity-40 text-[10px] font-medium text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Save
              </button>
              <button
                type="button"
                disabled={
                  importingStockId === previewAsset.id ||
                  !previewAsset.downloadUrl
                }
                onClick={() => void handleImportAsset(previewAsset, true)}
                className="py-1 px-2 rounded-md bg-zinc-200 hover:bg-white disabled:opacity-40 text-[10px] font-semibold text-zinc-950 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Timeline
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
