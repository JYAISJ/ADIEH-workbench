import { Editor, TLEditorSnapshot } from 'tldraw'
import { loadImageFromBlob } from './imageFetch'

export interface ProjectRecord {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  thumbnail: string
  background: string
  snapshot: TLEditorSnapshot
}

const DB_NAME = 'jyai-projects'
const DB_VERSION = 1
const STORE = 'projects'
const CURRENT_KEY = 'jyai.currentProjectId'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前浏览器不支持 IndexedDB，无法使用项目库'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => {
      dbPromise = null
      reject(req.error ?? new Error('打开项目库失败'))
    }
    req.onblocked = () => {
      dbPromise = null
      reject(new Error('项目库被其他页面占用，请关闭其他标签页重试'))
    }
  })
  return dbPromise
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 操作失败'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 写入失败'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 写入被中止'))
  })
}

export function newProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `project-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readonly')
  const all = await requestToPromise(tx.objectStore(STORE).getAll() as IDBRequest<ProjectRecord[]>)
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getProject(id: string): Promise<ProjectRecord | undefined> {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readonly')
  return await requestToPromise(tx.objectStore(STORE).get(id) as IDBRequest<ProjectRecord | undefined>)
}

export async function putProject(record: ProjectRecord): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).put(record)
  await txDone(tx)
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).delete(id)
  await txDone(tx)
}

export function loadCurrentProjectId(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY)
  } catch {
    return null
  }
}

export function saveCurrentProjectId(id: string | null) {
  try {
    if (id) localStorage.setItem(CURRENT_KEY, id)
    else localStorage.removeItem(CURRENT_KEY)
  } catch {
    /* ignore */
  }
}

/** 生成 480×300 项目缩略图（JPEG data URL），失败时返回带背景的占位图。 */
export async function makeProjectThumbnail(editor: Editor, background: string): Promise<string> {
  const W = 480
  const H = 300
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  ctx.fillStyle = background || '#1a1a1a'
  ctx.fillRect(0, 0, W, H)

  const hasShapes = editor.getCurrentPageShapeIds().size > 0
  if (hasShapes) {
    try {
      const result = await editor.toImage([], {
        format: 'png',
        background: false,
        pixelRatio: 1,
      })
      if (result.blob && result.blob.size > 0) {
        const loaded = await loadImageFromBlob(result.blob)
        try {
          const scale = Math.min((W * 0.96) / loaded.width, (H * 0.96) / loaded.height)
          const w = loaded.width * scale
          const h = loaded.height * scale
          ctx.drawImage(loaded.image, (W - w) / 2, (H - h) / 2, w, h)
        } finally {
          loaded.cleanup()
        }
      }
    } catch (err) {
      console.warn('生成项目缩略图失败，使用占位图', err)
    }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.font = '13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('空白项目', W / 2, H / 2)
  }

  return canvas.toDataURL('image/jpeg', 0.84)
}

export async function buildProjectRecord(
  editor: Editor,
  params: { id?: string; name: string; createdAt?: number; background: string }
): Promise<ProjectRecord> {
  const now = Date.now()
  const snapshot = editor.getSnapshot()
  const thumbnail = await makeProjectThumbnail(editor, params.background)
  return {
    id: params.id ?? newProjectId(),
    name: params.name.trim() || '未命名项目',
    createdAt: params.createdAt ?? now,
    updatedAt: now,
    thumbnail,
    background: params.background,
    snapshot,
  }
}
