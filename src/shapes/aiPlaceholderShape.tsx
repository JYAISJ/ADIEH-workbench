import {
  BaseBoxShapeUtil,
  Editor,
  HTMLContainer,
  RecordProps,
  T,
  TLShape,
  TLShapeId,
  createShapeId,
  useEditor,
} from 'tldraw'
import { createContext, useContext, useEffect, useRef } from 'react'
import { ImagePlus, Loader2, Sparkles } from 'lucide-react'
import { aiJobManager, useAiJobForShape } from '../lib/aiJobs'
import { ratioFromSize, sizeForAspect } from '../lib/aspect'

const AI_PLACEHOLDER_TYPE = 'ai-placeholder' as const

// 把自定义 shape 类型注册进 tldraw 的 schema 类型系统
declare module '@tldraw/tlschema' {
  export interface TLGlobalShapePropsMap {
    [AI_PLACEHOLDER_TYPE]: { prompt: string; refs: string[]; w: number; h: number }
  }
}

export type AiPlaceholderShape = TLShape<typeof AI_PLACEHOLDER_TYPE>

export const CardEditContext = createContext<{ openCard: (id: TLShapeId) => void }>({
  openCard: () => {},
})

class AiPlaceholderShapeUtil extends BaseBoxShapeUtil<AiPlaceholderShape> {
  static override type = AI_PLACEHOLDER_TYPE
  static override props: RecordProps<AiPlaceholderShape> = {
    prompt: T.string,
    refs: T.arrayOf(T.string),
    w: T.number,
    h: T.number,
  }

  override getDefaultProps(): AiPlaceholderShape['props'] {
    return { prompt: '', refs: [], w: 200, h: 200 }
  }

  /** 比例锁定：允许自由缩放，但始终锁定宽高比，避免手动拉伸破坏所选比例。 */
  override isAspectRatioLocked(): boolean {
    return true
  }

  override component(shape: AiPlaceholderShape) {
    return <AiPlaceholderComponent shape={shape} />
  }

  override getIndicatorPath(shape: AiPlaceholderShape): Path2D {
    const path = new Path2D()
    path.rect(0, 0, shape.props.w, shape.props.h)
    return path
  }
}

function AiPlaceholderComponent({ shape }: { shape: AiPlaceholderShape }) {
  const editor = useEditor()
  const { openCard } = useContext(CardEditContext)
  const downRef = useRef<{ x: number; y: number } | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  const job = useAiJobForShape(shape.id)

  // tldraw 会在 pointerdown 时 setPointerCapture，导致 click 不会落到方块上；
  // 因此用 window 级 pointerup + 位移判断来识别“点击”（拖动仍然交给 tldraw）。
  const handlePointerDown = (e: React.PointerEvent) => {
    downRef.current = { x: e.clientX, y: e.clientY }
    cleanupRef.current?.()

    let done = false
    const cleanup = () => {
      if (done) return
      done = true
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      if (cleanupRef.current === cleanup) cleanupRef.current = null
    }
    const onCancel = () => {
      cleanup()
      downRef.current = null
    }
    const onUp = (ev: PointerEvent) => {
      cleanup()
      const d = downRef.current
      downRef.current = null
      if (!d) return
      if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) {
        editor.select(shape.id)
        openCard(shape.id)
      }
    }

    cleanupRef.current = cleanup
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
  }

  useEffect(() => () => cleanupRef.current?.(), [])

  const { prompt, refs } = shape.props
  const firstLine = prompt.trim().split('\n').filter(Boolean).slice(0, 2).join(' ')
  const summary = firstLine.length > 44 ? firstLine.slice(0, 44) + '…' : firstLine
  const aspectRatio =
    (shape.meta as { aspectRatio?: string }).aspectRatio ||
    ratioFromSize(shape.props.w, shape.props.h)

  return (
    <HTMLContainer>
      <div
        onPointerDown={handlePointerDown}
        className="pointer-events-auto relative flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-white/30 bg-[rgba(14,16,20,0.78)] p-3 text-center backdrop-blur-sm transition-colors hover:border-white/55"
      >
        {refs.length > 0 ? (
          <div className="flex -space-x-2">
            {refs.slice(0, 3).map((src, i) => (
              <img
                key={i}
                src={src}
                alt=""
                draggable={false}
                className="h-10 w-10 rounded-lg border border-white/25 object-cover"
              />
            ))}
          </div>
        ) : (
          <ImagePlus className="h-7 w-7 text-white/55" />
        )}

        <div className="flex items-center gap-1.5 text-[#F5F7FA]">
          <Sparkles className="h-3.5 w-3.5 text-white/70" />
          <span className="text-xs font-medium">AI 生成</span>
        </div>

        {summary ? (
          <p className="line-clamp-2 max-w-full text-[11px] leading-relaxed text-[#F5F7FA]/65">{summary}</p>
        ) : (
          <p className="text-[11px] leading-relaxed text-[#F5F7FA]/40">点击填写提示词与参考图</p>
        )}

        <span className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-black/45 px-1 text-[9px] leading-4 text-white/55">
          {aspectRatio}
        </span>

        {job?.status === 'running' && (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-black/60 p-2 text-center">
            <div className="flex items-center gap-1.5 text-[11px] text-white/90">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>图片生成中，请稍候…</span>
            </div>
            <span className="text-[10px] leading-relaxed text-white/45">
              完成后自动替换 · 长时间未返回可取消
            </span>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation()
                e.preventDefault()
                aiJobManager.cancel(job.id)
              }}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto rounded-full bg-white/15 px-2.5 py-1 text-[10px] text-white transition-colors hover:bg-white/25"
            >
              取消
            </button>
          </div>
        )}

        {job?.status === 'failed' && (
          <div className="pointer-events-none absolute inset-x-1.5 top-1.5 z-10 rounded-lg bg-red-500/70 px-1.5 py-1 text-[10px] leading-snug text-white">
            生成失败，点击查看原因
          </div>
        )}
        {job?.status === 'cancelled' && (
          <div className="pointer-events-none absolute inset-x-1.5 top-1.5 z-10 rounded-lg bg-black/65 px-1.5 py-1 text-[10px] text-white/70">
            已取消，点击重新生成
          </div>
        )}
      </div>
    </HTMLContainer>
  )
}

export const aiPlaceholderShapeUtils = [AiPlaceholderShapeUtil]

export interface CreateAiPlaceholderOptions {
  prompt?: string
  refs?: string[]
  aspectRatio?: string
  x?: number
  y?: number
  w?: number
  h?: number
  select?: boolean
}

/** 在当前视口中心生成一个「待 AI 生成」占位卡片，返回其 shape id。 */
export function createAiPlaceholder(
  editor: Editor,
  options: CreateAiPlaceholderOptions = {}
): TLShapeId {
  const aspectRatio = options.aspectRatio || '1:1'
  const size =
    options.w && options.h
      ? { w: options.w, h: options.h }
      : sizeForAspect(aspectRatio, 40000)
  const center = editor.getViewportPageBounds().center
  const x = options.x ?? center.x - size.w / 2
  const y = options.y ?? center.y - size.h / 2
  const id = createShapeId()
  editor.createShape({
    id,
    type: AI_PLACEHOLDER_TYPE,
    x,
    y,
    props: { prompt: options.prompt ?? '', refs: options.refs ?? [], w: size.w, h: size.h },
    meta: { aspectRatio },
  })
  if (options.select !== false) editor.select(id)
  return id
}
