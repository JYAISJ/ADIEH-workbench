import { useEffect, useRef, useState } from 'react'
import { Editor, TLShapeId, useStateTracking } from 'tldraw'
import { ImagePlus, Sparkles, X } from 'lucide-react'
import { AiGenerateMeta, aiJobManager } from '../lib/aiJobs'
import { createAiPlaceholder } from '../shapes/aiPlaceholderShape'
import { sizeForAspect } from '../lib/aspect'
import { loadApiSettings, qualityShortLabel } from '../lib/settings'
import { useDismiss } from '../lib/useDismiss'

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/**
 * 「生成同款」轻量面板：回填生成图保存的 prompt 与参考图，
 * 可继续上传/替换/删除参考图，一键再次提交（复用当前 API 配置）。
 */
export default function GenerateSamePanel({
  editor,
  sourceShapeId,
  onClose,
  showToast,
}: {
  editor: Editor
  sourceShapeId: TLShapeId
  onClose: () => void
  showToast: (msg: string) => void
}) {
  const sourceShape = useStateTracking('generate-same-source', () =>
    editor.getShape(sourceShapeId)
  )
  const sourceMeta =
    sourceShape && sourceShape.type === 'image'
      ? (sourceShape.meta as { aiGenerate?: AiGenerateMeta }).aiGenerate
      : undefined

  const [settings] = useState(() => loadApiSettings())
  const [prompt, setPrompt] = useState(() => {
    const s = editor.getShape(sourceShapeId)
    if (s && s.type === 'image') {
      const m = (s.meta as { aiGenerate?: AiGenerateMeta }).aiGenerate
      if (m) return m.prompt
    }
    return ''
  })
  const [refs, setRefs] = useState<string[]>(() => {
    const s = editor.getShape(sourceShapeId)
    if (s && s.type === 'image') {
      const m = (s.meta as { aiGenerate?: AiGenerateMeta }).aiGenerate
      if (m) return [...m.refs]
    }
    return []
  })
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const pendingAction = useRef<{ type: 'add' } | { type: 'replace'; index: number }>({
    type: 'add',
  })

  useDismiss(true, onClose, panelRef)

  useEffect(() => {
    if (!sourceShape) onClose()
  }, [sourceShape, onClose])

  const applyFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (list.length === 0) {
      setError('请选择图片文件（PNG / JPG / WebP / GIF）')
      return
    }
    try {
      const dataUrls = await Promise.all(list.map(fileToDataUrl))
      const action = pendingAction.current
      if (action.type === 'replace') {
        setRefs((prev) => {
          const next = [...prev]
          next[action.index] = dataUrls[0]
          return next
        })
      } else {
        setRefs((prev) => [...prev, ...dataUrls])
      }
      setError(null)
    } catch (err) {
      setError(`读取参考图失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const pickAdd = () => {
    pendingAction.current = { type: 'add' }
    fileRef.current?.click()
  }

  const pickReplace = (index: number) => {
    pendingAction.current = { type: 'replace', index }
    fileRef.current?.click()
  }

  const removeRef = (index: number) => {
    setRefs((prev) => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = () => {
    const api = loadApiSettings()
    if (!api.baseUrl.trim()) {
      setError('请先在右上角「API 设置」中填写 Base URL')
      return
    }
    if (!api.apiKey.trim()) {
      setError('请先在右上角「API 设置」中填写 API Key')
      return
    }
    if (!prompt.trim() && refs.length === 0) {
      setError('请填写提示词，或至少保留一张参考图')
      return
    }

    const aspectRatio = sourceMeta?.aspectRatio || api.aspectRatio
    const { w, h } = sizeForAspect(aspectRatio, 40000)
    const bounds = sourceShape ? editor.getShapePageBounds(sourceShape) : undefined
    const center = editor.getViewportPageBounds().center
    const x = bounds ? bounds.x + bounds.width + 48 : center.x - w / 2
    const y = bounds ? bounds.y : center.y - h / 2

    const newId = createAiPlaceholder(editor, {
      prompt: prompt.trim(),
      refs: [...refs],
      aspectRatio,
      x,
      y,
      w,
      h,
      select: true,
    })
    aiJobManager.submit({
      shapeId: newId,
      prompt: prompt.trim(),
      refs: [...refs],
      settings: { ...api, aspectRatio },
    })
    editor.centerOnPoint({ x: x + w / 2, y: y + h / 2 }, { animation: { duration: 200 } })
    showToast('已提交生成同款，关闭面板或切换图层都不会取消')
    onClose()
  }

  return (
    <div
      ref={panelRef}
      className={`fixed bottom-24 left-1/2 z-[700] w-[min(720px,94vw)] -translate-x-1/2 rounded-[28px] glass-strong p-3 transition-shadow ${
        dragOver ? 'ring-1 ring-white/40' : ''
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setDragOver(false)
        void applyFiles(e.dataTransfer.files)
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        onChange={(e) => {
          void applyFiles(e.target.files ?? [])
          e.target.value = ''
        }}
      />

      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-medium text-white">
          <Sparkles className="h-3.5 w-3.5 text-white/70" />
          生成同款
          <span className="ml-1 text-[10px] font-normal text-white/40">
            已回填提示词与参考图，可继续修改
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          title="关闭"
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-start gap-3">
        <div className="thin-scroll flex max-w-[360px] shrink-0 items-start gap-2 overflow-x-auto pb-0.5">
          {refs.map((src, i) => (
            <div
              key={i}
              className="group relative h-[80px] w-[80px] shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40"
            >
              <img
                src={src}
                alt={`参考图 ${i + 1}`}
                draggable={false}
                onClick={() => pickReplace(i)}
                title="点击替换参考图"
                className="h-full w-full cursor-pointer object-cover"
              />
              <button
                type="button"
                title="移除参考图"
                onClick={(e) => {
                  e.stopPropagation()
                  removeRef(i)
                }}
                className="absolute right-1 top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white/85 hover:text-white group-hover:flex"
              >
                <X className="h-3 w-3" />
              </button>
              <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/55 px-1 text-[10px] text-white/75">
                {i + 1}
              </span>
            </div>
          ))}
          <button
            type="button"
            onClick={pickAdd}
            title="继续上传参考图（可拖入）"
            className="flex h-[80px] w-[80px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] text-white/55 transition-colors hover:border-white/45 hover:text-white"
          >
            <ImagePlus className="h-5 w-5" />
            <span className="text-[11px]">{refs.length === 0 ? '参考图' : '添加'}</span>
          </button>
        </div>

        <textarea
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value)
            setError(null)
          }}
          placeholder="今天我们要创作什么"
          rows={3}
          spellCheck={false}
          className="thin-scroll min-h-[80px] flex-1 resize-none bg-transparent text-[15px] leading-relaxed text-white outline-none placeholder:text-white/35"
        />
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-white/45">
          <span className="truncate">
            {settings.model || '未选择模型'} · {qualityShortLabel(settings.quality)} ·{' '}
            {sourceMeta?.aspectRatio || settings.aspectRatio}
          </span>
          <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-white/50">
            复用当前 API 配置
          </span>
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-full bg-white/10 px-4 text-xs text-white transition-colors hover:bg-white/18"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="flex h-9 items-center gap-2 rounded-full bg-white/90 px-4 text-sm font-semibold text-black transition-colors hover:bg-white"
          >
            <Sparkles className="h-4 w-4" />
            生成同款
          </button>
        </div>
      </div>

      {error && (
        <p className="mt-2 rounded-xl bg-red-500/15 px-3 py-2 text-xs leading-relaxed text-red-300">
          {error}
        </p>
      )}
    </div>
  )
}
