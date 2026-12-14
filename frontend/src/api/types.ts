// Backend yanıt şemalarının arayüz tarafındaki karşılıkları (backend/schemas.py).

// ---------------------------------------------------------------------------
// Araç girdisi
// ---------------------------------------------------------------------------
// Faz 1'de araç bilgisi serbest metinle yazılmaz; tamamı katalogdan seçilir.
// Teknik alanlar (yakıt, vites, kasa, motor hacmi) paketten otomatik gelir.
export interface VehicleInput {
  brand: string
  model: string
  model_year: number
  km: number
  engine_cc?: number | null
  engine_power_hp?: number | null
  door_count?: number | null
  equipment?: string | null
  fuel_type?: string | null
  transmission?: string | null
  body_type?: string | null
  color?: string | null
  city?: string | null
  seller_type?: string | null
  drive_type?: string | null
  damage_record: number
  damage_unspecified: number
}

export interface PredictBody extends VehicleInput {
  coverage?: number
  plaka_degisimi?: boolean
}

// ---------------------------------------------------------------------------
// Katalog
// ---------------------------------------------------------------------------
export interface CatalogOption {
  ad: string
  kayit_sayisi: number
  dusuk_veri: boolean
  /** Marka için yok; model ve paket için veri setinde gerçekten var mı. */
  veri_setinde_var?: boolean
  /** Yıl seviyesinde sayısal yıl. */
  yil?: number
}

export type CatalogLevel = 'marka' | 'model' | 'yil' | 'paket'

export interface CatalogList {
  seviye: CatalogLevel
  secim: Record<string, string | number>
  secenekler: CatalogOption[]
  dusuk_veri_esigi: number
}

// Sorgu parametreleri `query()` imzasına uyabilsin diye tip takma adı olarak
// tanımlanır (takma adlar örtük indeks imzası kazanır).
export type CatalogQuery = {
  seviye: CatalogLevel
  marka?: string
  model?: string
  yil?: number
}

export type CatalogSpecsQuery = {
  marka: string
  model: string
  yil: number
  paket: string
}

export interface TeknikAlan {
  etiket: string
  deger: string | number | null
  metin: string | null
}

export interface CatalogSpecs {
  bulundu: boolean
  veri_setinde_var: boolean
  kayit_sayisi: number
  dusuk_veri: boolean
  teknik: Record<string, TeknikAlan>
  /**
   * Bu paketin veri setinde satıldığı vites tipleri; en yaygın olan başta.
   * Tek elemanlıysa paket tek vitesli, birden fazlaysa kullanıcı seçer.
   */
  vites_secenekleri: string[]
}

// ---------------------------------------------------------------------------
// Değerleme
// ---------------------------------------------------------------------------
export interface Valuation {
  prediction: number
  lower: number
  upper: number
  coverage: number
  novelty_score: number
  notes: string[]
}

export interface KatalogMatch {
  brand: string
  model: string
  model_year: number
  kayit_sayisi: number
  dusuk_veri: boolean
  veri_setinde_var: boolean
}

export interface PredictionResponse {
  valuation: Valuation
  vehicle: Record<string, unknown>
  gider_ozeti: GiderOzeti | null
  katalog: KatalogMatch | null
}

// ---------------------------------------------------------------------------
// 2026 gider ve vergi özeti
// ---------------------------------------------------------------------------
export interface GiderAltKalem {
  ad: string
  tutar: number
  oran: string
}

export interface NoterDevir {
  kalem: string
  toplam: number
  alt_kalemler: GiderAltKalem[]
  not: string
}

export interface PlakaBasim {
  kalem: string
  uygulandi: boolean
  tutar: number
  not: string
}

export interface MtvOzeti {
  kalem: string
  yillik_tutar: number
  taksit_sayisi: number
  taksit_tutari: number
  arac_yasi: number
  yas_grubu: string
  motor_hacmi_dilimi: string
  varsayilan_dilim_kullanildi: boolean
  not: string
}

export interface SigortaKalemi {
  kalem: string
  tutar?: number
  basamak?: number
  il?: string
  segment?: string
  alt?: number
  ust?: number
  not: string
}

export interface GiderOzeti {
  yil: number
  surum: string
  noter_devir: NoterDevir
  plaka_basim: PlakaBasim
  yillik_toplam: number
  mtv: MtvOzeti
  sigorta: { trafik: SigortaKalemi; kasko: SigortaKalemi }
  kaynaklar: Record<string, { baslik: string; yayim: string; url: string }>
}

// ---------------------------------------------------------------------------
// SHAP açıklaması
// ---------------------------------------------------------------------------
export interface FeatureFactor {
  feature: string
  label: string
  value: string | number | null
  contribution: number
}

export interface Explanation {
  prediction: number
  base_value: number
  factors: FeatureFactor[]
  top_positive: FeatureFactor[]
  top_negative: FeatureFactor[]
  total_positive: number
  total_negative: number
  additivity_error: number
  summary: string
}

// ---------------------------------------------------------------------------
// Emsal ve piyasa
// ---------------------------------------------------------------------------
export interface Comparable {
  brand: string
  model: string
  model_year: number
  km: number
  price: number
  equipment: string | null
  fuel_type: string | null
  transmission: string | null
  city: string | null
  distance_score: number
}

export interface ComparableSummary {
  count: number
  median_price: number | null
  min_price: number | null
  max_price: number | null
}

export interface ComparableResponse {
  query: { brand: string; model: string; model_year: number; km: number }
  comparables: Comparable[]
  summary: ComparableSummary
}

export interface MarketTrends {
  total_listings: number
  brand_count: number
  model_count: number
  price: { min: number; median: number; mean: number; max: number }
  top_brands: { brand: string; listing_count: number; median_price: number }[]
  fuel_types: { fuel_type: string; listing_count: number; median_price: number }[]
  by_year: { model_year: number; median_price: number; listing_count: number }[]
}

// ---------------------------------------------------------------------------
// Üyelik
// ---------------------------------------------------------------------------
export interface User {
  id: number
  email: string
  full_name: string | null
  /** Sunucudan okunabilir biçimde gelir (örn. "0532 123 45 67"). */
  phone: string | null
  allow_phone_contact: boolean
  /**
   * Google ile giriş yapmış ve telefonu olmayan kullanıcı. Arayüz bu kişiye
   * numarasını eklemesi için yönlendirici bir uyarı gösterir.
   */
  needs_phone: boolean
  is_active: boolean
  created_at: string
}

/** `PATCH /auth/me` gövdesi: yalnızca gönderilen alanlar değişir. */
export interface ProfileUpdateBody {
  full_name?: string | null
  phone?: string | null
  allow_phone_contact?: boolean
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: User
}

export interface RegisterBody {
  email: string
  password: string
  full_name?: string | null
  phone?: string | null
  allow_phone_contact?: boolean
}

export interface LoginBody {
  email: string
  password: string
}

// ---------------------------------------------------------------------------
// İlanlar (backend/schemas.py → ListingOut / ListingWithMeta / ListingDetailOut)
// ---------------------------------------------------------------------------
export interface Listing {
  id: number
  owner_id: number
  brand: string
  model: string
  model_year: number
  km: number
  engine_cc: number | null
  engine_power_hp: number | null
  door_count: number | null
  equipment: string | null
  fuel_type: string | null
  transmission: string | null
  body_type: string | null
  color: string | null
  city: string | null
  seller_type: string | null
  drive_type: string | null
  damage_record: number
  damage_unspecified: number
  title: string | null
  description: string | null
  photo_url: string | null
  photo_urls: string[]
  asking_price: number
  predicted_price: number
  lower_bound: number
  upper_bound: number
  diff_pct: number
  is_deal: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ListingWithMeta extends Listing {
  is_saved: boolean
  /**
   * Maskelenmiş satıcı adı ("Kerem H."). E-posta ve tam soyad sunucudan
   * hiç gönderilmez; arayüzde de gösterilmez.
   */
  owner_display_name: string
  /** Yalnızca satıcı telefonla iletişime izin verdiyse dolu. */
  owner_phone: string | null
}

export interface ListingComparison {
  asking_price: number
  predicted_price: number
  lower_bound: number
  upper_bound: number
  diff_pct: number
  is_deal: boolean
  deal_threshold_pct: number
  comparable_summary: ComparableSummary
}

export interface ListingDetail extends ListingWithMeta {
  comparison: ListingComparison
  comparables: Comparable[]
  explanation: Explanation
  reason_summary: string
  gider_ozeti: GiderOzeti | null
}

/** İlan oluşturma gövdesi: araç künyesi + satıcının ilan bilgileri. */
export interface ListingCreateBody extends VehicleInput {
  asking_price: number
  title?: string | null
  description?: string | null
  photo_urls?: string[]
}

export interface SavedListing {
  listing: Listing
  created_at: string
}


// ---------------------------------------------------------------------------
// Seçim durumu (sayfalar arasında taşınan)
// ---------------------------------------------------------------------------
export interface VehicleSelection {
  marka: string
  model: string
  yil: number
  paket: string
  /** Paket künyesinden gelen teknik bilgiler (yakıt, vites, kasa, cc). */
  teknik: CatalogSpecs | null
  /** Künye kartında seçilen vites; paket tek vitesliyse künyedeki değer. */
  vites: string
  /** Seçilen paketin veri setindeki kayıt sayısı (düşük veri uyarısı için). */
  kayitSayisi: number
  dusukVeri: boolean
  veriSetindeVar: boolean
}
