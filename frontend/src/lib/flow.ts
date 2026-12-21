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
//   hesabim  → Hesabım / Bilgilerimi Düzenle tam sayfası (giriş zorunlu)
//   yonetim  → Üye & Galeri Yönetimi tam sayfası (yalnızca yönetici)
//
// Değerleme seçimleri uygulama durumunda tutulur, adres çubuğuna hash olarak
// yazılır. Böylece tarayıcı geri tuşu sayfalar arasında sorunsuz çalışır ve
// sayfa yenilendiğinde seçim kaybolmaz.

import type { CatalogSpecs, VehicleSelection } from '../api/types'
import { CITIES } from './cities'

export type Step =
  | 'anasayfa'
  | 'secim'
  | 'kmy'
  | 'rapor'
  | 'ilanlar'
  | 'ilan-ver'
  | 'ilan-detay'
  | 'kaydedilenler'
  | 'hesabim'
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
  'hesabim',
  'yonetim',
]

/** Değerleme akışının adımları (üst çubuktaki adım izleyicisi bunu kullanır). */
export const FLOW_STEPS: Step[] = ['secim', 'kmy', 'rapor']

// Kilometre girişi: 0–400.000 km. Kullanıcı yazar (binlik nokta otomatik);
// hazır değerler tek tıkla seçilebilir. Model yılı 1990–2027 aralığındadır.
export const KM_MIN = 0
export const KM_MAX = 400_000
export const KM_STEP = 5_000
/** Model yılı giriş sınırları (form doğrulaması ve ipucu metni). */
export const YEAR_MIN = 1990
export const YEAR_MAX = 2027

// Hazır kilometre kısayolları.
export const KM_PRESETS = [0, 50_000, 100_000, 150_000, 200_000, 300_000]

// Değerleme sihirbazında İl / Şehir alanının başlangıç değeri. Modelin
// eğitildiği iller arasından en yaygın olanı seçilir: şehir boş bırakılırsa
// model "Bilinmiyor" kategorisine düşer ve bölgesel piyasa farkı tahmine ve
// SHAP katkılarına hiç yansımaz. Kullanıcı listeyi değiştirebilir.
export const DEFAULT_CITY = 'İstanbul'

/** Listede olmayan bir değer gelirse başlangıç iline düşer. */
export function normalizeCity(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  return CITIES.includes(text) ? text : DEFAULT_CITY
}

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
  // Kilometre, model yılı (opsiyonel düzeltme), hasar ve il.
  // `yil` katalogdan gelir; kullanıcı Km & Hasar adımında yıl alanını
  // değiştirirse yeni değer buraya yazılır ve tahmine gider.
  km: number
  agirHasar: boolean
  // Aracın bulunduğu il (lib/cities.ts listesinden). Modelin `city` özelliği
  // hem fiyat tahminine hem SHAP katkılarına girer.
  sehir: string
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
  sehir: DEFAULT_CITY,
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
 * Kullanıcı "Bu Bilgilerle İlan Ver" düğmesine bastığında akıştaki seçim bu
 * biçime çevrilip ilan formuna verilir; form alanları hazır gelir.
 *
 * ``tahminiFiyat`` değerleme sonucundaki **net piyasa değeridir**; ilan
 * formundaki "İstenen Satış Fiyatı" alanına başlangıç değeri olarak yazılır
 * (satıcı değiştirebilir). Değerleme henüz tamamlanmadıysa ``null`` gelir.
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
  /** Değerlemede seçilen il; ilan formundaki Şehir alanına aktarılır. */
  sehir: string
  tahminiFiyat: number | null
}

export function toPrefill(state: FlowState, tahminiFiyat: number | null = null): PrefillVehicle | null {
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
    sehir: state.sehir,
    tahminiFiyat,
  }
}

/**
 * Katalog seçimini API gövdesine çevirir.
 *
 * Teknik alanlar (yakıt, vites, kasa, motor hacmi, güç, kapı) paketten gelir;
 * araç kimliği ve yıl kullanıcının seçimidir. Renk ve satıcı tipi sorulmaz —
 * model bunları "bilinmiyor" olarak impute eder. İl / şehir ise Kilometre ve
 * Ağır Hasar adımında seçilir (bkz. `FlowState.sehir`) ve tahmin ile SHAP
 * açıklamasına gönderilir.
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
