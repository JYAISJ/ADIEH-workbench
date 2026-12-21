import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Palette } from 'lucide-react'
import { normalizeHex } from '../lib/settings'
import { useDismiss } from '../lib/useDismiss'

const QUICK_COLORS = ['#ffffff', '#f5f5f5', '#1e1e1e', '#000000']

export default function BackgroundPicker({
  background,
  onBackground,
}: {
  background: string
  onBackground: (color: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [hexInput, setHexInput] = useState(background)
  const wrapRef = useRef<HTMLDivElement>(null)

  useDismiss(open, () => setOpen(false), wrapRef)

  useEffect(() => {
    if (open) setHexInput(background)
  }, [open, background])

  const handleHex = (value: string) => {
    setHexInput(value)
    const normalized = normalizeHex(value)
    if (normalized) onBackground(normalized)
  }

  return (
    <div ref={wrapRef} className="absolute right-3 top-3 z-[600]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="画布背景色"
        className="glass relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl transition-transform hover:scale-105"
      >
        <span
          className="absolute inset-1.5 rounded-lg border border-white/30"
          style={{ backgroundColor: background }}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="glass-strong absolute right-0 top-full mt-2 w-[248px] rounded-2xl p-4"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center gap-2 text-xs font-medium text-white">
              <Palette className="h-3.5 w-3.5 text-white/70" />
              画布背景色
            </div>

            <input
              type="color"
              value={background}
              onChange={(e) => handleHex(e.target.value)}
              className="h-10 w-full"
            />

            <div className="mt-3 flex items-center gap-2">
              <input
                value={hexInput}
                onChange={(e) => handleHex(e.target.value)}
                placeholder="#1E1E1E"
                spellCheck={false}
                className="h-8 min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-white/40"
              />
              <span
                className="h-8 w-8 shrink-0 rounded-lg border border-white/20"
                style={{ backgroundColor: background }}
              />
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2">
              {QUICK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleHex(c)}
                  title={c.toUpperCase()}
                  className={`h-8 rounded-lg border transition-transform hover:scale-110 ${
                    background === c ? 'border-white' : 'border-white/15'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
