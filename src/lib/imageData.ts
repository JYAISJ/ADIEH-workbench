export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const timer = window.setTimeout(() => {
      try {
        reader.abort()
      } catch {
        /* ignore */
      }
      reject(new Error('图片编码超时'))
    }, 60000)
    const finish = () => window.clearTimeout(timer)
    reader.onload = () => {
      finish()
      resolve(reader.result as string)
    }
    reader.onerror = () => {
      finish()
      reject(reader.error)
    }
    reader.onabort = () => {
      finish()
      reject(new Error('图片编码已取消'))
    }
    reader.readAsDataURL(blob)
  })
}

/** 把 data URL / blob URL / 远程 URL 统一转成可持久化的 data URL */
export async function urlToDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url
  const res = await fetch(url)
  if (!res.ok) throw new Error(`读取图片失败：HTTP ${res.status}`)
  return blobToDataUrl(await res.blob())
}
