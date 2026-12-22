import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  computeFastSourceHash,
  computeInputHash,
  computeTimelineSourceTimeMs,
  createArtifactEnvelope,
  deriveWaveformFromPeaks,
  invalidateArtifactsAndCleanup,
  isSafeDeletableArtifactPath,
  mergeManifestOnDisk,
  parseArtifactEnvelope,
  registerArtifactInManifest,
  resolveOrCreateTimelineFrameReference,
  serializeStableJson,
  shouldSkipArtifact,
  type ManifestIoAdapter,
} from "../loupe-cache-manifest";
import { generateAgentsMd } from "../loupe-bundle";

function createNodeIoAdapter(rootDir: string, tmpPathsSeen: string[]): ManifestIoAdapter {
  let seq = 0;
  return {
    async readText(relPath: string): Promise<string | null> {
      const full = path.join(rootDir, relPath);
      if (!fs.existsSync(full)) return null;
      return fs.readFileSync(full, "utf8");
    },
    async writeTextAtomic(relPath: string, content: string): Promise<string | null> {
      const full = path.join(rootDir, relPath);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const tmp = path.join(
        path.dirname(full),
        `.${path.basename(full)}.tmp.${process.pid}.${++seq}`
      );
      tmpPathsSeen.push(tmp);
      // Small async yield to interleave concurrent callers
      await new Promise((r) => setTimeout(r, 2));
      fs.writeFileSync(tmp, content, "utf8");
      fs.renameSync(tmp, full);
      return full;
    },
    async writeBytesAtomic(relPath: string, bytes: Uint8Array): Promise<string | null> {
      const full = path.join(rootDir, relPath);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const tmp = path.join(
        path.dirname(full),
        `.${path.basename(full)}.tmp.${process.pid}.${++seq}`
      );
      tmpPathsSeen.push(tmp);
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, full);
      return full;
    },
    async fileExists(relPath: string): Promise<boolean> {
      return fs.existsSync(path.join(rootDir, relPath));
    },
    async deleteCacheFile(relPath: string): Promise<boolean> {
      if (!isSafeDeletableArtifactPath(relPath)) return false;
      const full = path.join(rootDir, relPath);
      if (fs.existsSync(full)) {
        fs.unlinkSync(full);
        return true;
      }
      return false;
    },
  };
}

describe("loupe-cache-manifest step 1: atomic writes, manifest merge & envelope", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes atomically with unique tmp filenames and leaves no leftover tmp files", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-atomic-"));
    tempDirs.push(dir);
    const tmpSeen: string[] = [];
    const io = createNodeIoAdapter(dir, tmpSeen);

    await mergeManifestOnDisk(io, {
      assets: {
        a1: { id: "a1", status: "ready", jobs: { meta: "done" }, paths: { meta: "cache/meta/a1.json" }, updatedAt: "2026-12-12T00:00:00Z" },
      },
    }, dir);
    await mergeManifestOnDisk(io, {
      assets: {
        a2: { id: "a2", status: "ready", jobs: { meta: "done" }, paths: { meta: "cache/meta/a2.json" }, updatedAt: "2026-12-12T00:00:01Z" },
      },
    }, dir);

    expect(tmpSeen.length).toBe(2);
    expect(new Set(tmpSeen).size).toBe(2);
    const cacheFiles = fs.readdirSync(path.join(dir, "cache"));
    expect(cacheFiles).toEqual(["manifest.json"]);
  });

  it("merges manifest entries without lost updates under concurrent writers and preserves unknown fields", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-concurrent-"));
    tempDirs.push(dir);
    const tmpSeen: string[] = [];
    const io = createNodeIoAdapter(dir, tmpSeen);

    // Pre-populate an external CLI agent field on disk
    fs.mkdirSync(path.join(dir, "cache"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "cache", "manifest.json"),
      JSON.stringify({ version: 1, schema: 2, customRootField: "keep-me", assets: {}, artifacts: {} }, null, 2)
    );

    const writers = Array.from({ length: 10 }, (_, idx) =>
      mergeManifestOnDisk(
        io,
        {
          artifacts: {
            [`peaks:asset_${idx}`]: {
              kind: "peaks",
              path: `cache/peaks/asset_${idx}.json`,
              sourceId: `asset_${idx}`,
              dependsOn: [`audio:asset_${idx}`],
              inputHash: `hash_${idx}`,
              version: "1.0.0",
              status: "done",
              createdAt: 1700000000000 + idx,
              updatedAt: 1700000000000 + idx,
              createdBy: "app",
            },
          },
        },
        dir
      )
    );

    await Promise.all(writers);

    const finalRaw = fs.readFileSync(path.join(dir, "cache", "manifest.json"), "utf8");
    const parsed = JSON.parse(finalRaw);
    expect(parsed.customRootField).toBe("keep-me");
    expect(Object.keys(parsed.artifacts)).toHaveLength(10);
    for (let i = 0; i < 10; i++) {
      expect(parsed.artifacts[`peaks:asset_${i}`].inputHash).toBe(`hash_${i}`);
    }
  });

  it("serializes common artifact JSON envelope with stable key order, 2-space indent, ms times, and unknown field preservation", () => {
    const existing = {
      createdAt: 1700000000000,
      cliNote: "authored-by-claude-code",
    };
    const envelope = createArtifactEnvelope(
      {
        kind: "peaks",
        id: "peaks:asset_1",
        source: { assetId: "asset_1", hash: "abc123" },
        generator: { name: "loupe-peaks", version: "1.0.0" },
        origin: "app",
        status: "done",
        updatedAt: 1700000005000,
        data: { peaks: [0.1, 0.8] },
      },
      existing
    );

    const json = serializeStableJson(envelope);
    const lines = json.split("\n");
    expect(lines[1]).toBe('  "schema": 1,');
    expect(lines[2]).toBe('  "kind": "peaks",');
    expect(lines[3]).toBe('  "id": "peaks:asset_1",');

    const roundTrip = parseArtifactEnvelope<{ peaks: number[] }>(json);
    expect(roundTrip?.createdAt).toBe(1700000000000);
    expect(roundTrip?.updatedAt).toBe(1700000005000);
    expect(roundTrip?.cliNote).toBe("authored-by-claude-code");
    expect(roundTrip?.data.peaks).toEqual([0.1, 0.8]);
  });

  it("computes fast inputHash from size+mtime+head/tail+params+version and skips up-to-date artifacts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-hash-"));
    tempDirs.push(dir);
    const io = createNodeIoAdapter(dir, []);

    const h1 = computeFastSourceHash({
      size: 102400,
      mtimeMs: 1700000000123,
      headBytes: new Uint8Array([1, 2, 3, 4]),
      tailBytes: new Uint8Array([9, 8, 7, 6]),
    });
    const hSame = computeFastSourceHash({
      size: 102400,
      mtimeMs: 1700000000123,
      headBytes: new Uint8Array([1, 2, 3, 4]),
      tailBytes: new Uint8Array([9, 8, 7, 6]),
    });
    const hDiffMtime = computeFastSourceHash({
      size: 102400,
      mtimeMs: 1700000000999,
      headBytes: new Uint8Array([1, 2, 3, 4]),
      tailBytes: new Uint8Array([9, 8, 7, 6]),
    });
    expect(h1).toBe(hSame);
    expect(h1).not.toBe(hDiffMtime);

    const inputHash = computeInputHash({
      sourceHash: h1,
      params: { pointsPerSecond: 10 },
      generatorVersion: "1.0.0",
    });
    const diffParamsHash = computeInputHash({
      sourceHash: h1,
      params: { pointsPerSecond: 20 },
      generatorVersion: "1.0.0",
    });
    expect(inputHash).not.toBe(diffParamsHash);

    await io.writeTextAtomic("cache/peaks/a1.json", "{}");
    await registerArtifactInManifest(io, {
      kind: "peaks",
      path: "cache/peaks/a1.json",
      sourceId: "a1",
      dependsOn: ["audio:a1"],
      inputHash,
      params: { pointsPerSecond: 10 },
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);

    expect(await shouldSkipArtifact(io, "peaks:a1", inputHash)).toBe(true);
    expect(await shouldSkipArtifact(io, "peaks:a1", diffParamsHash)).toBe(false);
  });

  it("invalidates dependents along audio -> peaks -> waveform and audio -> transcript without touching transcript on peaks invalidation", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-deps-"));
    tempDirs.push(dir);
    const io = createNodeIoAdapter(dir, []);

    for (const rel of [
      "cache/audio/a1/track.mp3",
      "cache/peaks/a1.json",
      "cache/waveforms/a1.json",
      "cache/transcripts/a1.json",
    ]) {
      await io.writeTextAtomic(rel, "{}");
    }

    await registerArtifactInManifest(io, {
      kind: "audio",
      path: "cache/audio/a1/track.mp3",
      sourceId: "a1",
      dependsOn: [],
      inputHash: "h_audio",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);
    await registerArtifactInManifest(io, {
      kind: "peaks",
      path: "cache/peaks/a1.json",
      sourceId: "a1",
      dependsOn: ["audio:a1"],
      inputHash: "h_peaks",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);
    await registerArtifactInManifest(io, {
      kind: "waveform",
      path: "cache/waveforms/a1.json",
      sourceId: "a1",
      dependsOn: ["peaks:a1"],
      inputHash: "h_wave",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);
    await registerArtifactInManifest(io, {
      kind: "transcript",
      path: "cache/transcripts/a1.json",
      sourceId: "a1",
      dependsOn: ["audio:a1"],
      inputHash: "h_tr",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);

    // Invalidating peaks must invalidate peaks + waveform, NOT transcript or audio
    const res1 = await invalidateArtifactsAndCleanup(io, { artifactId: "peaks:a1" }, dir);
    expect(res1.invalidatedIds.sort()).toEqual(["peaks:a1", "waveform:a1"]);
    expect(fs.existsSync(path.join(dir, "cache/peaks/a1.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "cache/waveforms/a1.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "cache/transcripts/a1.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "cache/audio/a1/track.mp3"))).toBe(true);

    // Invalidating audio must invalidate transcript too
    const res2 = await invalidateArtifactsAndCleanup(io, { artifactId: "audio:a1" }, dir);
    expect(res2.invalidatedIds.sort()).toEqual(["audio:a1", "transcript:a1"]);
    expect(fs.existsSync(path.join(dir, "cache/transcripts/a1.json"))).toBe(false);
  });

  it("cleanup never deletes source media/ or user cache/attachments/", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-safe-clean-"));
    tempDirs.push(dir);
    const io = createNodeIoAdapter(dir, []);

    await io.writeTextAtomic("media/a1-video.mp4", "raw-video");
    await io.writeTextAtomic("cache/attachments/ref.png", "user-ref");
    await io.writeTextAtomic("proxies/a1.mp4", "proxy-video");

    await registerArtifactInManifest(io, {
      kind: "meta",
      path: "media/a1-video.mp4",
      sourceId: "a1",
      dependsOn: [],
      inputHash: "h1",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);
    await registerArtifactInManifest(io, {
      kind: "attachment",
      path: "cache/attachments/ref.png",
      sourceId: "a1",
      dependsOn: [],
      inputHash: "h2",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);
    await registerArtifactInManifest(io, {
      kind: "proxy",
      path: "proxies/a1.mp4",
      sourceId: "a1",
      dependsOn: [],
      inputHash: "h3",
      version: "1.0.0",
      status: "done",
      createdBy: "app",
    }, dir);

    const res = await invalidateArtifactsAndCleanup(io, { sourceId: "a1" }, dir);
    expect(res.deletedPaths).toEqual(["proxies/a1.mp4"]);
    expect(fs.existsSync(path.join(dir, "media/a1-video.mp4"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "cache/attachments/ref.png"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "proxies/a1.mp4"))).toBe(false);
  });

  it("derives waveform from raw peaks and keeps peaks/ and waveforms/ separate", () => {
    const rawPeaks = Array.from({ length: 256 }, (_, i) => (i % 16) / 15);
    const derived = deriveWaveformFromPeaks(rawPeaks, 32);
    expect(derived.bars).toHaveLength(32);
    expect(derived.sampleCount).toBe(256);
    expect(derived.peakMax).toBe(1);
    expect(derived.rmsAvg).toBeGreaterThan(0);
  });

  it("supports transcript pending -> running -> done/failed lifecycle and preserves external CLI fields", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-tr-"));
    tempDirs.push(dir);
    const io = createNodeIoAdapter(dir, []);

    const relPath = "cache/transcripts/a1.json";
    for (const status of ["pending", "running", "done"] as const) {
      const existing = parseArtifactEnvelope(await io.readText(relPath));
      const env = createArtifactEnvelope(
        {
          kind: "transcript",
          id: "transcript:a1",
          source: { assetId: "a1", hash: "h_audio" },
          generator: { name: "loupe-whisper", version: "1.0.0" },
          origin: "cli-agent",
          status,
          data: status === "done" ? { words: [{ text: "namaste", start: 0, end: 0.5 }] } : { words: [] },
        },
        existing ? { ...existing, cliNote: "kept" } : { cliNote: "kept" }
      );
      await io.writeTextAtomic(relPath, serializeStableJson(env));
    }

    const finalEnv = parseArtifactEnvelope<{ words: Array<{ text: string }> }>(
      await io.readText(relPath)
    );
    expect(finalEnv?.status).toBe("done");
    expect(finalEnv?.origin).toBe("cli-agent");
    expect(finalEnv?.cliNote).toBe("kept");
    expect(finalEnv?.data.words[0].text).toBe("namaste");
  });

  it("resolves timeline frame references by sourceTimeMs so moving/trimming clips reuses cache/thumbnails/ and never writes cache/attachments/", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-frameref-"));
    tempDirs.push(dir);
    const io = createNodeIoAdapter(dir, []) as ManifestIoAdapter & {
      writeBytesAtomic: (relPath: string, bytes: Uint8Array) => Promise<string | null>;
    };

    // Clip starts at 10s, sourceIn = 2s; user clicks at timeline 11.5s -> sourceTime = 3.5s (3500ms)
    const clipBeforeMove = { start: 10, sourceIn: 2 };
    const t1 = computeTimelineSourceTimeMs(clipBeforeMove, 11.5);
    expect(t1).toBe(3500);

    // Clip moved to start = 25s, trimmed to sourceIn = 3s; same source frame is now at timeline 25.5s -> sourceTime = 3.5s (3500ms)
    const clipAfterMoveAndTrim = { start: 25, sourceIn: 3 };
    const t2 = computeTimelineSourceTimeMs(clipAfterMoveAndTrim, 25.5);
    expect(t2).toBe(3500);

    let generatedCount = 0;
    const ref1 = await resolveOrCreateTimelineFrameReference(io, {
      assetId: "m_1",
      sourceTimeMs: t1,
      generateBytes: () => {
        generatedCount++;
        return new Uint8Array([0xff, 0xd8, 0xff]);
      },
    });
    const ref2 = await resolveOrCreateTimelineFrameReference(io, {
      assetId: "m_1",
      sourceTimeMs: t2,
      generateBytes: () => {
        generatedCount++;
        return new Uint8Array([0xff, 0xd8, 0xff]);
      },
    });

    expect(ref1).toEqual({
      assetId: "m_1",
      sourceTimeMs: 3500,
      path: "cache/thumbnails/m_1/frame-3500ms.jpg",
    });
    expect(ref2).toEqual(ref1);
    expect(generatedCount).toBe(1);
    expect(fs.existsSync(path.join(dir, "cache/attachments"))).toBe(false);

    // If missing on disk, regenerates deterministically at the exact same path
    fs.unlinkSync(path.join(dir, ref1.path));
    const ref3 = await resolveOrCreateTimelineFrameReference(io, {
      assetId: "m_1",
      sourceTimeMs: t2,
      generateBytes: () => {
        generatedCount++;
        return new Uint8Array([0xff, 0xd8, 0xff]);
      },
    });
    expect(ref3.path).toBe(ref1.path);
    expect(generatedCount).toBe(2);
    expect(fs.existsSync(path.join(dir, ref3.path))).toBe(true);
  });

  it("generateAgentsMd points to .mcp.json without listing MCP servers or tools", () => {
    const md = generateAgentsMd({
      toolNames: ["should_not_appear_tool"],
    });
    expect(md).toContain(".mcp.json");
    expect(md).not.toContain("Available MCP Tools");
    expect(md).not.toContain("should_not_appear_tool");
    expect(md).not.toContain("ws://127.0.0.1:9876");
    expect(md).not.toContain("suggest_assets");
    expect(md).toContain("audio -> peaks -> waveform");
    expect(md).toContain("audio -> transcript");
  });
});
