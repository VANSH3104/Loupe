import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const UA = "LoupeMediaAggregator/1.0 (https://loupe.local)";
const PROVIDER_TIMEOUT_MS = 4000;
const DOWNLOAD_TIMEOUT_MS = 25000;
const MAX_DOWNLOAD_BYTES = 80 * 1024 * 1024;

let incompetechCache = null;

async function fetchJsonSafe(url, headers = {}, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export function isCommercialAllowed(asset, commercialOnly) {
  if (!commercialOnly) return true;
  if (asset.commercialUse === false) return false;
  const lic = String(asset.license || "").toLowerCase();
  if (lic.includes("non-commercial") || lic.includes("by-nc") || /\bnc\b/.test(lic) || /\bnd\b/.test(lic)) {
    return false;
  }
  return true;
}

async function searchIncompetech(query, categories) {
  if (!categories.includes("music")) return [];
  if (!incompetechCache) {
    incompetechCache = await fetchJsonSafe("https://incompetech.com/music/royalty-free/pieces.json");
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return incompetechCache
    .filter((p) => {
      const hay = `${p.title || ""} ${p.genre || ""} ${p.feel || ""} ${p.instruments || ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .slice(0, 6)
    .map((p) => {
      const url = `https://incompetech.com/music/royalty-free/mp3-royaltyfree/${encodeURIComponent(p.filename)}`;
      return {
        id: `inc:${p.filename}`,
        title: p.title || p.filename,
        description: [p.genre, p.feel].filter(Boolean).join(" · ") || undefined,
        category: "music",
        source: "incompetech",
        previewUrl: url,
        downloadUrl: url,
        format: "mp3",
        license: "CC BY 4.0",
        commercialUse: true,
        attributionRequired: true,
        attributionText: `"${p.title}" by Kevin MacLeod (incompetech.com), CC BY 4.0`,
      };
    });
}

async function searchLotsOfSounds(query, categories, apiKey) {
  if (!categories.includes("sound_effects") && !categories.includes("music")) return [];
  const isFull = Boolean(apiKey);
  const baseUrl = isFull
    ? `https://api.lotsofsounds.com/api/v1/sounds?q=${encodeURIComponent(query)}&limit=6`
    : `https://api.lotsofsounds.com/api/v1/sounds/sample?q=${encodeURIComponent(query)}&limit=6`;
  const headers = isFull ? { "x-api-key": apiKey } : {};
  const json = await fetchJsonSafe(baseUrl, headers);
  return (json.data || []).map((s) => ({
    id: `los:${s.id}`,
    title: s.name,
    description: s.description || undefined,
    category: s.category === "MUSIC" || s.category === "LOFI" ? "music" : "sound_effects",
    source: "lots_of_sounds",
    previewUrl: s.stream_url,
    downloadUrl: s.download_url || s.stream_url,
    duration: s.duration,
    format: "mp3",
    license: s.license || "CC0",
    commercialUse: true,
    attributionRequired: false,
  }));
}

async function searchOpenverse(query, categories, page = 1) {
  const wantAudio = categories.includes("music") || categories.includes("sound_effects");
  const wantImage = categories.includes("images");
  if (!wantAudio && !wantImage) return [];
  const endpoint = wantAudio ? "audio" : "images";
  const json = await fetchJsonSafe(
    `https://api.openverse.org/v1/${endpoint}/?q=${encodeURIComponent(query)}&license=cc0,by&page=${page}&page_size=20`
  );
  return (json.results || []).map((item) => ({
    id: `ov:${item.id}`,
    title: item.title || item.id,
    category: wantAudio ? (categories.includes("music") ? "music" : "sound_effects") : "images",
    source: "openverse",
    thumbnailUrl: item.thumbnail || undefined,
    previewUrl: item.url,
    downloadUrl: item.url,
    duration: item.duration ? item.duration / 1000 : undefined,
    format: item.filetype || undefined,
    license: `${item.license || "cc0"} ${item.license_version || ""}`.trim().toUpperCase(),
    commercialUse: true,
    attributionRequired: item.license !== "cc0",
    attributionText: item.attribution || (item.creator ? `${item.title} by ${item.creator}` : undefined),
  }));
}

async function searchNasa(query, categories, apiKey, page = 1) {
  const mediaType = categories.includes("video")
    ? "video"
    : categories.includes("music") || categories.includes("sound_effects")
    ? "audio"
    : categories.includes("images")
    ? "image"
    : null;
  if (!mediaType) return [];
  const keyParam = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
  const json = await fetchJsonSafe(
    `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=${mediaType}&page=${page}&page_size=15${keyParam}`
  );
  const items = (json.collection?.items || []).slice(0, 15);
  const out = await Promise.all(
    items.map(async (item) => {
      const d = item.data?.[0];
      if (!d) return null;
      const thumb = item.links?.find((l) => l.rel === "preview")?.href;
      let fileUrl = thumb;
      if (mediaType !== "image") {
        try {
          const manifest = await fetchJsonSafe(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`, {}, 4500);
          const files = manifest.collection?.items || [];
          const pick = files.find((f) => /\.(mp4|mp3|wav|jpg|jpeg|png)$/i.test(f.href || ""));
          if (pick?.href) fileUrl = pick.href;
        } catch {
          // fall back to preview thumbnail
        }
      }
      return {
        id: `nasa:${d.nasa_id}`,
        title: d.title || d.nasa_id,
        description: d.description?.slice(0, 140),
        category: mediaType === "video" ? "video" : mediaType === "audio" ? "sound_effects" : "images",
        source: "nasa",
        thumbnailUrl: thumb,
        previewUrl: fileUrl,
        downloadUrl: fileUrl,
        format: fileUrl ? path.extname(new URL(fileUrl).pathname).slice(1).toLowerCase() : undefined,
        license: "NASA Public Domain (No endorsement)",
        commercialUse: true,
        attributionRequired: true,
        attributionText: "Credit: NASA",
      };
    })
  );
  return out.filter(Boolean);
}

async function searchWikimedia(query, categories, page = 1) {
  const offset = Math.max(0, (page - 1) * 15);
  const json = await fetchJsonSafe(
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=15&gsroffset=${offset}&prop=imageinfo&iiprop=url|size|mime|extmetadata&format=json`
  );
  const pages = Object.values(json.query?.pages || {});
  const out = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info?.url) continue;
    const mime = info.mime || "";
    const cat = mime.startsWith("video/")
      ? "video"
      : mime.startsWith("audio/")
      ? categories.includes("music")
        ? "music"
        : "sound_effects"
      : "images";
    if (!categories.includes(cat)) continue;
    const lic = info.extmetadata?.LicenseShortName?.value || "Unknown";
    const artist = info.extmetadata?.Artist?.value?.replace(/<[^>]+>/g, "").trim();
    const isCc0 = /cc0|public domain/i.test(lic);
    const isNc = /nc|non-commercial/i.test(lic);
    out.push({
      id: `wm:${page.pageid}`,
      title: String(page.title || "").replace(/^File:/, ""),
      category: cat,
      source: "wikimedia_commons",
      thumbnailUrl: mime.startsWith("image/") ? info.url : undefined,
      previewUrl: info.url,
      downloadUrl: info.url,
      fileSize: info.size,
      format: path.extname(new URL(info.url).pathname).slice(1).toLowerCase(),
      resolution: info.width && info.height ? `${info.width}x${info.height}` : undefined,
      license: lic,
      commercialUse: isNc ? false : true,
      attributionRequired: !isCc0,
      attributionText: artist ? `${artist} (${lic})` : lic,
    });
  }
  return out;
}

async function searchPexels(query, categories, apiKey, page = 1) {
  if (!apiKey) return [];
  const out = [];
  if (categories.includes("video")) {
    const json = await fetchJsonSafe(
      `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&page=${page}&per_page=15`,
      { Authorization: apiKey }
    );
    for (const v of json.videos || []) {
      const hd = (v.video_files || []).find((f) => f.quality === "hd") || v.video_files?.[0];
      if (!hd?.link) continue;
      out.push({
        id: `pexels_v:${v.id}`,
        title: `Pexels Video #${v.id}`,
        category: "video",
        source: "pexels",
        thumbnailUrl: v.image,
        previewUrl: hd.link,
        downloadUrl: hd.link,
        duration: v.duration,
        format: "mp4",
        resolution: hd.width && hd.height ? `${hd.width}x${hd.height}` : undefined,
        license: "Pexels License",
        commercialUse: true,
        attributionRequired: false,
        attributionText: v.user?.name ? `Video by ${v.user.name} on Pexels` : "Pexels",
      });
    }
  }
  if (categories.includes("images")) {
    const json = await fetchJsonSafe(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&page=${page}&per_page=15`,
      { Authorization: apiKey }
    );
    for (const p of json.photos || []) {
      const dl = p.src?.large2x || p.src?.original;
      if (!dl) continue;
      out.push({
        id: `pexels_i:${p.id}`,
        title: p.alt || `Pexels Photo #${p.id}`,
        category: "images",
        source: "pexels",
        thumbnailUrl: p.src?.medium || dl,
        previewUrl: dl,
        downloadUrl: dl,
        format: "jpg",
        resolution: p.width && p.height ? `${p.width}x${p.height}` : undefined,
        license: "Pexels License",
        commercialUse: true,
        attributionRequired: false,
        attributionText: p.photographer ? `Photo by ${p.photographer} on Pexels` : "Pexels",
      });
    }
  }
  return out;
}

async function searchPixabay(query, categories, apiKey, page = 1) {
  if (!apiKey) return [];
  const out = [];
  if (categories.includes("video")) {
    const json = await fetchJsonSafe(
      `https://pixabay.com/api/videos/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&page=${page}&per_page=15`
    );
    for (const v of json.hits || []) {
      const file = v.videos?.medium || v.videos?.small || v.videos?.large;
      if (!file?.url) continue;
      out.push({
        id: `pixabay_v:${v.id}`,
        title: v.tags || `Pixabay Video #${v.id}`,
        category: "video",
        source: "pixabay",
        thumbnailUrl: file.thumbnail,
        previewUrl: file.url,
        downloadUrl: file.url,
        duration: v.duration,
        format: "mp4",
        resolution: file.width && file.height ? `${file.width}x${file.height}` : undefined,
        license: "Pixabay Content License",
        commercialUse: true,
        attributionRequired: false,
      });
    }
  }
  if (categories.includes("images")) {
    const json = await fetchJsonSafe(
      `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&page=${page}&per_page=15`
    );
    for (const p of json.hits || []) {
      const dl = p.largeImageURL || p.webformatURL;
      if (!dl) continue;
      out.push({
        id: `pixabay_i:${p.id}`,
        title: p.tags || `Pixabay Image #${p.id}`,
        category: "images",
        source: "pixabay",
        thumbnailUrl: p.previewURL || dl,
        previewUrl: dl,
        downloadUrl: dl,
        format: "jpg",
        resolution: p.imageWidth && p.imageHeight ? `${p.imageWidth}x${p.imageHeight}` : undefined,
        license: "Pixabay Content License",
        commercialUse: true,
        attributionRequired: false,
      });
    }
  }
  return out;
}

async function searchCoverr(query, categories, apiKey, page = 1) {
  if (!apiKey || !categories.includes("video")) return [];
  const json = await fetchJsonSafe(
    `https://api.coverr.co/videos?query=${encodeURIComponent(query)}&page=${Math.max(0, page - 1)}&page_size=15&urls=true&api_key=${encodeURIComponent(apiKey)}`
  );
  return (json.hits || []).flatMap((v) => {
    const dl = v.urls?.mp4_download || v.urls?.mp4;
    const preview = v.urls?.mp4_preview || v.urls?.mp4;
    if (!dl) return [];
    return [
      {
        id: `coverr:${v.id || v.objectID}`,
        title: v.title || `Coverr Video #${v.id}`,
        description: v.description || undefined,
        category: "video",
        source: "coverr",
        thumbnailUrl: v.thumbnail || v.poster || undefined,
        previewUrl: preview || dl,
        downloadUrl: dl,
        duration: v.duration ? Number(v.duration) : undefined,
        format: "mp4",
        resolution: v.max_width && v.max_height ? `${v.max_width}x${v.max_height}` : undefined,
        license: "Coverr License (Commercial OK)",
        commercialUse: true,
        attributionRequired: false,
      },
    ];
  });
}

async function searchUnsplash(query, categories, accessKey, page = 1) {
  if (!accessKey || !categories.includes("images")) return [];
  const json = await fetchJsonSafe(
    `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&page=${page}&per_page=15`,
    { Authorization: `Client-ID ${accessKey}` }
  );
  return (json.results || []).flatMap((p) => {
    const dl = p.urls?.regular || p.urls?.full;
    if (!dl) return [];
    return [
      {
        id: `unsplash:${p.id}`,
        title: p.alt_description || p.description || `Unsplash Photo #${p.id}`,
        category: "images",
        source: "unsplash",
        thumbnailUrl: p.urls?.small || dl,
        previewUrl: dl,
        downloadUrl: dl,
        format: "jpg",
        resolution: p.width && p.height ? `${p.width}x${p.height}` : undefined,
        license: "Unsplash License",
        commercialUse: true,
        attributionRequired: false,
        attributionText: p.user?.name ? `Photo by ${p.user.name} on Unsplash` : "Unsplash",
      },
    ];
  });
}

async function searchFreesound(query, categories, apiKey, page = 1) {
  if (!apiKey || (!categories.includes("sound_effects") && !categories.includes("music"))) return [];
  const json = await fetchJsonSafe(
    `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(query)}&fields=id,name,duration,license,previews,username&page=${page}&page_size=15&token=${encodeURIComponent(apiKey)}`
  );
  return (json.results || []).map((s) => {
    const url = s.previews?.["preview-hq-mp3"] || s.previews?.["preview-lq-mp3"];
    const lic = String(s.license || "");
    const isNc = lic.toLowerCase().includes("noncommercial");
    return {
      id: `fs:${s.id}`,
      title: s.name,
      category: categories.includes("music") ? "music" : "sound_effects",
      source: "freesound",
      previewUrl: url,
      downloadUrl: url,
      duration: s.duration,
      format: "mp3",
      license: lic || "Creative Commons",
      commercialUse: !isNc,
      attributionRequired: !lic.toLowerCase().includes("zero"),
      attributionText: s.username ? `${s.name} by ${s.username} (Freesound)` : undefined,
    };
  });
}

async function searchJamendo(query, categories, clientId, page = 1) {
  if (!clientId || !categories.includes("music")) return [];
  const offset = Math.max(0, (page - 1) * 15);
  const json = await fetchJsonSafe(
    `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=15&offset=${offset}&search=${encodeURIComponent(query)}&include=licenses`
  );
  return (json.results || []).map((t) => ({
    id: `jam:${t.id}`,
    title: t.name,
    description: t.artist_name ? `by ${t.artist_name}` : undefined,
    category: "music",
    source: "jamendo",
    thumbnailUrl: t.image || t.album_image || undefined,
    previewUrl: t.audio,
    downloadUrl: t.audiodownload_allowed ? t.audiodownload : t.audio,
    duration: t.duration,
    format: "mp3",
    license: t.license_ccurl || "Jamendo CC (Non-commercial free tier)",
    commercialUse: false,
    attributionRequired: true,
    attributionText: `${t.name} by ${t.artist_name} (Jamendo)`,
  }));
}

/**
 * Runs unified parallel search across enabled providers, normalizes to MediaAsset[],
 * caches in SQLite, and returns { assets, fromCache, providerErrors }.
 */
export async function searchUnifiedMedia({
  query,
  categories = ["video", "music", "sound_effects", "images"],
  commercialOnly = true,
  limit = 60,
  page = 1,
  keys = {},
  cacheDb = null,
}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return { assets: [], fromCache: false, providerErrors: [] };

  const activeKeyedProviders = [
    keys.pexelsApiKey ? "px" : "",
    keys.pixabayApiKey ? "pb" : "",
    keys.coverrApiKey ? "cv" : "",
    keys.unsplashAccessKey ? "us" : "",
    keys.freesoundApiKey ? "fs" : "",
    keys.jamendoClientId ? "jm" : "",
    keys.lotsOfSoundsApiKey ? "los" : "",
  ]
    .filter(Boolean)
    .join("+");
  const cacheScope = `${cleanQuery}::p${page}::${activeKeyedProviders}`;

  if (cacheDb) {
    const cached = cacheDb.getCachedSearch(cacheScope, categories, commercialOnly);
    if (cached) {
      return { assets: cached.slice(0, limit), fromCache: true, providerErrors: [] };
    }
  }

  const tasks = [
    ...(page === 1
      ? [
          { name: "incompetech", fn: () => searchIncompetech(cleanQuery, categories) },
          { name: "lots_of_sounds", fn: () => searchLotsOfSounds(cleanQuery, categories, keys.lotsOfSoundsApiKey) },
        ]
      : []),
    { name: "openverse", fn: () => searchOpenverse(cleanQuery, categories, page) },
    { name: "nasa", fn: () => searchNasa(cleanQuery, categories, keys.nasaApiKey, page) },
    { name: "wikimedia_commons", fn: () => searchWikimedia(cleanQuery, categories, page) },
    { name: "pexels", fn: () => searchPexels(cleanQuery, categories, keys.pexelsApiKey, page) },
    { name: "pixabay", fn: () => searchPixabay(cleanQuery, categories, keys.pixabayApiKey, page) },
    { name: "coverr", fn: () => searchCoverr(cleanQuery, categories, keys.coverrApiKey, page) },
    { name: "unsplash", fn: () => searchUnsplash(cleanQuery, categories, keys.unsplashAccessKey, page) },
    { name: "freesound", fn: () => searchFreesound(cleanQuery, categories, keys.freesoundApiKey, page) },
    { name: "jamendo", fn: () => searchJamendo(cleanQuery, categories, keys.jamendoClientId, page) },
  ];

  const settled = await Promise.allSettled(tasks.map((t) => t.fn()));
  const raw = [];
  const providerErrors = [];

  settled.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      raw.push(...res.value);
    } else {
      providerErrors.push({
        provider: tasks[idx].name,
        error: res.reason?.message || String(res.reason),
      });
    }
  });

function interleaveBySource(assets) {
  if (assets.length <= 1) return assets;
  const buckets = new Map();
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
  const out = [];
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

  const filtered = interleaveBySource(raw.filter((a) => isCommercialAllowed(a, commercialOnly)));
  if (cacheDb && filtered.length > 0) {
    cacheDb.upsertAssets(filtered);
    cacheDb.putCachedSearch(cacheScope, categories, commercialOnly, filtered);
  }

  return {
    assets: filtered.slice(0, limit),
    fromCache: false,
    providerErrors,
  };
}

/**
 * Downloads an asset into `targetDir`, checks SHA-256 duplicates, writes `.license.json` sidecar,
 * and updates SQLite cache.
 */
export async function downloadAndRecordAsset({
  asset,
  targetDir,
  cacheDb = null,
}) {
  if (!asset?.downloadUrl) {
    throw new Error(`Asset ${asset?.id || "unknown"} has no downloadUrl`);
  }
  fs.mkdirSync(targetDir, { recursive: true });

  const res = await fetch(asset.downloadUrl, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Download failed: HTTP ${res.status}`);
  }

  const contentLen = Number(res.headers.get("content-length") || 0);
  if (contentLen > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Asset exceeds max download size (${Math.round(contentLen / 1048576)} MB)`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Asset exceeds max download size`);
  }

  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  if (cacheDb) {
    const dup = cacheDb.findBySha256(sha256);
    if (dup?.local_path && fs.existsSync(String(dup.local_path))) {
      return {
        localPath: String(dup.local_path),
        sha256,
        fileSize: buf.length,
        deduplicated: true,
      };
    }
  }

  const safeSlug = String(asset.title || asset.id)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  const ext = (asset.format || inferExt(res.headers.get("content-type"), asset.category)).replace(/[^a-z0-9]/gi, "");
  const fileName = `${safeSlug || "asset"}_${sha256.slice(0, 8)}.${ext}`;
  const localPath = path.join(targetDir, fileName);

  fs.writeFileSync(localPath, buf);

  // Save license & attribution sidecar
  const sidecarPath = `${localPath}.license.json`;
  fs.writeFileSync(
    sidecarPath,
    JSON.stringify(
      {
        id: asset.id,
        title: asset.title,
        source: asset.source,
        downloadUrl: asset.downloadUrl,
        license: asset.license || "Unknown",
        commercialUse: asset.commercialUse ?? null,
        attributionRequired: Boolean(asset.attributionRequired),
        attributionText: asset.attributionText || null,
        sha256,
        downloadedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  if (cacheDb) {
    cacheDb.upsertAssets([asset]);
    cacheDb.markDownloaded(asset.id, localPath, sha256, buf.length);
  }

  return {
    localPath,
    sidecarPath,
    sha256,
    fileSize: buf.length,
    deduplicated: false,
  };
}

function inferExt(contentType, category) {
  const ct = String(contentType || "").toLowerCase();
  if (ct.includes("mp4")) return "mp4";
  if (ct.includes("webm")) return "webm";
  if (ct.includes("mpeg") || ct.includes("mp3")) return "mp3";
  if (ct.includes("wav")) return "wav";
  if (ct.includes("ogg")) return "ogg";
  if (ct.includes("png")) return "png";
  if (ct.includes("webp")) return "webp";
  if (category === "video") return "mp4";
  if (category === "images") return "jpg";
  return "mp3";
}
