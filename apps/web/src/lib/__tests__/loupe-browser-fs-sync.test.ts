// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  deleteMediaBundleArtifacts,
  listLoupeDir,
  readLoupeBundleFromDisk,
  readLoupeText,
  reconcileLoupeManifest,
  resolveActiveBundleDir,
  updateCacheManifestEntry,
  writeLoupeText,
} from "../loupe-bundle-fs";
import { createLoupeFsMiddleware, mergeManifestFile } from "../loupe-vite-fs-plugin";

// Browser (Vite dev) mode end to end: the real loupe-bundle-fs client talks
// over real HTTP to the real /__loupe_fs middleware on a temp bundle folder.

let root: string;
let server: http.Server;
let base: string;
const realFetch = globalThis.fetch;

function manifestOnDisk() {
  return JSON.parse(fs.readFileSync(path.join(root, "cache", "manifest.json"), "utf-8"));
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "loupe-browser-fs-"));
  const handler = createLoupeFsMiddleware(root);
  server = http.createServer((req, res) => {
    if (!req.url?.startsWith("/__loupe_fs")) {
      res.statusCode = 404;
      res.end();
      return;
    }
    req.url = req.url.slice("/__loupe_fs".length) || "/";
    void handler(req, res, () => {
      res.statusCode = 404;
      res.end("no route");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  (globalThis as any).window = { location: { protocol: "http:" } };
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" && input.startsWith("/") ? `${base}${input}` : input, init)) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  delete (globalThis as any).window;
  await new Promise<void>((r) => server.close(() => r()));
  fs.rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
});

describe("browser-mode .loupe sync", () => {
  it("reads files and reports the bundle dir", async () => {
    await writeLoupeText("timeline.tsx", "<timeline />");
    expect(await readLoupeText("timeline.tsx")).toBe("<timeline />");
    expect(await readLoupeText("missing.json")).toBeNull();
    expect(await resolveActiveBundleDir()).toBe(path.resolve(root));
    expect(await listLoupeDir("cache")).toEqual([]);
    const snap = await readLoupeBundleFromDisk();
    expect(snap?.bundlePath).toBe(path.resolve(root));
    expect(snap?.timelineTsx).toBe("<timeline />");
  });

  it("manifest updates keep existing entries and survive concurrent writers", async () => {
    fs.mkdirSync(path.join(root, "cache"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "cache", "manifest.json"),
      JSON.stringify({ version: 1, assets: { keep: { id: "keep", jobs: { meta: "done" }, paths: {}, custom: "x" } } })
    );
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        updateCacheManifestEntry(`asset_${i}`, { name: `A${i}`, jobs: { meta: "done" }, paths: { meta: `cache/meta/asset_${i}/probe.json` } })
      )
    );
    await updateCacheManifestEntry("asset_3", { jobs: { proxy: "failed" } });
    const m = manifestOnDisk();
    expect(m.assets.keep).toMatchObject({ id: "keep", custom: "x" });
    expect(Object.keys(m.assets)).toHaveLength(26);
    expect(m.assets.asset_3.jobs).toEqual({ meta: "done", proxy: "failed" });
    expect(m.assets.asset_3.paths.meta).toBe("cache/meta/asset_3/probe.json");
    expect(m.assets.asset_3.status).toBe("error");
    expect(m.assets.asset_7.status).toBe("ready");
  });

  it("concurrent PUTs to one path never collide on a temp name", async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) => writeLoupeText("timeline.tsx", `rev ${i}`))
    );
    expect(results.every((r) => r === "timeline.tsx")).toBe(true);
    expect(fs.readFileSync(path.join(root, "timeline.tsx"), "utf-8")).toMatch(/^rev \d+$/);
    expect(fs.readdirSync(root).filter((n) => n.includes(".tmp"))).toEqual([]);
  });

  it("moves a corrupt manifest aside instead of wiping it", async () => {
    fs.mkdirSync(path.join(root, "cache"), { recursive: true });
    fs.writeFileSync(path.join(root, "cache", "manifest.json"), "{ truncated");
    const res = await mergeManifestFile(root, { assets: { a: { id: "a", jobs: {} } } });
    expect(res.recoveredCorruptPath).toBeTruthy();
    expect(fs.readFileSync(res.recoveredCorruptPath!, "utf-8")).toBe("{ truncated");
    expect(manifestOnDisk().assets.a.status).toBe("ready");
  });

  it("deleting media removes its cache folders and prunes the manifest", async () => {
    for (const rel of ["cache/mattes/m1/frame-000001.png", "cache/thumbnails/m1/frame-0ms.jpg", "cache/peaks/m1.json", "media/m1-clip.mp4"]) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), "x");
    }
    await updateCacheManifestEntry("m1", {
      jobs: { peaks: "done" },
      paths: { media: "media/m1-clip.mp4", peaks: "cache/peaks/m1.json" },
      artifacts: { "peaks:m1": { kind: "peaks", path: "cache/peaks/m1.json", sourceId: "m1", status: "done" } },
    });
    await updateCacheManifestEntry("m2", { jobs: { meta: "done" } });

    const result = await deleteMediaBundleArtifacts("m1", "clip.mp4");
    expect(result.failed).toEqual([]);
    expect(result.prunedAssets).toEqual(["m1"]);
    expect(fs.existsSync(path.join(root, "cache/mattes/m1"))).toBe(false);
    expect(fs.existsSync(path.join(root, "cache/thumbnails/m1"))).toBe(false);
    expect(fs.existsSync(path.join(root, "cache/peaks/m1.json"))).toBe(false);
    // Source media is never deleted by artifact cleanup.
    expect(fs.existsSync(path.join(root, "media/m1-clip.mp4"))).toBe(true);
    const m = manifestOnDisk();
    expect(Object.keys(m.assets)).toEqual(["m2"]);
    expect(m.artifacts).toEqual({});
  });

  it("reconcile on open drops entries whose files are gone", async () => {
    fs.mkdirSync(path.join(root, "media"), { recursive: true });
    fs.writeFileSync(path.join(root, "media", "here.mp4"), "x");
    await updateCacheManifestEntry("here", { paths: { media: "media/here.mp4" } });
    await updateCacheManifestEntry("gone", {
      paths: { media: "media/gone.mp4" },
      artifacts: { "peaks:gone": { kind: "peaks", path: "cache/peaks/gone.json", sourceId: "gone", status: "done" } },
    });
    await updateCacheManifestEntry("here2", {
      paths: { media: "media/here.mp4" },
      artifacts: { "waveform:here2": { kind: "waveform", path: "cache/waveforms/here2.json", sourceId: "here2", status: "done" } },
    });
    const res = await reconcileLoupeManifest();
    expect(res).toEqual({ prunedAssets: ["gone"], prunedArtifacts: ["waveform:here2"] });
    const m = manifestOnDisk();
    expect(Object.keys(m.assets).sort()).toEqual(["here", "here2"]);
    expect(m.artifacts).toEqual({});
  });

  it("refuses to delete protected paths", async () => {
    await expect(deleteMediaBundleArtifacts("x")).resolves.toMatchObject({ failed: [] });
    const res = await fetch(`/__loupe_fs/file?path=${encodeURIComponent("cache/manifest.json")}`, { method: "DELETE" });
    expect(res.status).toBe(403);
    const traversal = await fetch(`/__loupe_fs/file?path=${encodeURIComponent("../outside.txt")}`, { method: "PUT", body: "x" });
    expect(traversal.status).toBe(400);
  });
});
