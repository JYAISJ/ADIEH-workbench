import { Editor, TLImageShape, TLShape } from 'tldraw'
import { getShapeLabel } from './canvas'
import { loadBackground } from './settings'
import { fetchImageBlobFromUrl, loadImageFromBlob } from './imageFetch'

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('导出失败：Canvas 未生成 Blob'))),
      type,
      quality
    )
  })
}

/**
 * 统一下载：Blob → objectURL → <a download> → 延迟 revoke。
 * 不在 click 后立即 revoke，避免 Safari/Chrome 还没真正开始读取 Blob 就失效。
 */
function downloadBlob(blob: Blob, filename: string) {
  if (!blob || blob.size === 0) throw new Error('导出内容为空')
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  window.setTimeout(() => {
    a.remove()
    URL.revokeObjectURL(url)
  }, 60000)
}

function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'image'
}

function baseName(editor: Editor, shape: TLShape): string {
  const label = getShapeLabel(editor, shape)
  return sanitizeFilename(label.replace(/\.[^.]+$/, ''))
}

function imageMime(blob: Blob, fallback = 'image/png'): string {
  return blob.type || fallback
}

function extensionFor(mimeOrFormat: string): string {
  if (mimeOrFormat === 'image/jpeg' || mimeOrFormat === 'jpeg' || mimeOrFormat === 'jpg') return 'jpg'
  if (mimeOrFormat === 'image/webp' || mimeOrFormat === 'webp') return 'webp'
  return 'png'
}

async function shapeImageBlob(editor: Editor, shape: TLImageShape): Promise<Blob> {
  const assetId = shape.props.assetId
  if (!assetId) throw new Error('该图片没有可用资源')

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

  let lastError: unknown = null
  for (const src of candidates) {
    try {
      return await fetchImageBlobFromUrl(src)
    } catch (err) {
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('无法读取图片资源')
}

/** 导出选中形状：png = 透明底原尺寸；jpeg = 白底高清。 */
export async function exportSelectedShape(
  editor: Editor,
  shape: TLShape,
  format: 'png' | 'jpeg'
): Promise<void> {
  const base = baseName(editor, shape)

  // 单选图片：先拿 Blob，再按需要转换格式，避免 canvas tainted 或 blob URL 提前释放
  if (shape.type === 'image') {
    const blob = await shapeImageBlob(editor, shape)
    const mime = imageMime(blob)

    if (format === 'png' && mime === 'image/png') {
      downloadBlob(blob, `${base}.png`)
      return
    }

    const loaded = await loadImageFromBlob(blob)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = loaded.width
      canvas.height = loaded.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建画布')
      if (format === 'jpeg') {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, loaded.width, loaded.height)
      }
      ctx.drawImage(loaded.image, 0, 0, loaded.width, loaded.height)
      const out = await canvasToBlob(
        canvas,
        format === 'png' ? 'image/png' : 'image/jpeg',
        format === 'jpeg' ? 0.95 : undefined
      )
      downloadBlob(out, `${base}.${format}`)
    } finally {
      loaded.cleanup()
    }
    return
  }

  // 编组 / 其它形状：用 tldraw 导出合成图
  const result = await editor.toImage(
    [shape.id],
    format === 'png'
      ? { format: 'png', background: false, pixelRatio: 2 }
      : { format: 'jpeg', background: true, darkMode: false, pixelRatio: 2, quality: 0.95 }
  )
  if (!result.blob || result.blob.size === 0) throw new Error('导出失败：画布没有生成图片')
  downloadBlob(result.blob, `${base}.${format}`)
}

/** 导出整张画布（铺上当前画布背景色），png / jpeg 可选。 */
export async function exportCanvasImage(
  editor: Editor,
  format: 'png' | 'jpeg' = 'png'
): Promise<void> {
  if (editor.getCurrentPageShapeIds().size === 0) {
    throw new Error('画布为空，没有可导出的内容')
  }

  const result = await editor.toImage([], {
    format: 'png',
    background: false,
    pixelRatio: 2,
  })
  if (!result.blob || result.blob.size === 0) throw new Error('导出失败：画布没有生成图片')

  const loaded = await loadImageFromBlob(result.blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = loaded.width
    canvas.height = loaded.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')
    ctx.fillStyle = loadBackground()
    ctx.fillRect(0, 0, loaded.width, loaded.height)
    ctx.drawImage(loaded.image, 0, 0, loaded.width, loaded.height)
    const blob = await canvasToBlob(
      canvas,
      format === 'png' ? 'image/png' : 'image/jpeg',
      format === 'jpeg' ? 0.95 : undefined
    )
    downloadBlob(blob, `canvas.${format}`)
  } finally {
    loaded.cleanup()
  }
}

// 供其他地方复用
export { downloadBlob, extensionFor }
