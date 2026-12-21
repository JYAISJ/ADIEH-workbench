import { blobToDataUrl } from './imageData.ts'
import { loadImageFromBlob } from './imageFetch.ts'

/** 参考图送进模型前最大边长。多数生图模型的图像编码在 1024 左右，1280 足够且显著减少上传量。 */
export const MAX_REFERENCE_DIMENSION = 1280

/** data URL 小于这个长度时通常是小图，跳过解码，避免白白增加本地耗时。 */
const SKIP_BELOW_CHARS = 400_000

/**
 * 把超大的参考图压缩成适合模型输入的尺寸。
 * - 保留原格式（JPEG/PNG/WebP），PNG 透明度不会丢；
 * - 只缩小，不放大；
 * - 任何失败/异常都回退原图，绝不让压缩阻断生图。
 */
export async function optimizeReferenceDataUrl(ref: string): Promise<string> {
  if (!ref.startsWith('data:image/') || ref.length < SKIP_BELOW_CHARS) return ref

  let loaded: Awaited<ReturnType<typeof loadImageFromBlob>> | null = null
  try {
    const res = await fetch(ref)
    const blob = await res.blob()
    const type = (blob.type || '').toLowerCase()
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) return ref

    loaded = await loadImageFromBlob(blob)
    const scale = MAX_REFERENCE_DIMENSION / Math.max(loaded.width, loaded.height)
    if (scale >= 1) return ref

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(loaded.width * scale))
    canvas.height = Math.max(1, Math.round(loaded.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return ref
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(loaded.image, 0, 0, canvas.width, canvas.height)

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('参考图压缩失败'))),
        type,
        type === 'image/png' ? undefined : 0.9
      )
    })
    if (outBlob.size === 0 || outBlob.size >= blob.size) return ref
    const out = await blobToDataUrl(outBlob)
    return out.length < ref.length ? out : ref
  } catch {
    return ref
  } finally {
    loaded?.cleanup()
  }
}
