import { getStoredUserSettings } from "./ai-service";

export type StockMediaCategory =
  | "music"
  | "sound_effects"
  | "video"
  | "images"
  | "textures"
  | "3d_models";

export interface StockMediaAsset {
  id: string;
  title: string;
  description?: string;
  category: StockMediaCategory;
  source: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  downloadUrl?: string;
  duration?: number;
  fileSize?: number;
  format?: string;
  resolution?: string;
  license?: string;
  commercialUse?: boolean;
  attributionRequired?: boolean;
  attributionText?: string;
  localPath?: string;
  metadata?: Record<string, unknown>;
}

const BRIDGE_BASE = "http://127.0.0.1:9876";
const BROWSER_CACHE_KEY = "loupe_stock_search_cache_v1";
const DOWNLOADED_META_KEY = "loupe_stock_downloaded_v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function readBrowserCache(cacheKey: string): StockMediaAsset[] | null {
  try {
    const raw = localStorage.getItem(BROWSER_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, { ts: number; items: StockMediaAsset[] }>;
    const hit = map[cacheKey];
    if (!hit || Date.now() - hit.ts > CACHE_TTL_MS) return null;
    return hit.items;
  } catch {
    return null;
  }
}

function writeBrowserCache(cacheKey: string, items: StockMediaAsset[]) {
  try {
    const raw = localStorage.getItem(BROWSER_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, { ts: number; items: StockMediaAsset[] }>) : {};
    const keys = Object.keys(map);
    if (keys.length > 40) delete map[keys[0]];
    map[cacheKey] = { ts: Date.now(), items };
    localStorage.setItem(BROWSER_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function listDownloadedStockRecords(): StockMediaAsset[] {
  try {
    const raw = localStorage.getItem(DOWNLOADED_META_KEY);
    return raw ? (JSON.parse(raw) as StockMediaAsset[]) : [];
  } catch {
    return [];
  }
}

export function recordDownloadedStockAsset(asset: StockMediaAsset) {
  try {
    const existing = listDownloadedStockRecords().filter((a) => a.id !== asset.id);
    localStorage.setItem(DOWNLOADED_META_KEY, JSON.stringify([asset, ...existing].slice(0, 120)));
  } catch {
    // ignore
  }
}

export function isCommercialAsset(asset: StockMediaAsset, commercialOnly: boolean): boolean {
  if (!commercialOnly) return true;
  if (asset.commercialUse === false) return false;
  const lic = String(asset.license || "").toLowerCase();
  if (lic.includes("non-commercial") || lic.includes("by-nc") || /\bnc\b/.test(lic) || /\bnd\b/.test(lic)) {
    return false;
  }
  return true;
}

async function fetchJsonBrowser(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function searchBrowserFallback(
  query: string,
  categories: StockMediaCategory[],
  commercialOnly: boolean
): Promise<StockMediaAsset[]> {
  const settings = getStoredUserSettings();
  const keys = settings.stockMediaKeys || {};
  const tasks: Array<Promise<StockMediaAsset[]>> = [];

  if (categories.includes("sound_effects") || categories.includes("music")) {
    tasks.push(
      fetchJsonBrowser(
        `https://api.lotsofsounds.com/api/v1/sounds/sample?q=${encodeURIComponent(query)}&limit=6`
      ).then((j) =>
        ((j.data || []) as any[]).map((s) => ({
          id: `los:${s.id}`,
          title: s.name,
          category: s.category === "MUSIC" || s.category === "LOFI" ? "music" : "sound_effects",
          source: "lots_of_sounds",
          previewUrl: s.stream_url,
          downloadUrl: s.stream_url,
          duration: s.duration,
          format: "mp3",
          license: s.license || "CC0",
          commercialUse: true,
          attributionRequired: false,
        }))
      )
    );

    tasks.push(
      fetchJsonBrowser(
        `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(query)}&license=cc0,by&page_size=5`
      ).then((j) =>
        ((j.results || []) as any[]).map((item) => ({
          id: `ov:${item.id}`,
          title: item.title || item.id,
          category: categories.includes("music") ? "music" : "sound_effects",
          source: "openverse",
          previewUrl: item.url,
          downloadUrl: item.url,
          duration: item.duration ? item.duration / 1000 : undefined,
          format: item.filetype || "mp3",
          license: `${item.license || "cc0"} ${item.license_version || ""}`.trim().toUpperCase(),
          commercialUse: true,
          attributionRequired: item.license !== "cc0",
          attributionText: item.attribution,
        }))
      )
    );
  }

  if (categories.includes("video") || categories.includes("images")) {
    const nasaType = categories.includes("video") ? "video" : "image";
    tasks.push(
      fetchJsonBrowser(
        `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=${nasaType}&page_size=4`
      ).then(async (j) => {
        const items = ((j.collection?.items || []) as any[]).slice(0, 3);
        const out: StockMediaAsset[] = [];
        for (const item of items) {
          const d = item.data?.[0];
          if (!d) continue;
          const thumb = item.links?.find((l: any) => l.rel === "preview")?.href;
          let dl = thumb;
          try {
            const manifest = await fetchJsonBrowser(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`);
            const pick = (manifest.collection?.items || []).find((f: any) => /\.(mp4|jpg|png)$/i.test(f.href || ""));
            if (pick?.href) dl = pick.href;
          } catch {
            // fallback to preview
          }
          out.push({
            id: `nasa:${d.nasa_id}`,
            title: d.title || d.nasa_id,
            category: nasaType === "video" ? "video" : "images",
            source: "nasa",
            thumbnailUrl: thumb,
            previewUrl: dl,
            downloadUrl: dl,
            format: nasaType === "video" ? "mp4" : "jpg",
            license: "NASA Public Domain",
            commercialUse: true,
            attributionRequired: true,
            attributionText: "Credit: NASA",
          });
        }
        return out;
      })
    );

    if (keys.pexelsApiKey) {
      if (categories.includes("video")) {
        tasks.push(
          fetchJsonBrowser(
            `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=5`,
            { Authorization: keys.pexelsApiKey }
          ).then((j) =>
            ((j.videos || []) as any[]).flatMap((v) => {
              const hd = (v.video_files || []).find((f: any) => f.quality === "hd") || v.video_files?.[0];
              if (!hd?.link) return [];
              return [
                {
                  id: `pexels_v:${v.id}`,
                  title: `Pexels Video #${v.id}`,
                  category: "video" as const,
                  source: "pexels",
                  thumbnailUrl: v.image,
                  previewUrl: hd.link,
                  downloadUrl: hd.link,
                  duration: v.duration,
                  format: "mp4",
                  license: "Pexels License",
                  commercialUse: true,
                  attributionRequired: false,
                },
              ];
            })
          )
        );
      }
      if (categories.includes("images")) {
        tasks.push(
          fetchJsonBrowser(
            `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=5`,
            { Authorization: keys.pexelsApiKey }
          ).then((j) =>
            ((j.photos || []) as any[]).map((p) => ({
              id: `pexels_i:${p.id}`,
              title: p.alt || `Pexels Photo #${p.id}`,
              category: "images" as const,
              source: "pexels",
              thumbnailUrl: p.src?.medium,
              previewUrl: p.src?.large2x || p.src?.original,
              downloadUrl: p.src?.large2x || p.src?.original,
              format: "jpg",
              license: "Pexels License",
              commercialUse: true,
              attributionRequired: false,
            }))
          )
        );
      }
    }
  }

  const settled = await Promise.allSettled(tasks);
  const all = settled
    .filter((r): r is PromiseFulfilledResult<StockMediaAsset[]> => r.status === "fulfilled")
    .flatMap((r) => r.value)
    .filter((a) => isCommercialAsset(a, commercialOnly));
  return all;
}

export async function searchStockMedia(params: {
  query: string;
  categories: StockMediaCategory[];
  commercialOnly?: boolean;
  limit?: number;
}): Promise<{ assets: StockMediaAsset[]; fromCache: boolean }> {
  const settings = getStoredUserSettings();
  const commercialOnly = params.commercialOnly ?? settings.commercialOnlyDefault ?? true;
  const cleanQ = params.query.trim();
  if (!cleanQ) return { assets: [], fromCache: false };

  const cacheKey = `${cleanQ.toLowerCase()}::${[...params.categories].sort().join(",")}::${commercialOnly}`;

  // 1. Try local MCP bridge (uses SQLite + full Node aggregator)
  try {
    const res = await fetch(`${BRIDGE_BASE}/stock-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: cleanQ,
        categories: params.categories,
        commercialOnly,
        limit: params.limit ?? 24,
        keys: settings.stockMediaKeys || {},
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; assets?: StockMediaAsset[]; fromCache?: boolean };
      if (data.ok && Array.isArray(data.assets)) {
        return { assets: data.assets, fromCache: Boolean(data.fromCache) };
      }
    }
  } catch {
    // Bridge offline: fall back to browser cache + CORS-safe providers
  }

  const cached = readBrowserCache(cacheKey);
  if (cached) return { assets: cached.slice(0, params.limit ?? 24), fromCache: true };

  const assets = await searchBrowserFallback(cleanQ, params.categories, commercialOnly);
  if (assets.length > 0) writeBrowserCache(cacheKey, assets);
  return { assets: assets.slice(0, params.limit ?? 24), fromCache: false };
}

export async function downloadStockAssetFile(asset: StockMediaAsset): Promise<File> {
  if (!asset.downloadUrl) {
    throw new Error("No download URL available for this asset.");
  }

  // Trigger Node bridge cache + sidecar recording in background if available
  void fetch(`${BRIDGE_BASE}/stock-import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: asset.id, asset }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => {});

  const res = await fetch(asset.downloadUrl, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const ext =
    asset.format ||
    (asset.category === "video" ? "mp4" : asset.category === "images" ? "jpg" : "mp3");
  const safeName = asset.title.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "stock_asset";
  const fileName = safeName.toLowerCase().endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;
  recordDownloadedStockAsset(asset);
  return new File([blob], fileName, { type: blob.type || undefined });
}
