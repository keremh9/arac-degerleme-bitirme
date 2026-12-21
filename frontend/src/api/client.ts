// API çağrılarının tek çıkış noktası: adres birleştirme, kimlik başlığı ve
// hata çevirisi.
//
// Kimlik: giriş yapan kullanıcının JWT'si `session` modülünde tutulur; burada
// yalnızca "şu anki belirteç" okunur. Böylece her çağrı kendi başlığını
// taşımak zorunda kalmaz.

import type {
  AdminUser,
  AdminUsers,
  CatalogList,
  CatalogQuery,
  CatalogSpecs,
  CatalogSpecsQuery,
  ComparableResponse,
  DealerApplication,
  DealerApplicationBody,
  Explanation,
  GiderOzeti,
  Listing,
  ListingCreateBody,
  ListingDetail,
  ListingQuery,
  ListingUpdateBody,
  ListingWithMeta,
  LoginBody,
  MarketTrends,
  PredictionResponse,
  PredictBody,
  ProfileUpdateBody,
  RegisterBody,
  RegisterResponse,
  ResendVerificationResponse,
  Role,
  SavedListing,
  TokenResponse,
  User,
  VerifyEmailBody,
} from './types'
import { getToken } from '../state/session'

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
  /** `X-Auth-Status` başlığı (örn. `email_not_verified`) — yoksa null. */
  readonly authStatus: string | null
  /** `Retry-After` başlığı (saniye) — 429 yanıtlarında dolu olabilir. */
  readonly retryAfter: number | null

  constructor(
    message: string,
    status: number,
    detail: unknown = null,
    headers?: { authStatus?: string | null; retryAfter?: number | null },
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
    this.authStatus = headers?.authStatus ?? null
    this.retryAfter = headers?.retryAfter ?? null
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
  kvkk_accepted: 'KVKK onayı',
  code: 'Doğrulama kodu',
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

  // Kimlik/rate-limit başlıkları: arayüz buna göre kod ekranını açar veya
  // "Tekrar Gönder" sayacını başlatır.
  const authStatus = response.headers.get('X-Auth-Status')
  const retryRaw = response.headers.get('Retry-After') ?? response.headers.get('X-Resend-After')
  const retryHeader = Number(retryRaw)
  const meta = {
    authStatus,
    retryAfter: Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : null,
  }

  // Dizgi detay doğrudan kullanıcıya gösterilebilir (örn. 422 katalog hatası).
  if (typeof detail === 'string' && detail.trim()) {
    return new ApiError(detail, response.status, detail, meta)
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const parts: string[] = []
    for (const raw of detail as ValidationItem[]) {
      const field = Array.isArray(raw.loc) ? raw.loc[raw.loc.length - 1] : undefined
      const label = typeof field === 'string' ? (FIELD_LABELS[field] ?? field) : null
      let message = typeof raw.msg === 'string' ? raw.msg : 'geçersiz değer'
      // Pydantic'in İngilizce "Value error, …" öneki Türkçe mesajı gölgelemesin.
      message = message.replace(/^Value error,\s*/i, '')
      parts.push(label ? `${label}: ${message}` : message)
    }
    return new ApiError(
      `Gönderilen değerler geçersiz — ${parts.join('; ')}`,
      response.status,
      detail,
      meta,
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
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
  /** multipart/form-data gövdesi; verilirse `body` yok sayılır. */
  form?: FormData
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, form } = options

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  // Belirteç varsa her istekte gönderilir; ziyaretçide başlık eklenmez.
  const token = getToken()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      signal,
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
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
// Katalog listeleri (marka → model → yıl → paket) oturum boyunca değişmez.
// Bu yüzden `GET /catalog` yanıtları iki katmanda önbelleklenir:
//
//   1. Modül içi `Map` — aynı oturumda tekrar istenen seçim anında döner.
//   2. `sessionStorage` — sayfa yenilense bile aynı oturumda tekrar ağa
//      çıkılmaz (depolama kapalıysa sessizce devre dışı kalır).
//
// Aynı sorgu eş zamanlı iki kez istenirse tek uçuş paylaşılır (`inflight`).
// Bireysel `AbortSignal` paylaşılan isteği iptal etmez; çağıran iptal
// edilmişse çağırana AbortError fırlatılır.
const CATALOG_MEMORY = new Map<string, CatalogList>()
const CATALOG_INFLIGHT = new Map<string, Promise<CatalogList>>()
const CATALOG_STORAGE_PREFIX = 'catalog:v1:'
const CATALOG_STORAGE_INDEX = 'catalog:v1:__keys'
const CATALOG_STORAGE_MAX = 150

function catalogCacheKey(params: CatalogQuery): string {
  return JSON.stringify([
    params.seviye,
    params.marka ?? null,
    params.model ?? null,
    params.yil ?? null,
  ])
}

function abortError(): DOMException {
  return new DOMException('İstek iptal edildi.', 'AbortError')
}

function readSessionCatalog(key: string): CatalogList | null {
  try {
    const raw = window.sessionStorage.getItem(CATALOG_STORAGE_PREFIX + key)
    return raw ? (JSON.parse(raw) as CatalogList) : null
  } catch {
    return null
  }
}

function writeSessionCatalog(key: string, data: CatalogList): void {
  try {
    const storage = window.sessionStorage
    let keys: string[] = []
    try {
      keys = JSON.parse(storage.getItem(CATALOG_STORAGE_INDEX) ?? '[]') as string[]
    } catch {
      keys = []
    }
    if (!keys.includes(key)) keys.push(key)
    // Depolama sınırsız değil: en eski kayıtlar düşürülür.
    while (keys.length > CATALOG_STORAGE_MAX) {
      const dropped = keys.shift()
      if (dropped) storage.removeItem(CATALOG_STORAGE_PREFIX + dropped)
    }
    storage.setItem(CATALOG_STORAGE_PREFIX + key, JSON.stringify(data))
    storage.setItem(CATALOG_STORAGE_INDEX, JSON.stringify(keys))
  } catch {
    // Kota dolu veya depolama kapalı: yalnızca bellek önbelleğiyle devam.
  }
}

function cachedCatalog(params: CatalogQuery): CatalogList | null {
  const key = catalogCacheKey(params)
  const inMemory = CATALOG_MEMORY.get(key)
  if (inMemory) return inMemory
  const stored = readSessionCatalog(key)
  if (stored) {
    CATALOG_MEMORY.set(key, stored)
    return stored
  }
  return null
}

function fetchCatalogList(params: CatalogQuery, signal?: AbortSignal): Promise<CatalogList> {
  if (signal?.aborted) return Promise.reject(abortError())

  const hit = cachedCatalog(params)
  if (hit) return Promise.resolve(hit)

  const key = catalogCacheKey(params)
  let pending = CATALOG_INFLIGHT.get(key)
  if (!pending) {
    pending = request<CatalogList>(`/catalog${query(params)}`)
      .then((data) => {
        CATALOG_MEMORY.set(key, data)
        writeSessionCatalog(key, data)
        return data
      })
      .finally(() => {
        CATALOG_INFLIGHT.delete(key)
      })
    CATALOG_INFLIGHT.set(key, pending)
  }

  if (!signal) return pending
  // Paylaşılan istek sürmeye devam eder; yalnızca bu çağıran iptali görür.
  return new Promise<CatalogList>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    pending!
      .then(
        (data) => {
          signal.removeEventListener('abort', onAbort)
          resolve(data)
        },
        (error: unknown) => {
          signal.removeEventListener('abort', onAbort)
          reject(error)
        },
      )
  })
}

/**
 * Marka listesini (ve önbellekte yoksa) arka planda sessizce ısıtır.
 *
 * `App` ilk açıldığında, açılış animasyonu oynarken çağrılır; kullanıcı
 * araç seçimine geldiğinde markalar anında görünür. Hata yutulur.
 */
export function prefetchCatalogBrands(): void {
  void fetchCatalogList({ seviye: 'marka' }).catch(() => {
    // Ön yükleme başarısız olursa sayfa kendi hatasını normal gösterir.
  })
}

export const catalogApi = {
  list: (params: CatalogQuery, signal?: AbortSignal) => fetchCatalogList(params, signal),

  specs: (params: CatalogSpecsQuery, signal?: AbortSignal) =>
    request<CatalogSpecs>(`/catalog/specs${query(params)}`, { signal }),
}

// --- Piyasa ----------------------------------------------------------------
export const marketApi = {
  trends: (signal?: AbortSignal) => request<MarketTrends>('/market-trends', { signal }),
}

// --- Üyelik ----------------------------------------------------------------
export const authApi = {
  /** Kayıt: belirteç dönmez; doğrulama kodu e-postaya gönderilir. */
  register: (body: RegisterBody) =>
    request<RegisterResponse>('/auth/register', { method: 'POST', body }),

  /** 6 haneli kodu onaylar; başarılıysa oturum belirtecini döndürür. */
  verifyEmail: (body: VerifyEmailBody) =>
    request<TokenResponse>('/auth/verify-email', { method: 'POST', body }),

  /** Yeni doğrulama kodu ister (sunucu 60 sn sınırı uygular). */
  resendVerification: (email: string) =>
    request<ResendVerificationResponse>('/auth/resend-verification', {
      method: 'POST',
      body: { email },
    }),

  login: (body: LoginBody) =>
    request<TokenResponse>('/auth/login', { method: 'POST', body }),

  /** Google OAuth `access_token` ile giriş / üye ol (sunucu userinfo'dan doğrular). */
  google: (accessToken: string) =>
    request<TokenResponse>('/auth/google', {
      method: 'POST',
      body: { access_token: accessToken },
    }),

  me: (signal?: AbortSignal) => request<User>('/auth/me', { signal }),

  /** Ad soyad, telefon ve telefon iletişim izni güncellemesi. */
  updateProfile: (body: ProfileUpdateBody) =>
    request<User>('/auth/me', { method: 'PATCH', body }),
}

// --- İlanlar ---------------------------------------------------------------
export const listingsApi = {
  /** Ziyaretçiye açık vitrin; giriş yapmışsa "kaydedildi mi" bilgisi de gelir. */
  list: (params: ListingQuery = {}, signal?: AbortSignal) =>
    request<ListingWithMeta[]>(
      `/listings${query(params as Record<string, string | number | boolean | undefined | null>)}`,
      { signal },
    ),

  detail: (id: number, signal?: AbortSignal) =>
    request<ListingDetail>(`/listings/${id}`, { signal }),

  /**
   * Fotoğrafları yükler ve ilana bağlanacak URL listesini döndürür.
   * Dosyalar multipart/form-data ile `files` alanında gönderilir.
   */
  uploadPhotos: async (files: File[], signal?: AbortSignal) => {
    const form = new FormData()
    for (const file of files) {
      form.append('files', file, file.name)
    }
    return request<string[]>('/listings/upload-photos', {
      method: 'POST',
      form,
      signal,
    })
  },

  create: (body: ListingCreateBody) =>
    request<ListingWithMeta>('/listings', { method: 'POST', body }),

  /** Kısmi güncelleme. Sunucu `PATCH` ve `PUT` yollarının ikisini de kabul eder. */
  update: (id: number, body: ListingUpdateBody) =>
    request<ListingWithMeta>(`/listings/${id}`, { method: 'PATCH', body }),

  remove: (id: number) => request<void>(`/listings/${id}`, { method: 'DELETE' }),
}

// --- Galeri hesabı ---------------------------------------------------------
export const dealerApi = {
  /** Galeri logosu yükler (yalnızca `dealer`/`admin`; PNG/JPG/WebP, 2 MB). */
  uploadLogo: async (file: File, signal?: AbortSignal) => {
    const form = new FormData()
    form.append('file', file, file.name)
    return request<User>('/users/me/dealer-logo', { method: 'POST', form, signal })
  },

  /**
   * Bireysel üyenin galeri başvurusunda seçtiği logoyu yükler. Logo hesaba
   * yazılır ve yönetim panelindeki başvuru kartında görünür.
   */
  uploadApplicationLogo: async (file: File, signal?: AbortSignal) => {
    const form = new FormData()
    form.append('file', file, file.name)
    return request<User>('/users/me/dealer-application/logo', { method: 'POST', form, signal })
  },

  /** Kullanıcının galeri / başvuru logosunu kaldırır. */
  removeLogo: (signal?: AbortSignal) =>
    request<User>('/users/me/dealer-application/logo', { method: 'DELETE', signal }),

  /** Onaylı galeri başvurusu gönderir (bireysel üye). */
  apply: (body: DealerApplicationBody) =>
    request<DealerApplication>('/users/me/dealer-application', { method: 'POST', body }),

  /** Kullanıcının en son başvurusu; hiç başvurmadıysa null. */
  latestApplication: (signal?: AbortSignal) =>
    request<DealerApplication | null>('/users/me/dealer-application', { signal }),
}

// --- Yönetim (yalnızca admin) ---------------------------------------------
export const adminApi = {
  /** Üyeler + bekleyen galeri başvuruları. */
  users: (params: { q?: string } = {}, signal?: AbortSignal) =>
    request<AdminUsers>(`/admin/users${query(params)}`, { signal }),

  /** Üyenin rolünü kalıcı olarak değiştirir. */
  setRole: (userId: number, role: Role) =>
    request<AdminUser>(`/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: { role },
    }),

  /** Üyeyi ve bağlı ilan/verilerini kalıcı olarak siler. */
  deleteUser: (userId: number) =>
    request<void>(`/admin/users/${userId}`, { method: 'DELETE' }),

  /** Galeri başvurusunu onaylar veya reddeder. */
  decide: (applicationId: number, action: 'approve' | 'reject') =>
    request<DealerApplication>(`/admin/dealer-applications/${applicationId}/decide`, {
      method: 'POST',
      body: { action },
    }),
}

// --- Kaydedilenler ---------------------------------------------------------
export const savedApi = {
  list: (signal?: AbortSignal) => request<SavedListing[]>('/saved-listings', { signal }),

  save: (listingId: number) =>
    request<SavedListing>(`/saved-listings/${listingId}`, { method: 'POST' }),

  remove: (listingId: number) =>
    request<void>(`/saved-listings/${listingId}`, { method: 'DELETE' }),
}

/** İlanın fiyat durumu etiketi (kart ve detayda ortak). */
export function priceStatus(listing: Pick<Listing, 'is_deal' | 'diff_pct'>): {
  label: string
  tone: 'deal' | 'fair' | 'high'
} {
  if (listing.is_deal) return { label: 'Piyasa Altı Fırsat', tone: 'deal' }
  if (listing.diff_pct > 5) return { label: 'Piyasa Üstü', tone: 'high' }
  return { label: 'Piyasa Değerinde', tone: 'fair' }
}
