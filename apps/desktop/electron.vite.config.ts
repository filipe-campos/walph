import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = resolve(import.meta.dirname, '../../packages/shared/src')

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } }
  },
  preload: {
    resolve: { alias: { '@shared': shared } }
  },
  renderer: {
    resolve: {
      alias: {
        '@shared': shared,
        '@ui': resolve(import.meta.dirname, '../../packages/ui/src'),
        '@renderer': resolve(import.meta.dirname, 'src/renderer/src')
      }
    },
    // electron-vite 6 does not minify by default; the renderer bundle is loaded by EVERY workspace.
    build: { minify: true, cssMinify: true },
    plugins: [react()]
  }
})
