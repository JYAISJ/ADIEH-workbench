/**
 * 纯逻辑自测：曲线 LUT、比例尺寸、模型过滤、跨域图片读取的 data URL 路径。
 * 运行：node --experimental-strip-types scripts/test-libs.mts
 */
import assert from 'node:assert/strict'
import {
  buildColorCurveLuts,
  buildCurveLut,
  emptyCurves,
  isCurvesIdentity,
  linearCurve,
  normalizeCurvePoints,
  normalizeCurves,
} from '../src/lib/curves.ts'
import { parseAspect, ratioFromSize, sizeForAspect } from '../src/lib/aspect.ts'
import { filterImageModels, isImageGenerationModel } from '../src/lib/modelFilter.ts'
import { fetchImageBlobFromUrl } from '../src/lib/imageFetch.ts'
import { PROMPT_PRESETS } from '../src/lib/promptPresets.ts'

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGP8z4AATEhsPBwAM9EBBzDn4UwAAAAASUVORK5CYII='

let passed = 0
function ok(name: string) {
  passed += 1
  console.log(`✅ ${name}`)
}

// 1. 线性曲线 = 恒等 LUT
const identity = buildCurveLut(linearCurve())
for (let i = 0; i < 256; i++) assert.equal(identity[i], i)
ok('线性曲线生成 256 级恒等 LUT')

// 2. S 曲线单调不减、首尾正确
const sLut = buildCurveLut([
  { x: 0, y: 0 },
  { x: 64, y: 46 },
  { x: 128, y: 128 },
  { x: 192, y: 210 },
  { x: 255, y: 255 },
])
assert.equal(sLut[0], 0)
assert.equal(sLut[255], 255)
for (let i = 1; i < 256; i++) assert.ok(sLut[i] >= sLut[i - 1], `S 曲线在 ${i} 处非单调`)
ok('S 曲线单调且覆盖 0..255')

// 3. 端点/排序归一化
const normalized = normalizeCurvePoints([
  { x: 200, y: 200 },
  { x: 100, y: 80 },
])
assert.equal(normalized[0].x, 0)
assert.equal(normalized[normalized.length - 1].x, 255)
assert.ok(normalized.every((p, i) => i === 0 || p.x > normalized[i - 1].x))
ok('曲线锚点自动排序并补齐 0/255 端点')

// 4. 主曲线 + 通道曲线组合
const composed = buildColorCurveLuts({
  master: [
    { x: 0, y: 0 },
    { x: 128, y: 64 },
    { x: 255, y: 255 },
  ],
  r: [
    { x: 0, y: 0 },
    { x: 64, y: 0 },
    { x: 255, y: 255 },
  ],
  g: linearCurve(),
  b: linearCurve(),
})
const masterLut = buildCurveLut([
  { x: 0, y: 0 },
  { x: 128, y: 64 },
  { x: 255, y: 255 },
])
const rLut = buildCurveLut([
  { x: 0, y: 0 },
  { x: 64, y: 0 },
  { x: 255, y: 255 },
])
for (const i of [0, 32, 64, 128, 200, 255]) {
  assert.equal(composed.r[i], rLut[masterLut[i]])
  assert.equal(composed.g[i], masterLut[i])
  assert.equal(composed.b[i], masterLut[i])
}
ok('RGB 主曲线与 R/G/B 单通道曲线按“先主后通道”正确合成')

// 5. 曲线身份判断
assert.equal(isCurvesIdentity(emptyCurves()), true)
const edited = emptyCurves()
edited.master = [
  { x: 0, y: 10 },
  { x: 255, y: 245 },
]
assert.equal(isCurvesIdentity(edited), false)
assert.equal(isCurvesIdentity(normalizeCurves(undefined)), true)
ok('isCurvesIdentity 与旧数据缺省曲线处理正确')

// 6. 比例解析与尺寸
assert.deepEqual(parseAspect('16:9'), { a: 16, b: 9 })
assert.equal(parseAspect('abc'), null)
const wide = sizeForAspect('16:9', 40000)
assert.ok(wide.w > wide.h)
assert.ok(Math.abs(wide.w / wide.h - 16 / 9) < 0.05)
const tall = sizeForAspect('9:16', 40000)
assert.ok(tall.h > tall.w)
const custom = sizeForAspect('5:4', 40000)
assert.ok(Math.abs(custom.w / custom.h - 1.25) < 0.05)
assert.ok(sizeForAspect('100:1', 40000).w <= 900)
ok('比例解析、等比尺寸与极端比例夹取正确')

// 7. 模型过滤
for (const id of [
  'doubao-seedream-4-0-20260415',
  'gpt-image-1',
  'dall-e-3',
  'flux-pro-1.1',
  'nano-banana',
  'imagen-4.0-generate-001',
  'sdxl-turbo',
  'sd',
  'wan',
  'sd-2.1',
  'stable-diffusion-3.5',
  'recraft-v3',
  'ideogram-v2',
  'wan2.1-t2i-turbo',
  'qwen-image',
  'gemini-2.5-flash-image',
]) {
  assert.equal(isImageGenerationModel(id), true, `应保留 ${id}`)
}
for (const id of [
  'gpt-4o',
  'deepseek-chat',
  'text-embedding-3-large',
  'whisper-1',
  'tts-1',
  'omni-moderation-latest',
  'bge-reranker-v2',
  'qwen-vl-max',
  'gemini-2.5-pro',
]) {
  assert.equal(isImageGenerationModel(id), false, `应过滤 ${id}`)
}
assert.equal(filterImageModels(['gpt-image-1', 'gpt-4o'], false).length, 1)
assert.equal(filterImageModels(['gpt-image-1', 'gpt-4o'], true).length, 2)
ok('模型过滤保留生图模型、过滤对话/向量/语音/重排/审核等模型，开关生效')

// 8. data URL → Blob（fetchImageBlobFromUrl 的同源/内联路径）
const blob = await fetchImageBlobFromUrl(`data:image/png;base64,${PNG_B64}`)
assert.ok(blob.size > 0)
assert.equal(blob.type, 'image/png')
ok('fetchImageBlobFromUrl 可读取 data URL 并返回 Blob')

// 9. ratioFromSize
assert.equal(ratioFromSize(1600, 900), '16:9')
ok('ratioFromSize 正确归一化')

// 10. 预制方案标题
assert.equal(PROMPT_PRESETS.length, 12)
assert.equal(new Set(PROMPT_PRESETS.map((p) => p.title)).size, 12)
assert.ok(PROMPT_PRESETS.every((p) => Array.from(p.title).length === 4))
assert.ok(PROMPT_PRESETS.every((p) => p.prompt.length > 0 && !p.prompt.startsWith(p.title)))
ok('预制方案：12 个，标题均为 4 字且唯一，提示词完整')

console.log(`\n全部通过：${passed} 组`)
