/**
 * 校验自托管在 public/imgly 的资源能被按 @imgly 的加载约定取到并通过完整性校验。
 * 需要 dev 服务器或 preview 服务器已启动（默认 http://localhost:5173）。
 * 运行：node scripts/verify-imgly.mjs
 */
const BASE = process.env.IMGLY_URL || 'http://localhost:5173/imgly/'

const res = await fetch(BASE + 'resources.json')
if (!res.ok) throw new Error(`resources.json HTTP ${res.status}`)
const resources = await res.json()
const keys = Object.keys(resources)
if (keys.length === 0) throw new Error('resources.json 为空')

for (const key of keys) {
  const entry = resources[key]
  const buffers = []
  for (const chunk of entry.chunks) {
    const r = await fetch(BASE + chunk.name)
    if (!r.ok) throw new Error(`${key} 分块 HTTP ${r.status}`)
    const buf = Buffer.from(await r.arrayBuffer())
    const expected = chunk.offsets[1] - chunk.offsets[0]
    if (buf.length !== expected) {
      throw new Error(`${key} 分块大小不符：期望 ${expected}，实际 ${buf.length}`)
    }
    if (chunk.hash) {
      const { createHash } = await import('node:crypto')
      const actual = createHash('sha256').update(buf).digest('hex')
      if (actual !== chunk.hash) throw new Error(`${key} 分块 SHA-256 校验失败`)
    }
    buffers.push(buf)
  }
  const total = buffers.reduce((n, b) => n + b.length, 0)
  if (total !== entry.size) {
    throw new Error(`${key} 总大小不符：期望 ${entry.size}，实际 ${total}`)
  }
  console.log(`✅ ${key} (${(total / 1024 / 1024).toFixed(2)}MB, mime=${entry.mime})`)
}

console.log(`\n资源校验通过：${keys.length} 项`)
