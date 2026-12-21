import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const API_PROXY_PREFIX = '/api-proxy'

const SKIP_REQUEST_HEADERS = new Set([
  'host',
  'content-length',
  'x-proxy-target',
  'origin',
  'referer',
  'accept-encoding',
  'connection',
  'upgrade',
  'expect',
])

const SKIP_RESPONSE_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
])

/**
 * 动态本地代理：/api-proxy/xxx + 请求头 x-proxy-target=<encodeURIComponent(BaseURL)>
 * 转发到 BaseURL + /xxx。
 *
 * 这样 API 设置里填什么 Base URL 就转发到哪里，不需要再改 vite.config.ts，
 * 也不会因为 target 是占位地址而返回 HTTP 500。
 * 前端会在 settings.useProxy 或火山方舟（禁止浏览器直连）时自动启用。
 * 仅用于本地 dev / preview；生产部署请用你自己的后端代理。
 */
function apiProxyPlugin(): Plugin {
  const handler = (req: any, res: any, next: any) => {
    const url: string = typeof req.url === 'string' ? req.url : ''
    const isProxy =
      url === API_PROXY_PREFIX ||
      url.startsWith(`${API_PROXY_PREFIX}/`) ||
      url.startsWith(`${API_PROXY_PREFIX}?`)
    if (!isProxy) return next()

    const rest = url.slice(API_PROXY_PREFIX.length) || '/'

    const rawTarget = req.headers?.['x-proxy-target']
    let target = ''
    try {
      target = typeof rawTarget === 'string' ? decodeURIComponent(rawTarget) : ''
    } catch {
      target = ''
    }

    if (!/^https?:\/\//i.test(target)) {
      res.statusCode = 400
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify({
          error: {
            message:
              '缺少或非法的 x-proxy-target 请求头（应为 encodeURIComponent 后的 http(s) Base URL）',
          },
        })
      )
      return
    }

    void (async () => {
      try {
        const method = (req.method || 'GET').toUpperCase()

        let body: Uint8Array | undefined
        if (method !== 'GET' && method !== 'HEAD') {
          const chunks: Uint8Array[] = []
          for await (const chunk of req) chunks.push(chunk as Uint8Array)
          const total = chunks.reduce((n, c) => n + c.length, 0)
          body = new Uint8Array(total)
          let offset = 0
          for (const c of chunks) {
            body.set(c, offset)
            offset += c.length
          }
        }

        const headers = new Headers()
        for (const [key, value] of Object.entries(req.headers ?? {})) {
          if (value == null) continue
          if (SKIP_REQUEST_HEADERS.has(key.toLowerCase())) continue
          if (Array.isArray(value)) value.forEach((v) => headers.append(key, String(v)))
          else headers.set(key, String(value))
        }

        const upstreamUrl = `${target.replace(/\/+$/, '')}${rest.startsWith('/') ? rest : `/${rest}`}`
        const upstream = await fetch(upstreamUrl, {
          method,
          headers,
          body: body as BodyInit | undefined,
          redirect: 'follow',
        })

        // 图片生成应该是普通 JSON。若上游返回 SSE（某些方舟模型/网关默认开启 stream），
        // 之前的 arrayBuffer() 会把浏览器挂到超时；这里立即取消并返回明确错误。
        const upstreamType = (upstream.headers.get('content-type') || '').toLowerCase()
        if (upstreamType.includes('text/event-stream')) {
          if (upstream.body) {
            try {
              await upstream.body.cancel()
            } catch {
              /* ignore */
            }
          }
          res.statusCode = 502
          res.setHeader('content-type', 'application/json')
          res.end(
            JSON.stringify({
              error: {
                message:
                  '上游接口返回了流式响应（SSE），图片生成需要非流式 JSON；请确认模型支持 stream:false，或切换模型/网关。',
              },
            })
          )
          return
        }

        res.statusCode = upstream.status
        upstream.headers.forEach((value, key) => {
          if (SKIP_RESPONSE_HEADERS.has(key.toLowerCase())) return
          res.setHeader(key, value)
        })
        // 流式转发响应，避免把 4K Base64 全量缓存在 Node 内存里才开始发送。
        if (!upstream.body) {
          res.end()
          return
        }
        await pipeline(Readable.fromWeb(upstream.body as any), res)
      } catch (err) {
        if (res.writableEnded || res.destroyed) return
        if (!res.headersSent) {
          res.statusCode = 502
          res.setHeader('content-type', 'application/json')
          res.end(
            JSON.stringify({
              error: {
                message: `本地代理转发失败：${err instanceof Error ? err.message : String(err)}`,
              },
            })
          )
        } else {
          // 已经向浏览器发送过响应头，不能再拼 JSON，直接结束即可。
          res.end()
        }
      }
    })()
  }

  return {
    name: 'jyai-api-proxy',
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), apiProxyPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: false,
  },
  optimizeDeps: {
    // @imgly/background-removal 内部动态加载 onnxruntime-web 与 WASM。
    // 一并 exclude，避免 esbuild 预打包破坏资源路径，也避免 dev 下首次点击时
    // onnxruntime-web 被按需优化而触发整页 reload（这正是“抠图不管用”的常见根因）。
    exclude: ['@imgly/background-removal', 'onnxruntime-web'],
  },
})
