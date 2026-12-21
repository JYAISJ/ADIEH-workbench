import { AssetRecordType, Editor, TLShapeId, createShapeId } from 'tldraw'
import { useSyncExternalStore } from 'react'
import { generateImageViaApi } from './apiClient'
import { ApiSettings } from './settings'
import { blobToDataUrl } from './imageData'
import { loadImageFromBlob } from './imageFetch'

export interface AiGenerateMeta {
  prompt: string
  refs: string[]
  aspectRatio: string
  quality: 'standard' | 'hd' | 'ultra'
  model: string
  createdAt: number
}

export type AiJobStatus = 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface AiJob {
  id: string
  shapeId: TLShapeId
  prompt: string
  refs: string[]
  settings: ApiSettings
  status: AiJobStatus
  finishedAt?: number
  error?: string
  newShapeId?: TLShapeId
  origin?: { x: number; y: number; w: number; h: number }
}

export interface SubmitAiJobParams {
  shapeId: TLShapeId
  prompt: string
  refs: string[]
  settings: ApiSettings
}

type Notifier = (msg: string, action?: { label: string; onClick: () => void }) => void

function errName(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'name' in err) {
    const n = (err as { name?: unknown }).name
    return typeof n === 'string' ? n : undefined
  }
  return undefined
}

class AiJobManager {
  private editor: Editor | null = null
  private jobs = new Map<string, AiJob>()
  private shapeToJob = new Map<TLShapeId, string>()
  private controllers = new Map<string, AbortController>()
  private listeners = new Set<() => void>()
  private version = 0
  private notifier: Notifier | null = null
  private seq = 0

  attach(editor: Editor) {
    this.editor = editor
    this.emit()
  }

  setNotifier(notifier: Notifier) {
    this.notifier = notifier
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = () => this.version

  getJobForShape(shapeId: TLShapeId): AiJob | null {
    const jobId = this.shapeToJob.get(shapeId)
    return jobId ? (this.jobs.get(jobId) ?? null) : null
  }

  getJob(jobId: string): AiJob | null {
    return this.jobs.get(jobId) ?? null
  }

  private emit() {
    this.version += 1
    this.listeners.forEach((listener) => listener())
  }

  submit(params: SubmitAiJobParams): string {
    const existingId = this.shapeToJob.get(params.shapeId)
    if (existingId) {
      const existing = this.jobs.get(existingId)
      if (existing?.status === 'running') return existingId
    }

    const id = `ai-${Date.now()}-${this.seq++}`
    const card = this.editor?.getShape(params.shapeId)
    const origin =
      card && card.type === 'ai-placeholder'
        ? {
            x: card.x,
            y: card.y,
            w: (card.props as { w: number }).w,
            h: (card.props as { h: number }).h,
          }
        : undefined

    const job: AiJob = {
      id,
      shapeId: params.shapeId,
      prompt: params.prompt,
      refs: params.refs,
      settings: { ...params.settings },
      status: 'running',
      origin,
    }
    this.jobs.set(id, job)
    this.shapeToJob.set(params.shapeId, id)
    // 清掉已经被新任务替换的旧任务，避免参考图 data URL 长期占内存
    this.pruneJobs()

    const controller = new AbortController()
    this.controllers.set(id, controller)
    this.emit()

    // 任务生命周期完全脱离 React 组件与选区；模块单例一直持有 editor。
    void this.run(id, controller)
    return id
  }

  cancel(jobId: string) {
    const controller = this.controllers.get(jobId)
    if (controller) controller.abort()
    else {
      const job = this.jobs.get(jobId)
      if (job?.status === 'running') this.updateJob(jobId, { status: 'cancelled', finishedAt: Date.now() })
    }
  }

  retry(jobId: string) {
    const job = this.jobs.get(jobId)
    if (!job) return
    this.submit({
      shapeId: job.shapeId,
      prompt: job.prompt,
      refs: job.refs,
      settings: job.settings,
    })
  }

  private updateJob(jobId: string, patch: Partial<AiJob>) {
    const existing = this.jobs.get(jobId)
    if (!existing) return
    this.jobs.set(jobId, { ...existing, ...patch })
    this.emit()
  }

  /** 只保留正在运行/仍绑定在某占位符上的任务 */
  private pruneJobs() {
    const keep = new Set<string>(this.shapeToJob.values())
    for (const [id, job] of this.jobs) {
      if (job.status === 'running' || keep.has(id)) continue
      this.jobs.delete(id)
    }
  }

  private async run(jobId: string, controller: AbortController) {
    const job = this.jobs.get(jobId)
    if (!job) return
    try {
      const blob = await generateImageViaApi(job.settings, {
        prompt: job.prompt,
        refs: job.refs,
        signal: controller.signal,
      })
      if (controller.signal.aborted) {
        throw new DOMException('生成已取消', 'AbortError')
      }
      await this.finishSuccess(jobId, blob)
    } catch (err) {
      const cancelled = controller.signal.aborted || errName(err) === 'AbortError'
      if (cancelled) {
        this.updateJob(jobId, { status: 'cancelled', finishedAt: Date.now() })
      } else {
        const msg = err instanceof Error ? err.message : String(err)
        this.updateJob(jobId, { status: 'failed', finishedAt: Date.now(), error: msg })
        this.notifier?.(`生成失败：${msg}`, {
          label: '重试',
          onClick: () => this.retry(jobId),
        })
      }
    } finally {
      this.controllers.delete(jobId)
    }
  }

  private async finishSuccess(jobId: string, blob: Blob) {
    const job = this.jobs.get(jobId)
    const editor = this.editor
    if (!job || !editor) throw new Error('任务状态丢失或编辑器未就绪')

    // 结果转 data URL 与解码尺寸并行，减少大图生成后的本地等待。
    const [dataUrl, loaded] = await Promise.all([blobToDataUrl(blob), loadImageFromBlob(blob)])
    const naturalW = loaded.width
    const naturalH = loaded.height
    loaded.cleanup()

    const card = editor.getShape(job.shapeId)
    const cardBox =
      card && card.type === 'ai-placeholder'
        ? {
            x: card.x,
            y: card.y,
            w: (card.props as { w: number }).w,
            h: (card.props as { h: number }).h,
          }
        : job.origin

    if (!cardBox) throw new Error('占位卡片已被删除，生成结果无法放置')

    const scale = Math.min(cardBox.w / naturalW, cardBox.h / naturalH)
    const w = Math.max(1, Math.round(naturalW * scale))
    const h = Math.max(1, Math.round(naturalH * scale))
    const x = cardBox.x + (cardBox.w - w) / 2
    const y = cardBox.y + (cardBox.h - h) / 2

    const mime =
      blob.type || (dataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png')
    const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
    const assetId = AssetRecordType.createId()
    const asset = AssetRecordType.create({
      id: assetId,
      type: 'image',
      props: {
        name: `${job.prompt.trim().slice(0, 24) || 'AI 生成'}.${ext}`,
        src: dataUrl,
        w: naturalW,
        h: naturalH,
        mimeType: mime,
        isAnimated: false,
      },
    })
    const newShapeId = createShapeId()
    const wasSelected =
      Boolean(card) && editor.getSelectedShapeIds().includes(job.shapeId)

    editor.run(() => {
      editor.createAssets([asset])
      editor.createShape({
        id: newShapeId,
        type: 'image',
        x,
        y,
        props: { assetId, w, h },
        meta: {
          aiGenerate: {
            prompt: job.prompt,
            refs: job.refs,
            aspectRatio: job.settings.aspectRatio,
            quality: job.settings.quality,
            model: job.settings.model,
            createdAt: Date.now(),
          },
        },
      })
      if (card) editor.deleteShapes([job.shapeId])
    })

    if (wasSelected) editor.select(newShapeId)

    const finishedAt = Date.now()
    this.shapeToJob.delete(job.shapeId)
    this.jobs.set(jobId, {
      ...job,
      status: 'succeeded',
      finishedAt,
      newShapeId,
    })
    this.emit()

    // 成功任务已回写画布，释放其 references（结果 meta 中仍保留用于“生成同款”）
    this.pruneJobs()

    this.notifier?.('AI 图片生成完成', {
      label: '查看',
      onClick: () => {
        const e = this.editor
        if (!e) return
        e.select(newShapeId)
        const shape = e.getShape(newShapeId)
        const bounds = shape ? e.getShapePageBounds(shape) : undefined
        if (bounds) e.centerOnPoint(bounds.center, { animation: { duration: 200 } })
      },
    })
  }
}

export const aiJobManager = new AiJobManager()

/** 订阅某个占位符对应的生成任务（跨组件/选区存活的全局任务）。 */
export function useAiJobForShape(shapeId: TLShapeId): AiJob | null {
  useSyncExternalStore(aiJobManager.subscribe, aiJobManager.getVersion, aiJobManager.getVersion)
  return aiJobManager.getJobForShape(shapeId)
}
