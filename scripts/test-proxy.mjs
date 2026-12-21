/**
 * 验证本地动态代理 /api-proxy：需要 dev 服务器已在 5173 运行。
 * 运行：node scripts/test-proxy.mjs
 *
 * 会在本机启动一个临时 mock 上游服务，检查：
 * - x-proxy-target 指定的 Base URL 被正确转发（含路径与查询串）
 * - Authorization 等请求头透传、x-proxy-target 不透传
 * - GET / POST body、上游 500、缺失目标头
 */
import http from 'node:http'
import assert from 'node:assert/strict'

const UPSTREAM_PORT = 4310
const DEV = process.env.DEV_URL || 'http://localhost:5173'

const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8')
    const url = req.url || ''

    if (url.startsWith('/v3/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          data: [{ id: 'doubao-seedream-4-0-20260415' }],
          seenUrl: url,
          seenAuth: req.headers.authorization,
          seenTargetHeader: req.headers['x-proxy-target'] ?? null,
        })
      )
      return
    }

    if (url.startsWith('/v3/images/generations')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          ok: true,
          seenUrl: url,
          seenAuth: req.headers.authorization,
          body: raw ? JSON.parse(raw) : null,
        })
      )
      return
    }

    if (url.startsWith('/v3/fail')) {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'upstream boom' } }))
      return
    }

    if (url.startsWith('/v3/stream')) {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.write('first-')
      setTimeout(() => res.end('second'), 600)
      return
    }

    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
  })
})

await new Promise((resolve) => server.listen(UPSTREAM_PORT, '127.0.0.1', resolve))
const target = encodeURIComponent(`http://127.0.0.1:${UPSTREAM_PORT}/v3`)

let passed = 0
function ok(name) {
  passed += 1
  console.log(`✅ ${name}`)
}

try {
  // 1. GET + query + 头透传
  const r1 = await fetch(`${DEV}/api-proxy/models?x=1`, {
    headers: { 'x-proxy-target': target, authorization: 'Bearer test-key' },
  })
  assert.equal(r1.status, 200)
  const j1 = await r1.json()
  assert.deepEqual(j1.data, [{ id: 'doubao-seedream-4-0-20260415' }])
  assert.equal(j1.seenUrl, '/v3/models?x=1')
  assert.equal(j1.seenAuth, 'Bearer test-key')
  assert.equal(j1.seenTargetHeader, null)
  ok('GET 转发到 x-proxy-target 指定 Base URL，保留查询串与 Authorization，不透传 x-proxy-target')

  // 2. POST JSON body
  const payload = { model: 'doubao-seedream-4-0-20260415', prompt: 'hi', image: 'data:image/png;base64,AAAA' }
  const r2 = await fetch(`${DEV}/api-proxy/images/generations`, {
    method: 'POST',
    headers: {
      'x-proxy-target': target,
      authorization: 'Bearer test-key',
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  })
  assert.equal(r2.status, 200)
  const j2 = await r2.json()
  assert.equal(j2.seenUrl, '/v3/images/generations')
  assert.equal(j2.seenAuth, 'Bearer test-key')
  assert.deepEqual(j2.body, payload)
  ok('POST JSON 转发正常（body、路径、鉴权头完整）')

  // 3. 上游 500 透传
  const r3 = await fetch(`${DEV}/api-proxy/fail`, {
    headers: { 'x-proxy-target': target },
  })
  assert.equal(r3.status, 500)
  const j3 = await r3.json()
  assert.equal(j3.error.message, 'upstream boom')
  ok('上游 500 状态与错误体透传')

  // 4. 缺少 x-proxy-target
  const r4 = await fetch(`${DEV}/api-proxy/models`)
  assert.equal(r4.status, 400)
  const j4 = await r4.json()
  assert.match(j4.error.message, /x-proxy-target/)
  ok('缺少 x-proxy-target 返回 400 与明确原因')

  // 5. 上游分块响应必须边收边转发，不能等完整 body
  const started = Date.now()
  const r5 = await fetch(`${DEV}/api-proxy/stream`, {
    headers: { 'x-proxy-target': target },
  })
  assert.equal(r5.status, 200)
  const reader = r5.body.getReader()
  let firstChunkAt = null
  let all = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (firstChunkAt === null) firstChunkAt = Date.now() - started
    all += new TextDecoder().decode(value)
  }
  const total = Date.now() - started
  assert.equal(all, 'first-second')
  assert.ok(firstChunkAt !== null && firstChunkAt < 400, `首块被缓冲到 ${firstChunkAt}ms`)
  assert.ok(total >= 500, `响应总耗时过短：${total}ms`)
  ok('大响应流式转发：首块提前到达，不缓存整个响应')

  console.log(`\n全部通过：${passed} 组`)
} finally {
  server.close()
}
