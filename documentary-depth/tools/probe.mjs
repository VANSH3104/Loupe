// probe.mjs <film> — load the film headless (HyperFrames' own Chrome) and read what the picture will do, frame by frame:
// the camera (where it looks, how far, for tools/camcheck.py) and every sound cue the engine scheduled (for tools/sound.py).
// Run it through  bash tools/snap.sh <film> --probe  so it waits its turn like a render. Writes film/renders/probe.json.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), RT = join(ROOT, "runtime");
const puppeteer = createRequire(join(RT, "package.json"))("puppeteer-core");
const film = process.argv[2], dir = join(ROOT, "films", film, "film");
const chrome = execFileSync(join(RT, "node_modules", ".bin", "hyperframes"), ["browser", "path"], { encoding: "utf8" }).trim().split("\n").pop().trim();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".ttf": "font/ttf", ".css": "text/css" };
const srv = createServer(async (q, r) => { try { const p = join(dir, decodeURIComponent(q.url.split("?")[0])); const b = await readFile(p.endsWith("/") ? p + "index.html" : p);
  r.writeHead(200, { "Content-Type": TYPES[extname(p).toLowerCase()] || "application/octet-stream" }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(0);
const browser = await puppeteer.launch({ executablePath: chrome, headless: true,
  args: ["--use-angle=metal", "--enable-unsafe-swiftshader", "--window-size=1920,1080", "--enable-features=CanvasDrawElement"] });
const page = await browser.newPage(); await page.setViewport({ width: 1920, height: 1080 });
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.evaluateOnNewDocument(() => { window.__timelines = {}; });
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__film && window.__film.camAt, { timeout: 180000 });
const data = await page.evaluate(() => { const { E, camAt, cues } = window.__film; const rows = [];
  for (let f = 0; f <= Math.round(E.duration * 30); f++) { const t = f / 30, c = camAt(t); rows.push([t, c.x, c.y, c.z, c.tx, c.ty, c.dist, c.roll, c.tz || 0, c.tilt || 0]); }
  return { E, rows, cues: cues || [] }; });
writeFileSync(join(dir, "renders", "probe.json"), JSON.stringify(data));
console.log(`→ films/${film}/film/renders/probe.json: ${data.rows.length} frames, ${data.cues.length} sound cues`);
await browser.close(); srv.close();
