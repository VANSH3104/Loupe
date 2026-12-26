import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { loupeBundleFsPlugin } from './src/lib/loupe-vite-fs-plugin'

const require = createRequire(import.meta.url)

function resolveOnnxCommon(): string | undefined {
  try {
    const ortWebPkg = require.resolve('onnxruntime-web/package.json')
    const ortRequire = createRequire(ortWebPkg)
    return path.dirname(ortRequire.resolve('onnxruntime-common/package.json'))
  } catch {
    return undefined
  }
}

const onnxCommonDir = resolveOnnxCommon()

const isVitest = Boolean(process.env.VITEST)

const config = defineConfig({
  resolve: {
    tsconfigPaths: true,
    dedupe: ['react', 'react-dom'],
    alias: onnxCommonDir ? { 'onnxruntime-common': onnxCommonDir } : undefined,
  },
  optimizeDeps: {
    include: ['use-sync-external-store/shim/with-selector.js'],
  },
  plugins: [
    ...(isVitest
      ? []
      : [
          devtools(),
          tanstackStart({
            spa: {
              enabled: true,
            },
          }),
          loupeBundleFsPlugin(path.resolve(__dirname, '../..')),
        ]),
    tailwindcss(),
    viteReact(),
  ],
})

export default config
