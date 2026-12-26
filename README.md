## Lisans

Bu proje **MIT Lisansı** ile lisanslanmıştır. Telif hakkı **© 2026 Mehmet Kerem Hakan**'a aittir.

Kodları ticari veya bireysel projelerinizde özgürce kullanabilir, değiştirebilir ve paylaşabilirsiniz; yalnızca orijinal telif hakkı bildirimini ve lisans metnini korumanız yeterlidir. Yazılım "olduğu gibi" sunulmakta olup herhangi bir garanti içermez. Ayrıntılar için [LICENSE](LICENSE) dosyasına bakabilirsiniz.

# Araç Değer

**Makine Öğrenmesi Tabanlı Dinamik 2. El Araç Değerleme ve Piyasa Analiz Platformu**

İstanbul Topkapı Üniversitesi · Mühendislik ve Doğa Bilimleri Fakültesi · Yazılım Mühendisliği Bölümü
Mezuniyet Projesi (2026–2027 Güz) — **Mehmet Kerem HAKAN** · Danışman: **Dr. Öğr. Üyesi Güneş Küçükyazıcı**

---

## Proje Özeti

İkinci el araç piyasasında fiyatlar çoğunlukla satıcı beklentisine göre belirlenir; benzer
özellikteki araçlar arasında bile büyük farklar oluşur. Mevcut ilan platformlarındaki
değerleme araçları ise genellikle marka, model yılı ve kilometre üzerinden tek bir ortalama
rakam verir; **fiyatın neden oluştuğunu** ve **işlemin toplam maliyetini** göstermez.

Araç Değer, TÜBİTAK 2209-A kapsamında açık kaynak yayımlanmış **197.873 satırlık gerçek ilan
veri seti** üzerinde eğitilmiş LightGBM modeliyle (test **R² = 0,9724**) bir aracın piyasa
değerini tahmin eder; tahminin yanında **konformal güven aralığı**, **SHAP tabanlı fiyat
açıklaması**, gerçek veri setinden **emsal karşılaştırması** ve 2026 yılı resmî tarifelerine
göre **noter devir / MTV / trafik sigortası** gider özeti üretir. Platformun üzerine kurulu
ilan vitriniyle kullanıcılar hesapladıkları aracı gerçek fotoğraflarla ilan olarak
yayımlayabilir, ilanları kaydedebilir ve karşılaştırabilir.

> Rapor üretilirken hiçbir tutar tahmin edilmez veya uydurulmaz: tüm vergi ve masraf kalemleri
> `backend/data/tarifeler_2026.json` dosyasındaki resmî tarifelerden, deterministik Python
> fonksiyonlarıyla hesaplanır.

---

## Temel Özellikler

### Değerleme

- **3 adımlı değerleme sihirbazı** — Araç Seçimi → Km & Hasar → Analiz Raporu. Serbest metin
  girişi yoktur; seçim yalnızca veri setinden türetilmiş hiyerarşik katalogdan yapılır
  (Marka → Model → Yıl → Paket; **44 marka / 532 model**).
- **LightGBM regresyon modeli** — test setinde **R² = 0,9724**, RMSE 157.986,66 TL,
  MAE 78.385,83 TL; 5 katlı çapraz doğrulamada R² = 0,9679 ± 0,0039.
- **Konformal tahmin (%80 güven aralığı)** — dağılımdan bağımsız (distribution-free) aralık;
  hedeflenen %80 kapsamaya karşı gerçekleşen kapsama **%80,49**, medyan aralık genişliği
  179.298 TL. Aralık, tahmin büyüklüğüne göre dört segmentte kalibre edilir ve veri setinde
  seyrek temsil edilen araçlar için yenilik (novelty) katsayısıyla genişletilir.
- **SHAP (SHapley Additive exPlanations) açıklaması** — her tahmin için fiyatı artıran ve
  düşüren başlıca etkenler TL cinsinden; "Fiyatı Neler Etkiledi?" kartında ince yeşil (+) ve
  kırmızı (−) çubuklarla sade biçimde gösterilir.
- **Emsal karşılaştırması ve piyasa nabzı** — gerçek veri setinden emsal medyanı ve aralığı,
  marka/yakıt/yıl bazlı piyasa dağılımı.
- **Katalog ve düşük veri işareti** — 5 kayıttan az kombinasyonlar `dusuk_veri: true` ile
  işaretlenir; veri setinde hiç kaydı olmayan popüler modeller `ek_katalog.json` üzerinden
  eklenir ve aynı şekilde yıldızlanır. Bilinmeyen araç için model sessizce bir varsayılana
  yuvarlanmaz: `POST /predict` **422** döner.

### Gider Hesaplayıcı (2026)

- **Noter satış ve devir masrafı** — nispi harç (binde 2, alt sınırlı) + noter ücreti (harcın
  %30'u) + tescil belgesi değerli kağıt bedeli + yazı ücreti; istenirse plaka basım ücreti.
- **2026 yıllık MTV** — aracın vergi yaşı ve motor hacmine göre (I) sayılı tarifeden, iki
  taksit tutarıyla.
- **Zorunlu trafik sigortası ve kasko** — 4. basamak referans primi ve segment bazlı kasko
  bandı; her satırda hasarsızlık basamağı uyarısı.
- Motor hacmi bilinmeyen paketlerde varsayılan dilim kullanılır ve bu durum kullanıcıya açık
  bir notla bildirilir.

### Üyelik ve İlan

- **Üyelik sistemi** — e-posta/şifre (PBKDF2 ile hash) **ve** Google OAuth (`access_token`, popup akışı, sunucuda `userinfo` ile doğrulanır);
  aynı kişi iki yolla da giriş yapabilir. JWT `localStorage`'da saklanır.
- **E-posta doğrulama kodu (OTP)** — e-posta/şifre ile üye olan kullanıcıya 6 haneli, 10 dakika
  geçerli, tek kullanımlık kod gönderilir; kod `PBKDF2` ile hash'lenir, 5 hatalı denemeden sonra
  geçersiz olur, 60 saniyede bir yeniden istenebilir. Google ile giriş yapanlar muaftır. E-posta
  `multipart/related` yapısındadır: "Araç Değer – E-posta Doğrulama Kodunuz" konusu, `#0B1220`
  üst bant ve gönderen satırında satır içi (`cid:aracdeger_logo`) logo bulunur. SMTP ayarları
  boşsa geliştirme modunda kod sunucu günlüğüne yazılır. Doğrulanmamış hesap girişte kod
  ekranına yönlendirilir (`X-Auth-Status: email_not_verified`).
- **KVKK ve yasal metinler** — Kayıt formunda ve galeri başvurusunda KVKK aydınlatma metni
  onayı zorunludur (sunucu `kvkk_accepted=false` için **422** döner). Alt bilgideki
  **KVKK · Gizlilik Politikası · Kullanım Koşulları** bağlantıları ortak `LegalModal` penceresini açar.
- **Akıllı form doğrulamaları** — VKN (10 hane → "✓ VKN (Şirket)") ve TCKN (11 hane, Mod-10 →
  "✓ Geçerli TCKN" / "Geçersiz TCKN"); İETTS yetki belgesinin ilk iki hanesinden plaka ili
  (01–81); yıl 1990–2027 aralığı; kilometre alanında binlik nokta (145.000) ve yıla göre
  yüksek km uyarısı; telefon maskesi `05XX XXX XX XX` ve 05 ön kontrolü.
- **Çok fotoğraflı ilan yayınlama** — 1–5 adet JPG/PNG/WebP; tür **magic byte** imzasından
  doğrulanır, dosya adları UUID4'tür, 5 MB/dosya sınırı vardır.
- **İlan galerisi ve ilan detay sayfası** — paylaşılabilir tam sayfa adres (`#/ilan/<id>`),
  tam ekran galeri (ok tuşları + `Esc`), teknik künye, model karşılaştırması, 2026 gider özeti.
- **Satıcı gizliliği** — e-posta ve tam soyad hiçbir koşulda dönmez; yalnızca maskelenmiş ad
  (`Kerem H.`). Telefon yalnızca satıcı açıkça izin verdiyse gösterilir. Kural sunucuda tek
  yerde (`backend/services/privacy.py`) uygulanır.
- **Fiyat koçu** — istenen fiyat yazılırken konformal aralıkla karşılaştırılır
  ("Piyasa aralığında", "Tahminin %X altında — Fırsat etiketi alır", "Tahminin %X üzerinde").
- **Rol tabanlı yetkilendirme** — `user` (3 ilan), `dealer` / Onaylı Galeri (30 ilan, galeri adı,
  adres ve logo) ve `admin` (sınırsız ilan). Kurucu hesap (`keremhkn7@gmail.com`) süper yönetici
  kilidiyle korunur; rolü değiştirilemez ve kendini düşüremez.
- **Kurumsal galeri başvurusu (İETTS / EİDS)** — `#/hesabim` sayfasındaki "Onaylı Galeriye Başvur"
  formunda **Galeri / Ticari Unvan**, **Yetki Belgesi No (İETTS)**, **Vergi Dairesi**,
  **VKN / TCKN** (yalnızca rakam, 10 veya 11 hane) ve **İşyeri / Galeri Adresi** zorunludur;
  Galeri Logosu ve Ek Not opsiyoneldir. Boş/geçersiz alanlar hem tarayıcıda alan altında Türkçe
  mesajla hem sunucuda **422** ile reddedilir. Onaylandığında rol `dealer` olur, başvurudaki adres
  profildeki galeri adresi boşsa otomatik kopyalanır.
- **Başvuru logosu yükleme** — bireysel üye başvuru formundan logo yükleyebilir
  (`POST /users/me/dealer-application/logo`, anlık önizleme + kaldırma); yönetici başvuru kartında
  logoyu görür. Doğrudan galeri logo uç noktası (`POST /users/me/dealer-logo`) galeri/yöneticiye
  özeldir.
- **İlan filtreleme ve değerleme köprüsü** — `#/ilanlar` sayfasında sol filtre sütunu
  (Marka → Model → Paket bağımlı seçim, fiyat/yıl/km aralığı, hasar durumu, yalnızca onaylı
  galeriler), sonuç sayacı, sıralama ve mobil filtre paneli. Değerleme raporundaki
  "Bu Bilgilerle İlan Ver" ilan formunu araç bilgileri ve tahmini fiyatla doldurur.
  Yükleme sırasında iskelet (skeleton) kartlar, etkin filtreler için kaldırılabilir çipler ve
  "Temizle" düğmesi, boş sonuçta "Filtreleri Temizle" kısayolu gösterilir.
- **180 gerçekçi demo ilan** — `scripts/seed_demo_listings.py`, popüler 19 modelde (Clio, Megane,
  Egea, Passat, Golf, Polo, Corolla, Focus, 320i, C 200, 3008, 208, Qashqai, Civic, i20, Tucson,
  Octavia, Astra, Corsa) üretim LightGBM modelinin tahmininden ±%3–8 sapmayla fiyatlanan 180 ilanı
  tohumlar. 10 bireysel satıcı ve 4 onaylı demo galeri (Akkan Auto — İstanbul, Kesici Motors —
  Ankara, Bağca Auto — İzmir, Hakan Galeri — Gaziantep/Kilis) `@demo.aracdeger.local` hesaplarıyla
  oluşturulur. Fotoğraflar Wikimedia Commons'tan indirilip `backend/uploads/demo/` altında yerel
  JPEG olarak tutulur (lisans bilgileri `CREDITS.md`); erişim engellenirse aynı adla yerel yedek
  görsel yazılır, kırık URL oluşmaz. `--clean` yalnızca demo hesapları, ilanları ve dosyaları siler.
- **Dinamik İl / Şehir (SHAP uyumu)** — değerleme sihirbazında seçilen il/şehir hem `/predict`
  hem `/explain` isteğine gider; SHAP açıklamasında ve raporda şehir etiketi görünür, ilan
  formuna önceden dolar.

### Arayüz

- **Kurumsal tasarım** — Inter tek font ailesi, gri zemin + beyaz kart, kehribar vurgu;
  sayısal alanların tamamı `tabular-nums` ile hizalı.
- **Orijinal marka vektör logoları** — `simple-icons@14.5.0` paketinden (Renault, Volkswagen,
  Fiat, Mercedes, Audi, Toyota, Honda, Opel) `currentColor` ile boyanır.
- **Aydınlık / Gece modu** — `data-theme` belirteciyle, `localStorage` kalıcı; varsayılan
  açılış teması **gece modudur**, kullanıcı aydınlığı seçerse tercih korunur. React
  yüklenmeden önce çalışan önyükleme betiği sayesinde beyaz parlama yok. Üst çubuktaki
  kaydırmalı Ay/Güneş anahtarı (`role="switch"`) ile anında geçiş. Gece modunda koyu lacivert
  "Araç" yazısının okunabilmesi için logonun ayrı bir **`logo-dark.png`** sürümü kullanılır;
  orijinal `logo.png` olduğu gibi korunur.
- **Apple tarzı açılış animasyonu** — `IntroSplash`: koyu lacivert (`#0B1220`) perde üzerinde tek
  parça `logo-dark.png` bulanıklıktan netleşir (0–0,9 sn), ~0,7 sn ortada durur, ardından
  Navbar'daki yerine küçülerek süzülür ve perde saydamlaşır (1,6–2,5 sn). Oturum başına bir kez
  oynatılır (`sessionStorage` → `introPlayed`); `prefers-reduced-motion` açıksa hiç gösterilmez.
- **Sayfa yapısı** — `#/vitrin` ana sayfa, `#/secim` adım adım değerleme, `#/ilanlar` galeri,
  `#/ilan/<id>` detay, `#/hesabim` hesap bilgileri ve galeri başvurusu, `#/yonetim` üye & galeri
  yönetimi (yalnızca yönetici; yetkisiz erişim ana sayfaya yönlenir).
- **Katalog önbelleği ve anında açılış** — backend katalog yanıtlarını bellek içi önbellekte tutar
  (`Cache-Control: public, max-age=3600`, açılışta ısıtma); istemci `sessionStorage` destekli iki
  katmanlı önbellek kullanır ve ana sayfadaki piyasa bandı ilk karede medyan ölçekle dolu gelir.

---

## Teknoloji Yığını

| Katman | Teknolojiler |
|---|---|
| **Makine öğrenmesi** | Python 3.11+, LightGBM 4.x, scikit-learn 1.7, SHAP 0.46, pandas, numpy (1.26.4), joblib |
| **Backend** | FastAPI 0.128, Uvicorn 0.31, Pydantic v2, SQLAlchemy 2.0 (SQLite), PyJWT, requests, httpx |
| **Frontend** | React 18.3, TypeScript 5.6 (strict), Vite 5.4, `@fontsource-variable/inter`, `simple-icons` 14.5 |
| **Test / doğrulama** | pytest 8 (135 test), httpx TestClient, Playwright (tarayıcı doğrulaması), `tsc -b --noEmit` |

---

## Sistem Mimarisi

```
                    ┌─────────────────────────────────────────┐
   Tarayıcı  ──────▶│  React + TypeScript (Vite, :5173)       │
                    │  Hash yönlendirme · tema · oturum       │
                    └───────────────┬─────────────────────────┘
                                    │  /api  →  :8000   (Vite proxy)
                    ┌───────────────▼─────────────────────────┐
                    │  FastAPI (:8000)                        │
                    │  routers/  auth · valuation · listings  │
                    │            saved · system               │
                    │  services/ valuation · catalog ·        │
                    │            expenses · market ·          │
                    │            privacy · uploads            │
                    └───────┬───────────────────┬─────────────┘
                            │                   │
              ┌─────────────▼───────┐  ┌────────▼─────────────┐
              │  ml/ (süreç içi)    │  │  SQLite + dosya sis. │
              │  LightGBM, SHAP,    │  │  users · listings ·  │
              │  konformal aralık   │  │  saved · history ·   │
              └─────────────────────┘  │  uploads/            │
                                       └──────────────────────┘
```

Model, ön işleme dönüştürücüsü, SHAP açıklayıcısı ve aralık kalibratörü uygulama ömrü boyunca
bellekte bir kez yüklenir (`backend/services/valuation.py`). Veri seti (~198 bin satır) de
tembel (lazy) olarak bir kez yüklenir (`backend/services/market.py`).

---

## Dizin Yapısı

| Yol | Görev |
|---|---|
| `backend/` | FastAPI servisi — tüm uç noktalar, iş kuralları, kimlik doğrulama, SQLite katmanı |
| `frontend/` | React + TypeScript + Vite arayüzü (değerleme sihirbazı, rapor, ilan vitrini, üyelik) |
| `ml/` | Veri adaptasyonu, ön işleme, model eğitimi/ayarı, SHAP, konformal aralık, EDA |
| `data/` | `raw/` ham veri setleri, `processed/` temizlenmiş çıktılar (telif/lisans nedeniyle depoya eklenmez) |
| `models/` | Üretim model artefaktları (`lgbm_real_v2.joblib`, ön işleme, kalibratör, metrik JSON'ları — depoya eklenmez) |
| `reports/` | EDA ve analiz raporları (`faz2_tubitak_eda_raporu.md`) |
| `tests/` | pytest test paketi — katalog, gider, API, üyelik, fotoğraf, gizlilik |
| `scripts/` | `seed_demo_listings.py` — 180 demo ilan + Wikimedia fotoğrafları (`--clean`, `--no-verify`) |
| `baslat.bat` | Windows tek tıkla başlatma — portları temizler, backend + frontend açar, tarayıcıyı getirir |
| `requirements.txt` | Python bağımlılıkları (sürümleri sabitlenmiş) |
| `pytest.ini` | pytest yapılandırması (`tests/` yolu, kısa çıktı) |
| `.gitignore` | Veri, model, veritabanı, `node_modules`, `.env` ve yüklenen fotoğraflar hariç tutulur |

```
arac-degerleme-bitirme/
├── backend/
│   ├── main.py                  FastAPI uygulama fabrikası, /health, açılışta DB hazırlığı
│   ├── config.py                Ortam değişkenlerinden okunan ayarlar (tek örnek)
│   ├── schemas.py               Pydantic v2 istek/yanıt şemaları
│   ├── security.py              PBKDF2 parola hashleme, JWT üretimi/doğrulaması, Google token
│   ├── dependencies.py          DB oturumu, zorunlu/opsiyonel kimlik bağımlılıkları
│   ├── routers/
│   │   ├── valuation.py         /predict, /predict/what-if, /explain, /catalog,
│   │   │                        /catalog/specs, /expenses, /comparables, /market-trends
│   │   ├── auth.py              /auth/register, /verify-email, /resend-verification, /login, /google, /me (GET · PATCH)
│   │   ├── listings.py          /listings — oluşturma, listeleme, detay, güncelleme, silme,
│   │   │                        fotoğraf yükleme, canlı fiyat önizlemesi, kıyaslama
│   │   └── saved.py             /saved-listings — favori ilanlar
│   ├── services/
│   │   ├── valuation.py         Model yükleme (tek sefer), tahmin, güven aralığı paketleme
│   │   ├── catalog.py           Hiyerarşik katalog (Marka→Model→Yıl→Paket), düşük veri işareti
│   │   ├── expenses.py          2026 noter/plaka/MTV/sigorta hesabı (saf, deterministik)
│   │   ├── market.py            Emsal araçlar ve piyasa özeti/trendleri
│   │   ├── privacy.py           Satıcı adı maskeleme, telefon normalizasyonu, iletişim izni
│   │   ├── email_templates.py   Doğrulama e-postası: CID logolu HTML + düz metin gövde
│   │   ├── email_sender.py      SMTP (STARTTLS) gönderimi; ayar yoksa günlüğe yazma
│   │   ├── email_verification.py 6 haneli kod üretimi, PBKDF2 hash, TTL, deneme ve bekleme
│   │   └── uploads.py           Fotoğraf doğrulama (magic byte), UUID ile kaydetme, silme
│   ├── db/
│   │   ├── database.py          Motor, oturum fabrikası, açılışta hafif göçler (ALTER TABLE)
│   │   ├── models.py            users · listings · saved_listings · valuation_history · email_verification_codes
│   │   └── seed.py              Yalnızca demo kullanıcı — sahte ilan/veri üretilmez (demo ilanlar: scripts/)
│   ├── data/
│   │   ├── tarifeler_2026.json  2026 resmî noter/MTV/sigorta tarifeleri
│   │   └── ek_katalog.json      Veri setinde bulunmayan popüler modeller (29 model)
│   └── uploads/                 Yüklenen ilan fotoğrafları (yalnızca .gitkeep izlenir)
│
├── frontend/
│   ├── index.html               Kabuk, meta etiketleri, React öncesi tema önyüklemesi
│   ├── vite.config.ts           /api ve /uploads → :8000 proxy
│   ├── public/favicon.svg       Amblem
│   └── src/
│       ├── main.tsx             Kök render (ThemeProvider > SessionProvider > App)
│       ├── App.tsx              Hash tabanlı yönlendirme ve akış durumu
│       ├── theme.css            Tasarım belirteçleri; gece modunda yalnızca renkler ezilir
│       ├── styles/              app.css (bileşen stilleri) + stil giriş noktası
│       ├── assets/              logo.png (orijinal) ve logo-dark.png (gece sürümü)
│       ├── api/                 client.ts (tek çıkış noktası), types.ts (backend şeması)
│       ├── state/               session.tsx (JWT + kullanıcı), theme.tsx (aydınlık/gece)
│       ├── lib/                 flow.ts (adımlar), cities.ts (15 il), format.ts (tr-TR),
│       │                        validators.ts (VKN/TCKN/telefon/km), plateCodes.ts (81 il), legal.ts (KVKK metinleri)
│       └── components/
│           ├── Header.tsx             Logo, adım izleyici, İlanlar / İlan Ver, hesap, tema anahtarı
│           ├── HomePage.tsx           Açılış — piyasa nabzı ve marka vitrini
│           ├── SelectPage.tsx         Katalog kolonları (marka → model → yıl → paket)
│           ├── KmDamagePage.tsx       Kilometre ve ağır hasar
│           ├── ReportPage.tsx         Rapor akışı ve veri çekme
│           ├── ReportParts.tsx        Değer kartı, SHAP, emsal, fiyat koçu, gider tablosu
│           ├── ListingsPage.tsx       İlanlar vitrini
│           ├── ListingDetailPage.tsx  Tam sayfa ilan detayı
│           ├── ListingCard.tsx        Ortak ilan kartı
│           ├── Lightbox.tsx           Tam ekran fotoğraf galerisi
│           ├── CreateListingPage.tsx  İlan verme formu
│           ├── VehiclePicker.tsx      İlan formu için katalog seçimi
│           ├── PhotoUploader.tsx      Fotoğraf yükleme, kapak seçimi, silme
│           ├── PriceCoachHint.tsx     Fiyat koçu ve piyasa etiketi
│           ├── SavedListingsPage.tsx  Kaydedilen ilanlar
│           ├── AuthModal.tsx          Giriş / Üye Ol penceresi, KVKK onayı, 6 haneli kod adımı
│           ├── LegalModal.tsx         KVKK · Gizlilik Politikası · Kullanım Koşulları penceresi
│           ├── ProfileModal.tsx       Bilgilerimi düzenle (telefon + izin)
│           ├── PhoneNotice.tsx        Telefon ekleme uyarı şeridi
│           ├── GoogleSignInButton.tsx "Google ile Giriş Yap" düğmesi (GIS token popup akışı)
│           ├── Modal.tsx              Erişilebilir ortak pencere (ESC, odak tuzağı)
│           ├── BrandLogo.tsx          simple-icons marka amblemleri
│           ├── Footer.tsx             Kaynak ve yasal bilgilendirme
│           └── ui.tsx                 Ortak yükleme/boş/hata bileşenleri
│
├── ml/
│   ├── config.py                Tek doğruluk kaynağı: yollar, özellik listeleri, iş kuralları
│   ├── data_adapter.py          TÜBİTAK CSV → proje şeması; temizlik ve iş kuralları
│   ├── preprocessing.py         Sızıntısız sklearn Pipeline (imputer, encoder, scaler)
│   ├── train.py                 Ridge / LightGBM / XGBoost karşılaştırması (sentetik veri)
│   ├── train_real.py            Gerçek veri üzerinde v1 modeli
│   ├── tune_real.py             Hiperparametre araması (14 aday) → v2 modeli
│   ├── calibrate.py             Konformal aralık kalibrasyonu (%80 kapsama)
│   ├── uncertainty.py           Aralık üretimi, segment kalibrasyonu, yenilik katsayısı
│   ├── explain.py               SHAP TreeExplainer — TL cinsinden katkılar
│   ├── simulate_data.py         Faz 1 sentetik veri üreteci (pipeline doğrulaması)
│   ├── eda_tubitak.py           Veri seti keşifsel analizi
│   └── artifacts/               Faz 1 model çıktıları (depoya eklenmez)
│
├── data/
│   ├── raw/                     Ham veri setleri (tubitak/arac_veriseti.csv) — depoya eklenmez
│   └── processed/               Temizlenmiş çıktılar — depoya eklenmez
│
├── models/                      Üretim artefaktları — depoya eklenmez (eğitimle üretilir)
│
├── reports/
│   └── faz2_tubitak_eda_raporu.md   Veri seti EDA raporu (boyut, eksiklik, şema uyumu)
│
├── scripts/
│   └── seed_demo_listings.py    180 demo ilan, 14 demo hesap, Commons fotoğrafları (--clean)
│
├── tests/
│   ├── conftest.py                      E-posta doğrulama kodlarını testlerde yakalayan fixture
│   ├── helpers.py                       register_and_verify yardımcı işlevi
│   ├── test_phase1_catalog_expenses.py  Katalog hiyerarşisi, 2026 tarifeleri, gider hesabı
│   ├── test_phase23.py                  SHAP açıklaması ve konformal aralık
│   ├── test_phase3_api.py               API uç noktaları, kimlik doğrulama, ilan CRUD
│   ├── test_phase2_membership.py        Üyelik, fotoğraf yükleme, çok fotoğraflı ilan
│   ├── test_phase25_privacy.py          Satıcı maskelemesi, telefon izni, PATCH /auth/me
│   ├── test_phase4_roles.py             Rol tabanlı yetkilendirme, galeri başvuruları, limitler
│   └── test_phase52_filters.py          İlan filtreleri/sıralama, galeri adresi
│
├── baslat.bat                   Windows tek tıkla başlatma
├── requirements.txt             Python bağımlılıkları
├── pytest.ini                   pytest yapılandırması
└── .gitignore                   Hariç tutulan veri/model/sır dosyaları
```

Klasör bazlı ayrıntılı dokümantasyon: [`backend/`](backend/README.md) ·
[`frontend/`](frontend/README.md) · [`ml/`](ml/README.md) · [`data/`](data/README.md) ·
[`models/`](models/README.md) · [`reports/`](reports/README.md) · [`tests/`](tests/README.md)

---

## Veri Seti ve Model Metrikleri

### Veri Seti

| Özellik | Değer |
|---|---|
| Kaynak | TÜBİTAK 2209-A kapsamında açık kaynak yayımlanan ikinci el ilan veri seti (`tambiyusuf/car-market-analysis-tubitak`) |
| Ham kayıt | 202.282 satır / 25 sütun |
| Temizlik sonrası | 197.873 satır (tam tekrar %0,16; iş kuralları ile aykırı fiyat/yıl/km %1,99) |
| Eğitim / test | 158.298 / 39.575 (%80 / %20) |
| Kapsam | 44 marka, 532 model |
| Özellikler | Yaş, kilometre, motor hacmi, motor gücü, yakıt, vites, kasa tipi, donanım, renk, il, çekiş, satıcı tipi, hasar kaydı ve türetilmiş oranlar (yıllık km, yaş, güç/hacim vb.) |

İstatistiksel doldurma ve kodlama yalnızca eğitim katında `Pipeline` içinde `fit` edilir; test
verisinden hiçbir istatistik öğrenilmez (data leakage yok).

### Model Metrikleri — üretim modeli (`models/lgbm_real_v2_metrics.json`)

| Metrik | Test (39.575 satır) | 5 katlı çapraz doğrulama |
|---|---|---|
| **R²** | **0,9724** | 0,9679 ± 0,0039 |
| RMSE | 157.986,66 TL | 172.329,21 ± 11.719,13 TL |
| MAE | 78.385,83 TL | 80.231,29 TL |

### v1 → v2 karşılaştırması (`models/model_comparison_v1_v2.json`)

| Model | Test R² | Test RMSE | CV RMSE | Seçim |
|---|---|---|---|---|
| LightGBM v1 (elle ayarlanmış) | 0,9721 | 158.779,43 TL | 173.921,21 ± 11.203,09 TL | — |
| **LightGBM v2 (14 adaylı arama, üretimde)** | **0,9724** | **157.986,66 TL** | **172.329,21 ± 11.719,13 TL** | ✅ CV RMSE −%0,92 |

Model seçimi **yalnızca** çapraz doğrulama RMSE'sine (`cv_rmse_mean`) göre yapılmıştır; test
seti arama sırasında hiç kullanılmamış, yalnızca en sonda raporlanmıştır. Aksi hâlde test seti
bir hiperparametre gibi harcanır ve karşılaştırma anlamsızlaşır.

Faz 1'de sentetik veri üzerinde yapılan ilk karşılaştırmada (`ml/artifacts/model_metrics.json`)
Ridge R² = 0,866, LightGBM R² = 0,966, XGBoost R² = 0,964 çıkmıştı; gerçek veriye geçildiğinde
LightGBM üretim modeli olarak korundu.

### Güven Aralığı Kalibrasyonu (`models/interval_calibration_report.json`)

| Özellik | Değer |
|---|---|
| Yöntem | Çapraz konformal tahmin (cross-conformal, çapraz artıklar) |
| Hedeflenen kapsama | %80 |
| Gerçekleşen kapsama | %80,49 |
| Medyan / ortalama genişlik | 179.298,14 TL / 230.122,48 TL |
| Kalibrasyon örneklemi | 39.575 |
| Yenilik (novelty) katsayısı | 1,3188 |
| Negatif alt sınır / ters aralık | Yok |

---

## API Uç Noktaları

| Yöntem | Yol | Açıklama | Erişim |
|---|---|---|---|
| `POST` | `/predict` | Fiyat tahmini, konformal aralık ve 2026 gider özeti | Herkese açık |
| `POST` | `/predict/what-if` | Senaryo karşılaştırması (ör. km değişimi) | Herkese açık |
| `POST` | `/explain` | SHAP tabanlı karar açıklaması | Herkese açık |
| `POST` | `/expenses` | Yalnızca gider özeti | Herkese açık |
| `GET` | `/catalog` | Katalog seviyesi: marka / model / yıl / paket | Herkese açık |
| `GET` | `/catalog/specs` | Seçilen paketin teknik künyesi | Herkese açık |
| `GET` | `/comparables` | Veri setinden emsal araçlar | Herkese açık |
| `GET` | `/market-trends` | Piyasa özeti ve dağılım | Herkese açık |
| `GET` | `/health` | Servis, model ve veritabanı durumu | Herkese açık |
| `POST` | `/auth/register` | Üyelik oluşturma (201; doğrulama kodu gönderilir, token dönmez) | — |
| `POST` | `/auth/verify-email` | 6 haneli e-posta doğrulama kodu ile hesabı etkinleştirir; JWT döner | — |
| `POST` | `/auth/resend-verification` | Doğrulama kodunu yeniden gönderir (60 sn bekleme) | — |
| `POST` | `/auth/login` | Giriş; JWT döner (doğrulanmamış hesap 403 + `X-Auth-Status: email_not_verified`) | — |
| `POST` | `/auth/google` | Google OAuth `access_token` ile giriş / üye ol (sunucu `userinfo` ile doğrular) | — |
| `GET` | `/auth/me` | Oturum sahibinin bilgileri | JWT |
| `PATCH` | `/auth/me` | Ad soyad, telefon, iletişim izni ve (galeri/yönetici için) galeri adresi güncelleme | JWT |
| `GET` | `/listings` | İlan listesi (`?mine=true` → kendi ilanları; ayrıca `brand`, `model`, `package`, `dealer`, `min_price`, `max_price`, `min_year`, `max_year`, `min_km`, `max_km`, `damage=clear\|recorded`, `only_dealers=true`, `sort=newest\|price_asc\|price_desc\|km_asc`) | Herkese açık |
| `GET` | `/listings/{id}` | İlan detayı, galeri ve 2026 gider özeti | Herkese açık |
| `POST` | `/listings/upload-photos` | Fotoğraf yükleme (1–5 dosya) | JWT |
| `POST` | `/listings` | İlan oluşturma | JWT |
| `POST` | `/listings/preview-price` | Kaydetmeden canlı fiyat koçu | Herkese açık |
| `POST` | `/listings/compare` | İlanları modele göre kıyaslama | Herkese açık |
| `PATCH` | `/listings/{id}` | İlan güncelleme (yalnızca sahibi) | JWT |
| `DELETE` | `/listings/{id}` | İlan silme (yalnızca sahibi) | JWT |
| `GET` | `/saved-listings` | Kaydedilen ilanlar | JWT |
| `POST` | `/saved-listings/{id}` | İlanı kaydetme | JWT |
| `DELETE` | `/saved-listings/{id}` | Kaydı kaldırma | JWT |
| `POST` | `/users/me/dealer-logo` | Galeri logosu yükle (galeri/yönetici) | JWT |
| `POST` | `/users/me/dealer-application/logo` | Başvuru logosu yükle (bireysel üye dahil) | JWT |
| `DELETE` | `/users/me/dealer-application/logo` | Başvuru / galeri logosunu kaldır | JWT |
| `POST` | `/users/me/dealer-application` | Kurumsal galeri başvurusu: `dealer_name`, `yetki_belgesi_no`, `vergi_dairesi`, `vergi_no`, `adres`, `kvkk_accepted=true` (zorunlu), `aciklama` (opsiyonel) | JWT |
| `GET` | `/users/me/dealer-application` | En son galeri başvurusu | JWT |
| `GET` | `/admin/users` | Üye listesi + bekleyen başvurular | Admin |
| `PATCH` | `/admin/users/{id}/role` | Rol atama (kurucu hesap kilitli) | Admin |
| `POST` | `/admin/dealer-applications/{id}/decide` | Başvuruyu onayla / reddet; onayda rol `dealer`, adres kopyalanır | Admin |

Yetkisiz istekler `401`, başkasının ilanını değiştirme denemeleri `403`, katalogda bulunmayan
araç `422` döner. İnteraktif dokümantasyon: <http://localhost:8000/docs>.

### Veritabanı Şeması

| Tablo | İçerik |
|---|---|
| `users` | E-posta/şifre hesabı ve/veya Google hesabı (`google_sub` benzersiz ama nullable), telefon + iletişim izni, `email_verified` |
| `email_verification_codes` | E-posta doğrulama kodları: kullanıcı, PBKDF2 hash, son geçerlilik, deneme sayısı, son gönderim zamanı |
| `listings` | İlan; model tahmini, güven aralığı ve fırsat göstergeleri **oluşturulduğu anda dondurulur** (snapshot) — model güncellendiğinde geçmiş ilanların etiketi değişmez |
| `saved_listings` | Kullanıcı ↔ ilan favorisi (bileşik birincil anahtar) |
| `valuation_history` | Değerleme kayıtları |
| `dealer_applications` | Galeri başvurusu: galeri adı, yetki belgesi no, vergi dairesi, VKN/TCKN, adres, ek not, durum (`pending` / `approved` / `rejected`) |

Var olan SQLite dosyası açılışta `ALTER TABLE` ile **veri kaybı olmadan** güncellenir
(`backend/db/database.py` → `_apply_light_migrations`).

---

## Kurulum ve Çalıştırma

### Gereksinimler

- Python **3.11+** (geliştirme ortamı 3.12)
- Node.js **18+**
- Model artefaktları: `models/lgbm_real_v2.joblib`, `models/preprocessor_real_v2.joblib`,
  `models/interval_calibrator_v2.joblib` (depoya eklenmez; eğitimle üretilir)
- Veri seti: `data/raw/tubitak/arac_veriseti.csv` (telif/lisans nedeniyle depoya eklenmez)

### Yol A — Windows'ta tek tıkla

Proje kökündeki **`baslat.bat`** dosyasına çift tıklayın. Betik sırayla 8000 ve 5173
portlarındaki eski süreçleri kapatır, backend'i (`uvicorn backend.main:app --reload --port
8000`) ve frontend'i (`npm run dev`) ayrı pencerelerde başlatır, ardından tarayıcıda
<http://localhost:5173> adresini açar. Sanal ortam ve `npm install` bir kez elle yapılmalıdır
(aşağıdaki adımlar).

### Yol B — Manuel

**1) Backend**

```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# Linux / macOS
source .venv/bin/activate

pip install -r requirements.txt
```

Model artefaktları yoksa gerçek veri seti üzerinde yeniden üretin:

```bash
python -m ml.train_real    # v1 modeli
python -m ml.tune_real     # v2 modeli (14 adaylı arama)
python -m ml.calibrate     # konformal aralık kalibrasyonu
```

Servisi başlatın:

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

- API dokümantasyonu: <http://localhost:8000/docs>
- Sağlık kontrolü: <http://localhost:8000/health>

> `numpy` sürümü **1.26.4** olarak sabitlenmiştir; `shap==0.46.0` ile uyumlu tek sürümdür.
> `pip install shap` numpy'yi 2.x'e yükseltip bu kilidi bozar — yükseltme sonrası
> `pip install "numpy==1.26.4" "shap==0.46.0"` komutunu tekrar çalıştırın.

**2) Frontend**

```bash
cd frontend
npm install
npm run dev
```

Arayüz: <http://localhost:5173>

Vite geliştirme sunucusu `/api` ile başlayan istekleri `http://localhost:8000` adresine
yönlendirir (`/api` öneki kaldırılarak); yüklenen ilan fotoğrafları için `/uploads` yolu da aynı
adrese proxy'lenir. En geliştirme sırasında tarayıcıda CORS ayarı gerekmez.

Üretim derlemesi:

```bash
npm run build      # tsc -b && vite build
npm run preview    # derlemeyi yerel olarak sunar
```

### Ortam Değişkenleri (isteğe bağlı)

Google ile giriş **iki** ortam değişkeni ister: biri arka uçta erişim belirtecinin
`https://www.googleapis.com/oauth2/v3/userinfo` üzerinden doğrulanması, diğeri arayüzde Google
Identity Services token popup'ı (`initTokenClient`) için. İkisinde de **aynı** OAuth istemci
kimliği kullanılır.

**Proje kökünde `.env`** (arka uç):

```ini
ENVIRONMENT=development
DEBUG=true
DATABASE_URL=sqlite:///./arac_degerleme.db
JWT_SECRET_KEY=<uretimde-mutlaka-degistirilmeli>
# Google erişim belirteci doğrulaması (userinfo uç noktası). Boşsa yalnızca
# development ortamında `demo:<e-posta>[:<ad>]` biçimindeki belirteçler kabul edilir.
GOOGLE_CLIENT_ID=<istemci-kimligi>.apps.googleusercontent.com
```

**`frontend/.env`** (arayüz):

```ini
# "Google ile Giriş Yap" düğmesi. Tanımsızsa düğme gizlenir ve yalnızca
# e-posta/şifre girişi kalır; uygulama çalışmaya devam eder.
VITE_GOOGLE_CLIENT_ID=<istemci-kimligi>.apps.googleusercontent.com
```

Her iki dosya da `.gitignore` kapsamındadır (`.env`, `.env.*`) ve depoya eklenmez. Google Cloud
Console'da **Yetkili JavaScript kaynakları** listesine `http://localhost:5173` eklenmelidir.

E-posta doğrulama kodu için (isteğe bağlı) `.env` satırları: `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (boşsa geliştirme modunda kod sunucu günlüğüne yazılır).

### Demo İlanlar

```bash
python scripts/seed_demo_listings.py            # 180 demo ilanı ekler ve GET /listings + fotoğrafları doğrular
python scripts/seed_demo_listings.py --no-verify  # doğrulama adımını atlar
python scripts/seed_demo_listings.py --clean    # yalnızca demo hesapları, ilanları ve dosyaları siler
```

Demo hesapların e-postası `@demo.aracdeger.local`, parolası `demo12345`'tir. Fotoğraflar
`backend/uploads/demo/` altında tutulur (depoya eklenmez); Wikimedia Commons istek sınırına
takılırsa kalan görseller bir sonraki çalıştırmada yeniden denenir, o ana kadar yerel yedek
görsel kullanılır. Komut satırından farklı bir kullanıcı ajanı vermek için
`ARAC_DEGER_COMMONS_UA` ortam değişkeni kullanılabilir.

---

## Testler ve Doğrulama

```bash
python -m pytest tests/ -q      # 197 test
cd frontend && npx tsc -b --noEmit && npm run build
```

| Test dosyası | Kapsam |
|---|---|
| `test_phase1_catalog_expenses.py` (34) | Katalog hiyerarşisi, düşük veri işareti, 2026 tarife bütünlüğü, noter/MTV/sigorta tutarlarının resmî referanslarla karşılaştırılması |
| `test_phase23.py` (12) | SHAP katkılarının toplanabilirliği, konformal aralık genişliği ve kapsaması |
| `test_phase3_api.py` (52) | Tüm API uç noktaları, kimlik doğrulama, ilan CRUD ve yetki sınırları |
| `test_phase2_membership.py` (18) | Üyelik akışı (e-posta doğrulama kodu ve 60 sn yeniden gönderme dahil), fotoğraf doğrulama (boyut/tür/adet), çok fotoğraflı ilan |
| `test_phase25_privacy.py` (19) | Satıcı maskelemesi (e-posta/tam soyad sızıntısı yok), telefon normalizasyonu ve izin davranışı |
| `test_phase4_roles.py` (37) | Rol tabanlı yetkilendirme, ilan limitleri, galeri logosu ve başvuru logosu, İETTS/VKN/adres zorunlu alan ve 422 doğrulamaları, yönetici uç noktaları |
| `test_phase52_filters.py` (25) | İlan listesi filtreleri ve sıralama, katalog paket birleştirme, galeri adresi izinleri |

Tarayıcı doğrulaması Playwright ile yapılmıştır: 1440 px ve 390 px genişliklerde, aydınlık ve
gece modunda konsol hatası yok, yatay taşma yok, WCAG kontrast eşiğinin altında metin yok.
Final smoke testi (`#/` açılış ve hero bandı, `#/secim` katalog seçimleri, `#/ilanlar` filtreleme,
`#/hesabim` başvuru formu doğrulaması, `#/yonetim` başvuru detay grid'i) tüm kontrollerle geçer.

---

## Geliştirme Geçmişi

| Aşama | Kapsam |
|---|---|
| **Faz 1** | Proje iskeleti, sızıntısız ön işleme pipeline'ı, sentetik veri üreteci, Ridge / LightGBM / XGBoost karşılaştırması, ilk README |
| **Faz 2.1** | TÜBİTAK 2209-A gerçek veri seti entegrasyonu ve keşifsel veri analizi (`reports/`) |
| **Faz 2.2** | Gerçek veri adaptörü (Türkçe sütun → proje şeması), iş kuralları, LightGBM v1 modeli |
| **Faz 2.3** | SHAP açıklaması, konformal güven aralığı, 14 adaylı hiperparametre araması → v2 modeli |
| **Faz 3** | FastAPI servisi, SQLite katmanı, kimlik doğrulama, ilan yönetimi |
| **Faz 4 – 4.2** | React + TypeScript arayüzü; çok sayfalı platform düzeni, Inter tipografisi, kurumsal palet |
| **Faz 5 – 5.1** | Arayüz sadeleştirmesi ve kullanıcı dili; navigasyon ayrımı, SHAP kartının iki gruba ayrılması, favicon |
| **Faz 1 (kurumsal)** | 3 adımlı değerleme akışı, 2026 gider/vergi modülü |
| **Faz 2 (üyelik)** | Üyelik sistemi, gerçek fotoğraflı ilan yayınlama ve ilanlar vitrini |
| **Faz 2.5** | Tam sayfa ilan detayı, satıcı gizliliği, telefon iletişim izni, Google ile giriş |
| **Faz 2.6** | Ana sayfa hero rozeti kaldırıldı, sayfa zemini kurumsal grisine çekildi |
| **Faz 2.7** | Kurumsal gri zemin, `simple-icons` marka vitrini, yeşil–lacivert fiyat baremi |
| **Faz 2.8** | Sade ana sayfa bandı, geçirgen gece modu altyapısı (`data-theme` + `ThemeProvider`) |
| **Faz 2.9** | Kaydırmalı Ay/Güneş tema anahtarı, `logo-dark.png`, mobil üst çubuk taşması düzeltmesi |
| **Faz 4 (rol)** | Rol tabanlı yetkilendirme (`admin` / `dealer` / `user`), galeri başvuruları, galeri logosu, ilan limitleri, 4 sütunlu kompakt vitrin |
| **Faz 4.3** | Üye & Galeri Yönetimi tam sayfası (`#/yonetim`) |
| **Faz 5.2** | İlanlar sayfası sol filtre sütunu (Marka → Model → Paket, fiyat/yıl/km, hasar, galeri), sonuç sayacı ve sıralama, mobil filtre paneli; "Bu Bilgilerle İlan Ver" köprüsü; detayda sistem tahmini karşılaştırması, galeri adresi ve galeriye tıklayınca yalnızca o galerinin ilanları |

| **Faz 5.2 (uygulama turları)** | İl/Şehir SHAP uyumu, `#/yonetim` logo önizleme/lightbox, `#/hesabim` tam sayfası (eski profil penceresi kaldırıldı), kapalı galeri başvuru kartı ve başvuru logosu yükleme, İETTS/VKN/Vergi Dairesi/Adres zorunlu alan doğrulamaları, katalog bellek/session önbelleği ve anında hero bandı, tek parça Apple tarzı `IntroSplash` animasyonu |
| **Gece Paketi (4 modül)** | CID logolu e-posta OTP doğrulama, KVKK/Gizlilik/Kullanım Koşulları modalı ve zorunlu onay, akıllı VKN/TCKN/İETTS/yıl/km/telefon doğrulamaları, iskelet kartlar + filtre çipleri + sade SHAP çubukları, 180 demo ilan ve 66 Wikimedia fotoğrafı |

Sıradaki aşama: **Faz 6** — Docker ile paketleme, dağıtım ve tez dokümantasyonu.

---

## Etik ve Yasal Bilgilendirme

- **KVKK:** Veri setinde ve uygulamada araç sahiplerinin adı, telefonu, plakası veya şasi
  numarası gibi kişisel veriler tutulmaz; yalnızca aracın teknik özellikleri ve fiyat bilgisi
  anonim olarak işlenir. Platforma eklenen ilanlarda satıcının e-postası ve tam soyadı hiçbir
  koşulda gösterilmez.
- Araç Değer tarafından üretilen değerleme sonuçları **istatistiksel model çıktısıdır**; resmî
  ekspertiz raporu veya alım–satım teklifi niteliği taşımaz.
- Vergi, harç ve sigorta tutarları 2026 yılı resmî tarifelerine göre hesaplanır ve yasal
  düzenlemelerle değişebilir. Kesin tutarlar için ilgili kurumlara (noterlik, vergi dairesi,
  sigorta şirketi) başvurulmalıdır.
- Proje **SKA 8.2** (teknolojik yenilikle verimlilik artışı) ve **SKA 9.5** (bilimsel
  araştırma ve teknolojik yetkinliğin geliştirilmesi) alt hedefleriyle ilişkilidir.
