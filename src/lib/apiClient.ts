import type { ApiQuality, ApiSettings } from './settings'
import { optimizeReferenceDataUrl } from './imageOptimize.ts'

const PROXY_PATH = '/api-proxy'

function normalizeBase(base: string): string {
  return base.trim().replace(/\/+$/, '')
}

function errorName(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = (err as { name?: unknown }).name
    return typeof name === 'string' ? name : undefined
  }
  return undefined
}

function isTimeoutError(err: unknown): boolean {
  return errorName(err) === 'TimeoutError'
}

function isAbortError(err: unknown): boolean {
  return errorName(err) === 'AbortError'
}

/** 合并超时信号与外部取消信号（用户主动取消任务时真正中止请求）。 */
function requestSignal(ms: number, external?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  if (!external) return timeout

  const anySignal = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any
  if (typeof anySignal === 'function') return anySignal.call(AbortSignal, [timeout, external])

  // 老浏览器兜底：任意一个中止就触发
  const controller = new AbortController()
  const abort = () => controller.abort()
  timeout.addEventListener('abort', abort, { once: true })
  if (external.aborted) abort()
  else external.addEventListener('abort', abort, { once: true })
  return controller.signal
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('生成已取消', 'AbortError')
}

function hostOf(base: string): string {
  try {
    return new URL(base).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 火山方舟不允许浏览器直连（CORS 预检连 Authorization 都不放行），必须走代理。 */
function isArkBase(base: string): boolean {
  const host = hostOf(base)
  return (
    host === 'volces.com' ||
    host.endsWith('.volces.com') ||
    host === 'bytepluses.com' ||
    host.endsWith('.bytepluses.com')
  )
}

/** 方舟的模型特征：Seedream 系列，或推理接入点 ep-*。 */
function isArkModel(model: string): boolean {
  return /^ep-/i.test(model) || /^doubao-seedream/i.test(model)
}

function baseUrlError(base: string): string | null {
  const b = normalizeBase(base)
  if (!b) return '请先填写 Base URL'
  if (!/^https?:\/\//i.test(b)) {
    if (/^ep-/i.test(b)) {
      return 'Base URL 填成了火山方舟接入点（ep-...）。Base URL 应填 https://ark.cn-beijing.volces.com/api/v3，ep-... 请填到「模型」里。'
    }
    return 'Base URL 格式不正确：需以 http:// 或 https:// 开头（例如 https://ark.cn-beijing.volces.com/api/v3）。'
  }
  return null
}

/** 统一请求封装：自动处理末尾斜杠、Bearer 认证；方舟自动走本地代理，其它可选走代理。 */
async function apiFetch(
  path: string,
  settings: ApiSettings,
  init?: RequestInit
): Promise<Response> {
  const base = normalizeBase(settings.baseUrl)
  const err = baseUrlError(base)
  if (err) throw new Error(err)

  const headers = new Headers(init?.headers)
  headers.set('Authorization', `Bearer ${settings.apiKey.trim()}`)

  // 火山方舟必须走代理；其它 API 由用户勾选 /api-proxy
  const useProxy = settings.useProxy || isArkBase(base)
  if (useProxy) headers.set('x-proxy-target', encodeURIComponent(base))

  const url = useProxy ? `${PROXY_PATH}${path}` : `${base}${path}`
  return fetch(url, { ...init, headers })
}

/** 解析 /models 返回：兼容 OpenAI data[].id、{models:[{id}]} 或纯数组。 */
function parseModelList(data: unknown): string[] {
  const ids: string[] = []
  const push = (v: unknown) => {
    if (typeof v === 'string' && v) ids.push(v)
    else if (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string') {
      const id = (v as { id: string }).id
      if (id) ids.push(id)
    }
  }

  if (Array.isArray(data)) {
    data.forEach(push)
  } else if (data && typeof data === 'object') {
    const obj = data as { data?: unknown; models?: unknown }
    if (Array.isArray(obj.data)) obj.data.forEach(push)
    else if (Array.isArray(obj.models)) obj.models.forEach(push)
  }
  return [...new Set(ids)]
}

/** 拉取可用模型列表。失败时抛出带原因的 Error（CORS / 401 / 404 等）。 */
export async function fetchModels(settings: ApiSettings): Promise<string[]> {
  const baseErr = baseUrlError(settings.baseUrl)
  if (baseErr) throw new Error(baseErr)
  if (!settings.apiKey.trim()) throw new Error('未配置 API Key，请在右上角 API 设置中填写')

  let res: Response
  try {
    res = await apiFetch('/models', settings, { signal: AbortSignal.timeout(20000) })
  } catch (err) {
    if (isTimeoutError(err)) throw new Error('请求超时（20s）')
    throw new Error(
      `请求失败（网络或 CORS 跨域）：${err instanceof Error ? err.message : String(err)}`
    )
  }

  if (!res.ok) {
    let detail = ''
    try {
      detail = (await res.text()).slice(0, 240)
    } catch {
      /* ignore */
    }
    const suffix = detail ? `（${detail}）` : ''
    if (res.status === 401) throw new Error(`401 未授权：API Key 无效或未填写${suffix}`)
    if (res.status === 404) {
      throw new Error(`404 路径错误：${normalizeBase(settings.baseUrl)}/models 不存在${suffix}`)
    }
    if (res.status === 403) throw new Error(`403 禁止访问：Key 无权限或网关拒绝${suffix}`)
    throw new Error(`HTTP ${res.status}${detail ? '：' + detail : ''}`)
  }

  const text = await res.text().catch(() => '')
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    throw new Error(
      `返回内容不是 JSON（HTTP ${res.status}）。请检查 Base URL 是否为 API 地址（例如 https://ark.cn-beijing.volces.com/api/v3），而不是接入点 ep-... 或网页地址`
    )
  }
  const models = parseModelList(data)
  if (models.length === 0) throw new Error('已连接，但未解析到模型列表（返回格式无法识别）')
  return models
}

/**
 * 通过 OpenAI 兼容图像编辑接口（/v1/images/edits）做云端抠图。
 * 返回透明底 PNG 的 Blob。任何失败都会抛出带原因的错误。
 */
export async function removeBackgroundViaApi(
  settings: ApiSettings,
  imageBlob: Blob,
  filename: string
): Promise<Blob> {
  const baseErr = baseUrlError(settings.baseUrl)
  if (baseErr) throw new Error(baseErr)
  if (!settings.apiKey.trim()) throw new Error('未配置 API Key，请在右上角 API 设置中填写')

  const base = normalizeBase(settings.baseUrl)
  if (isArkBase(base) || isArkModel(settings.model || '')) {
    throw new Error('火山方舟不支持 /images/edits 抠图接口（Seedream 也不输出透明底），请改用「本地抠图」')
  }

  const form = new FormData()
  form.append('image', imageBlob, filename || 'image.png')
  form.append('prompt', 'Remove the background. Output a transparent PNG containing only the subject.')
  form.append('model', settings.model || 'gpt-image-1')

  let res: Response
  try {
    res = await apiFetch('/images/edits', settings, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(120000),
    })
  } catch (err) {
    throw new Error(`请求失败（网络/CORS）：${err instanceof Error ? err.message : String(err)}`)
  }

  if (!res.ok) {
    const text = (await res.text().catch(() => '')).slice(0, 300)
    throw new Error(`API 抠图失败：HTTP ${res.status}${text ? ' · ' + text : ''}`)
  }

  const data = (await res.json().catch(() => null)) as {
    data?: { b64_json?: string; url?: string }[]
  } | null
  const item = data?.data?.[0]

  if (item?.b64_json) {
    const bin = atob(item.b64_json)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: 'image/png' })
  }

  if (item?.url) {
    const imgRes = await fetch(item.url, { signal: AbortSignal.timeout(60000) }).catch((err) => {
      throw new Error(`下载结果失败：${err instanceof Error ? err.message : String(err)}`)
    })
    if (!imgRes.ok) throw new Error(`下载结果失败：HTTP ${imgRes.status}`)
    return await imgRes.blob()
  }

  throw new Error('API 返回格式无法识别（缺少 data[0].b64_json 或 url）')
}

/* ------------------------------ AI 生图 ------------------------------ */

export interface GenerateImageOptions {
  prompt: string
  /** 参考图 data URLs */
  refs: string[]
  /** 外部取消信号（任务队列取消时使用） */
  signal?: AbortSignal
}

function detectImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return 'image/png'
}

function base64ToBlob(base64: string, mimeType?: string): Blob {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mimeType || detectImageMime(bytes) })
}

function dataUrlToParts(dataUrl: string): { mimeType: string; base64: string } {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl)
  if (!match) throw new Error('参考图格式无法识别')
  const mimeType = match[1] || 'image/png'
  const isBase64 = Boolean(match[2])
  const body = match[3]
  if (isBase64) return { mimeType, base64: body }
  const bytes = new TextEncoder().encode(decodeURIComponent(body))
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return { mimeType, base64: btoa(binary) }
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl)
  return await res.blob()
}

function sizeFor(quality: ApiQuality, aspectRatio: string): { w: number; h: number } {
  const long = quality === 'ultra' ? 2048 : quality === 'hd' ? 1536 : 1024
  const m = /^(\d+):(\d+)$/.exec(aspectRatio)
  if (!m) return { w: long, h: long }
  const a = Number(m[1])
  const b = Number(m[2])
  if (!a || !b) return { w: long, h: long }
  if (a >= b) return { w: long, h: Math.max(1, Math.round((long * b) / a)) }
  return { w: Math.max(1, Math.round((long * a) / b)), h: long }
}

function qualityToOpenAI(quality: ApiQuality): string {
  return quality === 'standard' ? 'medium' : 'high'
}

function qualityToGemini(quality: ApiQuality): string {
  return quality === 'ultra' ? '4K' : quality === 'hd' ? '2K' : '1K'
}

async function readOpenAIImageResponse(
  res: Response,
  label: string,
  signal?: AbortSignal
): Promise<Blob> {
  if (!res.ok) {
    let detail = ''
    try {
      detail = (await res.text()).slice(0, 300)
    } catch {
      /* ignore */
    }
    const suffix = detail ? `（${detail}）` : ''
    if (res.status === 401) throw new Error(`${label}失败：401 未授权，请检查 API Key${suffix}`)
    if (res.status === 404) throw new Error(`${label}失败：404 路径不存在，请检查 Base URL${suffix}`)
    if (res.status === 403) throw new Error(`${label}失败：403 无权限或网关拒绝${suffix}`)
    throw new Error(`${label}失败：HTTP ${res.status}${detail ? ' · ' + detail : ''}`)
  }

  // 有些方舟模型/网关在未显式关闭 stream 时返回 SSE；res.json() 会一直等不到完整 JSON。
  const contentType = (res.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('text/event-stream')) {
    throw new Error(`${label}失败：API 返回了流式响应（SSE），无法读取普通 JSON，请检查模型是否支持 stream:false`)
  }

  const data = (await res.json().catch(() => null)) as {
    data?: { b64_json?: string; url?: string }[]
    error?: { message?: string }
  } | null
  const item = data?.data?.[0]

  if (item?.b64_json) return base64ToBlob(item.b64_json)

  if (item?.url) {
    let imgRes: Response
    try {
      imgRes = await fetch(item.url, { signal: requestSignal(60000, signal) })
    } catch (err) {
      if (signal?.aborted) throw err
      if (isAbortError(err) || isTimeoutError(err)) {
        throw new Error('下载生成结果超时，请稍后重试')
      }
      throw new Error(`下载生成结果失败：${err instanceof Error ? err.message : String(err)}`)
    }
    if (!imgRes.ok) throw new Error(`下载生成结果失败：HTTP ${imgRes.status}`)
    return await imgRes.blob()
  }

  throw new Error(
    `API 返回格式无法识别（缺少 data[0].b64_json 或 url）${data?.error?.message ? '：' + data.error.message : ''}`
  )
}

async function generateOpenAICompatible(
  settings: ApiSettings,
  base: string,
  model: string,
  prompt: string,
  refs: string[],
  signal?: AbortSignal
): Promise<Blob> {
  const size = sizeFor(settings.quality, settings.aspectRatio)
  const sizeStr = `${size.w}x${size.h}`
  const quality = qualityToOpenAI(settings.quality)

  let res: Response
  try {
    if (refs.length > 0) {
      const form = new FormData()
      form.append('model', model)
      form.append('prompt', prompt)
      form.append('size', sizeStr)
      form.append('quality', quality)
      form.append('n', '1')
      const refBlobs = await Promise.all(refs.map((ref) => dataUrlToBlob(ref)))
      refBlobs.forEach((blob, i) => {
        const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png'
        form.append('image', blob, `reference-${i + 1}.${ext}`)
      })
      res = await apiFetch('/images/edits', settings, {
        method: 'POST',
        body: form,
        signal: requestSignal(180000, signal),
      })
    } else {
      res = await apiFetch('/images/generations', settings, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, size: sizeStr, quality, n: 1 }),
        signal: requestSignal(180000, signal),
      })
    }
  } catch (err) {
    if (signal?.aborted) throw err
    if (isAbortError(err) || isTimeoutError(err)) {
      throw new Error('生成超时（180s），请稍后重试')
    }
    throw new Error(
      `请求失败（网络或 CORS 跨域）：${err instanceof Error ? err.message : String(err)}`
    )
  }

  throwIfAborted(signal)
  return readOpenAIImageResponse(res, 'AI 生成', signal)
}

function isGeminiNative(base: string): boolean {
  return base.includes('generativelanguage.googleapis.com')
}

function geminiRoot(base: string): string {
  let root = base.replace(/\/openai\/?$/, '').replace(/\/+$/, '')
  if (!/\/v1(beta|alpha)(\/|$)/.test(root)) {
    if (/\/v1$/.test(root)) root = root.replace(/\/v1$/, '/v1beta')
    else root = `${root}/v1beta`
  }
  return root.replace(/\/+$/, '')
}

async function generateGeminiNative(
  settings: ApiSettings,
  base: string,
  model: string,
  prompt: string,
  refs: string[],
  signal?: AbortSignal
): Promise<Blob> {
  const root = geminiRoot(base)
  const cleanModel = model.replace(/^models\//, '')
  const geminiPath = `${new URL(root).pathname.replace(/\/+$/, '')}/models/${encodeURIComponent(cleanModel)}:generateContent`
  const proxyGemini = settings.useProxy
  const url = proxyGemini
    ? `${PROXY_PATH}${geminiPath}`
    : `${root}/models/${encodeURIComponent(cleanModel)}:generateContent`

  const parts: unknown[] = [{ text: prompt }]
  for (const ref of refs) {
    const { mimeType, base64 } = dataUrlToParts(ref)
    parts.push({ inline_data: { mime_type: mimeType, data: base64 } })
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: {
        aspectRatio: settings.aspectRatio,
        imageSize: qualityToGemini(settings.quality),
      },
    },
  }

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': settings.apiKey.trim(),
        ...(proxyGemini
          ? { 'x-proxy-target': encodeURIComponent(new URL(root).origin) }
          : {}),
      },
      body: JSON.stringify(body),
      signal: requestSignal(180000, signal),
    })
  } catch (err) {
    if (signal?.aborted) throw err
    if (isAbortError(err) || isTimeoutError(err)) {
      throw new Error('生成超时（180s），请稍后重试')
    }
    throw new Error(
      `请求失败（网络或 CORS 跨域）：${err instanceof Error ? err.message : String(err)}`
    )
  }

  if (!res.ok) {
    let detail = ''
    try {
      detail = (await res.text()).slice(0, 300)
    } catch {
      /* ignore */
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Gemini 鉴权失败：HTTP ${res.status}，请检查 API Key`)
    }
    if (res.status === 404) {
      throw new Error(`Gemini 路径/模型不存在：HTTP 404，请检查 Base URL 与模型名`)
    }
    throw new Error(`Gemini 生成失败：HTTP ${res.status}${detail ? ' · ' + detail : ''}`)
  }

  const data = (await res.json().catch(() => null)) as {
    candidates?: {
      content?: {
        parts?: {
          inlineData?: { data?: string; mimeType?: string }
          inline_data?: { data?: string; mime_type?: string }
        }[]
      }
    }[]
    promptFeedback?: { blockReason?: string }
    error?: { message?: string }
  } | null

  for (const candidate of data?.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      const imageData = part.inlineData?.data ?? part.inline_data?.data
      if (imageData) {
        const mime = part.inlineData?.mimeType ?? part.inline_data?.mime_type ?? 'image/png'
        return base64ToBlob(imageData, mime)
      }
    }
  }

  const reason = data?.promptFeedback?.blockReason ?? data?.error?.message
  throw new Error(`Gemini 返回中没有图片${reason ? '：' + reason : ''}`)
}

/* --------------------- 火山方舟 Seedream 尺寸表 --------------------- */

/** Seedream 4.0 的官方参考尺寸（方式 2：直接指定宽高像素） */
const SEEDREAM4_SIZES: Record<ApiQuality, Record<string, string>> = {
  standard: {
    '1:1': '1024x1024',
    '4:3': '1152x864',
    '3:4': '864x1152',
    '16:9': '1280x720',
    '9:16': '720x1280',
    '3:2': '1248x832',
    '2:3': '832x1248',
    '21:9': '1512x648',
  },
  hd: {
    '1:1': '2048x2048',
    '4:3': '2304x1728',
    '3:4': '1728x2304',
    '16:9': '2848x1600',
    '9:16': '1600x2848',
    '3:2': '2496x1664',
    '2:3': '1664x2496',
    '21:9': '3136x1344',
  },
  ultra: {
    '1:1': '4096x4096',
    '4:3': '4704x3520',
    '3:4': '3520x4704',
    '16:9': '5504x3040',
    '9:16': '3040x5504',
    '3:2': '4992x3328',
    '2:3': '3328x4992',
    '21:9': '6240x2656',
  },
}

/** Seedream 4.0（或推理接入点 ep-*，按 4.0 尺寸表处理） */
function isSeedream4Model(model: string): boolean {
  return /seedream-4[-.]0/i.test(model) || /^ep-/i.test(model)
}

function customSeedreamSize(quality: ApiQuality, aspectRatio: string): string {
  // Seedream 4.0 约束：总像素 [921600, 16777216]，宽高比 [1/16, 16]
  const target = quality === 'ultra' ? 16000000 : quality === 'hd' ? 4194304 : 1048576
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspectRatio)
  let a = 1
  let b = 1
  if (m) {
    a = Number(m[1])
    b = Number(m[2])
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
      a = 1
      b = 1
    }
  }
  let ratio = a / b
  ratio = Math.min(16, Math.max(1 / 16, ratio))

  let w = Math.sqrt(target * ratio)
  let h = Math.sqrt(target / ratio)
  const total = w * h
  if (total < 921600) {
    const s = Math.sqrt(921600 / total)
    w *= s
    h *= s
  }
  if (total > 16777216) {
    const s = Math.sqrt(16777216 / total)
    w *= s
    h *= s
  }
  // 取偶数便于编码器处理
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)
  return `${even(w)}x${even(h)}`
}

function arkSizeFor(model: string, quality: ApiQuality, aspectRatio: string): string {
  if (isSeedream4Model(model)) {
    const table = SEEDREAM4_SIZES[quality] ?? SEEDREAM4_SIZES.standard
    return table[aspectRatio] ?? customSeedreamSize(quality, aspectRatio)
  }
  // 其它方舟图像模型：用分辨率档位，比例提示交给 prompt（稍后追加）
  if (/seedream-5/i.test(model) && quality === 'ultra') return '2K'
  return quality === 'standard' ? '1K' : quality === 'hd' ? '2K' : '4K'
}

/**
 * 火山方舟 Seedream / Doubao 图像生成。
 * 与 OpenAI 不同：图生图也在 /images/generations，参考图通过 JSON 的 image 字段传入（URL 或 data URL），
 * 不是 multipart /images/edits。
 */
async function generateArkImage(
  settings: ApiSettings,
  model: string,
  prompt: string,
  refs: string[],
  signal?: AbortSignal
): Promise<Blob> {
  const v4 = isSeedream4Model(model)
  const size = arkSizeFor(model, settings.quality, settings.aspectRatio)

  const body: Record<string, unknown> = {
    model,
    prompt: v4 ? prompt : `${prompt}\n\n画面宽高比：${settings.aspectRatio}`,
    size,
    response_format: 'b64_json',
    watermark: false,
    // 强制非流式：Seedream 4.0/5.0 支持 stream，若服务端默认变成 SSE，
    // res.json() 会一直等不到普通 JSON，前端就会长期停在“生成中”。
    stream: false,
  }
  if (refs.length > 0) {
    body.image = refs.length === 1 ? refs[0] : refs
  }

  let res: Response
  try {
    res = await apiFetch('/images/generations', settings, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: requestSignal(240000, signal),
    })
  } catch (err) {
    if (signal?.aborted) throw err
    if (isAbortError(err) || isTimeoutError(err)) {
      throw new Error('生成超时（240s），请稍后重试')
    }
    throw new Error(
      `请求失败（网络或 CORS 跨域）：${err instanceof Error ? err.message : String(err)}`
    )
  }

  throwIfAborted(signal)
  return readOpenAIImageResponse(res, 'AI 生成', signal)
}

/**
 * 真正的 AI 生图：自动识别 火山方舟 Seedream / OpenAI 兼容 / Gemini 原生（Nano Banana）。
 * - 方舟 Seedream：`/images/generations` JSON，参考图放 image 字段（支持多图）
 * - OpenAI 无参考图：`/images/generations`
 * - OpenAI 有参考图：`/images/edits`（multipart）
 * - Google 官方域名：Gemini `:generateContent`（支持参考图 inline_data）
 */
export async function generateImageViaApi(
  settings: ApiSettings,
  options: GenerateImageOptions
): Promise<Blob> {
  const base = normalizeBase(settings.baseUrl)
  const baseErr = baseUrlError(base)
  if (baseErr) throw new Error(baseErr)
  if (!settings.apiKey.trim()) throw new Error('未配置 API Key，请先在右上角「API 设置」中填写')

  const prompt = options.prompt.trim()
  if (!prompt) throw new Error('请先填写提示词')

  const model = settings.model || 'gpt-image-1'
  // 参考图可能是用户上传的 4K 原图。送进模型前压到 1280 长边，减少上传和模型侧处理时间。
  const refs =
    options.refs.length > 0
      ? await Promise.all(options.refs.map((ref) => optimizeReferenceDataUrl(ref)))
      : []

  if (isGeminiNative(base)) {
    return generateGeminiNative(settings, base, model, prompt, refs, options.signal)
  }
  if (isArkBase(base) || isArkModel(model)) {
    return generateArkImage(settings, model, prompt, refs, options.signal)
  }
  return generateOpenAICompatible(settings, base, model, prompt, refs, options.signal)
}
