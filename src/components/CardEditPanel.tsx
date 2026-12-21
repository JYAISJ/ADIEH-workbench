import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Editor, TLShapeId, useStateTracking } from 'tldraw'
import {
  Bookmark,
  Brush,
  Check,
  ChevronDown,
  ImagePlus,
  Loader2,
  MousePointerClick,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { AiPlaceholderShape } from '../shapes/aiPlaceholderShape'
import { aiJobManager, useAiJobForShape } from '../lib/aiJobs'
import { fetchModels } from '../lib/apiClient'
import { normalizeAspect, parseAspect, ratioFromSize, sizeForAspect } from '../lib/aspect'
import { filterImageModels } from '../lib/modelFilter'
import { PROMPT_PRESETS } from '../lib/promptPresets'
import {
  ApiQuality,
  ApiSettings,
  ASPECT_RATIO_OPTIONS,
  QUALITY_OPTIONS,
  loadApiSettings,
  loadModelList,
  qualityShortLabel,
  saveApiSettings,
  saveModelList,
} from '../lib/settings'
import { useDismiss } from '../lib/useDismiss'

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export default function CardEditPanel({
  editor,
  shapeId,
  onClose,
  onAnnotate,
  onPickFromCanvas,
  showToast,
  suspendDismiss = false,
}: {
  editor: Editor
  shapeId: TLShapeId
  onClose: () => void
  onAnnotate: (refIndex: number, imageSrc: string) => void
  onPickFromCanvas: () => void
  showToast: (msg: string) => void
  suspendDismiss?: boolean
}) {
  const [dragOver, setDragOver] = useState(false)
  const [genError, setGenError] = useState<string | null>(null)
  const [settings, setSettings] = useState<ApiSettings>(() => loadApiSettings())
  const [models, setModels] = useState<string[]>(() => loadModelList())
  const [ratioOpen, setRatioOpen] = useState(false)
  const [presetOpen, setPresetOpen] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const [selectedRef, setSelectedRef] = useState<number | null>(null)
  const [customW, setCustomW] = useState('1')
  const [customH, setCustomH] = useState('1')
  const [modelQuery, setModelQuery] = useState('')
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelError, setModelError] = useState<string | null>(null)

  const fileRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const ratioRef = useRef<HTMLDivElement>(null)
  const presetRef = useRef<HTMLDivElement>(null)
  const modelRef = useRef<HTMLDivElement>(null)
  const pendingAction = useRef<{ type: 'add' } | { type: 'replace'; index: number }>({ type: 'add' })

  const shape = useStateTracking('card-edit', () =>
    editor.getShape(shapeId) as AiPlaceholderShape | undefined
  )
  const job = useAiJobForShape(shapeId)
  const cardAspectValue = shape
    ? (shape.meta as { aspectRatio?: string }).aspectRatio ||
      ratioFromSize(shape.props.w, shape.props.h)
    : settings.aspectRatio

  // 点击空白 / Esc 关闭浮层与下拉
  useDismiss(!suspendDismiss, onClose, dialogRef)
  useDismiss(ratioOpen, () => setRatioOpen(false), ratioRef)
  useDismiss(presetOpen, () => setPresetOpen(false), presetRef)
  useDismiss(modelOpen, () => setModelOpen(false), modelRef)

  // 模型列表默认只显示生图模型，可通过「显示全部模型」关闭过滤
  const visibleModels = useMemo(
    () => filterImageModels(models, settings.showAllModels),
    [models, settings.showAllModels]
  )
  const modelOptions = useMemo(() => {
    const set = new Set<string>(visibleModels)
    if (settings.model) set.add(settings.model)
    return Array.from(set)
  }, [visibleModels, settings.model])

  const modelQueryLower = modelQuery.trim().toLowerCase()
  const filteredModelOptions = modelQueryLower
    ? modelOptions.filter((m) => m.toLowerCase().includes(modelQueryLower))
    : modelOptions

  // 打开时刷新一次 API 配置与模型列表
  useEffect(() => {
    setSettings(loadApiSettings())
    setModels(loadModelList())
  }, [shapeId])

  // 比例下拉打开时同步自定义宽高输入框
  useEffect(() => {
    if (!ratioOpen) return
    const p = parseAspect(cardAspectValue)
    if (p) {
      setCustomW(String(p.a))
      setCustomH(String(p.b))
    }
  }, [ratioOpen, cardAspectValue])

  // 占位卡片被删除 / 生成完成被替换后，自动关闭编辑面板（后台任务不受影响）
  useEffect(() => {
    if (!shape) onClose()
  }, [shape, onClose])

  if (!shape) return null
  const { prompt, refs } = shape.props
  const cardAspect = cardAspectValue
  const running = job?.status === 'running'

  const updateSettings = (patch: Partial<ApiSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveApiSettings(next)
      return next
    })
  }

  const updatePrompt = (value: string) => {
    editor.run(
      () => {
        editor.updateShape({ id: shapeId, type: 'ai-placeholder', props: { prompt: value } })
      },
      { history: 'ignore' }
    )
  }

  const applyFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (list.length === 0) {
      setGenError('请选择图片文件（PNG / JPG / WebP / GIF）')
      return
    }
    try {
      const dataUrls = await Promise.all(list.map(fileToDataUrl))
      const action = pendingAction.current
      if (action.type === 'replace') {
        const next = [...refs]
        next[action.index] = dataUrls[0]
        editor.updateShape({ id: shapeId, type: 'ai-placeholder', props: { refs: next } })
      } else {
        editor.updateShape({
          id: shapeId,
          type: 'ai-placeholder',
          props: { refs: [...refs, ...dataUrls] },
        })
      }
      setGenError(null)
    } catch (err) {
      setGenError(`读取参考图失败：${err instanceof Error ? err.message : String(err)}`)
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
    const next = refs.filter((_, i) => i !== index)
    editor.updateShape({ id: shapeId, type: 'ai-placeholder', props: { refs: next } })
    setSelectedRef((cur) => {
      if (cur === null) return null
      if (cur === index) return null
      return cur > index ? cur - 1 : cur
    })
  }

  const handleRefreshModels = async () => {
    if (modelsLoading) return
    setModelsLoading(true)
    setModelError(null)
    try {
      const list = await fetchModels(loadApiSettings())
      setModels(list)
      saveModelList(list)
    } catch (err) {
      setModelError(err instanceof Error ? err.message : String(err))
    } finally {
      setModelsLoading(false)
    }
  }

  const addCustomModel = () => {
    const m = modelQuery.trim()
    if (!m) return
    const next = models.includes(m) ? models : [...models, m]
    setModels(next)
    saveModelList(next)
    updateSettings({ model: m })
    setModelQuery('')
    setModelOpen(false)
  }

  const applyCardAspect = (ratio: string) => {
    const p = parseAspect(ratio)
    if (!p) {
      setGenError('比例格式需为 宽:高，例如 16:9')
      return
    }
    const normalized = normalizeAspect(ratio)
    const area = shape.props.w * shape.props.h
    const { w, h } = sizeForAspect(normalized, area)
    const cx = shape.x + shape.props.w / 2
    const cy = shape.y + shape.props.h / 2
    editor.updateShape({
      id: shapeId,
      type: 'ai-placeholder',
      x: cx - w / 2,
      y: cy - h / 2,
      props: { w, h },
      meta: { ...shape.meta, aspectRatio: normalized } as typeof shape.meta,
    })
    updateSettings({ aspectRatio: normalized })
    setRatioOpen(false)
    setGenError(null)
  }

  const applyCustomRatio = () => {
    const a = Number(customW)
    const b = Number(customH)
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
      setGenError('自定义比例需为大于 0 的宽高，例如 5:4')
      return
    }
    applyCardAspect(`${Math.round(a)}:${Math.round(b)}`)
  }

  const handleGenerate = () => {
    if (running) return
    const api = loadApiSettings()
    if (!api.baseUrl.trim()) {
      setGenError('请先在右上角「API 设置」中填写 Base URL')
      return
    }
    if (!api.apiKey.trim()) {
      setGenError('请先在右上角「API 设置」中填写 API Key')
      return
    }
    if (!prompt.trim() && refs.length === 0) {
      setGenError('请先填写提示词，或添加至少一张参考图')
      return
    }

    setGenError(null)
    aiJobManager.submit({
      shapeId,
      prompt: prompt.trim(),
      refs,
      settings: { ...api, aspectRatio: cardAspect },
    })
    // 不 await、不关闭面板：任务已进入全局队列，关闭面板/切图层都不会取消
    showToast('已提交生成，关闭面板或切换图层都会在后台继续')
  }

  const chipBtn = (active: boolean) =>
    `h-8 rounded-lg text-xs transition-colors ${
      active ? 'bg-white/22 text-white' : 'bg-white/6 text-[#F5F7FA]/70 hover:bg-white/12 hover:text-white'
    }`

  return (
    <div
      ref={dialogRef}
      className={`fixed bottom-24 left-1/2 z-[700] w-[min(800px,94vw)] -translate-x-1/2 rounded-[28px] glass-strong p-3 transition-shadow ${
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

      {/* 参考图 + 提示词 */}
      <div className="flex items-start gap-3">
        <div className="flex shrink-0 flex-col gap-1.5">
          <div className="thin-scroll flex max-w-[360px] items-start gap-2 overflow-x-auto pb-0.5">
            {refs.map((src, i) => (
              <div
                key={i}
                className={`group relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-2xl border bg-black/40 transition-all ${
                  selectedRef === i ? 'border-white/80 ring-2 ring-white/50' : 'border-white/15'
                }`}
              >
                <img
                  src={src}
                  alt={`参考图 ${i + 1}`}
                  draggable={false}
                  onClick={() => {
                    if (selectedRef === i) onAnnotate(i, src)
                    else setSelectedRef(i)
                  }}
                  onDoubleClick={() => onAnnotate(i, src)}
                  className="h-full w-full cursor-pointer object-cover"
                  title="单击选中 · 再次点击或双击在图上标注"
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
              title="从本地上传参考图（可拖入）"
              className="flex h-[88px] w-[88px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] text-white/55 transition-colors hover:border-white/45 hover:text-white"
            >
              <ImagePlus className="h-5 w-5" />
              <span className="text-[11px]">{refs.length === 0 ? '参考图' : '本地上传'}</span>
            </button>

            <button
              type="button"
              onClick={onPickFromCanvas}
              title="从画布选择已有图片作为参考图"
              className="flex h-[88px] w-[88px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] text-white/55 transition-colors hover:border-white/45 hover:text-white"
            >
              <MousePointerClick className="h-5 w-5" />
              <span className="text-[11px]">从画布</span>
            </button>
          </div>

          {selectedRef !== null && refs[selectedRef] && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onAnnotate(selectedRef, refs[selectedRef])}
                className="flex h-7 items-center gap-1 rounded-lg bg-white/14 px-2.5 text-[11px] text-white transition-colors hover:bg-white/22"
              >
                <Brush className="h-3.5 w-3.5" />
                标注
              </button>
              <button
                type="button"
                onClick={() => pickReplace(selectedRef)}
                className="flex h-7 items-center gap-1 rounded-lg bg-white/14 px-2.5 text-[11px] text-white transition-colors hover:bg-white/22"
              >
                <Pencil className="h-3.5 w-3.5" />
                替换
              </button>
              <button
                type="button"
                onClick={() => removeRef(selectedRef)}
                className="flex h-7 items-center gap-1 rounded-lg bg-white/14 px-2.5 text-[11px] text-white transition-colors hover:bg-white/22"
              >
                <Trash2 className="h-3.5 w-3.5" />
                移除
              </button>
            </div>
          )}
          <p className="text-[10px] leading-relaxed text-white/35">
            单击参考图选中 · 再次点击 / 双击 / 点「标注」进入图上编辑 · 支持从画布选图
          </p>
        </div>

        <textarea
          value={prompt}
          onChange={(e) => updatePrompt(e.target.value)}
          placeholder="今天我们要创作什么"
          rows={3}
          spellCheck={false}
          className="thin-scroll min-h-[88px] flex-1 resize-none bg-transparent text-[15px] leading-relaxed text-white outline-none placeholder:text-white/35"
        />

        <button
          type="button"
          onClick={onClose}
          title="关闭"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 底部控制行：比例/分辨率 · 模型 · 生成 */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
        <div ref={ratioRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setRatioOpen((v) => !v)
              setModelOpen(false)
              setPresetOpen(false)
            }}
            className="flex h-9 items-center gap-1.5 rounded-full bg-white/8 px-3 text-xs text-white transition-colors hover:bg-white/14"
          >
            {cardAspect} · {qualityShortLabel(settings.quality)}
            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
          </button>

          <AnimatePresence>
            {ratioOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                className="glass-strong absolute bottom-full left-0 z-50 mb-2 w-72 rounded-2xl p-2.5"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="mb-1.5 px-1 text-[11px] text-white/50">画面比例</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ASPECT_RATIO_OPTIONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyCardAspect(r)}
                      className={chipBtn(cardAspect === r)}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="mb-1.5 mt-3 px-1 text-[11px] text-white/50">分辨率</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {QUALITY_OPTIONS.map((q) => (
                    <button
                      key={q.value}
                      type="button"
                      onClick={() => {
                        updateSettings({ quality: q.value as ApiQuality })
                        setRatioOpen(false)
                      }}
                      className={chipBtn(settings.quality === q.value)}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 border-t border-white/10 pt-2">
                  <div className="mb-1.5 px-1 text-[11px] text-white/50">
                    自定义比例（实时同步占位卡片）
                  </div>
                  <div className="flex items-center gap-1.5 px-1">
                    <input
                      inputMode="numeric"
                      value={customW}
                      onChange={(e) => setCustomW(e.target.value)}
                      className="h-7 w-16 rounded-md border border-white/10 bg-white/8 px-2 text-xs text-white outline-none"
                    />
                    <span className="text-white/45">:</span>
                    <input
                      inputMode="numeric"
                      value={customH}
                      onChange={(e) => setCustomH(e.target.value)}
                      className="h-7 w-16 rounded-md border border-white/10 bg-white/8 px-2 text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={applyCustomRatio}
                      className="ml-auto h-7 rounded-md bg-white/16 px-3 text-[11px] font-medium text-white transition-colors hover:bg-white/26"
                    >
                      应用
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div ref={presetRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setPresetOpen((v) => !v)
              setRatioOpen(false)
              setModelOpen(false)
            }}
            title="选择预制的提示词方案"
            className="flex h-9 items-center gap-1.5 rounded-full bg-white/8 px-3 text-xs text-white transition-colors hover:bg-white/14"
          >
            <Bookmark className="h-3.5 w-3.5 opacity-70" />
            预制方案
            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
          </button>

          <AnimatePresence>
            {presetOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                className="glass-strong absolute bottom-full left-0 z-50 mb-2 w-80 rounded-2xl p-1.5"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="mb-1 flex items-center justify-between px-2.5 py-1.5 text-[11px] text-white/50">
                  <span>预制方案</span>
                  <span>{PROMPT_PRESETS.length} 个</span>
                </div>
                <div className="thin-scroll max-h-72 overflow-y-auto">
                  {PROMPT_PRESETS.map((preset, index) => {
                    const preview = preset.prompt
                    return (
                      <button
                        key={`${preset.title}-${index}`}
                        type="button"
                        title={preset.prompt}
                        onClick={() => {
                          updatePrompt(preset.prompt)
                          setPresetOpen(false)
                          setGenError(null)
                        }}
                        className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/10"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-white">
                            {preset.title}
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-[10px] leading-relaxed text-white/40">
                            {preview}
                          </span>
                        </span>
                        {prompt === preset.prompt && (
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/70" />
                        )}
                      </button>
                    )
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        </div>

        <div className="flex items-center gap-2">
          <div ref={modelRef} className="relative">
            <button
              type="button"
              onClick={() => {
                const next = !modelOpen
                setModelOpen(next)
                setRatioOpen(false)
                setPresetOpen(false)
                if (next) setModelQuery('')
                if (next && models.length === 0 && !modelsLoading) {
                  const api = loadApiSettings()
                  if (api.baseUrl.trim() && api.apiKey.trim()) void handleRefreshModels()
                }
              }}
              className="flex h-9 max-w-[240px] items-center gap-2 rounded-full bg-white/8 px-3 text-xs text-white transition-colors hover:bg-white/14"
            >
              <Sparkles className="h-3.5 w-3.5 opacity-70" />
              <span className="truncate">{settings.model || '选择模型'}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </button>

            <AnimatePresence>
              {modelOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                  className="glass-strong absolute bottom-full right-0 z-50 mb-2 w-72 rounded-2xl p-1.5"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div className="mb-1 flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2">
                    <Search className="h-3.5 w-3.5 shrink-0 text-white/40" />
                    <input
                      value={modelQuery}
                      onChange={(e) => setModelQuery(e.target.value)}
                      placeholder={`搜索 ${visibleModels.length} 个模型，或输入模型名`}
                      spellCheck={false}
                      autoFocus
                      className="h-8 w-full bg-transparent text-xs text-white outline-none placeholder:text-white/30"
                    />
                    <button
                      type="button"
                      title="从 API 重新拉取模型列表"
                      onClick={() => void handleRefreshModels()}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white"
                    >
                      {modelsLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {modelError && (
                    <p className="mx-1 mb-1 rounded-md bg-red-500/10 px-2 py-1.5 text-[11px] leading-relaxed text-red-300">
                      {modelError}
                    </p>
                  )}

                  <div className="thin-scroll max-h-64 overflow-y-auto">
                    {models.length === 0 && !modelsLoading && (
                      <div className="px-2.5 py-2 text-[11px] leading-relaxed text-white/50">
                        还没有模型列表：点右上刷新从 API 拉取，或直接输入模型名后点「使用」。
                      </div>
                    )}
                    {models.length > 0 && !settings.showAllModels && visibleModels.length === 0 && (
                      <div className="px-2.5 py-2 text-[11px] leading-relaxed text-white/50">
                        当前 API 返回的模型里没有识别到生图模型，可勾选下方「显示全部模型」。
                      </div>
                    )}
                    {filteredModelOptions.length === 0 && models.length > 0 && (
                      <div className="px-2.5 py-2 text-[11px] leading-relaxed text-white/50">
                        没有匹配的模型。
                      </div>
                    )}
                    {filteredModelOptions.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          updateSettings({ model: m })
                          setModelOpen(false)
                        }}
                        className={`flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs transition-colors ${
                          settings.model === m
                            ? 'bg-white/16 text-white'
                            : 'text-[#F5F7FA]/80 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">{m}</span>
                        {settings.model === m && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    ))}
                  </div>

                  {modelQuery.trim() && !modelOptions.includes(modelQuery.trim()) && (
                    <button
                      type="button"
                      onClick={addCustomModel}
                      className="mt-1 flex h-9 w-full items-center gap-1.5 rounded-lg bg-white/12 px-2.5 text-left text-xs text-white transition-colors hover:bg-white/20"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">使用模型「{modelQuery.trim()}」</span>
                    </button>
                  )}

                  <label className="mt-1 flex cursor-pointer items-start gap-2 border-t border-white/10 px-2 py-1.5 text-[11px] leading-relaxed text-white/60">
                    <input
                      type="checkbox"
                      checked={settings.showAllModels}
                      onChange={(e) => updateSettings({ showAllModels: e.target.checked })}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-white"
                    />
                    <span>显示全部模型（含对话 / 向量 / 语音等）</span>
                  </label>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {running && job && (
            <button
              type="button"
              onClick={() => aiJobManager.cancel(job.id)}
              className="flex h-9 items-center rounded-full bg-white/10 px-3 text-xs text-white transition-colors hover:bg-white/18"
            >
              取消
            </button>
          )}
          <button
            type="button"
            onClick={handleGenerate}
            disabled={running}
            className="flex h-9 items-center gap-2 rounded-full bg-white/90 px-4 text-sm font-semibold text-black transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {running ? '生成中…' : '生成'}
          </button>
        </div>
      </div>

      {job?.status === 'running' && (
        <p className="mt-2 rounded-xl bg-white/6 px-3 py-2 text-[11px] leading-relaxed text-white/60">
          正在后台生成… 关闭面板、切换图层或选择其他元素都不会取消，可在占位卡片上点「取消」。
        </p>
      )}
      {job?.status === 'failed' && (
        <p className="mt-2 rounded-xl bg-red-500/15 px-3 py-2 text-xs leading-relaxed text-red-300">
          上次生成失败：{job.error}
        </p>
      )}
      {job?.status === 'cancelled' && (
        <p className="mt-2 rounded-xl bg-white/6 px-3 py-2 text-xs leading-relaxed text-white/60">
          已取消生成，可修改后重新提交。
        </p>
      )}

      {genError && (
        <p className="mt-2 rounded-xl bg-red-500/15 px-3 py-2 text-xs leading-relaxed text-red-300">
          {genError}
        </p>
      )}
    </div>
  )
}
