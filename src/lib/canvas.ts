import {
  AssetRecordType,
  Editor,
  TLImageShape,
  TLParentId,
  TLShape,
  TLShapeId,
  getIndexAbove,
  getIndexBelow,
  getIndexBetween,
  sortByIndex,
} from 'tldraw'

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

export function isAcceptedImage(file: File): boolean {
  return ACCEPTED_IMAGE_TYPES.includes(file.type) || file.type.startsWith('image/')
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}

const MAX_IMAGE_DIMENSION = 1200

/**
 * 把本地图片文件作为 tldraw asset + image shape 插入画布，
 * 放置在视口中心，多张图片依次错开。
 */
export async function addImageFiles(editor: Editor, files: File[] | FileList | null) {
  if (!files) return
  const list = Array.from(files).filter(isAcceptedImage)
  if (list.length === 0) return

  const center = editor.getViewportPageBounds().center
  const beforeIds = new Set(editor.getCurrentPageShapeIds())
  let added = 0

  for (const file of list) {
    try {
      const dataUrl = await fileToDataUrl(file)
      const img = await loadImage(dataUrl)
      const naturalW = img.naturalWidth || 1
      const naturalH = img.naturalHeight || 1
      const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(naturalW, naturalH))
      const w = Math.max(1, Math.round(naturalW * scale))
      const h = Math.max(1, Math.round(naturalH * scale))

      const assetId = AssetRecordType.createId()
      const asset = AssetRecordType.create({
        id: assetId,
        type: 'image',
        props: {
          name: file.name,
          src: dataUrl,
          w: naturalW,
          h: naturalH,
          mimeType: file.type,
          isAnimated: false,
        },
      })
      editor.createAssets([asset])

      const cascade = added * 28
      editor.createShape({
        type: 'image',
        x: center.x - w / 2 + cascade,
        y: center.y - h / 2 + cascade,
        props: { assetId, w, h },
      })
      added++
    } catch (err) {
      console.error('添加图片失败:', err)
    }
  }

  if (added > 0) {
    // 上传/拖入后直接选中新图片，顶部无损调色/抠图/下载操作条会立即出现
    const newIds = [...editor.getCurrentPageShapeIds()].filter((id) => !beforeIds.has(id))
    if (newIds.length > 0) editor.select(...newIds)
    editor.zoomToSelection({ animation: { duration: 240 } })
  }
}

/** 按近似正方形矩阵排列一组形状（保持各自尺寸，网格单元取最大宽高）。 */
export function arrangeInGrid(editor: Editor, shapeIds: TLShapeId[], gap: number, cols: number) {
  const shapes = shapeIds.map((id) => editor.getShape(id)).filter((s): s is TLShape => Boolean(s))
  if (shapes.length === 0) return

  const n = shapes.length
  const colCount = Math.max(1, Math.min(Math.floor(cols) || 1, n))
  const bounds = shapes
    .map((s) => editor.getShapePageBounds(s))
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
  if (bounds.length !== shapes.length) return

  const cellW = Math.max(...bounds.map((b) => b.width))
  const cellH = Math.max(...bounds.map((b) => b.height))

  const sel = editor.getSelectionPageBounds()
  const originX = sel?.x ?? bounds[0].x
  const originY = sel?.y ?? bounds[0].y

  shapes.forEach((shape, i) => {
    const r = Math.floor(i / colCount)
    const c = i % colCount
    const b = bounds[i]
    const targetCx = originX + c * (cellW + gap) + cellW / 2
    const targetCy = originY + r * (cellH + gap) + cellH / 2
    const dx = targetCx - (b.x + b.width / 2)
    const dy = targetCy - (b.y + b.height / 2)
    if (dx !== 0 || dy !== 0) {
      editor.updateShape({ id: shape.id, type: shape.type, x: shape.x + dx, y: shape.y + dy })
    }
  })
}

/** 在同一父级内把 shapeId 移动到 refId 的前面或后面（调整层级）。 */
export function reorderShape(
  editor: Editor,
  shapeId: TLShapeId,
  refId: TLShapeId,
  placement: 'before' | 'after'
): boolean {
  const shape = editor.getShape(shapeId)
  const ref = editor.getShape(refId)
  if (!shape || !ref || shape.parentId !== ref.parentId) return false

  const siblings = editor.getSortedChildIdsForParent(shape.parentId)
  const idxShape = siblings.indexOf(shapeId)
  const idxRef = siblings.indexOf(refId)
  if (idxShape === -1 || idxRef === -1 || idxShape === idxRef) return false

  siblings.splice(idxShape, 1)
  const posRef = siblings.indexOf(refId)

  if (placement === 'before') {
    const prev = posRef > 0 ? editor.getShape(siblings[posRef - 1]) : null
    const newIndex = prev ? getIndexBetween(prev.index, ref.index) : getIndexBelow(ref.index)
    editor.updateShape({ id: shapeId, type: shape.type, index: newIndex })
  } else {
    const next = posRef < siblings.length - 1 ? editor.getShape(siblings[posRef + 1]) : null
    const newIndex = next ? getIndexBetween(ref.index, next.index) : getIndexAbove(ref.index)
    editor.updateShape({ id: shapeId, type: shape.type, index: newIndex })
  }

  return true
}

export interface LayerNode {
  shape: TLShape
  children: LayerNode[]
}

/** 基于当前页面形状构建层级树（顶层 -> 组/画板内子元素）。 */
export function buildLayerTree(editor: Editor): LayerNode[] {
  const shapes = editor.getCurrentPageShapes() // 响应式：所有形状
  const byParent = new Map<TLParentId, TLShape[]>()
  for (const s of shapes) {
    const arr = byParent.get(s.parentId)
    if (arr) arr.push(s)
    else byParent.set(s.parentId, [s])
  }

  const pageId = editor.getCurrentPageId()
  const walk = (parentId: TLParentId): LayerNode[] => {
    const children = (byParent.get(parentId) ?? []).slice().sort(sortByIndex)
    return children.map((shape) => {
      const isContainer = shape.type === 'group' || shape.type === 'frame'
      return { shape, children: isContainer ? walk(shape.id) : [] }
    })
  }

  return walk(pageId)
}

export function getShapeLabel(editor: Editor, shape: TLShape): string {
  const meta = shape.meta as { name?: string }
  if (meta.name && meta.name.trim()) return meta.name

  if (shape.type === 'image') {
    const assetId = (shape as TLImageShape).props.assetId
    if (assetId) {
      const asset = editor.getAsset(assetId)
      if (asset && asset.type === 'image' && asset.props.name) return asset.props.name
    }
    return '图片'
  }

  const labels: Record<string, string> = {
    group: '组',
    frame: '画板',
    text: '文本',
    geo: '图形',
    draw: '画笔',
    arrow: '箭头',
    line: '直线',
    note: '便签',
    highlight: '荧光笔',
    'ai-placeholder': 'AI 图片',
  }
  return labels[shape.type] ?? shape.type
}

export function isShapeHidden(shape: TLShape): boolean {
  return Boolean((shape.meta as { hidden?: boolean }).hidden)
}

export function toggleShapeHidden(editor: Editor, shape: TLShape) {
  const hidden = isShapeHidden(shape)
  editor.updateShape({ id: shape.id, type: shape.type, meta: { ...shape.meta, hidden: !hidden } })
}

export function toggleShapeLocked(editor: Editor, shape: TLShape) {
  editor.updateShape({ id: shape.id, type: shape.type, isLocked: !shape.isLocked })
}

export function renameShape(editor: Editor, shape: TLShape, name: string) {
  const trimmed = name.trim()
  const meta = { ...shape.meta } as { name?: string }
  if (trimmed) meta.name = trimmed
  else delete meta.name
  editor.updateShape({ id: shape.id, type: shape.type, meta })
}
