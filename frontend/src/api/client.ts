// API çağrılarının tek çıkış noktası: adres birleştirme ve hata çevirisi.
//
// Bu fazda üyelik, ilan ve favori uç noktaları arayüzden çağrılmaz; backend'de
// kodları durur (Faz 2'de üyelikle birlikte bağlanacak). Arayüz yalnızca
// değerleme, katalog, emsal ve piyasa uç noktalarını kullanır.

import type {
  CatalogList,
  CatalogQuery,
  CatalogSpecs,
  CatalogSpecsQuery,
  ComparableResponse,
  Explanation,
  GiderOzeti,
  MarketTrends,
  PredictionResponse,
  PredictBody,
} from './types'

// Geliştirme sunucusunda Vite proxy'si `/api` önekini kırpıp FastAPI'ye
// yönlendirir. Üretimde tersine vekil aynı işi yapar; farklı bir adres
// gerekiyorsa VITE_API_BASE_URL ile verilir.
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/api'

// ---------------------------------------------------------------------------
// Hata tipi
// ---------------------------------------------------------------------------
// API'den gelen doğrulama mesajları Türkçe ve kullanıcıya gösterilebilir;
// ağ/sunucu hatalarında daha anlaşılır bir metin üretilir.
export class ApiError extends TypeError {
  readonly status: number
  readonly detail: unknown

  constructor(message: string, status: number, detail: unknown = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

// Pydantic doğrulama hatalarında alan adlarını Türkçe etikete çevirir.
const FIELD_LABELS: Record<string, string> = {
  brand: 'Marka',
  model: 'Model',
  model_year: 'Model yılı',
  km: 'Kilometre',
  engine_cc: 'Motor hacmi',
  engine_power_hp: 'Motor gücü',
  door_count: 'Kapı sayısı',
  equipment: 'Paket',
  fuel_type: 'Yakıt tipi',
  transmission: 'Vites',
  body_type: 'Kasa tipi',
  damage_record: 'Ağır hasar kaydı',
  coverage: 'Güven aralığı',
  plaka_degisimi: 'Plaka değişimi',
  marka: 'Marka',
  yil: 'Yıl',
  seviye: 'Seviye',
}

interface ValidationItem {
  loc?: unknown[]
  msg?: string
}

async function toApiError(response: Response): Promise<ApiError> {
  let detail: unknown = null
  try {
    const body = (await response.json()) as { detail?: unknown }
    detail = body.detail ?? null
  } catch {
    detail = null
  }

  // Dizgi detay doğrudan kullanıcıya gösterilebilir (örn. 422 katalog hatası).
  if (typeof detail === 'string' && detail.trim()) {
    return new ApiError(detail, response.status, detail)
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const parts: string[] = []
    for (const raw of detail as ValidationItem[]) {
      const field = Array.isArray(raw.loc) ? raw.loc[raw.loc.length - 1] : undefined
      const label = typeof field === 'string' ? (FIELD_LABELS[field] ?? field) : null
      const message = typeof raw.msg === 'string' ? raw.msg : 'geçersiz değer'
      parts.push(label ? `${label}: ${message}` : message)
    }
    return new ApiError(
      `Gönderilen değerler geçersiz — ${parts.join('; ')}`,
      response.status,
      detail,
    )
  }

  if (response.status === 422) {
    return new ApiError(
      'Seçilen araç doğrulanamadı. Marka, model ve yıl bilgisini katalogdan yeniden seçin.',
      422,
    )
  }
  if (response.status === 404) {
    return new ApiError('İstenen kayıt bulunamadı.', 404)
  }
  if (response.status === 503) {
    return new ApiError(
      'Değerleme servisi şu anda yanıt veremiyor. Sunucunun çalıştığını doğrulayıp yeniden deneyin.',
      503,
    )
  }
  return new ApiError(
    `Sunucu isteği tamamlayamadı (HTTP ${response.status}). Birkaç saniye sonra yeniden deneyin.`,
    response.status,
  )
}

// ---------------------------------------------------------------------------
// Temel istek
// ---------------------------------------------------------------------------
interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    throw new ApiError(
      'Sunucuya ulaşılamadı. Arka ucun http://localhost:8000 adresinde çalıştığını kontrol edin.',
      0,
    )
  }

  if (!response.ok) {
    throw await toApiError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

// Sorgu dizesi kurucusu: boş/undefined değerler atlanır.
export function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

// --- Değerleme -------------------------------------------------------------
export const valuationApi = {
  predict: (body: PredictBody, signal?: AbortSignal) =>
    request<PredictionResponse>('/predict', { method: 'POST', body, signal }),

  explain: (body: PredictBody, signal?: AbortSignal) =>
    request<Explanation>('/explain', { method: 'POST', body, signal }),

  // Değerlemeyi yeniden yapmadan yalnızca gider özetini günceller
  // (plaka değişimi gibi bir seçim değiştiğinde kullanılır).
  expenses: (body: PredictBody, signal?: AbortSignal) =>
    request<GiderOzeti>('/expenses', { method: 'POST', body, signal }),

  comparables: (
    params: { brand: string; model: string; model_year: number; km: number; limit?: number },
    signal?: AbortSignal,
  ) => request<ComparableResponse>(`/comparables${query(params)}`, { signal }),
}

// --- Katalog ---------------------------------------------------------------
export const catalogApi = {
  list: (params: CatalogQuery, signal?: AbortSignal) =>
    request<CatalogList>(`/catalog${query(params)}`, { signal }),

  specs: (params: CatalogSpecsQuery, signal?: AbortSignal) =>
    request<CatalogSpecs>(`/catalog/specs${query(params)}`, { signal }),
}

// --- Piyasa ----------------------------------------------------------------
export const marketApi = {
  trends: (signal?: AbortSignal) => request<MarketTrends>('/market-trends', { signal }),
}
