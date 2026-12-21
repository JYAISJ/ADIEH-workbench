import { useEffect } from 'react'
import { Editor, useStateTracking } from 'tldraw'
import { Download, Maximize, Redo2, Undo2 } from 'lucide-react'
import { exportCanvasImage } from '../lib/exportImage'

export default function ZoomControl({
  editor,
  showToast,
}: {
  editor: Editor
  showToast: (msg: string) => void
}) {
  const zoom = useStateTracking('zoom-level', () => editor.getZoomLevel())
  const canUndo = useStateTracking('can-undo', () => editor.canUndo())
  const canRedo = useStateTracking('can-redo', () => editor.canRedo())
  const pct = Math.round(zoom * 100)

  const zoomToFit = () => editor.zoomToFit({ animation: { duration: 260 } })
  const resetZoom = () => editor.resetZoom(undefined, { animation: { duration: 220 } })

  const handleExportCanvas = async () => {
    try {
      await exportCanvasImage(editor, 'png')
      showToast('画布已导出为 PNG')
    } catch (err) {
      showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && e.code === 'Digit1') {
        e.preventDefault()
        editor.zoomToFit({ animation: { duration: 260 } })
      }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [editor])

  const iconBtn =
    'flex h-7 w-7 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent'

  return (
    <div className="absolute bottom-4 right-4 z-[600]">
      <div className="glass flex items-center gap-1 rounded-xl px-1.5 py-1">
        <button
          type="button"
          onClick={() => editor.undo()}
          disabled={!canUndo}
          title="撤销 (Ctrl/Cmd+Z)"
          onPointerDown={(e) => e.stopPropagation()}
          className={iconBtn}
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.redo()}
          disabled={!canRedo}
          title="重做 (Ctrl/Cmd+Shift+Z)"
          onPointerDown={(e) => e.stopPropagation()}
          className={iconBtn}
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <span className="mx-0.5 h-5 w-px bg-white/12" />

        <button
          type="button"
          onClick={() => void handleExportCanvas()}
          title="导出整张画布 (PNG)"
          onPointerDown={(e) => e.stopPropagation()}
          className={iconBtn}
        >
          <Download className="h-4 w-4" />
        </button>

        <span className="mx-0.5 h-5 w-px bg-white/12" />

        <button
          type="button"
          onDoubleClick={resetZoom}
          title="双击重置 100%"
          onPointerDown={(e) => e.stopPropagation()}
          className="min-w-[46px] select-none rounded-lg px-1.5 py-1 text-center text-xs font-medium tabular-nums text-white/85 transition-colors hover:bg-white/10 hover:text-white"
        >
          {pct}%
        </button>
        <button
          type="button"
          onClick={zoomToFit}
          title="适应屏幕 / 居中 (Shift+1)"
          onPointerDown={(e) => e.stopPropagation()}
          className={iconBtn}
        >
          <Maximize className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
