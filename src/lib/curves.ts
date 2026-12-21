export type CurveChannel = 'master' | 'r' | 'g' | 'b'

export interface CurvePoint {
  x: number
  y: number
}

export interface ColorCurves {
  master: CurvePoint[]
  r: CurvePoint[]
  g: CurvePoint[]
  b: CurvePoint[]
}

export const CURVE_CHANNELS: { key: CurveChannel; label: string; color: string }[] = [
  { key: 'master', label: 'RGB', color: '#ffffff' },
  { key: 'r', label: 'R', color: '#ef4444' },
  { key: 'g', label: 'G', color: '#22c55e' },
  { key: 'b', label: 'B', color: '#3b82f6' },
]

export function linearCurve(): CurvePoint[] {
  return [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ]
}

export const CURVE_PRESETS: { key: 'linear' | 's' | 'bright' | 'dark'; label: string; points: CurvePoint[] }[] = [
  { key: 'linear', label: '线性', points: linearCurve() },
  {
    key: 's',
    label: 'S 曲线',
    points: [
      { x: 0, y: 0 },
      { x: 64, y: 46 },
      { x: 128, y: 128 },
      { x: 192, y: 210 },
      { x: 255, y: 255 },
    ],
  },
  {
    key: 'bright',
    label: '提亮',
    points: [
      { x: 0, y: 0 },
      { x: 64, y: 84 },
      { x: 128, y: 152 },
      { x: 192, y: 214 },
      { x: 255, y: 255 },
    ],
  },
  {
    key: 'dark',
    label: '压暗',
    points: [
      { x: 0, y: 0 },
      { x: 64, y: 38 },
      { x: 128, y: 100 },
      { x: 192, y: 176 },
      { x: 255, y: 255 },
    ],
  },
]

export function emptyCurves(): ColorCurves {
  return {
    master: linearCurve(),
    r: linearCurve(),
    g: linearCurve(),
    b: linearCurve(),
  }
}

function clampChannel(v: number): number {
  return Math.min(255, Math.max(0, v))
}

/** 清理控制点：排序、夹在 0..255、去掉过近的重复点，并保证首尾锚点存在。 */
export function normalizeCurvePoints(points: CurvePoint[]): CurvePoint[] {
  const cleaned = points
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => ({ x: clampChannel(p.x), y: clampChannel(p.y) }))
    .sort((a, b) => a.x - b.x)

  const result: CurvePoint[] = []
  for (const p of cleaned) {
    const prev = result[result.length - 1]
    if (prev && p.x - prev.x < 1) {
      // 同一个 x 只保留最后一个（拖动经过时更自然）
      prev.y = p.y
      continue
    }
    result.push({ ...p })
  }

  if (result.length === 0 || result[0].x > 0) {
    result.unshift({ x: 0, y: result[0]?.y ?? 0 })
  }
  const last = result[result.length - 1]
  if (last.x < 255) {
    result.push({ x: 255, y: last.y })
  }
  // 端点固定在 0 / 255，确保曲线覆盖完整黑场到白场
  result[0].x = 0
  result[result.length - 1].x = 255
  return result
}

export function normalizeCurves(curves?: Partial<ColorCurves> | null): ColorCurves {
  return {
    master: normalizeCurvePoints(curves?.master ?? linearCurve()),
    r: normalizeCurvePoints(curves?.r ?? linearCurve()),
    g: normalizeCurvePoints(curves?.g ?? linearCurve()),
    b: normalizeCurvePoints(curves?.b ?? linearCurve()),
  }
}

export function isCurvesIdentity(curves: ColorCurves): boolean {
  const identity = (pts: CurvePoint[]) =>
    pts.length === 2 && pts[0].x === 0 && pts[0].y === 0 && pts[1].x === 255 && pts[1].y === 255
  return identity(curves.master) && identity(curves.r) && identity(curves.g) && identity(curves.b)
}

/**
 * 单调三次 Hermite（PCHIP）插值，生成 256 级查找表。
 * 避免普通三次样条在控制点之间产生过冲；输入/输出均在 0..255。
 */
export function buildCurveLut(points: CurvePoint[]): Uint8ClampedArray {
  const pts = normalizeCurvePoints(points)
  const n = pts.length
  const lut = new Uint8ClampedArray(256)

  if (n === 2) {
    const [p0, p1] = pts
    for (let x = 0; x < 256; x++) {
      const t = p1.x === p0.x ? 0 : (x - p0.x) / (p1.x - p0.x)
      lut[x] = Math.round(p0.y + (p1.y - p0.y) * Math.min(1, Math.max(0, t)))
    }
    return lut
  }

  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const h: number[] = []
  const delta: number[] = []
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i])
    delta.push((ys[i + 1] - ys[i]) / Math.max(1, h[i]))
  }

  const m: number[] = new Array(n).fill(0)
  m[0] = delta[0]
  m[n - 1] = delta[n - 2]
  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1] * delta[i] <= 0) {
      m[i] = 0
    } else {
      const w1 = 2 * h[i] + h[i - 1]
      const w2 = h[i] + 2 * h[i - 1]
      m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i])
    }
  }

  let seg = 0
  for (let x = 0; x < 256; x++) {
    while (seg < n - 2 && x > xs[seg + 1]) seg++
    const x0 = xs[seg]
    const x1 = xs[seg + 1]
    const hh = Math.max(1, x1 - x0)
    const t = Math.min(1, Math.max(0, (x - x0) / hh))
    const t2 = t * t
    const t3 = t2 * t
    const y =
      (2 * t3 - 3 * t2 + 1) * ys[seg] +
      (t3 - 2 * t2 + t) * hh * m[seg] +
      (-2 * t3 + 3 * t2) * ys[seg + 1] +
      (t3 - t2) * hh * m[seg + 1]
    lut[x] = clampChannel(Math.round(y))
  }
  return lut
}

export interface ColorCurveLuts {
  r: Uint8ClampedArray
  g: Uint8ClampedArray
  b: Uint8ClampedArray
}

/**
 * 合成最终 LUT：输入先经过 RGB 主曲线，再按通道经过 R/G/B 单通道曲线。
 */
export function buildColorCurveLuts(curves: ColorCurves): ColorCurveLuts {
  const master = buildCurveLut(curves.master)
  const r = buildCurveLut(curves.r)
  const g = buildCurveLut(curves.g)
  const b = buildCurveLut(curves.b)
  const lut: ColorCurveLuts = {
    r: new Uint8ClampedArray(256),
    g: new Uint8ClampedArray(256),
    b: new Uint8ClampedArray(256),
  }
  for (let i = 0; i < 256; i++) {
    const m = master[i]
    lut.r[i] = r[m]
    lut.g[i] = g[m]
    lut.b[i] = b[m]
  }
  return lut
}
