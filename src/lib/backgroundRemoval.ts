import { removeBackground } from '@imgly/background-removal'
import { AssetRecordType, Editor, TLImageShape, createShapeId, type TLShapeId } from 'tldraw'
import { getShapeLabel } from './canvas'
import { fetchImageBlobFromUrl } from './imageFetch'

// @imgly/background-removal 官方免费 CDN（模型 + onnxruntime WASM）。
// 显式指定 publicPath，避免默认值在打包/环境变化下解析错误。
// 模型与 WASM 已由 scripts/download-imgly.mjs 下载到 public/imgly/ 自托管，不再运行时访问 CDN
const PUBLIC_PATH =
  typeof window !== 'undefined' ? new URL('/imgly/', window.location.origin).toString() : '/imgly/'

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法解析生成的图片'))
    img.src = src
  })
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise
      .then((value) => {
        clearTimeout(timer)
        resolve(value)
      })
      .catch((err) => {
        clearTimeout(timer)
        reject(err)
      })
  })
}

export interface ShapeImageData {
  blob: Blob
  name: string
}

/** 读取选中图片的原始分辨率 Blob（data URL / object URL 均转为 Blob，避免跨域 taint）。 */
export async function getShapeImageBlob(editor: Editor, shape: TLImageShape): Promise<ShapeImageData> {
  const assetId = shape.props.assetId
  if (!assetId) throw new Error('该图片没有可用资源')

  // 优先读 asset.props.src（本地 data URL 更稳定），必要时再 resolve tldraw 资源地址
  const candidates: string[] = []
  const asset = editor.getAsset(assetId)
  if (asset && asset.type === 'image' && asset.props.src) candidates.push(asset.props.src)
  try {
    const resolved = await editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true })
    if (resolved && !candidates.includes(resolved)) candidates.push(resolved)
  } catch {
    /* ignore */
  }
  if (candidates.length === 0) throw new Error('无法读取图片资源')

  // 统一走 Blob：外链/跨域会依次尝试直连、本地代理与 canvas，避免 taint 与 CORS 问题
  let lastError: unknown = null
  for (const src of candidates) {
    try {
      const blob = await fetchImageBlobFromUrl(src)
      if (!blob || blob.size === 0) throw new Error('图片数据为空')
      return { blob, name: getShapeLabel(editor, shape) }
    } catch (err) {
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('无法读取图片资源')
}

/** 把透明底 PNG 结果作为新图片插入原图右侧，原图保持不变（可撤销新增）。 */
export async function insertCutoutShape(
  editor: Editor,
  shape: TLImageShape,
  blob: Blob,
  suffix: string
): Promise<TLShapeId> {
  // 等待抠图期间用户可能改过颜色/删除/移动过图片，重新取最新 shape
  const current = editor.getShape(shape.id)
  if (!current || current.type !== 'image') throw new Error('图片已被删除，无法写入结果')
  const latest = current as TLImageShape

  const dataUrl = await blobToDataUrl(blob)
  const img = await loadImage(dataUrl)
  const naturalW = img.naturalWidth || 1
  const naturalH = img.naturalHeight || 1

  const baseName = getShapeLabel(editor, latest).replace(/\.[^.]+$/, '')
  const mime = blob.type || 'image/png'
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
  const newAssetId = AssetRecordType.createId()
  const newAsset = AssetRecordType.create({
    id: newAssetId,
    type: 'image',
    props: {
      name: `${baseName}${suffix}.${ext}`,
      src: dataUrl,
      w: naturalW,
      h: naturalH,
      mimeType: mime,
      isAnimated: false,
    },
  })

  // 基于当前形状的页面边界把结果放在右侧，留出 24px 间距；原图保留。
  const box = editor.getShapePageBounds(latest)
  const x = box ? box.x + box.width + 24 : latest.x + latest.props.w + 24
  const y = box ? box.y : latest.y

  // 抠图/替换后，旧图的调色记录不再适用；隐藏标记也不应带到新图。
  const nextMeta = { ...latest.meta } as Record<string, unknown>
  delete nextMeta.colorAdj
  delete nextMeta.hidden
  const newShapeId = createShapeId()

  editor.run(() => {
    editor.createAssets([newAsset])
    editor.createShape({
      id: newShapeId,
      type: 'image',
      x,
      y,
      props: { assetId: newAssetId, w: latest.props.w, h: latest.props.h },
      meta: nextMeta as typeof latest.meta,
    })
  })
  editor.select(newShapeId)
  // 让原图和右侧的抠图一起进入视野，避免新图生成在屏幕外
  const bothBounds = editor.getShapesPageBounds([latest.id, newShapeId])
  if (bothBounds) editor.zoomToBounds(bothBounds, { animation: { duration: 220 } })
  return newShapeId
}

/**
 * 本地免费抠图（@imgly/background-removal，浏览器内 WASM 推理，无需 API Key）。
 * 模型下载超时 / 失败 / 返回空图都会抛出带原因的 Error，绝不静默失败。
 */
export async function removeBackgroundFromShape(
  editor: Editor,
  shape: TLImageShape,
  onProgress: (percent: number) => void
): Promise<void> {
  await ensureModelResources()
  const { blob } = await getShapeImageBlob(editor, shape)

  let lastPercent = 0
  const result = await withTimeout(
    removeBackground(blob, {
      // 完整模型权重（非量化）：isnet_fp16 约 84MB，比 fp32 推理更快
      model: 'isnet_fp16',
      publicPath: PUBLIC_PATH,
      progress: (_key, current, total) => {
        if (total <= 0) return
        const pct = Math.min(98, Math.round((current / total) * 100))
        if (pct > lastPercent) {
          lastPercent = pct
          onProgress(pct)
        }
      },
      output: { format: 'image/png', quality: 0.9 },
    }),
    240000,
    '本地抠图超时（本地模型加载或推理过慢），请重试'
  ).catch((err: unknown) => {
    throw new Error(friendlyLocalBgError(err))
  })

  if (!result || result.size === 0) {
    throw new Error('本地抠图生成了空结果，请重试')
  }

  await insertCutoutShape(editor, shape, result, '-去底')
  onProgress(100)
}

/** 抠图前先确认自托管资源清单存在且包含所需模型/WASM，给出比库内部更明确的错误。 */
async function ensureModelResources(): Promise<void> {
  const required = [
    '/models/isnet_fp16',
    '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
    '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  ]
  let res: Response
  try {
    res = await fetch(`${PUBLIC_PATH}resources.json`, {
      signal: AbortSignal.timeout(10000),
    })
  } catch (err) {
    throw new Error(
      `本地抠图资源加载失败：无法读取 ${PUBLIC_PATH}resources.json（${err instanceof Error ? err.message : String(err)}）。请确认 public/imgly 存在，或运行 pnpm run download:imgly。`
    )
  }
  if (!res.ok) {
    throw new Error(
      `本地抠图资源缺失：${PUBLIC_PATH}resources.json 返回 HTTP ${res.status}。请运行 pnpm run download:imgly。`
    )
  }
  const map = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!map) throw new Error('本地抠图资源清单 resources.json 无法解析，请重新运行 pnpm run download:imgly。')
  const missing = required.filter((key) => !(key in map))
  if (missing.length > 0) {
    throw new Error(
      `本地抠图资源不完整，缺少：${missing.join('、')}。请重新运行 pnpm run download:imgly。`
    )
  }
}

/** 把本地抠图/WASM/资源加载错误转成可操作的提示，避免只有一句 Failed to fetch。 */
function friendlyLocalBgError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (msg.startsWith('本地抠图')) return msg
  if (/Resource metadata not found|Failed to fetch|NetworkError|fetch failed/i.test(msg)) {
    return `本地抠图资源加载失败：${msg}。请确认 public/imgly 完整，或运行 pnpm run download:imgly 后重试。`
  }
  if (/no available backend|wasm|SharedArrayBuffer|WebAssembly|context/i.test(msg)) {
    return `本地抠图推理初始化失败：${msg}。可改用 API 抠图重试。`
  }
  if (/out of memory|OOM|allocation/i.test(msg)) {
    return `本地抠图内存不足：${msg}。可改用 API 抠图，或换一张更小的图片。`
  }
  return `本地抠图失败：${msg}（可改用 API 抠图重试）`
}
