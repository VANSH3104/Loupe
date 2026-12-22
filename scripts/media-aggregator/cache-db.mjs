import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export class MediaCacheDb {
  /** @param {string} dbPath */
  constructor(dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS search_cache (
        cache_key TEXT PRIMARY KEY,
        query TEXT NOT NULL,
        categories TEXT NOT NULL,
        results_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        source TEXT NOT NULL,
        download_url TEXT,
        license TEXT,
        commercial_use INTEGER,
        attribution_text TEXT,
        metadata_json TEXT NOT NULL,
        local_path TEXT,
        sha256 TEXT,
        file_size INTEGER,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category);
      CREATE INDEX IF NOT EXISTS idx_assets_sha256 ON assets(sha256);
    `);
  }

  /**
   * @param {string} query
   * @param {string[]} categories
   * @param {boolean} commercialOnly
   * @param {number} [ttlMs]
   */
  getCachedSearch(query, categories, commercialOnly, ttlMs = DEFAULT_TTL_MS) {
    const key = buildCacheKey(query, categories, commercialOnly);
    const row = this.db
      .prepare("SELECT results_json, updated_at FROM search_cache WHERE cache_key = ?")
      .get(key);
    if (!row) return null;
    if (Date.now() - Number(row.updated_at) > ttlMs) return null;
    try {
      return JSON.parse(String(row.results_json));
    } catch {
      return null;
    }
  }

  /**
   * @param {string} query
   * @param {string[]} categories
   * @param {boolean} commercialOnly
   * @param {unknown[]} results
   */
  putCachedSearch(query, categories, commercialOnly, results) {
    const key = buildCacheKey(query, categories, commercialOnly);
    this.db
      .prepare(
        "INSERT OR REPLACE INTO search_cache (cache_key, query, categories, results_json, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(
        key,
        query,
        JSON.stringify([...categories].sort()),
        JSON.stringify(results),
        Date.now()
      );
  }

  /** @param {Array<Record<string, any>>} items */
  upsertAssets(items) {
    const stmt = this.db.prepare(`
      INSERT INTO assets (
        id, title, category, source, download_url, license,
        commercial_use, attribution_text, metadata_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        category = excluded.category,
        source = excluded.source,
        download_url = COALESCE(excluded.download_url, assets.download_url),
        license = COALESCE(excluded.license, assets.license),
        commercial_use = COALESCE(excluded.commercial_use, assets.commercial_use),
        attribution_text = COALESCE(excluded.attribution_text, assets.attribution_text),
        metadata_json = excluded.metadata_json,
        updated_at = excluded.updated_at
    `);
    const now = Date.now();
    for (const item of items) {
      stmt.run(
        item.id,
        item.title,
        item.category,
        item.source,
        item.downloadUrl ?? null,
        item.license ?? null,
        item.commercialUse === true ? 1 : item.commercialUse === false ? 0 : null,
        item.attributionText ?? null,
        JSON.stringify(item),
        now
      );
    }
  }

  /** @param {string} id */
  getAssetById(id) {
    const row = this.db
      .prepare("SELECT metadata_json, local_path, sha256, file_size FROM assets WHERE id = ?")
      .get(id);
    if (!row) return null;
    const asset = JSON.parse(String(row.metadata_json));
    if (row.local_path) asset.localPath = row.local_path;
    if (row.sha256) asset.sha256 = row.sha256;
    if (row.file_size) asset.fileSize = row.file_size;
    return asset;
  }

  /**
   * Searches previously downloaded local assets first (for AI local-first priority & Downloaded UI).
   * @param {string} query
   * @param {string[]} [categories]
   * @param {number} [limit]
   */
  searchDownloadedAssets(query = "", categories = [], limit = 25) {
    const terms = query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const rows = this.db
      .prepare(
        "SELECT metadata_json, local_path, sha256, file_size FROM assets WHERE local_path IS NOT NULL ORDER BY updated_at DESC LIMIT 200"
      )
      .all();

    const out = [];
    for (const row of rows) {
      if (!row.local_path || !fs.existsSync(String(row.local_path))) continue;
      const asset = JSON.parse(String(row.metadata_json));
      if (categories.length > 0 && !categories.includes(asset.category)) continue;
      const hay = `${asset.title} ${asset.description || ""} ${asset.source} ${asset.license || ""}`.toLowerCase();
      if (terms.length > 0 && !terms.every((t) => hay.includes(t))) continue;
      asset.localPath = row.local_path;
      asset.sha256 = row.sha256;
      asset.fileSize = row.file_size ?? asset.fileSize;
      out.push(asset);
      if (out.length >= limit) break;
    }
    return out;
  }

  /** @param {string} sha256 */
  findBySha256(sha256) {
    return this.db
      .prepare("SELECT id, local_path, metadata_json FROM assets WHERE sha256 = ? LIMIT 1")
      .get(sha256);
  }

  /**
   * @param {string} id
   * @param {string} localPath
   * @param {string} sha256
   * @param {number} fileSize
   */
  markDownloaded(id, localPath, sha256, fileSize) {
    this.db
      .prepare("UPDATE assets SET local_path = ?, sha256 = ?, file_size = ?, updated_at = ? WHERE id = ?")
      .run(localPath, sha256, fileSize, Date.now(), id);
  }

  close() {
    this.db.close();
  }
}

export function buildCacheKey(query, categories = [], commercialOnly = true) {
  const normQ = String(query || "").trim().toLowerCase();
  const normCats = [...categories].map((c) => c.toLowerCase()).sort().join(",");
  return `${normQ}::${normCats}::${commercialOnly ? "comm" : "all"}`;
}
