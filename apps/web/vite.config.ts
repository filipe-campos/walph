import { resolve } from 'node:path'
import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'

const RELAY_URL = process.env.WALPH_RELAY_URL ?? 'http://localhost:8080'
const RELAY_ORIGIN = new URL(RELAY_URL).origin

// The relay compares `Origin` with its PUBLIC_URL on the web socket and on state-changing calls: behind the dev server
// the browser sends the dev server's origin, so the proxy speaks as the relay's own page.
const toRelay: ProxyOptions = {
  target: RELAY_URL,
  changeOrigin: true,
  configure: (proxy) => {
    proxy.on('proxyReq', (proxyReq) => proxyReq.setHeader('origin', RELAY_ORIGIN))
    proxy.on('proxyReqWs', (proxyReq) => proxyReq.setHeader('origin', RELAY_ORIGIN))
  }
}

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, '../../packages/shared/src'),
      '@ui': resolve(import.meta.dirname, '../../packages/ui/src')
    }
  },
  plugins: [react()],
  server: {
    proxy: { '/api': toRelay, '/ws': { ...toRelay, ws: true }, '/healthz': toRelay }
  },
  build: {
    rolldownOptions: {
      // The service worker is its own entry at the site root (`/sw.js`, outside the fingerprinted `assets/`), so the
      // relay serves it revalidated and its scope covers the whole app.
      input: { main: resolve(import.meta.dirname, 'index.html'), sw: resolve(import.meta.dirname, 'src/sw/sw.ts') },
      output: { entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') }
    }
  }
})
