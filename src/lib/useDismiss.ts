import { useEffect, useRef, type RefObject } from 'react'

/**
 * 点击容器外部或按 Esc 时关闭弹层。
 * containerRef 应该包住“触发按钮 + 弹层本身”，这样点击触发按钮不会被当成外部点击。
 */
export function useDismiss(
  enabled: boolean,
  onDismiss: () => void,
  containerRef: RefObject<HTMLElement | null>
) {
  const cbRef = useRef(onDismiss)
  cbRef.current = onDismiss

  useEffect(() => {
    if (!enabled) return
    const onPointerDown = (e: PointerEvent) => {
      const el = containerRef.current
      const target = e.target as Node | null
      if (el && target && el.contains(target)) return
      cbRef.current()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cbRef.current()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [enabled, containerRef])
}
