import { useRef, useState } from 'react'
import {
  CURVE_CHANNELS,
  CURVE_PRESETS,
  ColorCurves,
  CurveChannel,
  CurvePoint,
  buildCurveLut,
  linearCurve,
  normalizeCurvePoints,
} from '../lib/curves'

const PAD = 10
const SIZE = 240
const VIEW = 260

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v))
}

function toSvg(p: CurvePoint) {
  return {
    x: PAD + (clamp(p.x, 0, 255) / 255) * SIZE,
    y: PAD + (1 - clamp(p.y, 0, 255) / 255) * SIZE,
  }
}

function pathFor(points: CurvePoint[]): string {
  const lut = buildCurveLut(points)
  let d = ''
  for (let i = 0; i < 256; i++) {
    const p = toSvg({ x: i, y: lut[i] })
    d += `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`
  }
  return d
}

/**
 * PS 风格曲线编辑器：
 * - RGB 主通道 + R/G/B 单通道
 * - 点击空白处新增锚点、拖动调整、双击锚点删除
 * - 预设（线性/S 曲线/提亮/压暗）、重置当前通道
 */
export default function CurvesEditor({
  curves,
  onChange,
}: {
  curves: ColorCurves
  onChange: (next: ColorCurves) => void
}) {
  const [channel, setChannel] = useState<CurveChannel>('master')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const pointerIdRef = useRef<number | null>(null)

  const points = curves[channel]
  const channelInfo = CURVE_CHANNELS.find((c) => c.key === channel) ?? CURVE_CHANNELS[0]

  const svgPoint = (e: React.PointerEvent): CurvePoint | null => {
    const svg = svgRef.current
    if (!svg) return null
    const rect = svg.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const vx = ((e.clientX - rect.left) / rect.width) * VIEW
    const vy = ((e.clientY - rect.top) / rect.height) * VIEW
    const x = clamp(((vx - PAD) / SIZE) * 255, 0, 255)
    const y = clamp((1 - (vy - PAD) / SIZE) * 255, 0, 255)
    return { x: Math.round(x), y: Math.round(y) }
  }

  const setPoints = (next: CurvePoint[]) => {
    onChange({ ...curves, [channel]: normalizeCurvePoints(next) })
  }

  const startDrag = (e: React.PointerEvent, index: number) => {
    e.stopPropagation()
    e.preventDefault()
    const svg = svgRef.current
    if (!svg) return
    try {
      svg.setPointerCapture(e.pointerId)
      pointerIdRef.current = e.pointerId
    } catch {
      /* ignore */
    }
    setDragIndex(index)
  }

  const addPoint = (e: React.PointerEvent) => {
    const target = e.target as Element | null
    if (target?.closest('[data-curve-point]')) return
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const vx = ((e.clientX - rect.left) / rect.width) * VIEW
    const vy = ((e.clientY - rect.top) / rect.height) * VIEW
    if (vx < PAD || vx > PAD + SIZE || vy < PAD || vy > PAD + SIZE) return
    const p = svgPoint(e)
    if (!p) return
    if (points.some((pt) => Math.abs(pt.x - p.x) < 3)) return

    const next = [...points, p].sort((a, b) => a.x - b.x)
    const index = next.findIndex((pt) => pt.x === p.x && pt.y === p.y)
    setPoints(next)
    if (index >= 0) {
      try {
        svgRef.current?.setPointerCapture(e.pointerId)
        pointerIdRef.current = e.pointerId
      } catch {
        /* ignore */
      }
      setDragIndex(index)
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (dragIndex === null) return
    const p = svgPoint(e)
    if (!p) return
    const next = points.map((pt, i) => {
      if (i !== dragIndex) return pt
      const isFirst = i === 0
      const isLast = i === points.length - 1
      let x = p.x
      if (isFirst) x = 0
      else if (isLast) x = 255
      else {
        const min = points[i - 1].x + 1
        const max = points[i + 1].x - 1
        x = min <= max ? clamp(x, min, max) : pt.x
      }
      return { x, y: p.y }
    })
    setPoints(next)
  }

  const endDrag = (e: React.PointerEvent) => {
    if (pointerIdRef.current === e.pointerId) {
      try {
        svgRef.current?.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      pointerIdRef.current = null
    }
    setDragIndex(null)
  }

  const removePoint = (e: React.PointerEvent | React.MouseEvent, index: number) => {
    e.stopPropagation()
    e.preventDefault()
    if (index === 0 || index === points.length - 1) return
    setPoints(points.filter((_, i) => i !== index))
    setDragIndex(null)
  }

  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-[#F5F7FA]/85">曲线（Curves）</span>
        <div className="flex items-center gap-1">
          {CURVE_CHANNELS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => {
                setChannel(c.key)
                setDragIndex(null)
              }}
              title={`${c.label} 通道`}
              className={`h-6 w-7 rounded-md text-[11px] font-medium transition-colors ${
                channel === c.key ? 'bg-white/18' : 'text-white/55 hover:bg-white/10'
              }`}
              style={channel === c.key ? { color: c.color } : undefined}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto w-[232px]">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW} ${VIEW}`}
          className="block w-full touch-none select-none rounded-lg"
          onPointerDown={addPoint}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <rect
            x={PAD}
            y={PAD}
            width={SIZE}
            height={SIZE}
            fill="rgba(255,255,255,0.025)"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
          />
          {[0.25, 0.5, 0.75].map((t) => (
            <g key={t}>
              <line
                x1={PAD + SIZE * t}
                y1={PAD}
                x2={PAD + SIZE * t}
                y2={PAD + SIZE}
                stroke="rgba(255,255,255,0.07)"
                strokeWidth={1}
              />
              <line
                x1={PAD}
                y1={PAD + SIZE * t}
                x2={PAD + SIZE}
                y2={PAD + SIZE * t}
                stroke="rgba(255,255,255,0.07)"
                strokeWidth={1}
              />
            </g>
          ))}
          <line
            x1={PAD}
            y1={PAD + SIZE}
            x2={PAD + SIZE}
            y2={PAD}
            stroke="rgba(255,255,255,0.12)"
            strokeDasharray="3 4"
            strokeWidth={1}
          />

          {channel !== 'master' && (
            <path
              d={pathFor(curves.master)}
              fill="none"
              stroke="rgba(255,255,255,0.2)"
              strokeWidth={1.2}
            />
          )}
          <path
            d={pathFor(points)}
            fill="none"
            stroke={channelInfo.color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ pointerEvents: 'none' }}
          />

          {points.map((p, i) => {
            const c = toSvg(p)
            const active = dragIndex === i
            return (
              <circle
                key={i}
                data-curve-point
                cx={c.x}
                cy={c.y}
                r={active ? 5.5 : 4.5}
                fill={channelInfo.color}
                stroke="#0d0f13"
                strokeWidth={1.5}
                className="cursor-grab"
                onPointerDown={(e) => startDrag(e, i)}
                onDoubleClick={(e) => removePoint(e, i)}
              />
            )
          })}
        </svg>
      </div>

      <p className="mt-1.5 text-center text-[10px] leading-relaxed text-white/35">
        点击空白添加锚点 · 拖动调整 · 双击锚点删除
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {CURVE_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => setPoints(preset.points.map((p) => ({ ...p })))}
            className="h-6 rounded-md bg-white/8 px-2 text-[10px] text-white/70 transition-colors hover:bg-white/16 hover:text-white"
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setPoints(linearCurve())}
          title="重置当前通道"
          className="ml-auto flex h-6 items-center gap-1 rounded-md bg-white/8 px-2 text-[10px] text-white/70 transition-colors hover:bg-white/16 hover:text-white"
        >
          重置
        </button>
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-white/35">
        预设作用于当前通道；RGB 主曲线与单通道曲线叠加生效。
      </p>
    </div>
  )
}
