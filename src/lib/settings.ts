export type ApiQuality = 'standard' | 'hd' | 'ultra'

export interface ApiSettings {
  baseUrl: string
  apiKey: string
  model: string
  quality: ApiQuality
  aspectRatio: string
  /** 是否通过 dev 代理 /api-proxy 转发（用于绕过浏览器 CORS） */
  useProxy: boolean
  /** 模型下拉是否显示全部模型（默认只显示生图模型） */
  showAllModels: boolean
}

const BG_KEY = 'jyai.canvas.background'
const API_KEY = 'jyai.api.settings'

export const DEFAULT_BACKGROUND = '#1a1a1a'

export const DEFAULT_API_SETTINGS: ApiSettings = {
  baseUrl: '',
  apiKey: '',
  model: 'gpt-image-1',
  quality: 'standard',
  aspectRatio: '1:1',
  useProxy: false,
  showAllModels: false,
}

export const QUALITY_OPTIONS: { value: ApiQuality; label: string }[] = [
  { value: 'standard', label: '标准 (1K)' },
  { value: 'hd', label: '高清 (2K)' },
  { value: 'ultra', label: '超清 (4K)' },
]

export const ASPECT_RATIO_OPTIONS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9']

/** 质量短标签：standard→1K / hd→2K / ultra→4K */
export function qualityShortLabel(quality: ApiQuality): string {
  return quality === 'ultra' ? '4K' : quality === 'hd' ? '2K' : '1K'
}

export function loadBackground(): string {
  try {
    const v = localStorage.getItem(BG_KEY)
    return v && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : DEFAULT_BACKGROUND
  } catch {
    return DEFAULT_BACKGROUND
  }
}

export function saveBackground(color: string) {
  try {
    localStorage.setItem(BG_KEY, color)
  } catch {
    /* ignore */
  }
}

export function loadApiSettings(): ApiSettings {
  try {
    const raw = localStorage.getItem(API_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ApiSettings>
      return {
        baseUrl: parsed.baseUrl ?? '',
        apiKey: parsed.apiKey ?? '',
        model: parsed.model || 'gpt-image-1',
        quality: parsed.quality || 'standard',
        aspectRatio: parsed.aspectRatio || '1:1',
        useProxy: Boolean(parsed.useProxy),
        showAllModels: Boolean(parsed.showAllModels),
      }
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_API_SETTINGS }
}

export function saveApiSettings(settings: ApiSettings) {
  try {
    localStorage.setItem(API_KEY, JSON.stringify(settings))
  } catch {
    /* ignore */
  }
}

const MODELS_KEY = 'jyai.api.models'

/** 已拉取过的模型列表（供创作浮层下拉复用） */
export function loadModelList(): string[] {
  try {
    const raw = localStorage.getItem(MODELS_KEY)
    if (raw) {
      const arr = JSON.parse(raw) as unknown
      if (Array.isArray(arr)) return arr.filter((x): x is string => typeof x === 'string')
    }
  } catch {
    /* ignore */
  }
  return []
}

export function saveModelList(models: string[]) {
  try {
    localStorage.setItem(MODELS_KEY, JSON.stringify(models))
  } catch {
    /* ignore */
  }
}

/** Normalize a hex string (supports #RGB and #RRGGBB) or return null. */
export function normalizeHex(input: string): string | null {
  let hex = input.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('')
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return '#' + hex.toLowerCase()
  }
  return null
}

export function isLightColor(hex: string): boolean {
  const normalized = normalizeHex(hex)
  if (!normalized) return false
  const r = parseInt(normalized.slice(1, 3), 16)
  const g = parseInt(normalized.slice(3, 5), 16)
  const b = parseInt(normalized.slice(5, 7), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150
}
