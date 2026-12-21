/**
 * API 层本地自测（不联网）：拦截 globalThis.fetch，模拟 OpenAI 兼容 / Gemini 响应，
 * 验证 fetchModels、generateImageViaApi、removeBackgroundViaApi 的请求与解析。
 *
 * 运行：node --experimental-strip-types scripts/test-api.mts
 */
import assert from 'node:assert/strict'
import {
  fetchModels,
  generateImageViaApi,
  removeBackgroundViaApi,
} from '../src/lib/apiClient.ts'

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGP8z4AATEhsPBwAM9EBBzDn4UwAAAAASUVORK5CYII='
const REF_DATA_URL = `data:image/png;base64,${PNG_B64}`

type Captured = { url: string; init: RequestInit; headers: Headers }
const captured: Captured[] = []

let modelsMode: 'openai' | 'array' | 'models' | '401' | '404' | 'empty' | 'html' = 'openai'
let imageMode: 'b64' | 'url' | '401' | 'bad' = 'b64'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const realFetch = globalThis.fetch.bind(globalThis)

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url

  if (url.startsWith('data:')) return realFetch(input, init)

  captured.push({ url, init, headers: new Headers(init.headers) })

  if (url.startsWith('https://cdn.example.com/result.png')) {
    return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), {
      status: 200,
      headers: { 'content-type': 'image/png' },
    })
  }

  if (url.endsWith('/models')) {
    if (modelsMode === 'openai') return json({ data: [{ id: 'gpt-image-1' }, { id: 'gpt-image-2' }] })
    if (modelsMode === 'array') return json(['model-a', 'model-b'])
    if (modelsMode === 'models') return json({ models: [{ id: 'm-1' }, 'm-2'] })
    if (modelsMode === '401') return new Response('unauthorized', { status: 401 })
    if (modelsMode === '404') return new Response('not found', { status: 404 })
    if (modelsMode === 'html') {
      return new Response('<!doctype html><html><body>index</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    }
    return json({})
  }

  if (url.endsWith('/images/generations')) {
    if (imageMode === '401') return new Response('bad key', { status: 401 })
    if (imageMode === 'bad') return json({ data: [{}] })
    if (imageMode === 'url') return json({ data: [{ url: 'https://cdn.example.com/result.png' }] })
    return json({ data: [{ b64_json: PNG_B64 }] })
  }

  if (url.endsWith('/images/edits')) {
    if (imageMode === '401') return new Response('bad key', { status: 401 })
    if (imageMode === 'bad') return json({ data: [{}] })
    return json({ data: [{ b64_json: PNG_B64 }] })
  }

  if (url.includes(':generateContent')) {
    return json({
      candidates: [
        {
          content: {
            parts: [
              { text: 'ok' },
              { inlineData: { mimeType: 'image/png', data: PNG_B64 } },
            ],
          },
        },
      ],
    })
  }

  return json({ error: { message: 'unexpected ' + url } }, 404)
}) as typeof fetch

const base = {
  baseUrl: 'https://api.example.com/v1/',
  apiKey: 'test-key',
  model: 'gpt-image-1',
  quality: 'standard' as const,
  aspectRatio: '1:1',
  useProxy: false,
}

let passed = 0
function ok(name: string) {
  passed += 1
  console.log(`✅ ${name}`)
}

async function main() {
  // 1. /models: OpenAI data[].id + 末尾斜杠处理 + Bearer
  modelsMode = 'openai'
  captured.length = 0
  const models = await fetchModels(base)
  assert.deepEqual(models, ['gpt-image-1', 'gpt-image-2'])
  assert.equal(captured[0].url, 'https://api.example.com/v1/models')
  assert.equal(captured[0].headers.get('authorization'), 'Bearer test-key')
  ok('fetchModels 解析 data[].id 且自动去掉末尾斜杠并带 Bearer')

  // 2. 数组格式 / {models:[...]} 格式
  modelsMode = 'array'
  assert.deepEqual(await fetchModels(base), ['model-a', 'model-b'])
  modelsMode = 'models'
  assert.deepEqual(await fetchModels(base), ['m-1', 'm-2'])
  ok('fetchModels 兼容纯数组与 {models:[{id}]} 格式')

  // 3. 错误提示
  modelsMode = '401'
  await assert.rejects(() => fetchModels(base), /401.*API Key/)
  modelsMode = '404'
  await assert.rejects(() => fetchModels(base), /404/)
  modelsMode = 'empty'
  await assert.rejects(() => fetchModels(base), /未解析到模型列表/)
  ok('fetchModels 401 / 404 / 空列表 均给出明确错误')

  // 4. 无参考图 -> /images/generations（JSON，含 size/quality）
  imageMode = 'b64'
  captured.length = 0
  const hdBase = { ...base, quality: 'hd' as const, aspectRatio: '16:9' }
  const genBlob = await generateImageViaApi(hdBase, { prompt: 'a cat', refs: [] })
  assert.ok(genBlob.size > 0)
  assert.equal(captured[0].url, 'https://api.example.com/v1/images/generations')
  const genBody = JSON.parse(String(captured[0].init.body))
  assert.equal(genBody.prompt, 'a cat')
  assert.equal(genBody.model, 'gpt-image-1')
  assert.equal(genBody.size, '1536x864')
  assert.equal(genBody.quality, 'high')
  ok('无参考图走 /images/generations，size/quality 映射正确，能解析 b64_json')

  // 5. 有参考图 -> /images/edits（multipart）
  captured.length = 0
  const editBlob = await generateImageViaApi(base, {
    prompt: 'make it blue',
    refs: [REF_DATA_URL],
  })
  assert.ok(editBlob.size > 0)
  assert.equal(captured[0].url, 'https://api.example.com/v1/images/edits')
  assert.ok(captured[0].init.body instanceof FormData)
  const form = captured[0].init.body as FormData
  assert.equal(form.get('prompt'), 'make it blue')
  assert.equal(form.get('model'), 'gpt-image-1')
  assert.ok(form.getAll('image').length === 1)
  ok('有参考图走 /images/edits（multipart 携带 image/prompt/model）')

  // 6. url 形式结果下载
  imageMode = 'url'
  captured.length = 0
  const urlBlob = await generateImageViaApi(base, { prompt: 'a dog', refs: [] })
  assert.ok(urlBlob.size > 0)
  assert.ok(captured.some((c) => c.url === 'https://cdn.example.com/result.png'))
  ok('响应为 data[0].url 时会下载结果 Blob')

  // 7. 生图错误
  imageMode = '401'
  await assert.rejects(() => generateImageViaApi(base, { prompt: 'x', refs: [] }), /401/)
  imageMode = 'bad'
  await assert.rejects(() => generateImageViaApi(base, { prompt: 'x', refs: [] }), /无法识别/)
  await assert.rejects(
    () => generateImageViaApi({ ...base, apiKey: '' }, { prompt: 'x', refs: [] }),
    /API Key/
  )
  await assert.rejects(() => generateImageViaApi(base, { prompt: '  ', refs: [] }), /提示词/)
  ok('生图 401 / 返回格式错误 / 缺 Key / 空提示词 均有明确报错')

  // 8. Gemini 原生（Nano Banana）: generateContent + x-goog-api-key + 参考图 inline_data
  captured.length = 0
  const geminiSettings = {
    ...base,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKey: 'gemini-key',
    model: 'models/nano-banana',
    quality: 'ultra' as const,
    aspectRatio: '21:9',
    useProxy: false,
  }
  const gemBlob = await generateImageViaApi(geminiSettings, {
    prompt: 'turn this into a painting',
    refs: [REF_DATA_URL],
  })
  assert.ok(gemBlob.size > 0)
  assert.equal(
    captured[0].url,
    'https://generativelanguage.googleapis.com/v1beta/models/nano-banana:generateContent'
  )
  assert.equal(captured[0].headers.get('x-goog-api-key'), 'gemini-key')
  const gemBody = JSON.parse(String(captured[0].init.body))
  assert.equal(gemBody.generationConfig.imageConfig.aspectRatio, '21:9')
  assert.equal(gemBody.generationConfig.imageConfig.imageSize, '4K')
  const refPart = gemBody.contents[0].parts.find((p: any) => p.inline_data)
  assert.equal(refPart.inline_data.mime_type, 'image/png')
  ok('Gemini 原生：路径/鉴权/参考图 inline_data/imageConfig 均正确')

  // 9. 抠图 API 仍可用
  captured.length = 0
  imageMode = 'b64'
  const cutBlob = await removeBackgroundViaApi(base, new Blob([new Uint8Array([1, 2, 3])]), 'a.png')
  assert.ok(cutBlob.size > 0)
  assert.equal(captured[0].url, 'https://api.example.com/v1/images/edits')
  assert.ok(captured[0].init.body instanceof FormData)
  ok('removeBackgroundViaApi 走 /images/edits 并解析结果')

  // 10. useProxy 开关：OpenAI 兼容与 Gemini 原生都走 /api-proxy
  modelsMode = 'openai'
  captured.length = 0
  await fetchModels({ ...base, useProxy: true })
  assert.equal(captured[0].url, '/api-proxy/models')
  captured.length = 0
  await generateImageViaApi(
    { ...geminiSettings, useProxy: true },
    { prompt: 'proxy test', refs: [] }
  )
  assert.equal(
    captured[0].url,
    '/api-proxy/v1beta/models/nano-banana:generateContent'
  )
  ok('useProxy 开启时 OpenAI 兼容与 Gemini 原生均改走 /api-proxy')

  // 11. 火山方舟：模型列表 + 自动代理（Ark 禁止浏览器直连）
  const arkBase = 'https://ark.cn-beijing.volces.com/api/v3'
  modelsMode = 'openai'
  captured.length = 0
  const arkModels = await fetchModels({ ...base, baseUrl: arkBase })
  assert.deepEqual(arkModels, ['gpt-image-1', 'gpt-image-2'])
  assert.equal(captured[0].url, '/api-proxy/models')
  assert.equal(captured[0].headers.get('x-proxy-target'), encodeURIComponent(arkBase))
  assert.equal(captured[0].headers.get('authorization'), 'Bearer test-key')
  ok('火山方舟 /models 自动走 /api-proxy 并携带 x-proxy-target')

  // 12. 火山方舟 Seedream 4.0：图生图走 JSON image，尺寸用官方 4.0 表
  imageMode = 'b64'
  captured.length = 0
  const arkSettings = {
    ...base,
    baseUrl: arkBase,
    model: 'doubao-seedream-4-0-20260415',
    quality: 'hd' as const,
    aspectRatio: '16:9',
  }
  await generateImageViaApi(arkSettings, { prompt: 'lookbook', refs: [REF_DATA_URL] })
  assert.equal(captured[0].url, '/api-proxy/images/generations')
  assert.equal(captured[0].headers.get('x-proxy-target'), encodeURIComponent(arkBase))
  const arkBody = JSON.parse(String(captured[0].init.body))
  assert.equal(arkBody.model, 'doubao-seedream-4-0-20260415')
  assert.equal(arkBody.prompt, 'lookbook')
  assert.equal(arkBody.image, REF_DATA_URL)
  assert.equal(arkBody.size, '2848x1600')
  assert.equal(arkBody.response_format, 'b64_json')
  assert.equal(arkBody.watermark, false)
  assert.equal(arkBody.stream, false)
  assert.ok(!('quality' in arkBody))
  assert.ok(!('n' in arkBody))
  ok('Seedream 4.0 图生图：JSON image / 官方尺寸表 / b64_json / 无水印')

  // 13. 多参考图与无参考图
  captured.length = 0
  await generateImageViaApi(arkSettings, { prompt: 'multi', refs: [REF_DATA_URL, REF_DATA_URL] })
  const arkMulti = JSON.parse(String(captured[0].init.body))
  assert.equal(arkMulti.image.length, 2)
  captured.length = 0
  await generateImageViaApi(arkSettings, { prompt: 't2i', refs: [] })
  const arkT2i = JSON.parse(String(captured[0].init.body))
  assert.ok(!('image' in arkT2i))
  ok('Seedream 4.0 多参考图传数组、无参考图不传 image')

  // 14. 接入点 ep-* 与 4K / 21:9
  captured.length = 0
  await generateImageViaApi(
    { ...arkSettings, model: 'ep-20261220231435-qp99z', quality: 'ultra' as const, aspectRatio: '21:9' },
    { prompt: 'ep test', refs: [] }
  )
  const epBody = JSON.parse(String(captured[0].init.body))
  assert.equal(epBody.model, 'ep-20261220231435-qp99z')
  assert.equal(epBody.size, '6240x2656')
  ok('接入点 ep-* 使用 Seedream 4.0 尺寸表（4K 21:9 → 6240x2656）')

  // 14b. 自定义比例在方舟 4.0 下回退到合法像素尺寸
  captured.length = 0
  await generateImageViaApi(
    { ...arkSettings, quality: 'hd' as const, aspectRatio: '5:4' },
    { prompt: 'custom ratio', refs: [] }
  )
  const customBody = JSON.parse(String(captured[0].init.body))
  const sizeMatch = /^(\d+)x(\d+)$/.exec(String(customBody.size))
  assert.ok(sizeMatch, `自定义比例没有生成 WxH：${customBody.size}`)
  const cw = Number(sizeMatch[1])
  const ch = Number(sizeMatch[2])
  assert.ok(Math.abs(cw / ch - 1.25) < 0.02)
  assert.ok(cw * ch >= 921600 && cw * ch <= 16777216)
  ok('Seedream 4.0 自定义比例回退到合法 WxH 像素尺寸')

  // 15. Base URL 填成 ep-* / 网页 HTML 时给出明确提示
  await assert.rejects(
    () => fetchModels({ ...base, baseUrl: 'ep-20261220231435-qp99z' }),
    /Base URL.*ep-/
  )
  await assert.rejects(
    () => generateImageViaApi({ ...base, baseUrl: 'ep-20261220231435-qp99z' }, { prompt: 'x', refs: [] }),
    /Base URL/
  )
  modelsMode = 'html'
  await assert.rejects(() => fetchModels(base), /不是 JSON/)
  ok('错误 Base URL（ep-...）与 HTML 响应均给出明确错误')

  // 16. 非方舟域名 + doubao-seedream 模型（中转站）也走 Seedream JSON image
  captured.length = 0
  await generateImageViaApi(
    { ...base, model: 'doubao-seedream-4-0-20260415', quality: 'hd' as const, aspectRatio: '4:3' },
    { prompt: 'via gateway', refs: [REF_DATA_URL] }
  )
  assert.equal(captured[0].url, 'https://api.example.com/v1/images/generations')
  const gwBody = JSON.parse(String(captured[0].init.body))
  assert.equal(gwBody.image, REF_DATA_URL)
  assert.equal(gwBody.size, '2304x1728')
  ok('非方舟 Base URL + doubao-seedream 模型同样使用 Seedream 请求格式')

  console.log(`\n全部通过：${passed} 组`)
}

main().catch((err) => {
  console.error('❌ 测试失败:', err)
  process.exit(1)
})
