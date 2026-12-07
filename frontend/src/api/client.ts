// API çağrılarının tek çıkış noktası: adres birleştirme, JWT taşıma ve hata
// çevirisi burada yapılır. Bileşenler fetch'i doğrudan çağırmaz.

import type { User } from './types'

// Geliştirme sunucusunda Vite proxy'si `/api` önekini kırpıp FastAPI'ye
// yönlendirir. Üretimde tersine vekil aynı işi yapar; farklı bir adres
// gerekiyorsa VITE_API_BASE_URL ile verilir.
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/api'

const TOKEN_KEY = 'arac-deger.token'
const USER_KEY = 'arac-deger.user'

// ---------------------------------------------------------------------------
// Oturum saklama
// ---------------------------------------------------------------------------
// localStorage kapalı olabilir (gizli pencere, katı çerez politikası); bu
// durumda okuma/yazma sessizce başarısız olur ve uygulama ziyaretçi olarak
// çalışmaya devam eder.

export function readToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function readStoredUser(): User | null {
  try {
    const raw = window.localStorage.getItem(USER_KEY)
    return raw ? (JSON.parse(raw) as User) : null
  } catch {
    return null
  }
}

export function storeSession(token: string, user: User): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, token)
    window.localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    // Saklanamadıysa oturum yalnızca bu sekmede yaşar.
  }
}

export function clearSession(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY)
    window.localStorage.removeItem(USER_KEY)
  } catch {
    // yoksay
  }
}

// ---------------------------------------------------------------------------
// Hata tipi
// ---------------------------------------------------------------------------
export class ApiError extends TypeError {
  readonly status: number
  readonly detail: unknown

  constructor(message: string, status: number, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }

  get isAuthError(): boolean {
    return this.status === 401
  }
}

// Doğrulama hatalarında FastAPI alan adı döndürür; kullanıcıya Türkçe
// etiketle gösterilir.
const FIELD_LABELS: Record<string, string> = {
  brand: 'Marka',
  model: 'Model',
  model_year: 'Model yılı',
  km: 'Kilometre',
  engine_cc: 'Motor hacmi',
  engine_power_hp: 'Motor gücü',
  door_count: 'Kapı sayısı',
  equipment: 'Donanım',
  fuel_type: 'Yakıt tipi',
  transmission: 'Vites',
  body_type: 'Kasa tipi',
  color: 'Renk',
  city: 'Şehir',
  seller_type: 'Satıcı tipi',
  drive_type: 'Çekiş tipi',
  damage_record: 'Ağır hasar kaydı',
  damage_unspecified: 'Hasar bilgisi',
  asking_price: 'İstenen fiyat',
  email: 'E-posta',
  password: 'Şifre',
  full_name: 'Ad soyad',
  id_token: 'Google belirteci',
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

  if (typeof detail === 'string' && detail.trim()) {
    return new ApiError(detail, response.status, detail)
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const parts: string[] = []
    for (const raw of detail as ValidationItem[]) {
      const field = Array.isArray(raw.loc) ? raw.loc[raw.loc.length - 1] : undefined
      const label = typeof field === 'string' ? FIELD_LABELS[field] ?? field : null
      const message = typeof raw.msg === 'string' ? raw.msg : 'geçersiz değer'
      parts.push(label ? `${label}: ${message}` : message)
    }
    return new ApiError(
      `Gönderilen değerler geçersiz — ${parts.join('; ')}`,
      response.status,
      detail,
    )
  }

  if (response.status === 401) {
    return new ApiError('Oturum geçersiz veya süresi dolmuş. Yeniden giriş yapın.', 401)
  }
  if (response.status === 403) {
    return new ApiError('Bu işlem için yetkiniz yok.', 403)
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
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  auth?: boolean
  signal?: AbortSignal
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = false, signal } = options

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (auth) {
    const token = readToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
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
