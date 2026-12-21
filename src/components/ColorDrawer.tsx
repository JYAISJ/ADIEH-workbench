import { useEffect, useRef, useState } from 'react'
import {
  AssetRecordType,
  Editor,
  TLAssetId,
  TLImageShape,
  TLShapeId,
  useStateTracking,
} from 'tldraw'
import { Loader2, Palette, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import {
  ColorAdjMeta,
  ColorAdjustments,
  ColorRenderEngine,
  ZERO_ADJUSTMENTS,
  renderColorAdjusted,
} from '../lib/colorAdjust'
import { normalizeCurves } from '../lib/curves'
import { getShapeLabel } from '../lib/canvas'
import { useDismiss } from '../lib/useDismiss'
import CurvesEditor from './CurvesEditor'

type SliderKey = 'brightness' | 'contrast' | 'saturation' | 'hue'

const SLIDERS: { key: SliderKey; label: string; min: number; max: number }[] = [
  { key: 'brightness', label: '亮度', min: -100, max: 100 },
  { key: 'contrast', label: '对比度', min: -100, max: 100 },
  { key: 'saturation', label: '饱和度', min: -100, max: 100 },
  { key: 'hue', label: '色相', min: -180, max: 180 },
]

export default function ColorDrawer({
  editor,
  open,
  onClose,
}: {
  editor: Editor
  open: boolean
  onClose: () => void
}) {
  const selected = useStateTracking('color-drawer-selection', () => editor.getSelectedShapes())
  const single =
    selected.length === 1 && selected[0].type === 'image' ? (selected[0] as TLImageShape) : null
  const singleId = single?.id ?? null

  const [adj, setAdj] = useState<ColorAdjustments>(ZERO_ADJUSTMENTS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [engine, setEngine] = useState<ColorRenderEngine | null>(null)
  const timerRef = useRef<number | null>(null)
  const seqRef = useRef(0)
  const drawerRef = useRef<HTMLDivElement>(null)
  const pendingRef = useRef<ColorAdjustments | null>(null)
  const inFlightRef = useRef(false)

  // 点击面板外或按 Esc 关闭（修复调色面板打开后无法用空白处收起）
  useDismiss(open, onClose, drawerRef)

  // 切换选中图片时，从 meta 恢复调色值（兼容旧数据：没有 curves 时用线性曲线）
  useEffect(() => {
    // 切换图片时取消还没落盘的旧调色任务
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    pendingRef.current = null
    seqRef.current += 1
    setBusy(false)
    setError(null)
    setEngine(null)

    if (!singleId) {
      setAdj(ZERO_ADJUSTMENTS)
      return
    }
    const shape = editor.getShape(singleId)
    if (!shape || shape.type !== 'image') return
    const meta = shape.meta as { colorAdj?: ColorAdjMeta }
    const m = meta.colorAdj
    setAdj(
      m
        ? {
            brightness: m.brightness,
            contrast: m.contrast,
            saturation: m.saturation,
            hue: m.hue,
            curves: normalizeCurves(m.curves),
          }
        : ZERO_ADJUSTMENTS
    )
  }, [singleId, editor])

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    },
    []
  )

  const applyAdjust = async (shapeId: TLShapeId, next: ColorAdjustments) => {
    const shape = editor.getShape(shapeId)
    if (!shape || shape.type !== 'image') return

    const meta = shape.meta as { colorAdj?: ColorAdjMeta }
    const originalAssetId = (meta.colorAdj?.originalAssetId ?? shape.props.assetId) as
      | TLAssetId
      | null
    if (!originalAssetId) throw new Error('该图片缺少原始资源，无法调色')

    const seq = ++seqRef.current
    setBusy(true)
    try {
      // 优先用 asset.props.src（本地 data URL 更稳定），否则再 resolve
      const asset = editor.getAsset(originalAssetId)
      let src =
        asset && asset.type === 'image' && asset.props.src ? asset.props.src : null
      if (!src || src.startsWith('asset:')) {
        try {
          src = await editor.resolveAssetUrl(originalAssetId, { shouldResolveToOriginal: true })
        } catch {
          src = null
        }
      }
      if (!src) throw new Error('无法读取原图')
      const result = await renderColorAdjusted(src, next)
      if (seq !== seqRef.current) return

      const current = editor.getShape(shapeId)
      if (!current || current.type !== 'image') return

      const adjustedAssetId = (meta.colorAdj?.adjustedAssetId ??
        AssetRecordType.createId()) as TLAssetId
      const existing = editor.getAsset(adjustedAssetId)
      const originalAsset = editor.getAsset(originalAssetId)
      const originalName =
        originalAsset && originalAsset.type === 'image' ? originalAsset.props.name : 'image'
      const adjustedName = originalName.replace(/\.[^.]+$/, '') + '-调色.png'

      const colorAdj: ColorAdjMeta = {
        brightness: next.brightness,
        contrast: next.contrast,
        saturation: next.saturation,
        hue: next.hue,
        curves: normalizeCurves(next.curves),
        originalAssetId,
        adjustedAssetId,
      }
      const nextMeta = { ...current.meta, colorAdj } as unknown as typeof current.meta

      if (existing && existing.type === 'image') {
        // updateAssets 对 props 是整体替换，需保留 isAnimated 等原有字段
        editor.run(() => {
          editor.updateAssets([
            {
              id: adjustedAssetId,
              type: 'image',
              props: {
                ...existing.props,
                name: adjustedName,
                src: result.dataUrl,
                w: result.width,
                h: result.height,
                mimeType: 'image/png',
              },
            },
          ])
          editor.updateShape({
            id: shapeId,
            type: 'image',
            props: { ...current.props, assetId: adjustedAssetId },
            meta: nextMeta,
          })
        })
      } else {
        const asset = AssetRecordType.create({
          id: adjustedAssetId,
          type: 'image',
          props: {
            name: adjustedName,
            src: result.dataUrl,
            w: result.width,
            h: result.height,
            mimeType: 'image/png',
            isAnimated: false,
          },
        })
        editor.run(() => {
          editor.createAssets([asset])
          editor.updateShape({
            id: shapeId,
            type: 'image',
            props: { ...current.props, assetId: adjustedAssetId },
            meta: nextMeta,
          })
        })
      }
      setEngine(result.engine)
      setError(null)
    } finally {
      if (seq === seqRef.current) setBusy(false)
    }
  }

  const runPending = async () => {
    if (inFlightRef.current) return
    const next = pendingRef.current
    pendingRef.current = null
    if (!next || !singleId) return
    inFlightRef.current = true
    try {
      await applyAdjust(singleId, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      inFlightRef.current = false
      // 拖动过程中产生的新调整在上一帧完成后再渲染，保证“实时但不并发堆积”
      if (pendingRef.current) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          void runPending()
        }, 40)
      }
    }
  }

  /**
   * 节流而不是防抖：拖动时持续出帧（WebGL 快），不会等到松手才看到效果。
   * 同一时间只允许一个全分辨率渲染在跑，期间的新值合并到下一帧。
   */
  const scheduleApply = (next: ColorAdjustments) => {
    if (!singleId) return
    setAdj(next)
    setError(null)
    pendingRef.current = next
    if (inFlightRef.current || timerRef.current) return
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      void runPending()
    }, 80)
  }

  const scheduleSlider = (key: SliderKey, value: number) => {
    scheduleApply({ ...adj, [key]: value })
  }

  const handleReset = () => {
    if (!singleId) return
    if (timerRef.current) window.clearTimeout(timerRef.current)
    pendingRef.current = null
    seqRef.current++
    setBusy(false)
    setError(null)
    setEngine(null)

    const shape = editor.getShape(singleId)
    if (!shape || shape.type !== 'image') return
    const meta = shape.meta as { colorAdj?: ColorAdjMeta }
    setAdj(ZERO_ADJUSTMENTS)
    if (!meta.colorAdj) return

    const originalAssetId = meta.colorAdj.originalAssetId as TLAssetId
    const nextMeta = { ...shape.meta }
    delete (nextMeta as { colorAdj?: ColorAdjMeta }).colorAdj
    editor.run(() => {
      editor.updateShape({
        id: singleId,
        type: 'image',
        props: { ...shape.props, assetId: originalAssetId },
        meta: nextMeta,
      })
    })
  }

  return (
    <div
      ref={drawerRef}
      className={`absolute bottom-0 right-0 top-0 z-[700] w-[320px] transition-transform duration-300 ease-out ${
        open ? 'translate-x-0' : 'translate-x-full'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="glass flex h-full flex-col border-l border-white/10">
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-medium text-white">
            <Palette className="h-4 w-4 text-white/70" />
            无损调色面板 (PS)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="thin-scroll flex-1 space-y-4 overflow-y-auto p-4">
          {!single ? (
            <div className="rounded-xl border border-dashed border-white/15 p-6 text-center">
              <SlidersHorizontal className="mx-auto mb-3 h-8 w-8 text-white/30" />
              <p className="text-sm leading-relaxed text-white/70">请选择一张图片进行调色</p>
              <p className="mt-2 text-xs text-white/40">支持亮度 · 对比度 · 饱和度 · 色相 · 曲线</p>
            </div>
          ) : (
            <>
              <div className="rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-[#F5F7FA]/60">
                无损调色：原图保留，调整仅写入副本资源，可随时重置。
                <div className="mt-1 truncate text-white/40">
                  当前图片：{getShapeLabel(editor, single)}
                </div>
              </div>

              {SLIDERS.map((s) => {
                const value = adj[s.key]
                return (
                  <div key={s.key}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="text-[#F5F7FA]/80">{s.label}</span>
                      <span className="tabular-nums text-white/70">
                        {value > 0 ? `+${value}` : value}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      value={value}
                      onChange={(e) => scheduleSlider(s.key, Number(e.target.value))}
                      onDoubleClick={() => scheduleSlider(s.key, 0)}
                      className="w-full"
                    />
                  </div>
                )
              })}

              <CurvesEditor
                curves={adj.curves}
                onChange={(curves) => scheduleApply({ ...adj, curves })}
              />

              {error && (
                <p className="rounded-lg bg-red-500/15 px-3 py-2 text-xs leading-relaxed text-red-300">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleReset}
                  className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/12 text-xs font-medium text-white transition-colors hover:bg-white/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重置为原图
                </button>
                {busy && (
                  <span className="flex items-center gap-1 text-[11px] text-white/60">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    处理中
                  </span>
                )}
              </div>
              {engine && (
                <p className="text-[10px] leading-relaxed text-white/35">
                  渲染引擎：{engine === 'webgl' ? 'WebGL 片段着色器' : 'Canvas 2D · 256 级 LUT 回退'}
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-[#F5F7FA]/40">
                双击滑块可快速归零该参数；曲线与滑块叠加生效。
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
