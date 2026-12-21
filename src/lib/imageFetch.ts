function loadImageElement(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (crossOrigin) img.crossOrigin = crossOrigin
    // 防止极少数坏数据让 onload/onerror 都不触发，生成任务永远停在“生成中”
    const timer = window.setTimeout(() => {
      img.onload = null
      img.onerror = null
      reject(new Error('图片加载超时'))
    }, 30000)
    const finish = () => {
      window.clearTimeout(timer)
      img.onload = null
      img.onerror = null
    }
    img.onload = () => {
      finish()
      resolve(img)
    }
    img.onerror = () => {
      finish()
      reject(new Error('无法加载图片'))
    }
    img.src = src
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Canvas 导出为空'))),
      type,
      quality
    )
  })
}

function isUsableImageBlob(blob: Blob): boolean {
  if (!blob || blob.size === 0) return false
  const type = (blob.type || '').toLowerCase()
  if (!type) return true
  if (type.startsWith('image/')) return true
  if (type.includes('octet-stream')) return true
  return false
}

export interface LoadedImage {
  image: HTMLImageElement
  width: number
  height: number
  cleanup: () => void
}

/** 用 ObjectURL 加载 Blob 为图片，返回清理函数（释放 ObjectURL）。 */
export async function loadImageFromBlob(blob: Blob): Promise<LoadedImage> {
  const url = URL.createObjectURL(blob)
  try {
    const image = await loadImageElement(url)
    return {
      image,
      width: image.naturalWidth || 1,
      height: image.naturalHeight || 1,
      cleanup: () => URL.revokeObjectURL(url),
    }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

/**
 * 把任意图片地址转成可安全处理的 Blob：
 * 1. 直接 fetch（data/blob/同源/允许 CORS 的外链）
 * 2. 外链失败时走本地 /api-proxy（动态代理，dev/preview 可用）
 * 3. 再失败时尝试 <img> + canvas（可能因跨域 taint 失败）
 * 这样后续的 WASM 抠图 / WebGL 调色 / Canvas LUT 拿到的是 Blob，而不是带 taint 的跨域图片。
 */
export async function fetchImageBlobFromUrl(src: string): Promise<Blob> {
  const errors: string[] = []

  try {
    const res = await fetch(src)
    if (res.ok) {
      const blob = await res.blob()
      if (isUsableImageBlob(blob)) return blob
      errors.push(`直接读取得到非图片内容（${blob.type || '未知类型'}）`)
    } else {
      errors.push(`直接读取 HTTP ${res.status}`)
    }
  } catch (err) {
    errors.push(`直接读取失败：${err instanceof Error ? err.message : String(err)}`)
  }

  if (/^https?:\/\//i.test(src)) {
    try {
      const u = new URL(src)
      const res = await fetch(`/api-proxy${u.pathname}${u.search}`, {
        headers: { 'x-proxy-target': encodeURIComponent(u.origin) },
      })
      if (res.ok) {
        const blob = await res.blob()
        if (isUsableImageBlob(blob)) return blob
        errors.push(`代理读取得到非图片内容（${blob.type || '未知类型'}）`)
      } else {
        errors.push(`代理读取 HTTP ${res.status}`)
      }
    } catch (err) {
      errors.push(`代理读取失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 最后的兜底：用 <img> 加载后画到 canvas。先不带 CORS，再带 anonymous。
  for (const crossOrigin of [undefined, 'anonymous'] as const) {
    try {
      const image = await loadImageElement(src, crossOrigin)
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth || 1
      canvas.height = image.naturalHeight || 1
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建画布')
      ctx.drawImage(image, 0, 0)
      return await canvasToBlob(canvas, 'image/png')
    } catch (err) {
      errors.push(`Canvas 兜底失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  throw new Error(
    `无法读取图片数据（可能是跨域限制）。可尝试重新上传图片，或改用本地/API 抠图。${errors.length ? ' · ' + errors[0] : ''}`
  )
}

export async function fetchAndLoadImage(src: string): Promise<LoadedImage> {
  const blob = await fetchImageBlobFromUrl(src)
  return loadImageFromBlob(blob)
}
