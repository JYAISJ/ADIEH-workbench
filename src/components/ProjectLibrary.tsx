import { useCallback, useEffect, useState } from 'react'
import { Editor } from 'tldraw'
import { Check, FolderKanban, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  ProjectRecord,
  buildProjectRecord,
  deleteProject,
  getProject,
  listProjects,
  loadCurrentProjectId,
  putProject,
  saveCurrentProjectId,
} from '../lib/projects'

type DialogMode = 'save' | 'saveAs' | 'new' | 'rename'

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function dialogTitle(mode: DialogMode): string {
  switch (mode) {
    case 'save':
      return '保存当前画布'
    case 'saveAs':
      return '另存为新项目'
    case 'new':
      return '新建项目'
    default:
      return '重命名项目'
  }
}

export default function ProjectLibrary({
  editor,
  open,
  onClose,
  background,
  onBackgroundChange,
  showToast,
}: {
  editor: Editor
  open: boolean
  onClose: () => void
  background: string
  onBackgroundChange: (color: string) => void
  showToast: (msg: string, action?: { label: string; onClick: () => void }) => void
}) {
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [currentId, setCurrentId] = useState<string | null>(() => loadCurrentProjectId())
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{
    mode: DialogMode
    projectId?: string
    value: string
  } | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const list = await listProjects()
      setProjects(list)
      setCurrentId((cur) => {
        if (cur && !list.some((p) => p.id === cur)) {
          saveCurrentProjectId(null)
          return null
        }
        return cur
      })
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) void refresh()
  }, [open, refresh])

  useEffect(() => {
    if (!open) {
      setDialog(null)
      setDeleteId(null)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (dialog) setDialog(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, dialog, onClose])

  const saveCurrentToDisk = useCallback(
    async (name?: string): Promise<ProjectRecord | null> => {
      if (!currentId) return null
      const existing =
        projects.find((p) => p.id === currentId) ?? (await getProject(currentId))
      if (!existing) return null
      const record = await buildProjectRecord(editor, {
        id: existing.id,
        name: name ?? existing.name,
        createdAt: existing.createdAt,
        background,
      })
      await putProject(record)
      setProjects((prev) => [record, ...prev.filter((p) => p.id !== record.id)])
      return record
    },
    [currentId, projects, editor, background]
  )

  /** 切换/新建前保护当前画布：有当前项目就更新；没有就自动保存成一个项目。 */
  const ensureCurrentSaved = useCallback(async (): Promise<void> => {
    if (currentId) {
      const saved = await saveCurrentToDisk()
      if (saved) return
    }
    if (editor.getCurrentPageShapeIds().size > 0) {
      const name = `自动保存 ${formatDate(Date.now())}`
      const record = await buildProjectRecord(editor, { name, background })
      await putProject(record)
      setProjects((prev) => [record, ...prev])
      setCurrentId(record.id)
      saveCurrentProjectId(record.id)
    }
  }, [currentId, saveCurrentToDisk, editor, background])

  const handleSaveCurrent = async () => {
    if (busy) return
    if (!currentId) {
      setDialog({ mode: 'save', value: '未命名项目' })
      return
    }
    setBusy(true)
    try {
      const record = await saveCurrentToDisk()
      if (record) showToast(`已保存到「${record.name}」`)
      else {
        setCurrentId(null)
        saveCurrentProjectId(null)
        setDialog({ mode: 'save', value: '未命名项目' })
      }
    } catch (err) {
      showToast(`保存失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const submitDialog = async () => {
    if (!dialog || busy) return
    const name = dialog.value.trim()
    if (!name) {
      showToast('请输入项目名称')
      return
    }
    setBusy(true)
    try {
      if (dialog.mode === 'rename' && dialog.projectId) {
        const existing =
          projects.find((p) => p.id === dialog.projectId) ??
          (await getProject(dialog.projectId))
        if (!existing) throw new Error('项目不存在或已被删除')
        const record: ProjectRecord = { ...existing, name, updatedAt: Date.now() }
        await putProject(record)
        setProjects((prev) =>
          [record, ...prev.filter((p) => p.id !== record.id)].sort(
            (a, b) => b.updatedAt - a.updatedAt
          )
        )
        showToast('已重命名')
        setDialog(null)
        return
      }

      if (dialog.mode === 'save' || dialog.mode === 'saveAs') {
        const record = await buildProjectRecord(editor, { name, background })
        await putProject(record)
        setProjects((prev) => [record, ...prev])
        setCurrentId(record.id)
        saveCurrentProjectId(record.id)
        showToast(
          dialog.mode === 'saveAs' ? `已另存为「${record.name}」` : `已保存为「${record.name}」`
        )
        setDialog(null)
        return
      }

      if (dialog.mode === 'new') {
        await ensureCurrentSaved()
        const ids = [...editor.getCurrentPageShapeIds()]
        if (ids.length > 0) editor.deleteShapes(ids)
        const assets = editor.getAssets()
        if (assets.length > 0) editor.deleteAssets(assets)
        editor.setCamera({ x: 0, y: 0, z: 1 })
        editor.clearHistory()

        const record = await buildProjectRecord(editor, { name, background })
        await putProject(record)
        setProjects((prev) => [record, ...prev])
        setCurrentId(record.id)
        saveCurrentProjectId(record.id)
        showToast(`已新建项目「${record.name}」`)
        setDialog(null)
        onClose()
      }
    } catch (err) {
      showToast(`操作失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const handleLoad = async (project: ProjectRecord) => {
    if (busy) return
    if (project.id === currentId) {
      onClose()
      return
    }
    setBusy(true)
    try {
      await ensureCurrentSaved()
      const latest = await getProject(project.id)
      if (!latest) {
        showToast('项目不存在或已被删除')
        await refresh()
        return
      }
      editor.loadSnapshot(latest.snapshot)
      editor.clearHistory()
      setCurrentId(latest.id)
      saveCurrentProjectId(latest.id)
      onBackgroundChange(latest.background || background)
      showToast(`已打开「${latest.name}」`)
      onClose()
    } catch (err) {
      showToast(`打开项目失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      await deleteProject(id)
      setProjects((prev) => prev.filter((p) => p.id !== id))
      if (currentId === id) {
        setCurrentId(null)
        saveCurrentProjectId(null)
      }
      setDeleteId(null)
      showToast('已删除项目')
    } catch (err) {
      showToast(`删除失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[950] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="glass-strong relative flex h-[min(88vh,860px)] w-[min(1180px,94vw)] flex-col overflow-hidden rounded-3xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <span className="flex items-center gap-2 text-lg font-semibold text-white">
            <FolderKanban className="h-5 w-5 text-white/70" />
            项目
            <span className="ml-2 text-xs font-normal text-white/35">
              画布快照保存在本地 IndexedDB
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveCurrent()}
              disabled={busy}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-white/90 px-3 text-xs font-semibold text-black transition-colors hover:bg-white disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              保存当前画布
            </button>
            <button
              type="button"
              onClick={() =>
                setDialog({
                  mode: 'saveAs',
                  value: currentId
                    ? `${projects.find((p) => p.id === currentId)?.name ?? '未命名项目'} 副本`
                    : '未命名项目',
                })
              }
              disabled={busy}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs text-white transition-colors hover:bg-white/18 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              另存为
            </button>
            <button
              type="button"
              onClick={onClose}
              title="关闭项目库"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="thin-scroll flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-white/50">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载项目…
            </div>
          ) : loadError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3">
              <p className="max-w-md text-center text-sm leading-relaxed text-red-300">
                项目库加载失败：{loadError}
              </p>
              <button
                type="button"
                onClick={() => void refresh()}
                className="rounded-xl bg-white/10 px-4 py-2 text-xs text-white hover:bg-white/18"
              >
                重试
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
              <button
                type="button"
                onClick={() => setDialog({ mode: 'new', value: '未命名项目' })}
                disabled={busy}
                className="group flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-white/[0.02] text-white/50 transition-colors hover:border-white/45 hover:bg-white/[0.05] hover:text-white disabled:opacity-50"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/8 transition-colors group-hover:bg-white/15">
                  <Plus className="h-5 w-5" />
                </span>
                <span className="text-sm">新建项目</span>
              </button>

              {projects.map((project) => {
                const isCurrent = currentId === project.id
                return (
                  <div
                    key={project.id}
                    className={`group overflow-hidden rounded-2xl border bg-black/30 transition-colors ${
                      isCurrent ? 'border-white/60' : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-black/50">
                      <button
                        type="button"
                        onClick={() => void handleLoad(project)}
                        className="block h-full w-full"
                        title={`打开项目：${project.name}`}
                      >
                        {project.thumbnail ? (
                          <img
                            src={project.thumbnail}
                            alt=""
                            draggable={false}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-xs text-white/30">
                            无缩略图
                          </span>
                        )}
                      </button>

                      <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          title="重命名"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDialog({ mode: 'rename', projectId: project.id, value: project.name })
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/65 text-white/75 hover:bg-black/85 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="删除"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDeleteId(project.id)
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/65 text-white/75 hover:bg-red-500/70 hover:text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {deleteId === project.id && (
                        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/70 p-2">
                          <button
                            type="button"
                            onClick={() => void handleDelete(project.id)}
                            disabled={busy}
                            className="rounded-lg bg-red-500/85 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(null)}
                            className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/18"
                          >
                            取消
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-start justify-between gap-2 px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleLoad(project)}
                        className="min-w-0 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm text-[#F5F7FA]/90">{project.name}</span>
                          {isCurrent && (
                            <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-white/80">
                              当前
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-white/40">
                          更新于 {formatDate(project.updatedAt)}
                        </div>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {busy && !dialog && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/35">
            <span className="glass flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-white">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              处理中…
            </span>
          </div>
        )}

        {dialog && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-4">
            <div className="glass-strong w-[min(420px,90vw)] rounded-2xl p-5">
              <div className="mb-3 text-sm font-medium text-white">{dialogTitle(dialog.mode)}</div>
              <input
                autoFocus
                value={dialog.value}
                onChange={(e) => setDialog((d) => (d ? { ...d, value: e.target.value } : d))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitDialog()
                  if (e.key === 'Escape') setDialog(null)
                }}
                placeholder="项目名称"
                className="h-10 w-full rounded-lg border border-white/15 bg-black/40 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-white/40"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="h-9 rounded-lg bg-white/10 px-4 text-xs text-white transition-colors hover:bg-white/18"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void submitDialog()}
                  disabled={busy}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-white/90 px-4 text-xs font-semibold text-black transition-colors hover:bg-white disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {dialog.mode === 'rename' ? '重命名' : dialog.mode === 'new' ? '创建' : '保存'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
