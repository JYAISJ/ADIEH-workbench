import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Editor, TLShapeId, useStateTracking } from 'tldraw'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  BringToFront,
  Cloud,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  LayoutGrid,
  Loader2,
  RotateCw,
  Scissors,
  SendToBack,
  Sparkles,
  Trash2,
  Ungroup,
  Wand2,
} from 'lucide-react'
import { arrangeInGrid } from '../lib/canvas'
import { exportSelectedShape } from '../lib/exportImage'
import { useDismiss } from '../lib/useDismiss'
import { Divider, IconButton, TextButton } from './ui'

type RemoveMode = 'local' | 'api'
type Phase = 'hidden' | 'ball' | 'bar'

const BAR_HEIGHT = 44
const GAP = 14
const MARGIN = 16

export default function FloatingToolbar({
  editor,
  onOpenColorDrawer,
  onGenerateSame,
  showToast,
  removing,
  onRemoveBackground,
}: {
  editor: Editor
  onOpenColorDrawer: () => void
  onGenerateSame: (shapeId: TLShapeId) => void
  showToast: (msg: string) => void
  removing: boolean
  onRemoveBackground: (shapeId: TLShapeId, mode: RemoveMode) => void
}) {
  const [gap, setGap] = useState(24)
  const [cols, setCols] = useState(2)
  const [exportOpen, setExportOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>('hidden')
  const [barW, setBarW] = useState(0)
  const barRef = useRef<HTMLDivElement>(null)
  const exportWrapRef = useRef<HTMLDivElement>(null)
  const removeWrapRef = useRef<HTMLDivElement>(null)

  useDismiss(exportOpen, () => setExportOpen(false), exportWrapRef)
  useDismiss(removeOpen, () => setRemoveOpen(false), removeWrapRef)

  const selection = useStateTracking('selection-toolbar', () => ({
    shapes: editor.getSelectedShapes(),
    bounds: editor.getSelectionScreenBounds() ?? null,
  }))
  const zoom = useStateTracking('toolbar-zoom', () => editor.getZoomLevel())

  const { shapes, bounds } = selection
  // 项目栏随画布缩放等比缩放，避免放大/缩小后与图片比例失调
  const zoomScale = Math.min(Math.max(zoom, 0.5), 1.5)
  const n = shapes.length
  const idsKey = shapes.map((s) => s.id).join('|')
  const bx = bounds?.x ?? 0
  const by = bounds?.y ?? 0
  const bw = bounds?.width ?? 0
  const bh = bounds?.height ?? 0

  useEffect(() => {
    if (n >= 2) setCols(Math.max(1, Math.ceil(Math.sqrt(n))))
  }, [n])

  // 拖动/缩放/平移时立即隐藏；稳定后先出现玻璃球，再展开成项目栏
  useEffect(() => {
    if (!bounds) {
      setPhase('hidden')
      return
    }
    setPhase('hidden')
    const ballTimer = window.setTimeout(() => setPhase('ball'), 150)
    return () => window.clearTimeout(ballTimer)
  }, [bx, by, bw, bh, idsKey])

  useEffect(() => {
    if (phase !== 'ball') return
    const barTimer = window.setTimeout(() => setPhase('bar'), 180)
    return () => window.clearTimeout(barTimer)
  }, [phase])

  // 测量项目栏真实宽度，用于视口左右防出界钳制（避免收缩导致按钮被挤窄/文字竖排）
  useLayoutEffect(() => {
    if (phase !== 'bar') return
    const el = barRef.current
    if (!el) return
    const update = () => setBarW(el.offsetWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [phase])

  if (shapes.length === 0 || !bounds) return null

  const ids = shapes.map((s) => s.id)
  const single = shapes.length === 1 ? shapes[0] : null

  // AI 占位卡片点击后会打开创作浮层，不再展示通用悬浮操作条
  if (single && single.type === 'ai-placeholder') return null

  const isGroup = single?.type === 'group'
  const isImage = single?.type === 'image'
  const aiGenerate =
    single && single.type === 'image'
      ? (single.meta as { aiGenerate?: unknown }).aiGenerate
      : undefined
  const multi = shapes.length >= 2

  // 定位：选中图正上方留白，上方越界则翻折到下方，左右做视口钳制
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const centerX = Math.min(Math.max(bounds.x + bounds.width / 2, 120), vw - 120)
  const aboveY = bounds.y - BAR_HEIGHT - GAP
  const belowY = bounds.y + bounds.height + GAP
  let topY: number
  if (aboveY >= MARGIN) {
    topY = aboveY
  } else if (belowY + BAR_HEIGHT <= vh - MARGIN) {
    topY = belowY
  } else {
    topY = Math.max(MARGIN, Math.min(aboveY, vh - BAR_HEIGHT - MARGIN))
  }

  const handleArrange = () => {
    const targetIds = editor.getSelectedShapeIds()
    if (targetIds.length < 2) return
    arrangeInGrid(editor, targetIds, gap, Math.min(cols, targetIds.length))
    editor.groupShapes(targetIds)
  }

  const handleExport = async (format: 'png' | 'jpeg') => {
    setExportOpen(false)
    if (!single) return
    try {
      await exportSelectedShape(editor, single, format)
      showToast(format === 'png' ? '已开始下载 PNG' : '已开始下载 JPG')
    } catch (err) {
      console.error(err)
      showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const pickRemove = (mode: RemoveMode) => {
    setRemoveOpen(false)
    if (single) onRemoveBackground(single.id, mode)
  }

  const renderBar = () => (
    <div
      ref={barRef}
      className="glass flex w-max max-w-[94vw] items-center gap-0.5 whitespace-nowrap rounded-xl px-2 py-1.5"
    >
      {single && isImage && (
        <>
          <TextButton onClick={onOpenColorDrawer} title="无损调色 (PS)">
            <Wand2 className="h-3.5 w-3.5" />
            无损调色
          </TextButton>
          {aiGenerate && (
            <TextButton
              onClick={() => onGenerateSame(single.id)}
              title="回填提示词与参考图，再次生成同款"
            >
              <Sparkles className="h-3.5 w-3.5" />
              生成同款
            </TextButton>
          )}
          <div ref={removeWrapRef} className="relative shrink-0">
            <TextButton
              onClick={() => setRemoveOpen((v) => !v)}
              title="去除背景（本地 / API）"
              disabled={removing}
            >
              {removing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Scissors className="h-3.5 w-3.5" />
              )}
              {removing ? '抠图中…' : '去除背景'}
            </TextButton>
            <AnimatePresence>
              {removeOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                  className="glass-strong absolute left-0 top-full z-50 mt-1.5 flex w-44 flex-col gap-0.5 rounded-xl p-1.5"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => pickRemove('local')}
                    className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-left text-xs text-[#F5F7FA] hover:bg-white/12 hover:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    本地抠图（免费）
                  </button>
                  <button
                    type="button"
                    onClick={() => pickRemove('api')}
                    className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-left text-xs text-[#F5F7FA] hover:bg-white/12 hover:text-white"
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    API 抠图（云端）
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <Divider />
        </>
      )}

      {single && isGroup && (
        <>
          <TextButton onClick={() => editor.ungroupShapes(ids)} title="取消编组">
            <Ungroup className="h-3.5 w-3.5" />
            取消编组
          </TextButton>
          <Divider />
        </>
      )}

      {single && (
        <>
          <div ref={exportWrapRef} className="relative shrink-0">
            <IconButton onClick={() => setExportOpen((v) => !v)} title="导出选中图片">
              <Download className="h-4 w-4" />
            </IconButton>
            <AnimatePresence>
              {exportOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                  className="glass-strong absolute left-0 top-full z-50 mt-1.5 flex w-44 flex-col gap-0.5 rounded-xl p-1.5"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => handleExport('png')}
                    className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-left text-xs text-[#F5F7FA] hover:bg-white/12 hover:text-white"
                  >
                    导出 PNG（透明底）
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('jpeg')}
                    className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-left text-xs text-[#F5F7FA] hover:bg-white/12 hover:text-white"
                  >
                    导出 JPG（白底高清）
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <Divider />
          <IconButton title="旋转 90°" onClick={() => editor.rotateShapesBy(ids, Math.PI / 2)}>
            <RotateCw className="h-4 w-4" />
          </IconButton>
          <IconButton title="水平翻转" onClick={() => editor.flipShapes(ids, 'horizontal')}>
            <FlipHorizontal2 className="h-4 w-4" />
          </IconButton>
          <IconButton title="垂直翻转" onClick={() => editor.flipShapes(ids, 'vertical')}>
            <FlipVertical2 className="h-4 w-4" />
          </IconButton>
          <Divider />
          <IconButton title="上移一层" onClick={() => editor.bringForward(ids)}>
            <BringToFront className="h-4 w-4" />
          </IconButton>
          <IconButton title="下移一层" onClick={() => editor.sendBackward(ids)}>
            <SendToBack className="h-4 w-4" />
          </IconButton>
        </>
      )}

      {multi && (
        <>
          <TextButton onClick={handleArrange} title="按近似正方形矩阵排列并编组" active>
            <LayoutGrid className="h-3.5 w-3.5" />
            自动排序
          </TextButton>
          <Divider />
          <span className="pl-1 text-[11px] text-[#F5F7FA]/80">间距</span>
          <input
            type="range"
            min={0}
            max={120}
            value={gap}
            onChange={(e) => setGap(Number(e.target.value))}
            className="w-16 shrink-0"
          />
          <span className="w-6 shrink-0 text-center text-[11px] tabular-nums text-[#F5F7FA]/90">{gap}</span>
          <div className="flex shrink-0 items-center gap-0.5 pl-1">
            <button
              type="button"
              onClick={() => setCols((c) => Math.max(1, c - 1))}
              className="flex h-6 w-6 items-center justify-center rounded-md text-[#F5F7FA] hover:bg-white/12 hover:text-white"
            >
              −
            </button>
            <span className="w-12 text-center text-[11px] tabular-nums text-[#F5F7FA]/90">{cols} 列</span>
            <button
              type="button"
              onClick={() => setCols((c) => Math.min(n, c + 1))}
              className="flex h-6 w-6 items-center justify-center rounded-md text-[#F5F7FA] hover:bg-white/12 hover:text-white"
            >
              +
            </button>
          </div>
          <Divider />
          <IconButton title="左对齐" onClick={() => editor.alignShapes(ids, 'left')}>
            <AlignStartVertical className="h-4 w-4" />
          </IconButton>
          <IconButton title="水平居中" onClick={() => editor.alignShapes(ids, 'center-horizontal')}>
            <AlignCenterVertical className="h-4 w-4" />
          </IconButton>
          <IconButton title="右对齐" onClick={() => editor.alignShapes(ids, 'right')}>
            <AlignEndVertical className="h-4 w-4" />
          </IconButton>
          <IconButton title="顶对齐" onClick={() => editor.alignShapes(ids, 'top')}>
            <AlignStartHorizontal className="h-4 w-4" />
          </IconButton>
          <IconButton title="垂直居中" onClick={() => editor.alignShapes(ids, 'center-vertical')}>
            <AlignCenterHorizontal className="h-4 w-4" />
          </IconButton>
          <IconButton title="底对齐" onClick={() => editor.alignShapes(ids, 'bottom')}>
            <AlignEndHorizontal className="h-4 w-4" />
          </IconButton>
          <Divider />
        </>
      )}

      <IconButton title="删除" onClick={() => editor.deleteShapes(ids)} danger>
        <Trash2 className="h-4 w-4" />
      </IconButton>
    </div>
  )

  // 玻璃球 → 项目栏 展开（球与栏都以 centerX 为水平中心）
  if (phase === 'ball') {
    return (
      <div
        className="pointer-events-none absolute z-[600] -translate-x-1/2"
        style={{ left: centerX, top: topY + (BAR_HEIGHT - 16) / 2 }}
      >
        <motion.div initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.12 }}>
          <div className="h-4 w-4 rounded-full bg-white/90 shadow-[0_0_16px_rgba(255,255,255,0.7),0_0_4px_rgba(255,255,255,0.9)]" />
        </motion.div>
      </div>
    )
  }

  if (phase === 'bar') {
    // 用实测宽度做视口左右钳制；未测到宽度前先隐藏，避免首帧错位
    const barLeft =
      barW > 0 ? Math.min(Math.max(centerX - barW / 2, 8), Math.max(8, vw - barW - 8)) : 0
    return (
      <div
        className="absolute z-[600]"
        style={{ left: barLeft, top: topY, visibility: barW > 0 ? 'visible' : 'hidden' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <motion.div
          initial={{ opacity: 0, scaleX: 0.94 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          style={{ transformOrigin: 'center' }}
        >
          {renderBar()}
        </motion.div>
      </div>
    )
  }

  return null
}
