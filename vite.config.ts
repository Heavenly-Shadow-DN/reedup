import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { CATALOG } from './src/lib/catalog/books'

/**
 * CSP добавляется только в продакшен-сборку: dev-сервер Vite использует
 * встроенный React Refresh и websocket, которым нужен более мягкий режим.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ')

function cspPlugin(): Plugin {
  return {
    name: 'reedup-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const meta = `    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n`
      // CSP должен стоять до script/link, иначе часть тегов успевает загрузиться без политики.
      return html.replace('<head>', `<head>\n${meta}`)
    },
  }
}

/**
 * Dev-прокси для книг из каталога.
 *
 * Прямой fetch из браузера блокируется CORS, поэтому в разработке запрос идёт
 * через Vite. В продакшене ту же роль играет Supabase Edge Function
 * `book-proxy`. id книги сверяется со списком каталога, чтобы нельзя было
 * подставить произвольный URL (SSRF).
 */
function bookProxyPlugin(): Plugin {
  const MAX_BYTES = 64 * 1024 * 1024
  const sources = new Map(
    CATALOG.map((book) => [book.id, `http://az.lib.ru${book.filePath}`]),
  )
  const cache = new Map<string, { body: Buffer; type: string; at: number }>()
  const TTL_MS = 30 * 60 * 1000

  return {
    name: 'reedup-book-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/book-proxy', (req, res) => {
        void (async () => {
          const url = new URL(req.url ?? '', 'http://localhost')
          const id = url.searchParams.get('id') ?? ''
          if (!/^[a-z0-9-]{3,64}$/.test(id)) {
            res.statusCode = 400
            res.end('bad id')
            return
          }
          const source = sources.get(id)
          if (!source) {
            res.statusCode = 404
            res.end('not found')
            return
          }

          const cached = cache.get(id)
          if (cached && Date.now() - cached.at < TTL_MS) {
            res.setHeader('Content-Type', cached.type)
            res.setHeader('Cache-Control', 'private, max-age=600')
            res.end(cached.body)
            return
          }

          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 45_000)
          try {
            const upstream = await fetch(source, { signal: controller.signal, redirect: 'follow' })
            if (!upstream.ok) {
              res.statusCode = 502
              res.end('upstream error')
              return
            }
            const type = upstream.headers.get('content-type') ?? 'application/zip'
            if (!/(zip|octet-stream)/i.test(type)) {
              res.statusCode = 502
              res.end('unexpected content type')
              return
            }
            const length = Number(upstream.headers.get('content-length'))
            if (Number.isFinite(length) && length > MAX_BYTES) {
              res.statusCode = 413
              res.end('too large')
              return
            }
            const body = Buffer.from(await upstream.arrayBuffer())
            if (body.byteLength > MAX_BYTES) {
              res.statusCode = 413
              res.end('too large')
              return
            }
            const outgoing = 'application/zip'
            cache.set(id, { body, type: outgoing, at: Date.now() })
            res.setHeader('Content-Type', outgoing)
            res.setHeader('Cache-Control', 'private, max-age=600')
            res.end(body)
          } catch {
            res.statusCode = 502
            res.end('download failed')
          } finally {
            clearTimeout(timer)
          }
        })()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), cspPlugin(), bookProxyPlugin()],
  build: {
    target: 'es2022',
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.zwork/**'],
  },
})

