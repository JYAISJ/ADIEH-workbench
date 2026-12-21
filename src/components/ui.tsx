import { motion } from 'framer-motion'
import { ReactNode } from 'react'

const spring = { type: 'spring', stiffness: 520, damping: 40 } as const

function ActivePill({ layoutId }: { layoutId?: string }) {
  const cls = 'absolute inset-0 rounded-lg bg-white/20'
  if (!layoutId) return <span className={cls} />
  return <motion.span layoutId={layoutId} className={cls} transition={spring} />
}

export function IconButton({
  active,
  onClick,
  title,
  children,
  disabled,
  danger,
  layoutId,
}: {
  active?: boolean
  onClick?: () => void
  title?: string
  children: ReactNode
  disabled?: boolean
  danger?: boolean
  layoutId?: string
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (!disabled) onClick?.()
      }}
      className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        active ? 'text-white' : 'text-[#F5F7FA] hover:bg-white/12 hover:text-white'
      } ${danger ? 'hover:bg-red-500/25 hover:text-red-200' : ''}`}
    >
      {active && <ActivePill layoutId={layoutId} />}
      <span className="relative z-10">{children}</span>
    </button>
  )
}

export function TextButton({
  onClick,
  title,
  children,
  active,
  layoutId,
  disabled,
}: {
  onClick?: () => void
  title?: string
  children: ReactNode
  active?: boolean
  layoutId?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (!disabled) onClick?.()
      }}
      className={`relative flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        active ? 'text-white' : 'text-[#F5F7FA] hover:bg-white/12 hover:text-white'
      }`}
    >
      {active && <ActivePill layoutId={layoutId} />}
      <span className="relative z-10 flex shrink-0 items-center gap-1.5 whitespace-nowrap">{children}</span>
    </button>
  )
}

export function Divider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-white/20" />
}
