import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkForAppUpdate,
  isNewerVersion,
  parseVersionTag,
  resetAppUpdateCacheForTesting,
} from "../app-updater";

describe("app-updater", () => {
  beforeEach(() => {
    resetAppUpdateCacheForTesting();
  });

  it("normalizes release tags with v or loupe- prefixes", () => {
    expect(parseVersionTag("v0.1.3")).toBe("0.1.3");
    expect(parseVersionTag("loupe-0.1.3")).toBe("0.1.3");
    expect(parseVersionTag("  loupe-v0.2.0  ")).toBe("0.2.0");
    expect(parseVersionTag("0.1.2")).toBe("0.1.2");
  });

  it("compares semver versions accurately", () => {
    expect(isNewerVersion("loupe-0.1.3", "0.1.2")).toBe(true);
    expect(isNewerVersion("v0.2.0", "0.1.9")).toBe(true);
    expect(isNewerVersion("v1.0.0", "0.9.9")).toBe(true);
    expect(isNewerVersion("v0.1.2", "0.1.2")).toBe(false);
    expect(isNewerVersion("0.1.1", "0.1.2")).toBe(false);
    expect(isNewerVersion("0.1.2", "0.1.2-beta.1")).toBe(true);
  });

  it("returns update info when GitHub Releases has a newer version", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        tag_name: "loupe-0.1.3",
        html_url: "https://github.com/VANSH3104/Loupe/releases/tag/loupe-0.1.3",
        body: "Bug fixes and improvements",
      }),
    }) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      fetchImpl: mockFetch,
      currentVersion: "0.1.2",
    });

    expect(result).toEqual({
      hasUpdate: true,
      currentVersion: "0.1.2",
      latestVersion: "0.1.3",
      releaseUrl:
        "https://github.com/VANSH3104/Loupe/releases/tag/loupe-0.1.3",
      releaseNotes: "Bug fixes and improvements",
    });
  });

  it("marks hasUpdate false when already on latest release and caches result", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        tag_name: "v0.1.2",
        html_url: "https://github.com/VANSH3104/Loupe/releases/tag/v0.1.2",
      }),
    }) as unknown as typeof fetch;

    const first = await checkForAppUpdate({
      fetchImpl: mockFetch,
      currentVersion: "0.1.2",
    });
    const second = await checkForAppUpdate({
      fetchImpl: mockFetch,
      currentVersion: "0.1.2",
    });

    expect(first?.hasUpdate).toBe(false);
    expect(second?.hasUpdate).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("returns null gracefully when GitHub API fails", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue({ ok: false }) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      fetchImpl: mockFetch,
      currentVersion: "0.1.2",
    });

    expect(result).toBeNull();
  });
});
