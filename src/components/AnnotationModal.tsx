import { useEffect, useRef, useState } from 'react'
import { Check, Circle, Eraser, PenLine, Type, Undo2, X } from 'lucide-react'

type Tool = 'pen' | 'circle' | 'text'

type Annotation =
  | { kind: 'stroke'; points: { x: number; y: number }[]; color: string; width: number }
  | { kind: 'circle'; cx: number; cy: number; r: number; color: string; width: number }
  | { kind: 'text'; x: number; y: number; text: string; color: string; size: number }

const COLORS = [
  { value: '#ef4444', label: '红' },
  { value: '#facc15', label: '黄' },
  { value: '#ffffff', label: '白' },
]

const WIDTHS = [
  { value: 2, label: '细' },
  { value: 4, label: '中' },
  { value: 6, label: '粗' },
]

function pointsToPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return ''
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
}

export default function AnnotationModal({
  imageSrc,
  onSave,
  onCancel,
}: {
  imageSrc: string
  onSave: (dataUrl: string) => void
  onCancel: () => void
}) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [display, setDisplay] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState('#ef4444')
  const [width, setWidth] = useState(4)
  const [textSize, setTextSize] = useState(18)
  const [draft, setDraft] = useState<{ kind: 'stroke'; points: { x: number; y: number }[] } | { kind: 'circle'; cx: number; cy: number; r: number } | null>(null)
  const [textInput, setTextInput] = useState<{ x: number; y: number; text: string } | null>(null)

  const svgRef = useRef<SVGSVGElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const drawing = useRef(false)

  useEffect(() => {
    const img = new Image()
    img.onload = () => {
      const nw = img.naturalWidth || 1
      const nh = img.naturalHeight || 1
      setNatural({ w: nw, h: nh })
    }
    img.src = imageSrc
  }, [imageSrc])

  // 按实际可用区域（扣除工具栏高度）计算展示尺寸，避免图片下半部分被裁掉
  useEffect(() => {
    if (!natural) return
    const el = areaRef.current
    if (!el) return
    const fit = () => {
      const availW = Math.max(1, el.clientWidth - 32)
      const availH = Math.max(1, el.clientHeight - 32)
      const scale = Math.min(availW / natural.w, availH / natural.h, 1)
      setDisplay({
        w: Math.max(1, Math.floor(natural.w * scale)),
        h: Math.max(1, Math.floor(natural.h * scale)),
      })
    }
    const raf = requestAnimationFrame(fit)
    return () => cancelAnimationFrame(raf)
  }, [natural])

  const toLocal = (e: React.PointerEvent) => {
    const rect = svgRef.current?.getBoundingClientRect()
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (tool === 'text') {
      const p = toLocal(e)
      setTextInput({ x: p.x, y: p.y, text: '' })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    const p = toLocal(e)
    if (tool === 'pen') setDraft({ kind: 'stroke', points: [p] })
    else setDraft({ kind: 'circle', cx: p.x, cy: p.y, r: 0 })
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawing.current) return
    const p = toLocal(e)
    if (draft?.kind === 'stroke') {
      setDraft({ kind: 'stroke', points: [...draft.points, p] })
    } else if (draft?.kind === 'circle') {
      setDraft({ kind: 'circle', cx: draft.cx, cy: draft.cy, r: Math.hypot(p.x - draft.cx, p.y - draft.cy) })
    }
  }

  const onPointerUp = () => {
    if (!drawing.current) return
    drawing.current = false
    if (draft) {
      if (draft.kind === 'stroke' && draft.points.length >= 2) {
        setAnnotations((a) => [...a, { kind: 'stroke', points: draft.points, color, width }])
      } else if (draft.kind === 'circle' && draft.r > 2) {
        setAnnotations((a) => [...a, { kind: 'circle', cx: draft.cx, cy: draft.cy, r: draft.r, color, width }])
      }
    }
    setDraft(null)
  }

  const commitText = () => {
    if (textInput && textInput.text.trim()) {
      setAnnotations((a) => [...a, { kind: 'text', x: textInput.x, y: textInput.y, text: textInput.text.trim(), color, size: textSize }])
    }
    setTextInput(null)
  }

  const handleSave = () => {
    if (!natural) return
    const canvas = document.createElement('canvas')
    canvas.width = natural.w
    canvas.height = natural.h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const img = new Image()
    img.onload = () => {
      ctx.drawImage(img, 0, 0, natural.w, natural.h)
      const sx = natural.w / display.w
      const sy = natural.h / display.h
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const a of annotations) {
        if (a.kind === 'stroke') {
          ctx.strokeStyle = a.color
          ctx.lineWidth = a.width * sx
          ctx.beginPath()
          a.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * sx, p.y * sy) : ctx.lineTo(p.x * sx, p.y * sy)))
          ctx.stroke()
        } else if (a.kind === 'circle') {
          ctx.strokeStyle = a.color
          ctx.lineWidth = a.width * sx
          ctx.beginPath()
          ctx.ellipse(a.cx * sx, a.cy * sy, a.r * sx, a.r * sy, 0, 0, Math.PI * 2)
          ctx.stroke()
        } else if (a.kind === 'text') {
          ctx.fillStyle = a.color
          ctx.font = `${a.size * sx}px system-ui, -apple-system, sans-serif`
          ctx.textBaseline = 'top'
          ctx.fillText(a.text, a.x * sx, a.y * sy)
        }
      }
      onSave(canvas.toDataURL('image/png'))
    }
    img.src = imageSrc
  }

  const toolBtn = (t: Tool, label: string, Icon: typeof PenLine) => (
    <button
      type="button"
      onClick={() => setTool(t)}
      title={label}
      className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
        tool === t ? 'bg-white/20 text-white' : 'text-[#F5F7FA]/80 hover:bg-white/12 hover:text-white'
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  )

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 backdrop-blur-sm"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex h-[80vh] w-[80vw] flex-col overflow-hidden rounded-2xl glass-strong">
        <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
          {toolBtn('pen', '画笔', PenLine)}
          {toolBtn('circle', '画圈', Circle)}
          {toolBtn('text', '文本', Type)}

          <span className="mx-1 h-5 w-px bg-white/15" />

          <div className="flex items-center gap-1">
            {COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                title={c.label}
                onClick={() => setColor(c.value)}
                className={`h-5 w-5 rounded-full border ${color === c.value ? 'border-white' : 'border-white/20'}`}
                style={{ backgroundColor: c.value }}
              />
            ))}
          </div>

          <div className="flex items-center gap-1">
            {WIDTHS.map((w) => (
              <button
                key={w.value}
                type="button"
                title={`${w.label}线`}
                onClick={() => setWidth(w.value)}
                className={`flex h-6 w-6 items-center justify-center rounded-md text-[11px] ${
                  width === w.value ? 'bg-white/20 text-white' : 'text-[#F5F7FA]/70 hover:bg-white/12'
                }`}
              >
                <span className="rounded-full bg-current" style={{ width: w.value + 2, height: w.value + 2 }} />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            {[14, 18, 24].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setTextSize(s)}
                className={`flex h-6 items-center rounded-md px-1.5 text-[11px] ${
                  textSize === s ? 'bg-white/20 text-white' : 'text-[#F5F7FA]/70 hover:bg-white/12'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <span className="mx-1 h-5 w-px bg-white/15" />

          <button
            type="button"
            onClick={() => setAnnotations((a) => a.slice(0, -1))}
            title="撤销"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#F5F7FA]/80 hover:bg-white/12 hover:text-white"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setAnnotations([])}
            title="清空"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#F5F7FA]/80 hover:bg-white/12 hover:text-white"
          >
            <Eraser className="h-4 w-4" />
          </button>

          <span className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="flex h-8 items-center gap-1 rounded-lg px-3 text-xs text-[#F5F7FA]/80 hover:bg-white/12 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex h-8 items-center gap-1 rounded-lg bg-white/20 px-3 text-xs font-medium text-white hover:bg-white/28"
            >
              <Check className="h-3.5 w-3.5" />
              保存
            </button>
          </span>
        </header>

        <div
          ref={areaRef}
          className="flex flex-1 items-center justify-center overflow-hidden p-4"
        >
          {display.w > 0 && (
            <div className="relative" style={{ width: display.w, height: display.h }}>
              <img src={imageSrc} alt="" draggable={false} className="pointer-events-none h-full w-full select-none object-contain" />
              <svg
                ref={svgRef}
                width="100%"
                height="100%"
                className="absolute inset-0 h-full w-full touch-none"
                style={{ cursor: tool === 'text' ? 'text' : 'crosshair' }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
              >
                {annotations.map((a, i) => {
                  if (a.kind === 'stroke') {
                    return (
                      <path key={i} d={pointsToPath(a.points)} fill="none" stroke={a.color} strokeWidth={a.width} strokeLinecap="round" strokeLinejoin="round" />
                    )
                  }
                  if (a.kind === 'circle') {
                    return <ellipse key={i} cx={a.cx} cy={a.cy} rx={a.r} ry={a.r} fill="none" stroke={a.color} strokeWidth={a.width} />
                  }
                  return (
                    <text key={i} x={a.x} y={a.y} fill={a.color} fontSize={a.size} style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.6)', strokeWidth: 2 }}>
                      {a.text}
                    </text>
                  )
                })}
                {draft?.kind === 'stroke' && (
                  <path d={pointsToPath(draft.points)} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
                )}
                {draft?.kind === 'circle' && (
                  <ellipse cx={draft.cx} cy={draft.cy} rx={draft.r} ry={draft.r} fill="none" stroke={color} strokeWidth={width} />
                )}
              </svg>

              {textInput && (
                <input
                  autoFocus
                  value={textInput.text}
                  onChange={(e) => setTextInput({ ...textInput, text: e.target.value })}
                  onBlur={commitText}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitText()
                    if (e.key === 'Escape') setTextInput(null)
                  }}
                  placeholder="输入标注文字…"
                  className="absolute z-10 rounded border border-white/30 bg-black/60 px-1 py-0.5 text-sm text-white outline-none placeholder:text-white/40"
                  style={{ left: textInput.x, top: textInput.y, color, fontSize: textSize }}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
