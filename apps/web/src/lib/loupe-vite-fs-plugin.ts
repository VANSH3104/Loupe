import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
}

function resolveSafeLoupePath(loupeRoot: string, relPath: string): string | null {
  const cleaned = (relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!cleaned || cleaned.includes('..')) return null
  const abs = path.resolve(loupeRoot, cleaned)
  if (!abs.startsWith(path.resolve(loupeRoot) + path.sep) && abs !== path.resolve(loupeRoot)) {
    return null
  }
  return abs
}

function isDeletablePath(relPath: string): boolean {
  const cleaned = (relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!cleaned || cleaned.includes('..')) return false
  if (cleaned === 'cache/manifest.json' || cleaned.startsWith('cache/attachments/')) return false
  return (
    cleaned.startsWith('media/') ||
    cleaned.startsWith('proxies/') ||
    cleaned.startsWith('look/') ||
    cleaned.startsWith('cache/')
  )
}

export function loupeBundleFsPlugin(workspaceRoot: string): Plugin {
  const loupeRoot = path.resolve(workspaceRoot, '.loupe')

  const attachMiddleware = (middlewares: any) => {
    middlewares.use('/__loupe_fs', async (req: any, res: any, next: any) => {
      try {
        const url = new URL(req.url || '/', 'http://localhost')
        const pathname = url.pathname

        if (req.method === 'GET' && pathname === '/list') {
          const relDir = url.searchParams.get('dir') || 'media'
          const absDir = resolveSafeLoupePath(loupeRoot, relDir)
          if (!absDir) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Invalid directory' }))
            return
          }
          if (!fs.existsSync(absDir)) {
            res.setHeader('Content-Type', 'application/json')
            res.end('[]')
            return
          }
          const entries = fs
            .readdirSync(absDir, { withFileTypes: true })
            .filter((d) => !d.name.startsWith('.') && !d.name.includes('.tmp'))
            .map((d) => d.name)
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(entries))
          return
        }

        if (pathname === '/file') {
          const relPath = url.searchParams.get('path') || ''
          const absPath = resolveSafeLoupePath(loupeRoot, relPath)
          if (!absPath) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Invalid path' }))
            return
          }

          if (req.method === 'GET') {
            if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
              res.statusCode = 404
              res.end('Not found')
              return
            }
            const ext = path.extname(absPath).toLowerCase()
            res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream')
            fs.createReadStream(absPath).pipe(res)
            return
          }

          if (req.method === 'PUT') {
            const chunks: Buffer[] = []
            req.on('data', (chunk: Buffer) => chunks.push(chunk))
            req.on('end', () => {
              fs.mkdirSync(path.dirname(absPath), { recursive: true })
              const tmp = `${absPath}.${Date.now()}.tmp`
              fs.writeFileSync(tmp, Buffer.concat(chunks))
              fs.renameSync(tmp, absPath)
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ path: relPath }))
            })
            return
          }

          if (req.method === 'DELETE') {
            if (!isDeletablePath(relPath)) {
              res.statusCode = 403
              res.end(JSON.stringify({ error: 'Protected path' }))
              return
            }
            let deleted = false
            if (fs.existsSync(absPath)) {
              const stat = fs.statSync(absPath)
              if (stat.isDirectory()) {
                fs.rmSync(absPath, { recursive: true, force: true })
                deleted = true
              } else {
                fs.unlinkSync(absPath)
                deleted = true
              }
            }
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ deleted }))
            return
          }
        }

        if (req.method === 'POST' && pathname === '/proxy') {
          const relPath = url.searchParams.get('path') || ''
          const key = (url.searchParams.get('key') || 'proxy').replace(/[^a-zA-Z0-9_-]/g, '_')
          const srcAbs = resolveSafeLoupePath(loupeRoot, relPath)
          const dstRel = `proxies/${key}.mp4`
          const dstAbs = resolveSafeLoupePath(loupeRoot, dstRel)
          if (!srcAbs || !dstAbs || !fs.existsSync(srcAbs)) {
            res.statusCode = 404
            res.end(JSON.stringify({ error: 'Source media not found' }))
            return
          }
          if (fs.existsSync(dstAbs)) {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ path: dstRel }))
            return
          }
          fs.mkdirSync(path.dirname(dstAbs), { recursive: true })
          const tmp = `${dstAbs}.${Date.now()}.tmp.mp4`
          execFile(
            'ffmpeg',
            [
              '-y',
              '-i',
              srcAbs,
              '-vf',
              'scale=-2:480',
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '26',
              '-c:a',
              'aac',
              '-b:a',
              '96k',
              '-movflags',
              '+faststart',
              tmp,
            ],
            (err) => {
              if (err) {
                if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
                res.statusCode = 500
                res.end(JSON.stringify({ error: err.message }))
                return
              }
              fs.renameSync(tmp, dstAbs)
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ path: dstRel }))
            }
          )
          return
        }

        next()
      } catch (err: any) {
        res.statusCode = 500
        res.end(JSON.stringify({ error: err?.message || 'FS middleware error' }))
      }
    })
  }

  return {
    name: 'loupe-bundle-fs',
    configureServer(server) {
      attachMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares)
    },
  }
}
