import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Editor, TLImageShape, TLShape, TLShapeId, Tldraw } from 'tldraw'
import { AlertTriangle, Loader2 } from 'lucide-react'
import AnnotationModal from './components/AnnotationModal'
import ApiSettingsPanel from './components/ApiSettingsPanel'
import BackgroundPicker from './components/BackgroundPicker'
import CanvasPickBanner from './components/CanvasPickBanner'
import CardEditPanel from './components/CardEditPanel'
import ColorDrawer from './components/ColorDrawer'
import FloatingToolbar from './components/FloatingToolbar'
import GenerateSamePanel from './components/GenerateSamePanel'
import LayersPanel from './components/LayersPanel'
import ProjectLibrary from './components/ProjectLibrary'
import Toolbar from './components/Toolbar'
import TopLeftNav from './components/TopLeftNav'
import ZoomControl from './components/ZoomControl'
import { aiJobManager } from './lib/aiJobs'
import { removeBackgroundViaApi } from './lib/apiClient'
import { getShapeImageBlob, insertCutoutShape, removeBackgroundFromShape } from './lib/backgroundRemoval'
import { getShapeLabel } from './lib/canvas'
import { isLightColor, loadApiSettings, loadBackground, saveBackground } from './lib/settings'
import {
  AiPlaceholderShape,
  CardEditContext,
  aiPlaceholderShapeUtils,
  createAiPlaceholder,
} from './shapes/aiPlaceholderShape'

function getShapeVisibility(shape: TLShape) {
  return (shape.meta as { hidden?: boolean }).hidden ? 'hidden' : 'inherit'
}

type RemoveMode = 'local' | 'api'

interface ToastState {
  msg: string
  action?: { label: string; onClick: () => void }
}

export default function App() {
  const [editor, setEditor] = useState<Editor | null>(null)
  const [background, setBackground] = useState<string>(() => loadBackground())
  const [layersOpen, setLayersOpen] = useState(false)
  const [colorDrawerOpen, setColorDrawerOpen] = useState(false)
  const [removal, setRemoval] = useState<{ mode: RemoveMode; percent: number | null } | null>(null)
  const [projectsOpen, setProjectsOpen] = useState(false)
  const [generateSameSourceId, setGenerateSameSourceId] = useState<TLShapeId | null>(null)
  const [removalError, setRemovalError] = useState<{
    shapeId: TLShapeId
    mode: RemoveMode
    message: string
  } | null>(null)
  const [editingCardId, setEditingCardId] = useState<TLShapeId | null>(null)
  const [pickingCardId, setPickingCardId] = useState<TLShapeId | null>(null)
  const [annotating, setAnnotating] = useState<{
    shapeId: TLShapeId
    refIndex: number
    imageSrc: string
  } | null>(null)

  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<number | null>(null)

  const showToast = useCallback((msg: string, action?: ToastState['action']) => {
    setToast({ msg, action })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), action ? 6000 : 2400)
  }, [])

  // AI 生成任务生命周期在全局管理器里；这里只负责挂载 editor 与全局提示
  useEffect(() => {
    aiJobManager.setNotifier(showToast)
  }, [showToast])

  useEffect(() => {
    if (editor) aiJobManager.attach(editor)
  }, [editor])

  const handleMount = useCallback((e: Editor) => {
    setEditor(e)
  }, [])

  const changeBackground = useCallback((color: string) => {
    setBackground(color)
    saveBackground(color)
  }, [])

  const handleRemoveBackground = useCallback(
    async (shapeId: TLShapeId, mode: RemoveMode) => {
      if (!editor || removal) return
      const shape = editor.getShape(shapeId)
      if (!shape || shape.type !== 'image') return

      setRemovalError(null)
      setRemoval({ mode, percent: mode === 'local' ? 0 : null })

      try {
        if (mode === 'local') {
          await removeBackgroundFromShape(editor, shape as TLImageShape, (percent) =>
            setRemoval({ mode, percent })
          )
        } else {
          const settings = loadApiSettings()
          if (!settings.apiKey.trim()) {
            throw new Error('未配置 API Key，请在右上角「API 设置」中填写')
          }
          const { blob } = await getShapeImageBlob(editor, shape as TLImageShape)
          const result = await removeBackgroundViaApi(settings, blob, getShapeLabel(editor, shape))
          await insertCutoutShape(editor, shape as TLImageShape, result, '-去底')
        }
        setRemovalError(null)
        showToast('抠图完成，已在原图右侧生成，原图保留；可 Ctrl/Cmd + Z 撤销')
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.error('抠图失败:', err)
        setRemovalError({ shapeId, mode, message: msg })
        showToast('抠图失败，已显示原因与重试选项')
      } finally {
        setRemoval(null)
      }
    },
    [editor, removal, showToast]
  )

  const handleRemovalAction = (mode: RemoveMode) => {
    if (!removalError) return
    const { shapeId } = removalError
    setRemovalError(null)
    void handleRemoveBackground(shapeId, mode)
  }

  const colorScheme = useMemo(() => (isLightColor(background) ? 'light' : 'dark'), [background])

  const cardEditValue = useMemo(() => ({ openCard: (id: TLShapeId) => setEditingCardId(id) }), [])

  const addAiCard = useCallback(() => {
    if (!editor) return
    // 只在画布中心生成占位小方块；点击方块再打开创作浮层
    createAiPlaceholder(editor, { aspectRatio: loadApiSettings().aspectRatio })
  }, [editor])

  const startCanvasPick = useCallback(() => {
    if (!editor || !editingCardId) return
    const id = editingCardId
    setEditingCardId(null)
    setPickingCardId(id)
    editor.selectNone()
  }, [editor, editingCardId])

  const finishCanvasPick = useCallback(() => {
    const id = pickingCardId
    setPickingCardId(null)
    if (id) setEditingCardId(id)
  }, [pickingCardId])

  const handleAnnotationSave = useCallback(
    (dataUrl: string) => {
      if (!editor || !annotating) return
      const shape = editor.getShape(annotating.shapeId)
      if (!shape || shape.type !== 'ai-placeholder') return
      const refs = [...(shape.props as AiPlaceholderShape['props']).refs]
      refs[annotating.refIndex] = dataUrl
      editor.updateShape({ id: annotating.shapeId, type: 'ai-placeholder', props: { refs } })
      setAnnotating(null)
    },
    [editor, annotating]
  )

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-[#0d0d0d]"
      style={{ '--jyai-canvas-bg': background } as CSSProperties}
    >
      <CardEditContext.Provider value={cardEditValue}>
        <Tldraw
          hideUi
          persistenceKey="jyai-canvas-v1"
          colorScheme={colorScheme}
          getShapeVisibility={getShapeVisibility}
          onMount={handleMount}
          shapeUtils={aiPlaceholderShapeUtils}
        />
      </CardEditContext.Provider>

      {editor && (
        <>
          <FloatingToolbar
            editor={editor}
            onOpenColorDrawer={() => setColorDrawerOpen(true)}
            onGenerateSame={setGenerateSameSourceId}
            showToast={showToast}
            removing={removal !== null}
            onRemoveBackground={handleRemoveBackground}
          />
          <TopLeftNav
            layersOpen={layersOpen}
            onToggleLayers={() => setLayersOpen((v) => !v)}
            onOpenProjects={() => setProjectsOpen(true)}
          />
          <LayersPanel editor={editor} open={layersOpen} onToggle={() => setLayersOpen((v) => !v)} />
          <Toolbar editor={editor} onAddAiCard={addAiCard} />
          <BackgroundPicker background={background} onBackground={changeBackground} />
          <ApiSettingsPanel />
          <ZoomControl editor={editor} showToast={showToast} />
          <ColorDrawer editor={editor} open={colorDrawerOpen} onClose={() => setColorDrawerOpen(false)} />
          {editingCardId && (
            <CardEditPanel
              editor={editor}
              shapeId={editingCardId}
              onClose={() => setEditingCardId(null)}
              onAnnotate={(refIndex, imageSrc) =>
                setAnnotating({ shapeId: editingCardId, refIndex, imageSrc })
              }
              onPickFromCanvas={startCanvasPick}
              showToast={showToast}
              suspendDismiss={annotating !== null}
            />
          )}
          {pickingCardId && (
            <CanvasPickBanner editor={editor} cardId={pickingCardId} onDone={finishCanvasPick} />
          )}
          {generateSameSourceId && (
            <GenerateSamePanel
              key={generateSameSourceId}
              editor={editor}
              sourceShapeId={generateSameSourceId}
              onClose={() => setGenerateSameSourceId(null)}
              showToast={showToast}
            />
          )}
          <ProjectLibrary
            editor={editor}
            open={projectsOpen}
            onClose={() => setProjectsOpen(false)}
            background={background}
            onBackgroundChange={changeBackground}
            showToast={showToast}
          />
        </>
      )}

      {annotating && (
        <AnnotationModal
          imageSrc={annotating.imageSrc}
          onCancel={() => setAnnotating(null)}
          onSave={handleAnnotationSave}
        />
      )}

      {removalError && (
        <div className="absolute left-1/2 top-5 z-[1100] w-[min(640px,92vw)] -translate-x-1/2">
          <div className="glass-strong rounded-2xl p-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">抠图失败</p>
                <p className="thin-scroll mt-1 max-h-32 overflow-y-auto break-words text-xs leading-relaxed text-red-200/90">
                  {removalError.message}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {removalError.mode === 'local' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRemovalAction('local')}
                        className="h-8 rounded-lg bg-white/90 px-3 text-xs font-semibold text-black transition-colors hover:bg-white"
                      >
                        重试本地抠图
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovalAction('api')}
                        className="h-8 rounded-lg bg-white/10 px-3 text-xs text-white transition-colors hover:bg-white/18"
                      >
                        切换 API 抠图
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRemovalAction('api')}
                        className="h-8 rounded-lg bg-white/90 px-3 text-xs font-semibold text-black transition-colors hover:bg-white"
                      >
                        重试 API 抠图
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovalAction('local')}
                        className="h-8 rounded-lg bg-white/10 px-3 text-xs text-white transition-colors hover:bg-white/18"
                      >
                        切换本地抠图
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setRemovalError(null)}
                    className="ml-auto h-8 rounded-lg px-3 text-xs text-white/55 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    关闭
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {removal && (
        <div className="absolute left-1/2 top-5 z-[1100] -translate-x-1/2">
          <div className="glass-strong flex flex-col gap-1 rounded-2xl px-4 py-2.5">
            <div className="flex items-center gap-3">
              <Loader2 className="h-4 w-4 animate-spin text-white" />
              <span className="text-sm tabular-nums text-white">
                {removal.mode === 'local' ? `本地抠图中… ${removal.percent}%` : 'API 抠图中…'}
              </span>
              {removal.mode === 'local' && removal.percent !== null && (
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-white/85 transition-[width] duration-200 ease-out"
                    style={{ width: `${Math.max(4, removal.percent)}%` }}
                  />
                </div>
              )}
            </div>
            {removal.mode === 'local' && removal.percent !== null && removal.percent < 100 && (
              <span className="text-[10px] text-white/50">
                本地模型 isnet_fp16（约 84MB）已内置，首次运行需加载，稍等片刻
              </span>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="glass-strong absolute bottom-20 left-1/2 z-[1200] flex max-w-[min(720px,92vw)] -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-2 text-sm text-white">
          <span className="break-words">{toast.msg}</span>
          {toast.action && (
            <button
              type="button"
              onClick={toast.action.onClick}
              className="rounded-md bg-white/15 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/25"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
