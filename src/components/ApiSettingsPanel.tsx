import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  Check,
  CloudCog,
  Eye,
  EyeOff,
  List,
  ListPlus,
  Loader2,
  Pencil,
  Search,
  X,
} from 'lucide-react'
import { fetchModels } from '../lib/apiClient'
import {
  ApiSettings,
  loadApiSettings,
  loadModelList,
  saveApiSettings,
  saveModelList,
} from '../lib/settings'
import { useDismiss } from '../lib/useDismiss'
import { isImageGenerationModel } from '../lib/modelFilter'

const inputCls =
  'h-9 w-full rounded-lg border border-white/15 bg-black/40 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-white/40'

const selectCls =
  'h-9 w-full rounded-lg border border-white/15 bg-black/40 px-2 text-sm text-white outline-none focus:border-white/40 [&>option]:bg-[#15171c]'

/** 火山方舟 API Key：历史 UUID、32 位十六进制，或新版 ark-... 前缀 */
function looksLikeArkKey(key: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return true
  if (/^[0-9a-f]{32}$/i.test(key)) return true
  if (/^ark-/i.test(key)) return true
  return false
}

export default function ApiSettingsPanel() {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState<ApiSettings>(() => loadApiSettings())
  const [showKey, setShowKey] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const [manualModel, setManualModel] = useState(false)
  const [modelQuery, setModelQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)
  const savedTimer = useRef<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  useDismiss(open, () => setOpen(false), wrapRef)

  useEffect(() => {
    if (open) {
      setSettings(loadApiSettings())
      setModels(loadModelList())
    }
  }, [open])

  const update = (patch: Partial<ApiSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveApiSettings(next)
      return next
    })
    setSavedFlash(true)
    if (savedTimer.current) window.clearTimeout(savedTimer.current)
    savedTimer.current = window.setTimeout(() => setSavedFlash(false), 1200)
  }

  const handleFetchModels = async () => {
    setLoading(true)
    setResult(null)
    try {
      const list = await fetchModels(settings)
      setModels(list)
      saveModelList(list)
      setModelQuery('')
      const imageModels = list.filter(isImageGenerationModel)
      setResult({
        ok: true,
        msg: `已连接，共获取 ${list.length} 个模型（生图模型 ${imageModels.length} 个）`,
      })
      // 若当前模型不在列表且列表非空，优先选一个图像模型；
      // 但用户手填的 ep-... 接入点 / doubao-seedream 模型（/models 里通常查不到）要保留
      const current = settings.model.trim()
      const keepCurrent = /^ep-/i.test(current) || /^doubao-seedream/i.test(current)
      if (list.length > 0 && !list.includes(settings.model) && !keepCurrent && imageModels.length > 0) {
        const pick =
          imageModels.find((m) => /seedream-4[-.]0/i.test(m)) || imageModels[0]
        update({ model: pick })
      }
    } catch (err) {
      setResult({ ok: false, msg: err instanceof Error ? err.message : String(err) })
    } finally {
      setLoading(false)
    }
  }

  const baseTrim = settings.baseUrl.trim()
  const baseInvalid = baseTrim !== '' && !/^https?:\/\//i.test(baseTrim)
  const isEpBase = /^ep-/i.test(baseTrim)
  const isArkHost = /volces\.com|bytepluses\.com/i.test(baseTrim)
  const apiKeyTrim = settings.apiKey.trim()
  const arkKeyLooksWrong = isArkHost && apiKeyTrim !== '' && !looksLikeArkKey(apiKeyTrim)

  const imageModels = models.filter(isImageGenerationModel)
  const visibleModels = settings.showAllModels ? models : imageModels
  const query = modelQuery.trim().toLowerCase()
  const filteredModels = query
    ? visibleModels.filter((m) => m.toLowerCase().includes(query))
    : visibleModels
  const modelOptions = (() => {
    const set = new Set(filteredModels)
    if (settings.model) set.add(settings.model)
    return Array.from(set)
  })()

  const addModelToList = (raw: string) => {
    const m = raw.trim()
    if (!m) return
    const next = models.includes(m) ? models : [...models, m]
    setModels(next)
    saveModelList(next)
    setManualModel(false)
    setModelQuery('')
    setResult({ ok: true, msg: `已把模型加入列表：${m}` })
  }

  return (
    <div ref={wrapRef} className="absolute right-14 top-3 z-[600]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="API 设置"
        className="glass flex h-9 w-9 items-center justify-center rounded-xl text-[#F5F7FA] transition-colors hover:text-white"
      >
        <CloudCog className="h-4 w-4" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="glass-strong absolute right-0 top-full mt-2 max-h-[80vh] w-[340px] overflow-y-auto rounded-2xl p-4 thin-scroll"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium text-white">
                <CloudCog className="h-4 w-4 text-white/70" />
                API 设置
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-6 w-6 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* Base URL */}
              <div>
                <label className="mb-1.5 block text-xs text-[#F5F7FA]/70">Base URL</label>
                <input
                  value={settings.baseUrl}
                  onChange={(e) => update({ baseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1 或 https://ark.cn-beijing.volces.com/api/v3"
                  spellCheck={false}
                  className={inputCls}
                />
                <p className="mt-1 text-[11px] leading-relaxed text-[#F5F7FA]/45">
                  自动去除末尾斜杠；兼容 OpenAI / 火山方舟 / Gemini / 中转站
                </p>
                {baseInvalid && (
                  <div className="mt-1.5 rounded-lg bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-300/90">
                    <AlertTriangle className="mr-1 inline h-3 w-3" />
                    {isEpBase ? (
                      <>
                        Base URL 填成了火山方舟的接入点 <code>ep-...</code>。Base URL 应填{' '}
                        <code>https://ark.cn-beijing.volces.com/api/v3</code>，接入点请填到「模型」里。
                      </>
                    ) : (
                      'Base URL 需以 http:// 或 https:// 开头。'
                    )}
                    {isEpBase && (
                      <button
                        type="button"
                        onClick={() =>
                          update({
                            baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
                            model: baseTrim,
                          })
                        }
                        className="mt-1.5 block rounded-md bg-white/15 px-2 py-1 text-[11px] text-white hover:bg-white/25"
                      >
                        一键改为火山方舟配置（把 ep-… 填到模型）
                      </button>
                    )}
                  </div>
                )}
                {isArkHost && (
                  <p className="mt-1 text-[11px] text-emerald-300/80">
                    已识别火山方舟：请求会自动通过本地开发代理转发（无需勾选代理）。
                  </p>
                )}
                {isArkHost && !/\/api\/v3\/?$/i.test(baseTrim) && (
                  <p className="mt-1 text-[11px] text-amber-300/80">
                    火山方舟 Base URL 需以 /api/v3 结尾（例如 https://ark.cn-beijing.volces.com/api/v3）。
                  </p>
                )}
              </div>

              {/* API Key */}
              <div>
                <label className="mb-1.5 block text-xs text-[#F5F7FA]/70">API Key</label>
                <div className="relative">
                  <input
                    value={settings.apiKey}
                    onChange={(e) => update({ apiKey: e.target.value })}
                    type={showKey ? 'text' : 'password'}
                    placeholder="sk-..."
                    spellCheck={false}
                    className={`${inputCls} pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    title={showKey ? '隐藏' : '显示'}
                    className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-white/60 hover:text-white"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {isArkHost && (
                  <p className="mt-1 text-[11px] leading-relaxed text-[#F5F7FA]/45">
                    火山方舟 Key 在控制台「API Key 管理」创建，格式为 UUID 或{' '}
                    <code className="rounded bg-black/40 px-1">ark-&lt;uuid&gt;-&lt;后缀&gt;</code>
                    ；不是 IAM 的 AK/SK。若报 “API key format is incorrect”，请重新复制。
                  </p>
                )}
                {arkKeyLooksWrong && (
                  <div className="mt-1.5 rounded-lg bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-300/90">
                    <AlertTriangle className="mr-1 inline h-3 w-3" />
                    当前 Key 的格式看起来不是火山方舟的 Key。请到「API Key 管理」重新复制（UUID 或{' '}
                    <code className="rounded bg-black/40 px-1">ark-&lt;uuid&gt;-&lt;后缀&gt;</code>
                    ），不要使用 IAM 的 AK/SK；否则会返回 “API key format is incorrect”。如果你用的是中转站/内部平台发的 Key，请把 Base URL 改成那个平台给你的地址，而不是火山方舟官方域名。
                    <a
                      href="https://console.volcengine.com/ark/region:cn-beijing/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 block font-medium text-white underline decoration-white/30 underline-offset-2 hover:decoration-white"
                    >
                      打开火山方舟「API Key 管理」→
                    </a>
                  </div>
                )}
              </div>

              {/* 测试连接 & 获取模型 */}
              <button
                type="button"
                onClick={handleFetchModels}
                disabled={loading}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-white/14 text-sm font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudCog className="h-4 w-4" />}
                测试连接 & 获取模型
              </button>

              {result && (
                <div
                  className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs leading-relaxed ${
                    result.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                  }`}
                >
                  {result.ok ? (
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="break-all">{result.msg}</span>
                </div>
              )}
              {result &&
                !result.ok &&
                isArkHost &&
                /401|Authentication|API key/i.test(result.msg) && (
                  <a
                    href="https://console.volcengine.com/ark/region:cn-beijing/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-lg bg-white/8 px-3 py-2 text-center text-[11px] text-white transition-colors hover:bg-white/14"
                  >
                    去火山方舟控制台「API Key 管理」复制正确 Key →
                  </a>
                )}

              {/* 选择模型 */}
              <div>
                <label className="mb-1.5 block text-xs text-[#F5F7FA]/70">选择模型</label>
                {models.length > 0 && !manualModel ? (
                  <>
                    <label className="mb-1.5 flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-white/60">
                      <input
                        type="checkbox"
                        checked={settings.showAllModels}
                        onChange={(e) => update({ showAllModels: e.target.checked })}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-white"
                      />
                      <span>
                        显示全部模型（默认只显示生图模型，已过滤 {models.length - imageModels.length} 个对话/向量/语音等模型）
                      </span>
                    </label>
                    <div className="mb-1.5 flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2">
                      <Search className="h-3.5 w-3.5 shrink-0 text-white/40" />
                      <input
                        value={modelQuery}
                        onChange={(e) => setModelQuery(e.target.value)}
                        placeholder={`搜索 ${visibleModels.length} 个模型…`}
                        spellCheck={false}
                        className="h-8 w-full bg-transparent text-xs text-white outline-none placeholder:text-white/30"
                      />
                    </div>
                    <div className="flex gap-1.5">
                      <select
                        value={settings.model}
                        onChange={(e) => {
                          const v = e.target.value
                          if (v === '__manual__') setManualModel(true)
                          else update({ model: v })
                        }}
                        className={selectCls}
                      >
                        {!settings.model && (
                          <option value="" disabled>
                            从列表选择…
                          </option>
                        )}
                        {modelOptions.map((m) => (
                          <option key={m} value={m}>
                            {m}
                            {!models.includes(m) ? '（当前）' : ''}
                          </option>
                        ))}
                        <option value="__manual__">✍️ 手动输入模型名…</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setManualModel(true)}
                        title="手动输入"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 text-white/70 hover:bg-white/10 hover:text-white"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                    {filteredModels.length === 0 && (
                      <p className="mt-1 text-[11px] leading-relaxed text-white/40">
                        {query
                          ? '没有匹配的模型，可切换到手输并加入列表。'
                          : '没有匹配的生图模型；可勾选上方「显示全部模型」查看完整列表。'}
                      </p>
                    )}
                  </>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      value={settings.model}
                      onChange={(e) => update({ model: e.target.value })}
                      placeholder="如 doubao-seedream-4-0-20260415 / gpt-image-1"
                      spellCheck={false}
                      className={inputCls}
                    />
                    {models.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setManualModel(false)}
                        title="从列表选择"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 text-white/70 hover:bg-white/10 hover:text-white"
                      >
                        <List className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
                {settings.model.trim() && !models.includes(settings.model.trim()) && (
                  <button
                    type="button"
                    onClick={() => addModelToList(settings.model)}
                    className="mt-1.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-white/10 text-[11px] text-white/80 transition-colors hover:bg-white/16 hover:text-white"
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                    把「{settings.model.trim()}」加入模型列表（生成时可选）
                  </button>
                )}
                {settings.model && (
                  <p className="mt-1 truncate text-[11px] text-[#F5F7FA]/50">
                    当前激活：<span className="text-white/80">{settings.model}</span>
                  </p>
                )}
              </div>

              {/* 保存提示 + CORS 提示 */}
              <div className="flex items-center gap-2 border-t border-white/10 pt-3">
                <span className="flex h-5 items-center gap-1 text-xs text-[#F5F7FA]/70">
                  {savedFlash && (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      已自动保存
                    </>
                  )}
                </span>
              </div>

              <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-[#F5F7FA]/75">
                <input
                  type="checkbox"
                  checked={settings.useProxy}
                  onChange={(e) => update({ useProxy: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-white"
                />
                <span>
                  通过本地开发代理 <code className="rounded bg-black/40 px-1">/api-proxy</code>{' '}
                  转发请求（遇到 CORS 时勾选；火山方舟会自动启用）
                </span>
              </label>

              <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-300/90">
                <AlertTriangle className="mr-1 inline h-3 w-3" />
                代理会自动转发到当前 Base URL，不需要改{' '}
                <code className="rounded bg-black/40 px-1">vite.config.ts</code>。火山方舟（
                <code className="rounded bg-black/40 px-1">*.volces.com</code>
                ）禁止浏览器直连，已自动走代理；其它 API 被 CORS 拦截时勾选上方开关。仅 dev /
                preview 生效，生产部署需自备后端代理。
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
