import { useState } from 'react'
import { Editor, TLShape, TLShapeId, useStateTracking } from 'tldraw'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Frame,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Lock,
  Minus,
  PenLine,
  Shapes,
  Sparkles,
  Square,
  StickyNote,
  Triangle,
  Type,
  Unlock,
  X,
} from 'lucide-react'
import {
  LayerNode,
  buildLayerTree,
  getShapeLabel,
  isShapeHidden,
  renameShape,
  reorderShape,
  toggleShapeHidden,
  toggleShapeLocked,
} from '../lib/canvas'

function ShapeTypeIcon({ shape }: { shape: TLShape }) {
  const cls = 'h-3.5 w-3.5'
  switch (shape.type) {
    case 'image':
      return <ImageIcon className={cls} />
    case 'text':
      return <Type className={cls} />
    case 'geo': {
      const geo = (shape.props as { geo?: string }).geo
      if (geo === 'ellipse' || geo === 'oval') return <Triangle className={`${cls} rotate-90`} />
      if (geo === 'triangle') return <Triangle className={cls} />
      if (geo === 'rhombus' || geo === 'diamond') return <Square className={`${cls} rotate-45`} />
      return <Square className={cls} />
    }
    case 'draw':
      return <PenLine className={cls} />
    case 'arrow':
      return <ArrowUpRight className={cls} />
    case 'line':
      return <Minus className={cls} />
    case 'frame':
      return <Frame className={cls} />
    case 'note':
      return <StickyNote className={cls} />
    case 'highlight':
      return <Highlighter className={cls} />
    case 'group':
      return <Folder className={cls} />
    case 'ai-placeholder':
      return <Sparkles className={cls} />
    default:
      return <Shapes className={cls} />
  }
}

export default function LayersPanel({
  editor,
  open,
  onToggle,
}: {
  editor: Editor
  open: boolean
  onToggle: () => void
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [dragId, setDragId] = useState<TLShapeId | null>(null)
  const [overId, setOverId] = useState<TLShapeId | null>(null)
  const [overPlacement, setOverPlacement] = useState<'before' | 'after' | null>(null)
  const [renamingId, setRenamingId] = useState<TLShapeId | null>(null)
  const [draft, setDraft] = useState('')

  const tree = useStateTracking('layers-tree', () => buildLayerTree(editor))
  const selectedIds = useStateTracking('layers-selection', () => editor.getSelectedShapeIds())

  const selectedSet = new Set(selectedIds)

  const selectAndLocate = (id: TLShapeId) => {
    editor.select(id)
    const shape = editor.getShape(id)
    const bounds = shape ? editor.getShapePageBounds(shape) : undefined
    if (bounds) editor.centerOnPoint(bounds.center, { animation: { duration: 200 } })
  }

  const toggleExpand = (id: TLShapeId) => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
  }

  const commitRename = (shape: TLShape) => {
    renameShape(editor, shape, draft)
    setRenamingId(null)
  }

  const renderRows = (nodes: LayerNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      const { shape, children } = node
      const isContainer = shape.type === 'group' || shape.type === 'frame'
      const isExpanded = expanded[shape.id] ?? true
      const hidden = isShapeHidden(shape)
      const selected = selectedSet.has(shape.id)
      const isRenaming = renamingId === shape.id
      const isOver = overId === shape.id

      return (
        <div key={shape.id}>
          <div
            draggable={!isRenaming}
            onDragStart={(e) => {
              setDragId(shape.id)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', shape.id)
            }}
            onDragOver={(e) => {
              if (!dragId || dragId === shape.id) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const rect = e.currentTarget.getBoundingClientRect()
              setOverId(shape.id)
              setOverPlacement(e.clientY < rect.top + rect.height / 2 ? 'before' : 'after')
            }}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (dragId && overId && dragId !== overId && overPlacement) {
                reorderShape(editor, dragId, overId, overPlacement)
              }
              setDragId(null)
              setOverId(null)
              setOverPlacement(null)
            }}
            onDragEnd={() => {
              setDragId(null)
              setOverId(null)
              setOverPlacement(null)
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (!isRenaming) selectAndLocate(shape.id)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setRenamingId(shape.id)
              setDraft(getShapeLabel(editor, shape))
            }}
            style={{ paddingLeft: 10 + depth * 14 }}
            className={`group flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-lg pr-1.5 text-left transition-colors ${
              selected ? 'bg-white/12 text-white' : 'text-white/70 hover:bg-white/5 hover:text-white'
            } ${hidden ? 'opacity-40' : ''} ${
              isOver && overPlacement === 'before' ? 'shadow-[inset_0_2px_0_0_rgba(255,255,255,0.6)]' : ''
            } ${isOver && overPlacement === 'after' ? 'shadow-[inset_0_-2px_0_0_rgba(255,255,255,0.6)]' : ''}`}
          >
            {isContainer ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  toggleExpand(shape.id)
                }}
                className="flex h-4 w-4 shrink-0 items-center justify-center text-white/50 hover:text-white"
              >
                {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}

            <span className="shrink-0 text-white/60">
              {isContainer ? (
                isExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5" />
                ) : (
                  <Folder className="h-3.5 w-3.5" />
                )
              ) : (
                <ShapeTypeIcon shape={shape} />
              )}
            </span>

            {isRenaming ? (
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => commitRename(shape)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(shape)
                  if (e.key === 'Escape') setRenamingId(null)
                }}
                onClick={(e) => e.stopPropagation()}
                className="h-6 w-full min-w-0 flex-1 rounded-md border border-white/20 bg-black/40 px-1.5 text-xs text-white outline-none focus:border-white/40"
              />
            ) : (
              <span className="min-w-0 flex-1 truncate text-xs">{getShapeLabel(editor, shape)}</span>
            )}

            <span
              className={`flex shrink-0 items-center gap-0.5 ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
            >
              <button
                type="button"
                title={hidden ? '显示' : '隐藏'}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleShapeHidden(editor, shape)
                }}
                className="flex h-5 w-5 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
              >
                {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                title={shape.isLocked ? '解锁' : '锁定'}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleShapeLocked(editor, shape)
                }}
                className="flex h-5 w-5 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
              >
                {shape.isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
            </span>
          </div>

          {isContainer && isExpanded && children.length > 0 && (
            <div>{renderRows(children, depth + 1)}</div>
          )}
        </div>
      )
    })

  if (!open) return null

  return (
    <div className="glass absolute bottom-3 left-3 top-14 z-[600] flex w-[260px] flex-col overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
        <span className="flex items-center gap-2 text-sm font-medium text-white">
          <Layers className="h-4 w-4 text-white/70" />
          图层
        </span>
        <button
          type="button"
          onClick={onToggle}
          title="收起"
          className="flex h-6 w-6 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto p-1.5">
        {tree.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-white/40">画布还是空的，拖入图片开始创作</div>
        ) : (
          renderRows(tree, 0)
        )}
      </div>
    </div>
  )
}
