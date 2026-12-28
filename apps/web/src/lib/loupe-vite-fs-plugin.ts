import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import {
  applyManifestPatch,
  MANIFEST_REL_PATH,
  parseManifestText,
  serializeManifest,
  withManifestLock,
  type ManifestPatch,
} from './loupe-cache-manifest'

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.m4v': 'video/x-m4v',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.flac': 'audio/flac',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.tsx': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

const MAX_MERGE_BODY_BYTES = 5 * 1024 * 1024

/**
 * The browser-mode bundle root. LOUPE_BUNDLE_DIR points it at any .loupe
 * folder (for example a Tauri project's <customDir>/<projectId>.loupe);
 * otherwise <workspace>/.loupe. GET /__loupe_fs/info reports it so the editor
 * and the MCP server agree on where media and cache live.
 */
export function resolveBrowserBundleRoot(workspaceRoot: string): string {
  const fromEnv = process.env.LOUPE_BUNDLE_DIR
  return fromEnv && fromEnv.trim() ? path.resolve(fromEnv.trim()) : path.resolve(workspaceRoot, '.loupe')
}

function normalizeRel(relPath: string): string {
  return (relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim()
}

function resolveSafeLoupePath(loupeRoot: string, relPath: string): string | null {
  const cleaned = normalizeRel(relPath)
  if (!cleaned || cleaned.split('/').includes('..')) return null
  const root = path.resolve(loupeRoot)
  const abs = path.resolve(root, cleaned)
  if (!abs.startsWith(root + path.sep) && abs !== root) return null
  return abs
}

function isDeletablePath(relPath: string): boolean {
  const cleaned = normalizeRel(relPath)
  if (!cleaned || cleaned.split('/').includes('..')) return false
  if (cleaned === MANIFEST_REL_PATH || cleaned.startsWith('cache/attachments/')) return false
  if (cleaned === 'cache' || cleaned === 'media' || cleaned === 'proxies' || cleaned === 'look') return false
  return (
    cleaned.startsWith('media/') ||
    cleaned.startsWith('proxies/') ||
    cleaned.startsWith('look/') ||
    cleaned.startsWith('cache/')
  )
}

function uniqueTmpPath(target: string): string {
  return path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${randomUUID()}.tmp`)
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  // Windows refuses to replace a file another handle (a GET stream) has open.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(from, to)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (attempt >= 8 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err
      await new Promise((r) => setTimeout(r, 15 * (attempt + 1)))
    }
  }
}

/** Writes to a unique sibling temp file, then renames over the target. */
export async function writeFileAtomic(target: string, bytes: Uint8Array | string): Promise<void> {
  await fs.promises.mkdir(path.dirname(target), { recursive: true })
  const tmp = uniqueTmpPath(target)
  try {
    await fs.promises.writeFile(tmp, bytes)
    await renameWithRetry(tmp, target)
  } catch (err) {
    await fs.promises.rm(tmp, { force: true })
    throw err
  }
}

/**
 * Merges a patch into <root>/cache/manifest.json. Every manifest write in this
 * process goes through the same lock keyed by the absolute manifest path.
 * Unreadable JSON is moved aside (not overwritten) before starting fresh.
 */
export async function mergeManifestFile(
  loupeRoot: string,
  patch: ManifestPatch
): Promise<{ manifestText: string; recoveredCorruptPath: string | null }> {
  const manifestPath = path.join(path.resolve(loupeRoot), 'cache', 'manifest.json')
  return withManifestLock(manifestPath, async () => {
    let raw: string | null = null
    try {
      raw = await fs.promises.readFile(manifestPath, 'utf-8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    const { manifest, corrupt } = parseManifestText(raw)
    let recoveredCorruptPath: string | null = null
    if (corrupt) {
      recoveredCorruptPath = path.join(path.dirname(manifestPath), `manifest.corrupt-${Date.now()}.json`)
      await renameWithRetry(manifestPath, recoveredCorruptPath)
      console.error(`[loupe-fs] cache/manifest.json was not valid JSON; moved it to ${recoveredCorruptPath}`)
    }
    const manifestText = serializeManifest(applyManifestPatch(manifest, patch))
    await writeFileAtomic(manifestPath, manifestText)
    return { manifestText, recoveredCorruptPath }
  })
}

async function readBody(req: IncomingMessage, limit = Number.POSITIVE_INFINITY): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > limit) throw Object.assign(new Error(`Request body exceeds ${limit} bytes`), { status: 413 })
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

type Next = (err?: unknown) => void

/** Connect-style handler for requests under /__loupe_fs (the mount prefix already stripped). */
export function createLoupeFsMiddleware(loupeRoot: string) {
  const root = path.resolve(loupeRoot)
  const manifestAbs = path.join(root, 'cache', 'manifest.json')

  return async (req: IncomingMessage, res: ServerResponse, next: Next) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = url.pathname

      if (req.method === 'GET' && pathname === '/info') {
        sendJson(res, 200, { bundleDir: root })
        return
      }

      if (req.method === 'GET' && pathname === '/list') {
        const relDir = url.searchParams.get('dir') || 'media'
        const absDir = resolveSafeLoupePath(root, relDir)
        if (!absDir) {
          sendJson(res, 400, { error: 'Invalid directory' })
          return
        }
        let dirents: fs.Dirent[] = []
        try {
          dirents = await fs.promises.readdir(absDir, { withFileTypes: true })
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
        const entries = dirents
          .filter((d) => !d.name.startsWith('.') && !d.name.includes('.tmp'))
          .map((d) => d.name)
          .sort()
        sendJson(res, 200, entries)
        return
      }

      if (req.method === 'POST' && pathname === '/merge-manifest') {
        const body = await readBody(req, MAX_MERGE_BODY_BYTES)
        let patch: unknown
        try {
          patch = JSON.parse(body.toString('utf-8') || '{}')
        } catch {
          sendJson(res, 400, { error: 'Manifest patch is not valid JSON' })
          return
        }
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
          sendJson(res, 400, { error: 'Manifest patch must be a JSON object' })
          return
        }
        const result = await mergeManifestFile(root, patch as ManifestPatch)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        if (result.recoveredCorruptPath) res.setHeader('X-Loupe-Recovered-Corrupt', result.recoveredCorruptPath)
        res.end(result.manifestText)
        return
      }

      if (pathname === '/file') {
        const relPath = url.searchParams.get('path') || ''
        const absPath = resolveSafeLoupePath(root, relPath)
        if (!absPath) {
          sendJson(res, 400, { error: 'Invalid path' })
          return
        }

        if (req.method === 'GET' || req.method === 'HEAD') {
          let stat: fs.Stats | null = null
          try {
            stat = await fs.promises.stat(absPath)
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
          }
          if (!stat || !stat.isFile()) {
            res.statusCode = 404
            res.end('Not found')
            return
          }
          const ext = path.extname(absPath).toLowerCase()
          res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream')
          res.setHeader('Content-Length', String(stat.size))
          res.setHeader('Cache-Control', 'no-store')
          if (req.method === 'HEAD') {
            res.end()
            return
          }
          // Read fully so no handle stays open across a concurrent atomic rename.
          res.end(await fs.promises.readFile(absPath))
          return
        }

        if (req.method === 'PUT') {
          const body = await readBody(req)
          if (absPath === manifestAbs) {
            // Whole-file manifest writes share the merge lock so they never interleave with a merge.
            await withManifestLock(manifestAbs, () => writeFileAtomic(absPath, body))
          } else {
            await writeFileAtomic(absPath, body)
          }
          sendJson(res, 200, { path: normalizeRel(relPath) })
          return
        }

        if (req.method === 'DELETE') {
          if (!isDeletablePath(relPath)) {
            sendJson(res, 403, { error: 'Protected path' })
            return
          }
          let deleted = false
          try {
            const stat = await fs.promises.stat(absPath)
            await fs.promises.rm(absPath, { recursive: stat.isDirectory(), force: true })
            deleted = true
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
          }
          sendJson(res, 200, { deleted })
          return
        }
      }

      if (req.method === 'POST' && pathname === '/proxy') {
        const relPath = url.searchParams.get('path') || ''
        const key = (url.searchParams.get('key') || 'proxy').replace(/[^a-zA-Z0-9_-]/g, '_')
        const srcAbs = resolveSafeLoupePath(root, relPath)
        const dstRel = `proxies/${key}.mp4`
        const dstAbs = resolveSafeLoupePath(root, dstRel)
        if (!srcAbs || !dstAbs || !fs.existsSync(srcAbs)) {
          sendJson(res, 404, { error: 'Source media not found' })
          return
        }
        if (fs.existsSync(dstAbs)) {
          sendJson(res, 200, { path: dstRel })
          return
        }
        await fs.promises.mkdir(path.dirname(dstAbs), { recursive: true })
        const tmp = `${uniqueTmpPath(dstAbs)}.mp4`
        execFile(
          'ffmpeg',
          ['-y', '-i', srcAbs, '-vf', 'scale=-2:480', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
            '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', tmp],
          (err) => {
            if (err) {
              fs.rmSync(tmp, { force: true })
              sendJson(res, 500, { error: err.message })
              return
            }
            renameWithRetry(tmp, dstAbs).then(
              () => sendJson(res, 200, { path: dstRel }),
              (renameErr: Error) => {
                fs.rmSync(tmp, { force: true })
                sendJson(res, 500, { error: renameErr.message })
              }
            )
          }
        )
        return
      }

      next()
    } catch (err) {
      const status = (err as { status?: number }).status ?? 500
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[loupe-fs] ${req.method} ${req.url} failed: ${message}`)
      if (!res.headersSent) sendJson(res, status, { error: message })
      else res.end()
    }
  }
}

export function loupeBundleFsPlugin(workspaceRoot: string): Plugin {
  const handler = createLoupeFsMiddleware(resolveBrowserBundleRoot(workspaceRoot))
  const attach = (middlewares: { use: (prefix: string, fn: typeof handler) => void }) => {
    middlewares.use('/__loupe_fs', handler)
  }
  return {
    name: 'loupe-bundle-fs',
    configureServer(server) {
      attach(server.middlewares)
    },
    configurePreviewServer(server) {
      attach(server.middlewares)
    },
  }
}
