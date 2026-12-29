import { relative, sep } from 'node:path'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { REMOTE_HTTP } from '@shared/remote/http'

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'"
].join('; ')

const IMMUTABLE = 'public, max-age=31536000, immutable'

/** Vite fingerprints everything under `assets/`; the rest (HTML, `sw.js`, manifest, icons) is revalidated each time. */
function cacheControlFor(root: string, path: string): string {
  return relative(root, path).split(sep)[0] === 'assets' ? IMMUTABLE : 'no-cache'
}

export async function registerWebApp(app: FastifyInstance, root: string): Promise<void> {
  await app.register(fastifyStatic, {
    root,
    cacheControl: false,
    setHeaders: (reply, path) => void reply.header('cache-control', cacheControlFor(root, path))
  })
}

const NOT_APP_PATH = /^\/(?:api|ws)(?:\/|$)/

/** A browser navigation to a client-side route, which gets the app shell (`index.html`). */
export function wantsAppShell(request: FastifyRequest): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  const path = request.url.split('?', 1)[0] ?? ''
  if (NOT_APP_PATH.test(path) || path === REMOTE_HTTP.health) return false
  return request.headers.accept?.includes('text/html') ?? false
}
