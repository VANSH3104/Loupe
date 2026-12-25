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
const BROWSER_CACHE_KEY = "loupe_stock_search_cache_v2";
const DOWNLOADED_META_KEY = "loupe_stock_downloaded_v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const BRIDGE_COOLDOWN_MS = 30_000;

let bridgeOfflineUntil = 0;
const inFlightSearches = new Map<string, Promise<{ assets: StockMediaAsset[]; fromCache: boolean }>>();

export interface CustomStockProvider {
  id: string;
  name: string;
  endpointUrl: string;
  apiKey?: string;
  category: StockMediaCategory;
}

const CUSTOM_STOCK_PROVIDERS_KEY = "loupe_custom_stock_providers_v1";

export function getCustomStockProviders(): CustomStockProvider[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_STOCK_PROVIDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomStockProviders(providers: CustomStockProvider[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOM_STOCK_PROVIDERS_KEY, JSON.stringify(providers));
  } catch {}
}

export interface StockPanelSession {
  query: string;
  category: "all" | "video" | "images";
  results: StockMediaAsset[];
  page: number;
  hasMore: boolean;
  lastSearchKey: string;
  scrollTop: number;
}

export interface AudioPanelSession {
  subTab: "library" | "online";
  searchQuery: string;
  activeGroup: string;
  onlineQuery: string;
  onlineKind: "all" | "sound_effects" | "music";
  onlineResults: StockMediaAsset[];
  lastSearchKey: string;
}

let stockPanelSession: StockPanelSession = {
  query: "",
  category: "all",
  results: [],
  page: 1,
  hasMore: false,
  lastSearchKey: "",
  scrollTop: 0,
};

let audioPanelSession: AudioPanelSession = {
  subTab: "library",
  searchQuery: "",
  activeGroup: "all",
  onlineQuery: "",
  onlineKind: "all",
  onlineResults: [],
  lastSearchKey: "",
};

export function getStockPanelSession(): StockPanelSession {
  return stockPanelSession;
}

export function updateStockPanelSession(patch: Partial<StockPanelSession>): void {
  stockPanelSession = { ...stockPanelSession, ...patch };
}

export function getAudioPanelSession(): AudioPanelSession {
  return audioPanelSession;
}

export function updateAudioPanelSession(patch: Partial<AudioPanelSession>): void {
  audioPanelSession = { ...audioPanelSession, ...patch };
}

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
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function interleaveBySource(assets: StockMediaAsset[]): StockMediaAsset[] {
  if (assets.length <= 1) return assets;
  const buckets = new Map<string, StockMediaAsset[]>();
  for (const asset of assets) {
    const key = asset.source || "unknown";
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(asset);
  }
  const queues = Array.from(buckets.values());
  const out: StockMediaAsset[] = [];
  let idx = 0;
  while (out.length < assets.length) {
    let added = false;
    for (const q of queues) {
      if (idx < q.length) {
        out.push(q[idx]);
        added = true;
      }
    }
    if (!added) break;
    idx++;
  }
  return out;
}

async function searchBrowserFallback(
  query: string,
  categories: StockMediaCategory[],
  commercialOnly: boolean,
  page = 1
): Promise<StockMediaAsset[]> {
  const settings = getStoredUserSettings();
  const keys = settings.stockMediaKeys || {};
  const tasks: Array<Promise<StockMediaAsset[]>> = [];

  if (categories.includes("sound_effects") || categories.includes("music")) {
    if (page === 1) {
      tasks.push(
        fetchJsonBrowser(
          `https://api.lotsofsounds.com/api/v1/sounds/sample?q=${encodeURIComponent(query)}&limit=10`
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
    }

    tasks.push(
      fetchJsonBrowser(
        `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(query)}&license=cc0,by&page=${page}&page_size=20`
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

  if (categories.includes("images")) {
    tasks.push(
      fetchJsonBrowser(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license=cc0,by&page=${page}&page_size=20`
      ).then((j) =>
        ((j.results || []) as any[]).map((item) => ({
          id: `ov_i:${item.id}`,
          title: item.title || item.id,
          category: "images" as const,
          source: "openverse",
          thumbnailUrl: item.thumbnail || item.url,
          previewUrl: item.url,
          downloadUrl: item.url,
          format: item.filetype || "jpg",
          license: `${item.license || "cc0"} ${item.license_version || ""}`.trim().toUpperCase(),
          commercialUse: true,
          attributionRequired: item.license !== "cc0",
          attributionText: item.attribution,
        }))
      )
    );
  }

  if (categories.includes("video") || categories.includes("images")) {
    // Wikimedia Commons (keyless, CORS-enabled via origin=*)
    const wmOffset = Math.max(0, (page - 1) * 15);
    tasks.push(
      fetchJsonBrowser(
        `https://commons.wikimedia.org/w/api.php?action=query&origin=*&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=15&gsroffset=${wmOffset}&prop=imageinfo&iiprop=url|size|mime|extmetadata&format=json`
      ).then((j) => {
        const pages = Object.values((j.query?.pages || {}) as Record<string, any>);
        const out: StockMediaAsset[] = [];
        for (const p of pages) {
          const info = p.imageinfo?.[0];
          if (!info?.url) continue;
          const mime = String(info.mime || "");
          const cat: StockMediaCategory = mime.startsWith("video/") ? "video" : "images";
          if (!categories.includes(cat)) continue;
          const lic = info.extmetadata?.LicenseShortName?.value || "Public Domain";
          const isNc = /nc|non-commercial/i.test(lic);
          out.push({
            id: `wm:${p.pageid}`,
            title: String(p.title || "").replace(/^File:/, ""),
            category: cat,
            source: "wikimedia",
            thumbnailUrl: mime.startsWith("image/") ? info.url : undefined,
            previewUrl: info.url,
            downloadUrl: info.url,
            fileSize: info.size,
            format: mime.split("/")[1] || (cat === "video" ? "webm" : "jpg"),
            license: lic,
            commercialUse: !isNc,
            attributionRequired: !/cc0|public domain/i.test(lic),
          });
        }
        return out;
      })
    );

    // NASA Image & Video Library
    const nasaType = categories.includes("video") ? "video" : "image";
    tasks.push(
      fetchJsonBrowser(
        `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=${nasaType}&page=${page}&page_size=15`
      ).then(async (j) => {
        const items = ((j.collection?.items || []) as any[]).slice(0, 15);
        const mapped = await Promise.all(
          items.map(async (item) => {
            const d = item.data?.[0];
            if (!d) return null;
            const thumb = item.links?.find((l: any) => l.rel === "preview")?.href;
            let dl = thumb;
            if (nasaType === "video") {
              try {
                const manifest = await fetchJsonBrowser(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`);
                const pick = (manifest.collection?.items || []).find((f: any) => /\.(mp4|jpg|png)$/i.test(f.href || ""));
                if (pick?.href) dl = pick.href;
              } catch {
                // fallback to preview
              }
            }
            if (!dl) return null;
            return {
              id: `nasa:${d.nasa_id}`,
              title: d.title || d.nasa_id,
              category: (nasaType === "video" ? "video" : "images") as StockMediaCategory,
              source: "nasa",
              thumbnailUrl: thumb,
              previewUrl: dl,
              downloadUrl: dl,
              format: nasaType === "video" ? "mp4" : "jpg",
              license: "NASA Public Domain",
              commercialUse: true,
              attributionRequired: true,
              attributionText: "Credit: NASA",
            } satisfies StockMediaAsset;
          })
        );
        return mapped.filter((x): x is NonNullable<typeof x> => Boolean(x));
      })
    );

    if (keys.pexelsApiKey) {
      if (categories.includes("video")) {
        tasks.push(
          fetchJsonBrowser(
            `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&page=${page}&per_page=15`,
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
            `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&page=${page}&per_page=15`,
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

    if (keys.pixabayApiKey) {
      if (categories.includes("video")) {
        tasks.push(
          fetchJsonBrowser(
            `https://pixabay.com/api/videos/?key=${encodeURIComponent(keys.pixabayApiKey)}&q=${encodeURIComponent(query)}&page=${page}&per_page=15`
          ).then((j) =>
            ((j.hits || []) as any[]).flatMap((v) => {
              const file = v.videos?.medium || v.videos?.small || v.videos?.large;
              if (!file?.url) return [];
              return [
                {
                  id: `pixabay_v:${v.id}`,
                  title: v.tags || `Pixabay Video #${v.id}`,
                  category: "video" as const,
                  source: "pixabay",
                  thumbnailUrl: file.thumbnail,
                  previewUrl: file.url,
                  downloadUrl: file.url,
                  duration: v.duration,
                  format: "mp4",
                  license: "Pixabay License",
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
            `https://pixabay.com/api/?key=${encodeURIComponent(keys.pixabayApiKey)}&q=${encodeURIComponent(query)}&page=${page}&per_page=15`
          ).then((j) =>
            ((j.hits || []) as any[]).flatMap((p) => {
              const dl = p.largeImageURL || p.webformatURL;
              if (!dl) return [];
              return [
                {
                  id: `pixabay_i:${p.id}`,
                  title: p.tags || `Pixabay Image #${p.id}`,
                  category: "images" as const,
                  source: "pixabay",
                  thumbnailUrl: p.previewURL || dl,
                  previewUrl: dl,
                  downloadUrl: dl,
                  format: "jpg",
                  license: "Pixabay License",
                  commercialUse: true,
                  attributionRequired: false,
                },
              ];
            })
          )
        );
      }
    }

    if (keys.coverrApiKey && categories.includes("video")) {
      tasks.push(
        fetchJsonBrowser(
          `https://api.coverr.co/videos?query=${encodeURIComponent(query)}&page=${Math.max(0, page - 1)}&page_size=15&urls=true&api_key=${encodeURIComponent(keys.coverrApiKey)}`
        ).then((j) =>
          ((j.hits || []) as any[]).flatMap((v) => {
            const dl = v.urls?.mp4_download || v.urls?.mp4;
            if (!dl) return [];
            return [
              {
                id: `coverr:${v.id || v.objectID}`,
                title: v.title || `Coverr Video #${v.id}`,
                description: v.description || undefined,
                category: "video" as const,
                source: "coverr",
                thumbnailUrl: v.thumbnail || v.poster || undefined,
                previewUrl: v.urls?.mp4_preview || dl,
                downloadUrl: dl,
                duration: v.duration ? Number(v.duration) : undefined,
                format: "mp4",
                license: "Coverr License",
                commercialUse: true,
                attributionRequired: false,
              },
            ];
          })
        )
      );
    }

    if (keys.unsplashAccessKey && categories.includes("images")) {
      tasks.push(
        fetchJsonBrowser(
          `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&page=${page}&per_page=15`,
          { Authorization: `Client-ID ${keys.unsplashAccessKey}` }
        ).then((j) =>
          ((j.results || []) as any[]).flatMap((p) => {
            const dl = p.urls?.regular || p.urls?.full;
            if (!dl) return [];
            return [
              {
                id: `unsplash:${p.id}`,
                title: p.alt_description || p.description || `Unsplash Photo #${p.id}`,
                category: "images" as const,
                source: "unsplash",
                thumbnailUrl: p.urls?.small || dl,
                previewUrl: dl,
                downloadUrl: dl,
                format: "jpg",
                license: "Unsplash License",
                commercialUse: true,
                attributionRequired: false,
              },
            ];
          })
        )
      );
    }
  }

  const customProviders = getCustomStockProviders().filter((cp) =>
    categories.includes(cp.category)
  );
  for (const cp of customProviders) {
    const base = cp.endpointUrl.trim();
    if (!base) continue;
    const sep = base.includes("?") ? "&" : "?";
    const url = `${base}${sep}q=${encodeURIComponent(query)}&page=${page}`;
    const headers: Record<string, string> = {};
    if (cp.apiKey?.trim()) headers["Authorization"] = `Bearer ${cp.apiKey.trim()}`;
    tasks.push(
      fetch(url, { headers })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((j) => {
          const items = Array.isArray(j) ? j : Array.isArray(j?.results) ? j.results : Array.isArray(j?.assets) ? j.assets : [];
          return (items as any[]).flatMap((item, idx) => {
            const dl = item.downloadUrl || item.url || item.previewUrl || item.src;
            if (!dl) return [];
            return [
              {
                id: `custom_${cp.id}:${item.id ?? idx}`,
                title: item.title || item.name || `${cp.name} #${idx + 1}`,
                category: cp.category,
                source: cp.name.toLowerCase(),
                thumbnailUrl: item.thumbnailUrl || item.thumbnail || (cp.category === "images" ? dl : undefined),
                previewUrl: item.previewUrl || dl,
                downloadUrl: dl,
                duration: typeof item.duration === "number" ? item.duration : undefined,
                license: item.license || "Custom Provider",
                commercialUse: item.commercialUse ?? true,
                attributionRequired: item.attributionRequired ?? false,
              } satisfies StockMediaAsset,
            ];
          });
        })
    );
  }

  const settled = await Promise.allSettled(tasks);
  const combined = settled
    .filter((r): r is PromiseFulfilledResult<StockMediaAsset[]> => r.status === "fulfilled")
    .flatMap((r) => r.value)
    .filter((a) => isCommercialAsset(a, commercialOnly));
  return interleaveBySource(combined);
}

function buildCacheKey(
  cleanQ: string,
  categories: StockMediaCategory[],
  commercialOnly: boolean,
  page: number,
  keySig: string
): string {
  return `${cleanQ.toLowerCase()}::${[...categories].sort().join(",")}::${commercialOnly}::p${page}::${keySig}`;
}

export async function searchStockMedia(params: {
  query: string;
  categories: StockMediaCategory[];
  commercialOnly?: boolean;
  limit?: number;
  page?: number;
}): Promise<{ assets: StockMediaAsset[]; fromCache: boolean }> {
  const settings = getStoredUserSettings();
  const commercialOnly = params.commercialOnly ?? settings.commercialOnlyDefault ?? true;
  const page = params.page ?? 1;
  const limit = params.limit ?? 60;
  const cleanQ = params.query.trim();
  if (!cleanQ) return { assets: [], fromCache: false };

  const keys = settings.stockMediaKeys || {};
  const keySig = [
    keys.pexelsApiKey ? "px" : "",
    keys.pixabayApiKey ? "pb" : "",
    keys.coverrApiKey ? "cv" : "",
    keys.unsplashAccessKey ? "us" : "",
  ]
    .filter(Boolean)
    .join("+");
  const cacheKey = buildCacheKey(cleanQ, params.categories, commercialOnly, page, keySig);
  const flightKey = `${cacheKey}::${limit}`;

  const existing = inFlightSearches.get(flightKey);
  if (existing) return existing;

  const task = (async () => {
    if (Date.now() >= bridgeOfflineUntil) {
      try {
        const res = await fetch(`${BRIDGE_BASE}/stock-search`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: cleanQ,
            categories: params.categories,
            commercialOnly,
            limit,
            page,
            keys: settings.stockMediaKeys || {},
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          bridgeOfflineUntil = 0;
          const data = (await res.json()) as { ok: boolean; assets?: StockMediaAsset[]; fromCache?: boolean };
          if (data.ok && Array.isArray(data.assets)) {
            return { assets: data.assets, fromCache: Boolean(data.fromCache) };
          }
        }
      } catch {
        bridgeOfflineUntil = Date.now() + BRIDGE_COOLDOWN_MS;
        // Bridge offline: fall back to browser cache + CORS-safe providers
      }
    }

    const cached = readBrowserCache(cacheKey);
    if (cached) return { assets: cached.slice(0, limit), fromCache: true };

    if (params.categories.length === 1) {
      const single = params.categories[0];
      const supersetCats: StockMediaCategory[] | null =
        single === "video" || single === "images"
          ? ["video", "images"]
          : single === "music" || single === "sound_effects"
            ? ["music", "sound_effects"]
            : null;
      if (supersetCats) {
        const supersetKey = buildCacheKey(cleanQ, supersetCats, commercialOnly, page, keySig);
        const supersetCached = readBrowserCache(supersetKey);
        if (supersetCached) {
          const filtered = supersetCached.filter((a) => a.category === single);
          if (filtered.length > 0) {
            return { assets: filtered.slice(0, limit), fromCache: true };
          }
        }
      }
    }

    const assets = await searchBrowserFallback(cleanQ, params.categories, commercialOnly, page);
    if (assets.length > 0) writeBrowserCache(cacheKey, assets);
    return { assets: assets.slice(0, limit), fromCache: false };
  })().finally(() => {
    inFlightSearches.delete(flightKey);
  });

  inFlightSearches.set(flightKey, task);
  return task;
}

export async function downloadStockAssetFile(asset: StockMediaAsset): Promise<File> {
  if (!asset.downloadUrl) {
    throw new Error("No download URL available for this asset.");
  }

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
