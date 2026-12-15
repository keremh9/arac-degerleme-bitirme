// Değerleme akışının adımları ve sayfalar arası taşınan seçim durumu.
//
// Sayfalar:
//
//   anasayfa → açılış ve piyasa nabzı
//   secim    → Araç Seçim (Marka → Model → Yıl → Paket kolonları)
//   kmy      → Kilometre ve ağır hasar
//   rapor    → Sonuç ve analiz raporu
//   ilanlar  → İlanlar vitrini (herkese açık)
//   ilan-ver → İlan oluşturma akışı (giriş zorunlu)
//   ilan-detay → Tek ilanın tam sayfa detayı (#/ilan/<id>)
//   kaydedilenler → Kullanıcının kaydettiği ilanlar (giriş zorunlu)
//   yonetim  → Üye & Galeri Yönetimi tam sayfası (yalnızca yönetici)
//
// Değerleme seçimleri uygulama durumunda tutulur, adres çubuğuna hash olarak
// yazılır. Böylece tarayıcı geri tuşu sayfalar arasında sorunsuz çalışır ve
// sayfa yenilendiğinde seçim kaybolmaz.

import type { CatalogSpecs, VehicleSelection } from '../api/types'

export type Step =
  | 'anasayfa'
  | 'secim'
  | 'kmy'
  | 'rapor'
  | 'ilanlar'
  | 'ilan-ver'
  | 'ilan-detay'
  | 'kaydedilenler'
  | 'yonetim'

export const STEPS: Step[] = [
  'anasayfa',
  'secim',
  'kmy',
  'rapor',
  'ilanlar',
  'ilan-ver',
  'ilan-detay',
  'kaydedilenler',
  'yonetim',
]

/** Değerleme akışının adımları (üst çubuktaki adım izleyicisi bunu kullanır). */
export const FLOW_STEPS: Step[] = ['secim', 'kmy', 'rapor']

// Kilometre kaydırma çubuğu: 0–400.000 km, 5.000 km adım.
export const KM_MIN = 0
export const KM_MAX = 400_000
export const KM_STEP = 5_000

// Hazır kilometre kısayolları (kaydırma çubuğunun yanında).
export const KM_PRESETS = [0, 50_000, 100_000, 150_000, 200_000, 300_000]

export interface FlowState {
  step: Step
  // Katalog seçimi
  marka: string
  model: string
  yil: number | null
  paket: string
  // Paket künyesi (yakıt, vites, kasa, motor hacmi)
  teknik: CatalogSpecs | null
  // Seçilen vites. Paket tek vitesle satıldıysa künyedeki değer, birden
  // fazlaysa kullanıcının künye kartında seçtiği değer.
  vites: string
  kayitSayisi: number
  dusukVeri: boolean
  veriSetindeVar: boolean
  // Kilometre ve hasar
  km: number
  agirHasar: boolean
  // Görüntülenen ilanın kimliği (yalnızca 'ilan-detay' adımında dolu).
  ilanId: number | null
}

export const EMPTY_FLOW: FlowState = {
  step: 'anasayfa',
  marka: '',
  model: '',
  yil: null,
  paket: '',
  teknik: null,
  vites: '',
  kayitSayisi: 0,
  dusukVeri: false,
  veriSetindeVar: true,
  km: 100_000,
  agirHasar: false,
  ilanId: null,
}

/**
 * Ana sayfadaki "En Çok Değerlenen Markalar" kartları.
 *
 * `catalog` alanı katalogdaki **gerçek** marka adıdır: Mercedes katalogda
 * "Mercedes-Benz" olarak geçer, kartta ise kısa adı yazar. Eşleşme bu alan
 * üzerinden kurulur; kart tıklandığında akışa `catalog` değeri yazılır ki
 * SelectPage'in marka listesinde doğru satır seçili gelsin.
 */
export interface PopularBrand {
  key: 'renault' | 'volkswagen' | 'fiat' | 'mercedes' | 'audi' | 'toyota' | 'honda' | 'opel'
  /** Kartta görünen ad. */
  label: string
  /** Katalogdaki tam ad. */
  catalog: string
}

export const POPULAR_BRANDS: PopularBrand[] = [
  { key: 'renault', label: 'Renault', catalog: 'Renault' },
  { key: 'volkswagen', label: 'Volkswagen', catalog: 'Volkswagen' },
  { key: 'fiat', label: 'Fiat', catalog: 'Fiat' },
  { key: 'mercedes', label: 'Mercedes', catalog: 'Mercedes-Benz' },
  { key: 'audi', label: 'Audi', catalog: 'Audi' },
  { key: 'toyota', label: 'Toyota', catalog: 'Toyota' },
  { key: 'honda', label: 'Honda', catalog: 'Honda' },
  { key: 'opel', label: 'Opel', catalog: 'Opel' },
]

/** Akışta araç seçiminin tamamlanmış olup olmadığı. */
export function hasVehicle(state: FlowState): boolean {
  return Boolean(state.marka && state.model && state.yil && state.paket)
}

/**
 * İlan detayı adresi: "#/ilan/12" → 12. Eşleşme yoksa null.
 *
 * Detay sayfası kendi rotasını taşır; böylece adres paylaşılabilir ve
 * tarayıcı geri tuşu vitrine döner.
 */
export function listingIdFromHash(hash: string): number | null {
  const match = /^#?\/?ilan\/(\d+)\/?$/.exec(hash.trim())
  if (!match) return null
  const id = Number(match[1])
  return Number.isInteger(id) && id > 0 ? id : null
}

export function hashForListing(id: number): string {
  return `#/ilan/${id}`
}

/** Hash'ten adımı okur: "#/secim" gibi. Bilinmeyen değer anasayfa sayılır. */
export function stepFromHash(hash: string): Step {
  if (listingIdFromHash(hash) !== null) return 'ilan-detay'
  const clean = hash.replace(/^#\/?/, '').trim()
  return (STEPS as string[]).includes(clean) ? (clean as Step) : 'anasayfa'
}

export function hashForStep(step: Step): string {
  if (step === 'anasayfa') return '#/'
  return `#/${step}`
}

/** Değerleme akışı adımı mı? (üst çubuk adım izleyicisi için) */
export function isFlowStep(step: Step): boolean {
  return FLOW_STEPS.includes(step)
}

/**
 * Rapor sayfasından ilan formuna taşınan araç künyesi.
 *
 * Kullanıcı "Bu Aracı İlan Olarak Yayınla" düğmesine bastığında akıştaki
 * seçim bu biçime çevrilip ilan formuna verilir; form alanları hazır gelir.
 */
export interface PrefillVehicle {
  marka: string
  model: string
  yil: number
  paket: string
  teknik: CatalogSpecs | null
  vites: string
  km: number
  agirHasar: boolean
}

export function toPrefill(state: FlowState): PrefillVehicle | null {
  if (!hasVehicle(state) || state.yil === null) return null
  return {
    marka: state.marka,
    model: state.model,
    yil: state.yil,
    paket: state.paket,
    teknik: state.teknik,
    vites: state.vites,
    km: state.km,
    agirHasar: state.agirHasar,
  }
}

/**
 * Katalog seçimini API gövdesine çevirir.
 *
 * Teknik alanlar (yakıt, vites, kasa, motor hacmi, güç, kapı) paketten gelir;
 * araç kimliği ve yıl kullanıcının seçimidir. Renk, şehir ve satıcı tipi
 * Faz 1 akışında sorulmaz — model bunları "bilinmiyor" olarak impute eder,
 * bu yüzden gönderilmez.
 */
export function toSelection(state: FlowState): VehicleSelection | null {
  if (!hasVehicle(state) || state.yil === null) return null
  // Kullanıcı künye kartından farklı bir vites seçtiyse seçim onu taşır;
  // teknik künye olduğu gibi kalır, vites ayrı alanda yollanır.
  return {
    marka: state.marka,
    model: state.model,
    yil: state.yil,
    paket: state.paket,
    teknik: state.teknik,
    vites: state.vites,
    kayitSayisi: state.kayitSayisi,
    dusukVeri: state.dusukVeri,
    veriSetindeVar: state.veriSetindeVar,
  }
}

/** Teknik künyeden sayısal alanı okur; yoksa null. */
export function teknikNumber(specs: CatalogSpecs | null, key: string): number | null {
  const alan = specs?.teknik?.[key]
  if (!alan || alan.deger === null || alan.deger === undefined) return null
  const value = Number(alan.deger)
  return Number.isFinite(value) ? value : null
}

/** Teknik künyeden metin alanını okur; yoksa null. */
export function teknikText(specs: CatalogSpecs | null, key: string): string | null {
  const alan = specs?.teknik?.[key]
  if (!alan || alan.deger === null || alan.deger === undefined) return null
  const value = String(alan.deger).trim()
  return value || null
}

/**
 * Teknik alanın ekranda gösterilecek hâli (``metin`` alanı).
 *
 * ``teknikText`` API'ye gönderilecek ham değeri verir (örn. ``1248``);
 * gösterimde birim eki olan ``metin`` kullanılır (örn. ``1248 cc``).
 */
export function teknikGorunum(specs: CatalogSpecs | null, key: string): string | null {
  const alan = specs?.teknik?.[key]
  if (!alan) return null
  const value = alan.metin?.trim()
  return value || null
}
