# `frontend/` — React + TypeScript arayüzü

Araç Değer'in tek sayfa uygulaması: değerleme sihirbazı, analiz raporu, ilan vitrini, ilan
detay sayfası, üyelik pencereleri ve aydınlık/gece modu. React 18 + TypeScript (strict) + Vite 5.

## Sayfalar (hash yönlendirme)

| Adres | Sayfa | Erişim |
|---|---|---|
| `#/` | Açılış — piyasa nabzı, marka vitrini, 5 bantlı örnek fiyat göstergesi | Herkese açık |
| `#/secim` | Araç Seçimi — Marka → Model → Yıl → Paket kolonları | Herkese açık |
| `#/kmy` | Kilometre (0–400.000 km, 5.000 adım) ve ağır hasar | Herkese açık |
| `#/rapor` | Analiz Raporu — değer, güven aralığı, SHAP, emsal, fiyat koçu, 2026 gider özeti | Herkese açık |
| `#/ilanlar` | İlanlar vitrini; üye menüsündeki **İlanlarım** aynı sayfayı yalnızca kendi ilanlarıyla açar | Okuma açık, İlanlarım giriş ister |
| `#/ilan/<id>` | Tam sayfa ilan detayı, paylaşılabilir adres | Okuma açık |
| `#/ilan-ver` | İlan verme | Giriş zorunlu |
| `#/kaydedilenler` | Kaydedilen ilanlar | Giriş zorunlu |

Adres çubuğu `hash` ile yönetildiği için tarayıcı geri/ileri tuşları çalışır ve sayfa
yenilendiğinde seçim kaybolmaz (`src/lib/flow.ts`).

## Kaynak dosyalar

| Yol | Görev |
|---|---|
| `main.tsx` | Kök render: `ThemeProvider > SessionProvider > App` |
| `App.tsx` | Sayfa yönlendirmesi, akış durumu, pencere yönetimi |
| `theme.css` | Tasarım belirteçleri (renk, ölçü, tipografi, hareket). Gece modunda **yalnızca renk** belirteçleri `:root[data-theme='dark']` altında ezilir |
| `styles/app.css` | Bileşen ve düzen stilleri (kabuk, kartlar, sihirbaz, rapor, vitrin, uyarlanır düzen) |
| `styles/index.ts` | Stil giriş noktası — Inter (`@fontsource-variable/inter`) ve iki CSS dosyası |
| `assets/logo.png` | Kullanıcının orijinal logosu — **hiç değiştirilmez** |
| `assets/logo-dark.png` | Gece modu sürümü: yalnızca koyu lacivert "Araç" pikselleri `#F8FAFC` yapılmış; turuncu "Değer" ve alpha kanalı dokunulmamış |
| `api/client.ts` | Tüm API çağrılarının tek çıkış noktası: adres birleştirme, JWT başlığı, hata çevirisi |
| `api/types.ts` | Backend şemalarının TypeScript karşılıkları |
| `state/session.tsx` | Oturum bağlamı; JWT `localStorage`'da saklanır |
| `state/theme.tsx` | `useTheme()` — `useTheme`, `toggleTheme`; seçim `localStorage` anahtarı `theme`'de tutulur |
| `lib/flow.ts` | `Step` türü, akış durumu, km sabitleri, hash ↔ adım dönüşümleri |
| `lib/cities.ts` | 15 il (modelin eğitildiği illerle birebir aynı) |
| `lib/format.ts` | `tr-TR` sayı, fiyat, kilometre ve yıl biçimlendirme |
| `lib/listingFilters.ts` | İlan filtresi durumu (`ListingFilters`, `DEFAULT_LISTING_FILTERS`), `filtersToQuery` ve `dealerFilter` — filtreler sayfa geçişlerinde korunur |

### `components/`

| Dosya | Görev |
|---|---|
| `Header.tsx` | Logo, ürün etiketi, adım izleyici, sağda **İlanlar · İlan Ver · Hesap · Tema**. Hesap menüsünde rol rozetleri ve (yönetici ise) tıklanınca **Üye & Galeri Yönetimi** tam sayfasına (`#/yonetim`) götüren satır + bekleyen başvuru rozeti |
| `AdminPage.tsx` | Yöneticiye özel tam sayfa **Üye & Galeri Yönetimi** (`#/yonetim`): üç özet kart, **Tüm Üyeler** (canlı arama + rol filtresi + 3'lü rol seçici, kurucu hesap kilitli) ve **Galeri Başvuruları** (kartlar + Onayla/Reddet) sekmeleri |
| `SellerIdentity.tsx` | `AdminBadge`, `DealerBadge`, `RoleBadge` ve satıcı kimliği (galeri logosu / baş harf avatarı + onay işareti) |
| `HomePage.tsx` | Açılış sayfası: tekil metrikler, marka vitrini (`BrandLogo`), piyasa bandı göstergesi |
| `SelectPage.tsx` | Katalog kolonları; düşük veri kombinasyonları gri ve `*` ile işaretli |
| `KmDamagePage.tsx` | Kilometre kaydırıcısı, kısayollar ve ağır hasar beyanı |
| `ReportPage.tsx` | Rapor verisini çeker (`/predict`, `/explain`, `/comparables`) ve parçaları birleştirir |
| `ReportParts.tsx` | `ValueCard`, `ShapCard`, `CompareBar`, `PriceCoach`, `ExpenseCard`, `ReportStrip` |
| `ListingsPage.tsx` · `ListingCard.tsx` · `ListingFilterSidebar.tsx` | 4 sütunlu kompakt vitrin (≥1200px) solda sabit **filtre sütunuyla** (Marka → Model → Paket, fiyat/yıl/km aralığı, ağır hasar, Sadece Onaylı Galeriler, Filtrele/Temizle); <1200px'te açılır panel. Üstte sonuç sayacı ve sıralama (En Yeni, Fiyat Artan, Fiyat Azalan, Km En Düşük), aktif filtre çipleri. Ortak ilan kartı: kapak + fotoğraf sayısı, 2 satırlık başlık, tek satır özet (`yıl · km · hasar`), fiyat ve satıcı (galeri adına tıklayınca yalnızca o galerinin ilanları). Kaydet düğmesi karttan kaldırıldı; Düzenle/Sil yalnızca ilan sahibine ve yöneticiye görünür |
| `ListingDetailPage.tsx` · `Lightbox.tsx` · `SellerIdentity.tsx` | Tam sayfa ilan detayı: satıcının fiyatı yanında **sistem tahmini karşılaştırması**, galeri adresi, galeri adına tıklayınca o galerinin ilanları; tam ekran fotoğraf galerisi (ok tuşları + `Esc`) |
| `CreateListingPage.tsx` · `VehiclePicker.tsx` · `PhotoUploader.tsx` · `PriceCoachHint.tsx` | İlan verme akışı: bağımlı Marka → Model → Paket seçimi (filtrelerle aynı hiyerarşi), fotoğraf yükleme/kapak seçimi, canlı fiyat koçu. Rapor ekranındaki **Bu Bilgilerle İlan Ver** aracı ve tahmini fiyatı forma aktarır. `edit` prop'u verildiğinde aynı sayfa **İlanı Düzenle** moduna geçer (künye kilitli, `PATCH /listings/{id}`) |
| `SavedListingsPage.tsx` | Kaydedilen ilanlar |
| `AuthModal.tsx` · `GoogleSignInButton.tsx` · `Modal.tsx` | Giriş/Üye Ol penceresi, resmî Google "G" düğmesi, erişilebilir ortak pencere (odak tuzağı, `Esc`) |
| `ProfileModal.tsx` · `PhoneNotice.tsx` | Bilgilerimi düzenle (telefon + iletişim izni), hesap rolü/kota kartı, galeri adı + logo yükleme + **galeri adresi** (galeri/yönetici) veya galeri başvuru formu (bireysel), telefon ekleme uyarısı |
| `BrandLogo.tsx` | `simple-icons@14.5.0` marka amblemleri, `currentColor` ile boyanır |
| `Footer.tsx` · `ui.tsx` | Kaynak/yasal bilgilendirme; ortak yükleme, boş ve hata bileşenleri |

## Geliştirme

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

`vite.config.ts` geliştirme sunucusunda `/api` (önek kaldırılarak) ve `/uploads` yollarını
`http://localhost:8000` adresine proxy'ler; bu yüzden tarayıcıda CORS ayarı gerekmez.

```bash
npx tsc -b --noEmit   # tip denetimi
npm run build         # tsc -b && vite build → dist/
npm run preview       # derlemeyi yerel olarak sunar
```

## Notlar

- **Tipografi:** tek font ailesi Inter; sayısal alanların tamamı `tabular-nums` ile hizalı.
  Harici CDN kullanılmaz, arayüz çevrimdışı çalışır.
- **Gece modu:** varsayılan açılış teması gece modudur (kayıtlı tercih yoksa `dark`); kullanıcı
  aydınlığı seçerse seçim `localStorage`'ta kalır. Tema, `index.html` içindeki küçük önyükleme
  betiğiyle React yüklenmeden önce uygulanır; sayfa yenilendiğinde beyaz parlama görülmez.
- **`VITE_GOOGLE_CLIENT_ID`** tanımlı değilse Google düğmesi gizlenir, e-posta/şifre girişi
  çalışmaya devam eder. Tanımlıysa `frontend/.env` içine yazılır (depoya eklenmez).
- `prefers-reduced-motion` tercih eden kullanıcılarda geçiş animasyonları kapanır
  (`src/theme.css` sonundaki medya sorgusu).
- `simple-icons` sürümü **14.5.0'a kilitlidir**: Mercedes amblemi 15.x ve 16.x sürümlerinde
  paketten çıkarıldı. Sürüm yükseltilirse `BrandLogo.tsx` derlenmez (`siMercedes` yok olur).
