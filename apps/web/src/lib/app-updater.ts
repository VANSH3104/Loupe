export const GITHUB_RELEASES_API_URL =
  "https://api.github.com/repos/VANSH3104/Loupe/releases/latest";
export const GITHUB_RELEASES_PAGE_URL =
  "https://github.com/VANSH3104/Loupe/releases/latest";
export const FALLBACK_APP_VERSION = "0.1.2";

const SESSION_CACHE_KEY = "loupe:update-check:v1";

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  releaseNotes?: string;
}

interface CheckUpdateOptions {
  force?: boolean;
  fetchImpl?: typeof fetch;
  currentVersion?: string;
}

let inMemoryCache: AppUpdateInfo | null = null;
let inFlightCheck: Promise<AppUpdateInfo | null> | null = null;

/** Strip `v` / `loupe-` prefixes and whitespace from a release tag. */
export function parseVersionTag(raw: string): string {
  return raw.trim().replace(/^(?:loupe-|v)+/i, "");
}

function parseSemverParts(version: string): {
  nums: [number, number, number];
  prerelease: string;
} {
  const cleaned = parseVersionTag(version);
  const [core, prerelease = ""] = cleaned.split(/[-+]/, 2);
  const segments = core.split(".").map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return {
    nums: [segments[0] ?? 0, segments[1] ?? 0, segments[2] ?? 0],
    prerelease,
  };
}

/** Return true when `latestRaw` represents a strictly newer semver than `currentRaw`. */
export function isNewerVersion(latestRaw: string, currentRaw: string): boolean {
  const latest = parseSemverParts(latestRaw);
  const current = parseSemverParts(currentRaw);

  for (let i = 0; i < 3; i++) {
    if (latest.nums[i] > current.nums[i]) return true;
    if (latest.nums[i] < current.nums[i]) return false;
  }

  // Same major.minor.patch: stable release is newer than a prerelease.
  if (!latest.prerelease && current.prerelease) return true;
  return false;
}

/** Read the installed app version from Tauri when running in desktop, else fallback. */
export async function getCurrentAppVersion(): Promise<string> {
  if (
    typeof window !== "undefined" &&
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  ) {
    try {
      const { getVersion } = await import("@tauri-apps/api/app");
      const version = await getVersion();
      if (version) return parseVersionTag(version);
    } catch {
      // Fallback below
    }
  }
  return FALLBACK_APP_VERSION;
}

/** Open an external URL using Tauri's native opener command or `window.open`. */
export async function openExternalUrl(url: string): Promise<void> {
  if (
    typeof window !== "undefined" &&
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  ) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_external_url", { url });
      return;
    } catch {
      // Fallback to window.open
    }
  }
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function readSessionCache(): AppUpdateInfo | null {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppUpdateInfo;
    if (
      typeof parsed?.latestVersion === "string" &&
      typeof parsed?.currentVersion === "string" &&
      typeof parsed?.hasUpdate === "boolean" &&
      typeof parsed?.releaseUrl === "string"
    ) {
      return parsed;
    }
  } catch {
    // Ignore malformed cache
  }
  return null;
}

function writeSessionCache(info: AppUpdateInfo): void {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(info));
  } catch {
    // Ignore storage quota errors
  }
}

/** Reset cached update check state (used by unit tests). */
export function resetAppUpdateCacheForTesting(): void {
  inMemoryCache = null;
  inFlightCheck = null;
  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
    } catch {
      // Ignore
    }
  }
}

/**
 * Check GitHub Releases for a newer version of Loupe Studio.
 * Cached for the current session unless `force: true` is passed.
 */
export async function checkForAppUpdate(
  options: CheckUpdateOptions = {}
): Promise<AppUpdateInfo | null> {
  if (!options.force) {
    if (inMemoryCache) return inMemoryCache;
    const sessionCached = readSessionCache();
    if (sessionCached) {
      inMemoryCache = sessionCached;
      return sessionCached;
    }
    if (inFlightCheck) return inFlightCheck;
  }

  const run = async (): Promise<AppUpdateInfo | null> => {
    try {
      const fetchFn = options.fetchImpl ?? globalThis.fetch;
      if (typeof fetchFn !== "function") return null;

      const res = await fetchFn(GITHUB_RELEASES_API_URL, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) return null;

      const data = (await res.json()) as {
        tag_name?: string;
        name?: string;
        html_url?: string;
        body?: string;
      };
      const rawTag = data.tag_name || data.name;
      if (!rawTag) return null;

      const latestVersion = parseVersionTag(rawTag);
      const currentVersion = options.currentVersion
        ? parseVersionTag(options.currentVersion)
        : await getCurrentAppVersion();

      const info: AppUpdateInfo = {
        hasUpdate: isNewerVersion(latestVersion, currentVersion),
        currentVersion,
        latestVersion,
        releaseUrl: data.html_url || GITHUB_RELEASES_PAGE_URL,
        releaseNotes: data.body,
      };

      inMemoryCache = info;
      writeSessionCache(info);
      return info;
    } catch {
      return null;
    } finally {
      inFlightCheck = null;
    }
  };

  inFlightCheck = run();
  return inFlightCheck;
}
