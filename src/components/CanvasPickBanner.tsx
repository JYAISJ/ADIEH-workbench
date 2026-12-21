import { useEffect, useRef } from 'react'
import { Editor, TLImageShape, TLShapeId, useStateTracking } from 'tldraw'
import { Check, ImageDown, X } from 'lucide-react'
import { AiPlaceholderShape } from '../shapes/aiPlaceholderShape'
import { urlToDataUrl } from '../lib/imageData'

/**
 * 画布选图模式：点击画布上的图片，把它作为参考图追加到指定 AI 卡片。
 * 可连续点击多张；点「完成」或按 Esc 结束并回到创作浮层。
 */
export default function CanvasPickBanner({
  editor,
  cardId,
  onDone,
}: {
  editor: Editor
  cardId: TLShapeId
  onDone: () => void
}) {
  const selected = useStateTracking('pick-selected', () => editor.getSelectedShapes())
  const busyRef = useRef(false)

  useEffect(() => {
    if (busyRef.current) return
    const img = selected.find((s) => s.type === 'image') as TLImageShape | undefined
    if (!img) return
    const assetId = img.props.assetId
    if (!assetId) return

    busyRef.current = true
    ;(async () => {
      try {
        const url = await editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true })
        if (url) {
          const dataUrl = await urlToDataUrl(url)
          const card = editor.getShape(cardId) as AiPlaceholderShape | undefined
          if (card) {
            editor.updateShape({
              id: cardId,
              type: 'ai-placeholder',
              props: { refs: [...card.props.refs, dataUrl] },
            })
          }
        }
      } catch (err) {
        console.error('从画布添加参考图失败:', err)
      } finally {
        editor.selectNone()
        busyRef.current = false
      }
    })()
  }, [selected, editor, cardId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDone])

  return (
    <div className="glass-strong pointer-events-auto fixed left-1/2 top-5 z-[900] flex -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-2.5 text-sm text-white">
      <ImageDown className="h-4 w-4 shrink-0 text-white/80" />
      <span className="whitespace-nowrap">
        从画布选择参考图：点击画布上的图片即可添加，可连续选择
      </span>
      <button
        type="button"
        onClick={onDone}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/14 px-3 text-xs font-medium text-white transition-colors hover:bg-white/24"
      >
        <Check className="h-3.5 w-3.5" />
        完成
      </button>
      <button
        type="button"
        onClick={onDone}
        title="结束选择 (Esc)"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/12 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
