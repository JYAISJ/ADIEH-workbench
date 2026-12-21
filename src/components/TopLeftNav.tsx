import { FolderKanban, Layers } from 'lucide-react'
import { IconButton } from './ui'

export default function TopLeftNav({
  layersOpen,
  onToggleLayers,
  onOpenProjects,
}: {
  layersOpen: boolean
  onToggleLayers: () => void
  onOpenProjects: () => void
}) {
  return (
    <div className="glass absolute left-3 top-3 z-[600] flex items-center gap-0.5 rounded-xl px-1 py-1">
      <IconButton
        layoutId="topleft-layers"
        active={layersOpen}
        onClick={onToggleLayers}
        title="图层"
      >
        <Layers className="h-4 w-4" />
      </IconButton>
      <span className="mx-0.5 h-5 w-px bg-white/15" />
      <IconButton onClick={onOpenProjects} title="项目库">
        <FolderKanban className="h-4 w-4" />
      </IconButton>
      <span className="mx-0.5 h-5 w-px bg-white/15" />
      <span className="px-2 text-[11px] font-semibold tracking-wide text-white/85">
        ADIEH工作台
      </span>
    </div>
  )
}
