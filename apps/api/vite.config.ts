import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// The relay is bundled with its own modules and @shared; the npm dependencies stay external (installed in the image).
export default defineConfig({
  resolve: { alias: { '@shared': resolve(import.meta.dirname, '../../packages/shared/src') } },
  build: {
    ssr: 'src/main.ts',
    outDir: 'dist',
    target: 'node24',
    emptyOutDir: true,
    sourcemap: true
  }
})
