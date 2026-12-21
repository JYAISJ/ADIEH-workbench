/**
 * 把本地抠图所需的模型 + onnxruntime-web WASM 下载到 public/imgly/ 下自托管。
 * 运行：node scripts/download-imgly.mjs
 *
 * 选用 isnet_fp16：完整模型权重（非量化），约 84MB，比 fp32 推理更快。
 * CPU 模式只依赖：
 *   /models/isnet_fp16
 *   /onnxruntime-web/ort-wasm-simd-threaded.wasm
 *   /onnxruntime-web/ort-wasm-simd-threaded.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'

const CDN = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/'
const OUT = path.resolve(process.cwd(), 'public/imgly')
const WANT = [
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  '/models/isnet_fp16',
]
const CONCURRENCY = 4

async function fetchBuffer(url, attempt = 1) {
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
  } catch (err) {
    if (attempt >= 3) throw err
    await new Promise((r) => setTimeout(r, 1000 * attempt))
    return fetchBuffer(url, attempt + 1)
  }
}

const resources = await (await fetch(CDN + 'resources.json')).json()

const trimmed = {}
const tasks = []
let totalBytes = 0
for (const key of WANT) {
  const entry = resources[key]
  if (!entry) throw new Error(`resources.json 中缺少 ${key}`)
  trimmed[key] = entry
  totalBytes += entry.size
  for (const chunk of entry.chunks) tasks.push({ key, chunk })
}

await mkdir(OUT, { recursive: true })
console.log(`需要下载 ${(totalBytes / 1024 / 1024).toFixed(2)}MB，共 ${tasks.length} 个分块 → ${OUT}`)

let doneBytes = 0
let doneCount = 0
let next = 0
const startedAt = Date.now()

async function worker() {
  while (true) {
    const idx = next++
    if (idx >= tasks.length) return
    const { key, chunk } = tasks[idx]
    const expected = chunk.offsets[1] - chunk.offsets[0]
    const buf = await fetchBuffer(CDN + chunk.name)
    if (buf.length !== expected) {
      throw new Error(`${key} 分块 ${chunk.name} 大小不符：期望 ${expected}，实际 ${buf.length}`)
    }
    if (chunk.hash) {
      const actual = createHash('sha256').update(buf).digest('hex')
      if (actual !== chunk.hash) {
        throw new Error(`${key} 分块 ${chunk.name} SHA-256 校验失败`)
      }
    }
    await writeFile(path.join(OUT, chunk.name), buf)
    doneBytes += buf.length
    doneCount += 1
    const elapsed = (Date.now() - startedAt) / 1000
    console.log(
      `[${doneCount}/${tasks.length}] ${(doneBytes / 1024 / 1024).toFixed(1)}/${(totalBytes / 1024 / 1024).toFixed(1)}MB ` +
        `(${(doneBytes / 1024 / 1024 / elapsed).toFixed(2)}MB/s)`
    )
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
await writeFile(path.join(OUT, 'resources.json'), JSON.stringify(trimmed, null, 2))
console.log('下载完成，已写入 resources.json')
