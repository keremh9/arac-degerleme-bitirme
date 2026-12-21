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
/**
 * Üçlü yetki modeli.
 *
 * | Rol      | İlan hakkı | Yetki                                        |
 * |----------|-----------|-----------------------------------------------|
 * | `user`   | 3 aktif   | Kendi ilanları                                |
 * | `dealer` | 30 aktif  | Kendi ilanları + galeri kimliği/logo          |
 * | `admin`  | sınırsız  | Tüm ilanlar + üye ve galeri yönetimi          |
 */
export type Role = 'admin' | 'dealer' | 'user'

export type ApplicationStatus = 'pending' | 'approved' | 'rejected'

export interface User {
  id: number
  email: string
  full_name: string | null
  /** Sunucudan okunabilir biçimde gelir (örn. "0532 123 45 67"). */
  phone: string | null
  allow_phone_contact: boolean
  /** Üçlü yetki modelindeki rol (bkz. `Role`). */
  role: Role
  /** Onaylı galeri ticari ünvanı; yalnızca `dealer` rolünde dolu. */
  dealer_name: string | null
  /** `/uploads/logos/...` yolu; yüklenmemişse null. */
  dealer_logo_url: string | null
  /** Opsiyonel galeri adresi (yalnızca galeri hesabında anlamlı). */
  dealer_address: string | null
  /**
   * Kurucu süper yönetici mi? Arayüzde rol seçici kilitli gösterilir;
   * hiçbir istek bu hesabın rolünü düşüremez.
   */
  is_super_admin: boolean
  /** En son galeri başvurusunun durumu; hiç başvurmadıysa null. */
  dealer_application_status: ApplicationStatus | null
  /**
   * Google ile giriş yapmış ve telefonu olmayan kullanıcı. Arayüz bu kişiye
   * numarasını eklemesi için yönlendirici bir uyarı gösterir.
   */
  needs_phone: boolean
  /**
   * E-posta doğrulandı mı? E-posta/şifre kayıtlarında 6 haneli kodla
   * doğrulanana kadar `false`; Google hesapları ve eski hesaplar `true`.
   */
  email_verified: boolean
  is_active: boolean
  created_at: string
}

/** `PATCH /auth/me` gövdesi: yalnızca gönderilen alanlar değişir. */
export interface ProfileUpdateBody {
  full_name?: string | null
  phone?: string | null
  allow_phone_contact?: boolean
  /** Yalnızca `dealer`/`admin` rolünde kabul edilir (aksi hâlde 403). */
  dealer_name?: string | null
  /** Opsiyonel galeri adresi (`dealer`/`admin`); null/boş adresi siler. */
  dealer_address?: string | null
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

/**
 * `POST /auth/register` yanıtı: belirteç **yok**. Hesap açıldı ve 6 haneli
 * doğrulama kodu e-postaya gönderildi; kullanıcı önce kodu girmeli.
 */
export interface RegisterResponse {
  email: string
  verification_required: true
  message: string
  resend_after_seconds: number
}

/** `POST /auth/verify-email` gövdesi. */
export interface VerifyEmailBody {
  email: string
  code: string
}

/** `POST /auth/resend-verification` yanıtı. */
export interface ResendVerificationResponse {
  message: string
  resend_after_seconds: number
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
  /** Satıcının rolü — kartlardaki "✓ Onaylı Galeri" rozetini belirler. */
  seller_role: Role
  /** Yalnızca `seller_role === 'dealer'` ise dolu. */
  dealer_name: string | null
  /** Galeri logosu (`/uploads/logos/...`); yoksa baş harf avatarı çizilir. */
  dealer_logo_url: string | null
  /** Opsiyonel galeri adresi (galeri hesabı doldurduysa). */
  dealer_address?: string | null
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

/** Kısmi güncelleme gövdesi (`PATCH /listings/{id}`). */
export interface ListingUpdateBody {
  asking_price?: number
  title?: string | null
  description?: string | null
  photo_url?: string | null
  photo_urls?: string[]
  km?: number
  model_year?: number
  damage_record?: number
  damage_unspecified?: number
  city?: string | null
  is_active?: boolean
}

export interface SavedListing {
  listing: Listing
  created_at: string
}

// ---------------------------------------------------------------------------
// Vitrin filtreleri (GET /listings sorgu parametreleri)
// ---------------------------------------------------------------------------
/** Sıralama seçenekleri: En Yeni, Fiyat Artan, Fiyat Azalan, Km En Düşük. */
export type ListingSort = 'newest' | 'price_asc' | 'price_desc' | 'km_asc'

/** Ağır hasar filtresi: tümü (null), kaydı yok ('clear'), kayıtlı ('recorded'). */
export type DamageFilter = 'clear' | 'recorded' | null

/**
 * İlan filtre çubuğunun sorgu parametreleri.
 *
 * Marka → Model → Paket katalogdaki adlarla birebir aynıdır; sunucu
 * `brand`, `model`, `package` parametrelerini bu adlarla eşleştirir.
 */
export interface ListingQuery {
  brand?: string
  model?: string
  package?: string
  dealer?: string
  min_price?: number
  max_price?: number
  min_year?: number
  max_year?: number
  min_km?: number
  max_km?: number
  damage?: 'clear' | 'recorded'
  only_dealers?: boolean
  owner_me?: boolean
  deals_only?: boolean
  sort?: ListingSort
  limit?: number
  offset?: number
}

// ---------------------------------------------------------------------------
// Galeri başvurusu ve yönetim (Faz 3)
// ---------------------------------------------------------------------------
export interface DealerApplication {
  id: number
  user_id: number
  dealer_name: string
  /** Serbest açıklama (eski "Vergi No / Kısa Bilgi" kutusunun yeni adı). */
  tax_or_note: string | null
  /** İETTS / ikinci el ticareti yetki belgesi no. Eski başvurularda null. */
  yetki_belgesi_no: string | null
  vergi_dairesi: string | null
  /** VKN (10 hane) veya TCKN (11 hane). */
  vergi_no: string | null
  /** İşyeri / galeri adresi. */
  adres: string | null
  status: ApplicationStatus
  created_at: string
  /** Yönetim listesinde başvuranı tanıtmak için. */
  user_full_name: string | null
  user_email: string | null
  /** Başvuranın hesabında yüklü galeri logosu (varsa). */
  user_dealer_logo_url?: string | null
}

export interface DealerApplicationBody {
  dealer_name: string
  yetki_belgesi_no: string
  vergi_dairesi: string
  vergi_no: string
  adres: string
  aciklama?: string | null
  /** KVKK aydınlatma metni onayı — zorunlu; eksik/`false` ise API 422 döner. */
  kvkk_accepted: boolean
}

export interface AdminUser {
  id: number
  email: string
  full_name: string | null
  role: Role
  dealer_name: string | null
  dealer_logo_url: string | null
  dealer_address?: string | null
  listing_count: number
  created_at: string
  is_super_admin: boolean
}

export interface AdminUsers {
  users: AdminUser[]
  applications: DealerApplication[]
  pending_application_count: number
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
