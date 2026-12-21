import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Editor, GeoShapeGeoStyle, useStateTracking } from 'tldraw'
import {
  ArrowUpRight,
  Circle,
  Hand,
  ImagePlus,
  Minus,
  MousePointer2,
  PenLine,
  Shapes,
  Sparkles,
  Square,
  Triangle,
  Type,
} from 'lucide-react'
import { addImageFiles } from '../lib/canvas'
import { useDismiss } from '../lib/useDismiss'
import { Divider, IconButton } from './ui'

type ShapeKind = 'rectangle' | 'ellipse' | 'triangle' | 'arrow' | 'line'

const SHAPES: { kind: ShapeKind; label: string; icon: typeof Square }[] = [
  { kind: 'rectangle', label: '矩形', icon: Square },
  { kind: 'ellipse', label: '椭圆', icon: Circle },
  { kind: 'triangle', label: '三角形', icon: Triangle },
  { kind: 'arrow', label: '箭头', icon: ArrowUpRight },
  { kind: 'line', label: '直线', icon: Minus },
]

export default function Toolbar({ editor, onAddAiCard }: { editor: Editor; onAddAiCard: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const shapesWrapRef = useRef<HTMLDivElement>(null)
  const [shapesOpen, setShapesOpen] = useState(false)

  useDismiss(shapesOpen, () => setShapesOpen(false), shapesWrapRef)

  const currentTool = useStateTracking('tool-id', () => editor.getCurrentToolId())
  const geoStyle = useStateTracking('geo-style', () => editor.getStyleForNextShape(GeoShapeGeoStyle))

  const selectTool = (id: string) => editor.setCurrentTool(id)
  const selectGeo = (geo: string) => {
    editor.setStyleForNextShapes(GeoShapeGeoStyle, geo)
    editor.setCurrentTool('geo')
  }

  const shapeKindActive: ShapeKind | null =
    currentTool === 'arrow'
      ? 'arrow'
      : currentTool === 'line'
        ? 'line'
        : currentTool === 'geo' && geoStyle === 'ellipse'
          ? 'ellipse'
          : currentTool === 'geo' && geoStyle === 'triangle'
            ? 'triangle'
            : currentTool === 'geo'
              ? 'rectangle'
              : null

  const pickShape = (kind: ShapeKind) => {
    if (kind === 'arrow') selectTool('arrow')
    else if (kind === 'line') selectTool('line')
    else selectGeo(kind)
    setShapesOpen(false)
  }

  const openFilePicker = () => fileRef.current?.click()

  return (
    <div className="pointer-events-none absolute bottom-4 left-1/2 z-[600] -translate-x-1/2">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        onChange={(e) => {
          addImageFiles(editor, e.target.files)
          e.target.value = ''
        }}
      />

      <div className="glass pointer-events-auto flex items-center gap-0.5 rounded-2xl px-2 py-1.5">
        <IconButton layoutId="toolbar-active" active={currentTool === 'select'} onClick={() => selectTool('select')} title="选择 (V)">
          <MousePointer2 className="h-4 w-4" />
        </IconButton>
        <IconButton layoutId="toolbar-active" active={currentTool === 'hand'} onClick={() => selectTool('hand')} title="抓手 (H)">
          <Hand className="h-4 w-4" />
        </IconButton>
        <IconButton layoutId="toolbar-active" active={currentTool === 'draw'} onClick={() => selectTool('draw')} title="画笔 (P)">
          <PenLine className="h-4 w-4" />
        </IconButton>
        <IconButton layoutId="toolbar-active" active={currentTool === 'text'} onClick={() => selectTool('text')} title="文字 (T)">
          <Type className="h-4 w-4" />
        </IconButton>

        <Divider />

        <IconButton onClick={openFilePicker} title="上传图片">
          <ImagePlus className="h-4 w-4" />
        </IconButton>

        <Divider />

        <div ref={shapesWrapRef} className="relative">
          <IconButton
            layoutId="toolbar-active"
            active={shapeKindActive !== null}
            onClick={() => setShapesOpen((v) => !v)}
            title="图形"
          >
            <Shapes className="h-4 w-4" />
          </IconButton>

          <AnimatePresence>
            {shapesOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                className="glass-strong absolute bottom-full left-1/2 z-50 mb-2 flex -translate-x-1/2 items-center gap-0.5 rounded-xl p-1.5"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {SHAPES.map(({ kind, label, icon: Icon }) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => pickShape(kind)}
                    title={label}
                    className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                      shapeKindActive === kind ? 'text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {shapeKindActive === kind && (
                      <motion.span
                        layoutId="shapes-active"
                        transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                        className="absolute inset-0 rounded-lg bg-white/16"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4" />
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <Divider />

        <IconButton onClick={onAddAiCard} title="AI 预设图片">
          <Sparkles className="h-4 w-4" />
        </IconButton>
      </div>
    </div>
  )
}
