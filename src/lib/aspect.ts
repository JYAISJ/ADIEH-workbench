export interface ParsedAspect {
  a: number
  b: number
}

/** 解析 "16:9" / "16：9" / "16/9" 形式比例。 */
export function parseAspect(ratio: string): ParsedAspect | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:：/]\s*(\d+(?:\.\d+)?)\s*$/.exec(ratio)
  if (!m) return null
  const a = Number(m[1])
  const b = Number(m[2])
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null
  return { a, b }
}

export function normalizeAspect(ratio: string): string {
  const p = parseAspect(ratio)
  if (!p) return '1:1'
  const a = Math.round(p.a * 100) / 100
  const b = Math.round(p.b * 100) / 100
  return `${a}:${b}`
}

/**
 * 保持面积不变，按比例计算外框尺寸。
 * 这样在 AI 面板切换比例时占位卡片会实时变形，但视觉占用面积大致稳定。
 */
export function sizeForAspect(ratio: string, area = 40000): { w: number; h: number } {
  const p = parseAspect(ratio) ?? { a: 1, b: 1 }
  let w = Math.sqrt(area * (p.a / p.b))
  let h = Math.sqrt(area * (p.b / p.a))

  const minDim = 48
  const maxDim = 900
  if (Math.min(w, h) < minDim) {
    const s = minDim / Math.min(w, h)
    w *= s
    h *= s
  }
  if (Math.max(w, h) > maxDim) {
    const s = maxDim / Math.max(w, h)
    w *= s
    h *= s
  }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
}

/** 生成适合展示的简化比例字符串（用于占位卡片角标）。 */
export function ratioFromSize(w: number, h: number): string {
  if (!w || !h) return '1:1'
  let a = Math.round(w)
  let b = Math.round(h)
  const g = (x: number, y: number): number => (y === 0 ? x : g(y, x % y))
  const d = g(a, b)
  a = Math.round(a / d)
  b = Math.round(b / d)
  if (a > 99 || b > 99) {
    return `${(w / h).toFixed(2)}:1`
  }
  return `${a}:${b}`
}
