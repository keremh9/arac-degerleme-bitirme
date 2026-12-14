# Araç Değer

**Türkiye ikinci el otomobil pazarı için kurumsal değerleme ve piyasa analizi platformu.**

Araç Değer, TÜBİTAK 2209-A kapsamında açık kaynak olarak yayımlanmış 197.873 satırlık gerçek ilan veri seti üzerinde eğitilmiş bir makine öğrenmesi modeliyle (LightGBM, **R² = 0,9724**) araç fiyatı tahmin eder; tahminin yanında konformal güven aralığı, SHAP tabanlı karar açıklaması, gerçek veri setinden emsal karşılaştırması ve 2026 yılı resmî tarifelerine göre hesaplanmış devir/vergi/sigorta gider özeti üretir.

---

## Proje Özeti

Platform, ikinci el araç alım–satımında fiyatın **neden** oluştuğunu ve işlemin **toplam maliyetini** birlikte gösteren dört adımlı bir değerleme akışı ve bu akışın üzerine kurulu bir **ilan vitrini** sunar:

1. **Açılış ve Piyasa Nabzı** — gerçek veri setinden beslenen dört gösterge kartı (analiz edilen ilan sayısı, model doğruluğu, kapsanan marka/model sayısı, Türkiye geneli medyan piyasa değeri) ve metodoloji bilgilendirmesi.
2. **Araç Seçimi** — veri setinden türetilmiş hiyerarşik katalog üzerinden Marka → Model → Yıl → Paket seçimi. Serbest metin girişi kapalıdır; seçim yalnızca katalogdan yapılır.
3. **Kilometre ve Ağır Hasar** — 0–400.000 km arası kaydırmalı kilometre seçimi ve ağır hasar kaydı beyanı.
4. **Sonuç ve Analiz Raporu** — net piyasa değeri, konformal güven aralığı, beş bantlı gösterge, SHAP karar analizi, emsal karşılaştırması, fiyat koçu ve 2026 gider/vergi özeti.

Bunlara ek olarak üyelik tabanlı dört sayfa bulunur:

- **İlanlar Vitrini** (`#/ilanlar`) — üyelerin yayımladığı gerçek fotoğraflı ilanların üç kolonlu vitrini, kaydetme ve ilan silme.
- **İlan Detayı** (`#/ilan/<id>`) — kart tıklaması pencere değil **tam sayfa** açar: fotoğraf galerisi (tıklayınca tam ekran büyütme; ok tuşları ve `Esc` ile gezinme), teknik künye, satıcı açıklaması, model karşılaştırması ve 2026 gider özeti. Adres paylaşılabilir, geri tuşu vitrine döner.
- **İlan Ver** (`#/ilan-ver`) — seçilen aracın bilgileri ve model tahmini hazır gelir; satıcı başlık, serbest açıklama, istenen fiyat, il ve gerçek fotoğrafları ekleyerek ilanı yayımlar. **İstenen Satış Fiyatı** yalnızca rakam kabul eder ve yazarken `1.300.000` biçiminde noktalanır.
- **Kaydettiklerim** (`#/kaydedilenler`) — kullanıcının favori ilanları (giriş zorunlu).

Rapor üretilirken hiçbir tutar tahmin edilmez veya uydurulmaz: tüm vergi ve masraf kalemleri `backend/data/tarifeler_2026.json` dosyasındaki resmî tarifelerden, deterministik Python fonksiyonlarıyla hesaplanır.

---

## Kullanılan Teknolojiler

### Makine Öğrenmesi

| Bileşen | Sürüm / Yöntem |
|---|---|
| Model | LightGBM (gradyan artırma), `lgbm_real_v2.joblib` |
| Ön işleme | scikit-learn `ColumnTransformer` — `SimpleImputer`, `OneHotEncoder`, `TargetEncoder` |
| Açıklanabilirlik | `shap.TreeExplainer` |
| Güven aralığı | Konformal tahmin (split conformal), `interval_calibrator_v2.joblib` |
| Veri | pandas, numpy |

### Backend

| Bileşen | Sürüm |
|---|---|
| Python | 3.11+ (geliştirme ortamı 3.12) |
| Web çatısı | FastAPI 0.128.8 |
| ASGI sunucusu | Uvicorn 0.31.1 |
| Doğrulama | Pydantic 2.12.5 / pydantic-settings 2.16.2 |
| Veritabanı | SQLAlchemy 2.0 (SQLite) |
| Kimlik doğrulama | PyJWT (PBKDF2 parola hashleme) |
| Test | pytest 8.x, httpx TestClient |

### Frontend

| Bileşen | Sürüm |
|---|---|
| React | 18.3.1 |
| TypeScript | 5.6.3 (strict) |
| Derleme | Vite 5.4.11 |
| Tipografi | `@fontsource-variable/inter` (tek font ailesi) |

Arayüzde tek bir tipografi ailesi (Inter) kullanılır; fiyat, kilometre, vergi ve oran alanlarının tamamı `font-variant-numeric: tabular-nums` ile hizalanır.

---

## Veri Seti ve ML Model Metrikleri

### Veri Seti

| Özellik | Değer |
|---|---|
| Kaynak | TÜBİTAK 2209-A projesi kapsamında açık kaynak yayımlanan ikinci el ilan veri seti |
| Ham kayıt | 197.873 satır (temizlik sonrası) |
| Eğitim / test bölünmesi | 158.298 / 39.575 (%80 / %20) |
| Kapsam | 44 marka, 532 model |
| Özellikler | Yaş, kilometre, motor hacmi, motor gücü, yakıt, vites, kasa tipi, donanım, renk, il, çekiş, satıcı tipi, hasar kaydı ve türetilmiş oranlar |

Temizlik adımları: tam tekrar eleme (%0,16), iş kuralları ile aykırı fiyat/yıl/km eleme (%1,99). İstatistiksel doldurma eğitim katında pipeline içinde yapılır; test verisinden öğrenilmez.

### Model Metrikleri (`lgbm_real_v2`)

| Metrik | Test (39.575 satır) | 5-kat çapraz doğrulama |
|---|---|---|
| **R²** | **0,9724** | 0,9679 ± 0,0039 |
| RMSE | 157.986,66 TL | 172.329,21 ± 11.719,13 TL |
| MAE | 78.385,83 TL | 80.231,29 TL |

Model seçimi yalnızca çapraz doğrulama RMSE'sine göre yapılmıştır; test seti seçimde kullanılmamıştır.

### Güven Aralığı Kalibrasyonu

| Özellik | Değer |
|---|---|
| Hedeflenen kapsama | %80 |
| Gerçekleşen kapsama | %80,49 |
| Medyan aralık genişliği | 179.298 TL |
| Kalibrasyon örneklemi | 39.575 |

Aralık, tahmin büyüklüğüne göre dört segmente ayrılarak kalibre edilir; veri setinde seyrek temsil edilen araçlar için yenilik (novelty) katsayısıyla genişletilir.

---

## Sistem Mimarisi ve Klasör Yapısı

```
arac-degerleme-bitirme/
├── backend/                        FastAPI servisi
│   ├── main.py                     Uygulama fabrikası, /health, yaşam döngüsü
│   ├── config.py                   Ortam değişkenlerinden okunan ayarlar
│   ├── schemas.py                  Pydantic v2 istek/yanıt modelleri
│   ├── security.py                 Parola hashleme, JWT
│   ├── dependencies.py             Oturum ve kullanıcı bağımlılıkları
│   ├── routers/
│   │   ├── valuation.py            /predict, /explain, /catalog, /expenses,
│   │   │                           /comparables, /market-trends
│   │   ├── auth.py                 /auth/*  (kayıt, giriş, oturum bilgisi)
│   │   ├── listings.py             /listings/*  (ilan oluşturma, listeleme,
│   │   │                           silme, fotoğraf yükleme)
│   │   └── saved.py                /saved-listings/*  (ilan kaydetme)
│   ├── services/
│   │   ├── valuation.py            Model yükleme, tahmin, aralık
│   │   ├── catalog.py              Hiyerarşik katalog (Marka→Model→Yıl→Paket)
│   │   ├── expenses.py             2026 gider/vergi hesabı (deterministik)
│   │   ├── uploads.py              Fotoğraf doğrulama, kaydetme, silme
│   │   └── market.py               Piyasa özeti ve trendler
│   ├── db/
│   │   ├── database.py             Motor, oturum fabrikası ve hafif göçler
│   │   ├── models.py               SQLAlchemy modelleri
│   │   └── seed.py                 Yalnızca demo kullanıcı; sahte ilan yok
│   ├── uploads/                    Yüklenen ilan fotoğrafları (depoya eklenmez)
│   │   └── listings/               UUID adlı gerçek fotoğraf dosyaları
│   └── data/
│       ├── tarifeler_2026.json     2026 resmî noter/MTV/sigorta tarifeleri
│       └── ek_katalog.json         Veri setinde bulunmayan popüler modeller
│
├── frontend/                       React + TypeScript + Vite
│   └── src/
│       ├── App.tsx                 Hash tabanlı sayfa yönlendirme, akış durumu
│       ├── api/
│       │   ├── client.ts           API istemcisi, hata normalizasyonu
│       │   └── types.ts            Backend şemasının TS karşılıkları
│       ├── state/
│       │   └── session.tsx         Oturum bağlamı, JWT saklama
│       ├── components/
│       │   ├── Header.tsx          Logo, adım göstergesi, İlanlar / İlan Ver,
│       │   │                       üye alanı (giriş, ilanlarım, çıkış)
│       │   ├── HomePage.tsx        Sayfa 1 — açılış ve piyasa nabzı
│       │   ├── SelectPage.tsx      Sayfa 2 — 4 kolonlu katalog seçimi
│       │   ├── KmDamagePage.tsx    Sayfa 3 — kilometre ve hasar
│       │   ├── ReportPage.tsx      Sayfa 4 — rapor akışı ve veri çekme
│       │   ├── ReportParts.tsx     Değer kartı, SHAP, emsal, koç, gider tablosu
│       │   ├── AuthModal.tsx       Giriş / üye ol penceresi (İlan Ver için uyarı)
│       │   ├── Modal.tsx           Erişilebilir ortak pencere (ESC, odak tuzağı)
│       │   ├── CreateListingPage.tsx  İlan verme formu ve yayımlama
│       │   ├── ListingsPage.tsx    İlanlar vitrini ve ilan detayı
│       │   ├── VehiclePicker.tsx   İlan formu için katalog seçimi
│       │   ├── PhotoUploader.tsx   Gerçek fotoğraf yükleme, kapak, silme
│       │   ├── PriceCoachHint.tsx  Fiyat koçu ve piyasa etiketi
│       │   ├── Footer.tsx          Kaynak ve yasal bilgilendirme
│       │   └── ui.tsx              Ortak yükleme/boş/hata bileşenleri
│       ├── lib/
│       │   ├── flow.ts             Akış durumu, adım tanımları, km sabitleri
│       │   ├── cities.ts           İl listesi (model ile aynı 15 il)
│       │   └── format.ts           tr-TR sayı/fiyat biçimlendirme
│       ├── styles/                 Uygulama CSS'i
│       └── theme.css               Tasarım token'ları (renk, tipografi, ölçü)
│
├── ml/                             Model eğitimi ve veri adaptasyonu
│   ├── data_adapter.py             TÜBİTAK CSV → proje şeması dönüşümü
│   ├── preprocessing.py            Ortak ön işleme
│   ├── train_real.py               Gerçek veri üzerinde eğitim
│   ├── tune_real.py                Hiperparametre araması
│   ├── calibrate.py                Konformal aralık kalibrasyonu
│   ├── explain.py                  SHAP açıklayıcı
│   └── config.py                   Özellik listeleri, iş kuralları
│
├── models/                         Üretim artefaktları (depoya eklenmez)
├── data/                           Ham ve işlenmiş veri (depoya eklenmez)
├── tests/                          pytest test paketi
├── reports/                        EDA ve analiz raporları
└── requirements.txt
```

### API Uç Noktaları

| Yöntem | Yol | Açıklama |
|---|---|---|
| `POST` | `/predict` | Fiyat tahmini, konformal aralık ve 2026 gider özeti |
| `POST` | `/explain` | SHAP tabanlı karar açıklaması |
| `POST` | `/expenses` | Yalnızca gider özeti (plaka değişimi anlık hesaplanır) |
| `GET` | `/catalog` | Katalog seviyesi: marka / model / yıl / paket |
| `GET` | `/catalog/specs` | Seçilen paketin teknik künyesi |
| `GET` | `/comparables` | Veri setinden emsal araçlar |
| `GET` | `/market-trends` | Piyasa özeti ve dağılım |
| `GET` | `/health` | Servis, model ve veritabanı durumu |
| `POST` | `/auth/register` | Üyelik oluşturma (ad soyad, e-posta, şifre) |
| `POST` | `/auth/login` | Giriş; JWT döner |
| `POST` | `/auth/google` | Google ID token ile giriş/üye ol |
| `GET` | `/auth/me` | Oturum sahibinin bilgileri |
| `PATCH` | `/auth/me` | Ad soyad, telefon ve telefon iletişim izni güncelleme |
| `POST` | `/listings/upload-photos` | İlan fotoğrafı yükleme (1–5 dosya) |
| `POST` | `/listings` | İlan oluşturma |
| `GET` | `/listings` | İlan listesi (`?mine=true` ile yalnızca kendi ilanları) |
| `GET` | `/listings/{id}` | İlan detayı, galeri ve 2026 gider özeti |
| `PATCH` | `/listings/{id}` | İlan güncelleme (yalnızca sahibi) |
| `DELETE` | `/listings/{id}` | İlan silme (yalnızca sahibi) |
| `GET` | `/saved-listings` | Kaydedilen ilanlar |
| `POST` | `/saved-listings/{id}` | İlanı kaydetme |
| `DELETE` | `/saved-listings/{id}` | Kaydı kaldırma |

Değerleme uç noktaları ziyaretçiye açıktır. Üyelik, ilan ve kaydetme uç noktaları `Authorization: Bearer <JWT>` başlığı ister; yetkisiz istekler `401`, başkasının ilanını değiştirme denemeleri `403` döner.

---

## Üyelik Sistemi

- **Giriş / Üye Ol** — sağ üstteki üye alanından açılan tek pencere (`AuthModal`) iki sekmelidir: **Giriş Yap** ve **Üye Ol**. Üye Ol; ad soyad, e-posta ve en az 8 karakterli şifre ister. Başarılı giriş/kayıttan sonra JWT tarayıcıda saklanır ve kullanıcı kesintisiz olarak ilan akışına devam eder.
- **İlan vermek için giriş zorunludur.** Giriş yapmamış bir ziyaretçi **İlan Ver** düğmesine ya da rapordaki **Bu Aracı İlan Olarak Yayınla** düğmesine bastığında pencere, *"İlan vermek için üye girişi yapmanız gerekmektedir."* uyarısıyla açılır.
- **Girişli kullanıcı** için başlık alanında yalnızca **adı ve aşağı ok** görünür; menü hem üzerine gelince hem tıklanınca açılır: **İlanlarım · Kaydettiklerim · Bilgilerimi Düzenle · Çıkış Yap** (`Esc` ve dışarı tıklama kapatır).
- **Telefon iletişim izni** — Üye Ol formunda telefon numarası ve *"İlanlarımda telefon numaram üzerinden bana ulaşılmasına izin veriyorum"* onay kutusu yer alır. İzin işaretlenmezse numara hiçbir ilanda görünmez; numara silinirse izin de kapanır (izinsiz numara tutarsız olurdu, sunucu `422` döner).
- **Satıcı gizliliği** — vitrin ve ilan detayında satıcının e-postası veya tam soyadı **hiçbir koşulda** gösterilmez; yalnızca *Ad + soyadının ilk harfi* (`Kerem H.`) döner. Maskeleme sunucuda, tek bir yerde (`backend/services/privacy.py`) uygulanır; istemcide yeniden üretilmez.
- **"Ara" düğmesi** — satıcı izin verdiyse ve numarası kayıtlıysa ilan detayında kehribar turuncu ahize ikonlu **Ara** düğmesi çıkar; tıklanınca numara görünür ve `tel:+90...` bağlantısıyla arama başlatılır. İzin yoksa düğme hiç çizilmez.
- **Google ile Giriş** — yalnızca `AuthModal` penceresi içinde, resmî çok renkli Google "G" logosuyla. Ana sayfada veya üst çubukta ayrı bir Google düğmesi yoktur. `VITE_GOOGLE_CLIENT_ID` tanımsızsa düğme gizlenir, e-posta/şifre formu açık kalır. Telefonu olmayan Google kullanıcısına giriş sonrası *"İlanlarınızda alıcıların size ulaşabilmesi için telefon numaranızı profilinizden ekleyebilirsiniz."* uyarı şeridi gösterilir.
- Pencere gezinmeyi tetiklemez; `ESC` ile kapanır, odak tuzağı ve `aria-modal` ile erişilebilirdir.

---

## İlan Verme Akışı

İlan formuna iki noktadan girilir:

1. **Başlıktaki "İlan Ver"** (`#/ilan-ver`) — araç, katalogdan Marka → Model → Yıl → Paket + Vites + Kilometre + Ağır Hasar seçilerek belirlenir; serbest metin girişi yoktur. Modelin tahmini piyasa değeri anında hesaplanır.
2. **Rapordaki "Bu Aracı İlan Olarak Yayınla"** — rapor üzerinde seçilmiş olan aracın tüm teknik bilgileri (marka, model, yıl, paket, vites, kilometre, ağır hasar) hazır gelir.

Form alanları:

| Alan | Açıklama |
|---|---|
| **Başlık** | Serbest metin; araçtan otomatik önerilir, tamamen düzenlenebilir |
| **Açıklama** | Serbest çok satırlı metin: bakım geçmişi, boya/değişen parçalar, muayene tarihi, ekstralar, pazarlık payı. Yalnızca görüntülenir, model tahminini değiştirmez |
| **İstenen fiyat (TL)** | Canlı **Fiyat Koçu**: "Piyasa aralığında", "Tahminin %X altında — Fırsat etiketi alır", "Tahminin %X üzerinde" |
| **İl** | 15 il arasından seçim |
| **Fotoğraflar** | Gerçek dosya yükleme: 1–5 JPG/PNG/WebP, önizleme, kapak seçimi, kaldırma |

**İlanı Yayınla** önce fotoğrafları `POST /listings/upload-photos` ile yükler, dönen gerçek URL'lerle `POST /listings` çağırır ve kullanıcıyı İlanlar vitrinine yönlendirir. İlk fotoğraf kapak olarak atanır.

---

## Fotoğraf Yükleme

`POST /listings/upload-photos` — `multipart/form-data`, `files` alanı, giriş zorunlu:

- **Adet:** 1–5 dosya; sınırların dışında `422` ve Türkçe mesaj.
- **Boyut:** dosya başına en fazla **5 MB**; aşılırsa `422`.
- **Tür:** yalnızca `image/jpeg`, `image/png`, `image/webp`. Tür, dosya uzantısından değil **magic byte** imzasından doğrulanır; geçersiz içerik `422`.
- **Adlandırma:** her dosya `UUID4` adıyla `backend/uploads/listings/` altına yazılır; orijinal dosya adı kullanılmaz (yol aşımı engellenir).
- **Yanıt:** `["/uploads/listings/<uuid>.<ext>", ...]` — bu URL'ler `photo_urls` alanına yazılır.
- Yükleme kısmen başarısız olursa hiçbir dosya kalıcı bırakılmaz. İlan silindiğinde veya fotoğrafları güncellendiğinde artık kullanılmayan dosyalar diskten kaldırılır.
- Dosyalar `/uploads` yolundan statik olarak sunulur; Vite geliştirme sunucusu bu yolu `http://localhost:8000` adresine proxy'ler.
- İlanın kapak fotoğrafı `photo_url`, tüm fotoğraflar `photo_urls` (JSON dizi metni) sütununda tutulur. Var olan SQLite veritabanı açılışta `ALTER TABLE` ile veri kaybı olmadan güncellenir.

`backend/uploads/*` depoya eklenmez; yalnızca `backend/uploads/.gitkeep` izlenir.

---

## İlanlar Vitrini

- Başlıktaki **İlanlar** (`#/ilanlar`) herkese açıktır.
- **Boş durum:** sahte ilan veya stok fotoğraf gösterilmez; kurumsal bir boş kart ve **İlk İlanı Oluştur** düğmesi çıkar.
- **Kart:** üç kolonlu temiz ızgara; gerçek kapak fotoğrafı ve fotoğraf sayısı rozeti, başlık ve araç kimliği, il, istenen fiyat, modele göre durum etiketi ("Piyasa Altı Fırsat", "Piyasa Değerinde", "Piyasa Üstü"). Üyelere **Kaydet**, ilan sahibine **İlanı Sil** görünür.
- **Detay:** tüm yüklenen fotoğraflar arasında gezen galeri, teknik kimlik, satıcının tam açıklaması, model tahminiyle karşılaştırma ve 2026 devir/MTV gider özeti.


### Katalog ve Düşük Veri İşareti

Katalog, veri setindeki gerçek kombinasyonlardan üretilir ve her kombinasyon için kayıt sayısı döner. 5 kayıttan az kombinasyonlar `dusuk_veri: true` olarak işaretlenir; arayüzde gri ve `*` ile gösterilir, seçildiğinde tahmin sapması uyarısı verilir. Veri setinde hiç kaydı bulunmayan popüler modeller (ör. Nissan Qashqai) `backend/data/ek_katalog.json` üzerinden kataloğa eklenir; bu modeller `kayit_sayisi: 0` ve `dusuk_veri: true` ile aynı şekilde yıldızlanır. Katalogda bulunmayan marka/model için `POST /predict` **422** döner; sessizce varsayılan bir araca yuvarlanmaz.

---

## Kurulum ve Çalıştırma Adımları

### Gereksinimler

- Python 3.11 veya üzeri
- Node.js 18 veya üzeri
- Model artefaktları: `models/lgbm_real_v2.joblib`, `models/preprocessor_real_v2.joblib`, `models/interval_calibrator_v2.joblib` (depoya eklenmez; eğitimle üretilir)
- Veri seti: `data/raw/tubitak/arac_veriseti.csv` (telif/lisans nedeniyle depoya eklenmez)

### 1. Backend

```bash
# Sanal ortam
python -m venv .venv
# Windows
.venv\Scripts\activate
# Linux / macOS
source .venv/bin/activate

pip install -r requirements.txt
```

Model artefaktları yoksa gerçek veri seti üzerinde yeniden üretin:

```bash
python -m ml.train_real    # v1 modeli: lgbm_real_v1.joblib
python -m ml.tune_real     # v2 modeli (14 adaylı arama): lgbm_real_v2.joblib
python -m ml.calibrate     # konformal aralık kalibrasyonu
```

Servisi başlatın:

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

- API dokümantasyonu: <http://localhost:8000/docs>
- Sağlık kontrolü: <http://localhost:8000/health>

> `numpy` sürümü `1.26.4` olarak sabitlenmiştir; `shap==0.46.0` ile uyumlu tek sürümdür.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Arayüz: <http://localhost:5173>

Vite geliştirme sunucusu `/api` ile başlayan istekleri `http://localhost:8000` adresine yönlendirir (`/api` öneki kaldırılarak). Yüklenen ilan fotoğrafları için `/uploads` yolu da aynı adrese proxy'lenir. Üretim derlemesi için:

```bash
npm run build      # tsc -b && vite build
```

### 3. Testler

```bash
python -m pytest tests/ -q
```

Test paketi; katalog hiyerarşisini, düşük veri işaretlemesini, 2026 tarife dosyasının bütünlüğünü, noter/MTV/sigorta hesaplarını resmî referans tutarlarla karşılaştırmayı, bilinmeyen araç için 422 davranışını, API uç noktalarını, üyelik akışını, fotoğraf yükleme doğrulamalarını (boyut/uzantı/adet), çok fotoğraflı ilan oluşturmayı, serbest başlık/açıklama kalıcılığını ve ilan listeleme/silme yetkilerini kapsar. `tests/test_phase25_privacy.py` ayrıca satıcı maskelemesini (e-posta/tam soyad sızıntısı yok), telefon normalizasyonunu, `PATCH /auth/me` davranışını ve telefon iletişim izninin ilan yanıtlarına etkisini doğrular.

### Ortam Değişkenleri (isteğe bağlı)

Google ile giriş **iki** ortam değişkeni ister: biri arka uçta `id_token`
doğrulaması, diğeri arayüzde Google Identity Services düğmesi için. İkisinde de
**aynı** OAuth istemci kimliği kullanılır.

**Proje kökünde `.env`** (arka uç):

```ini
ENVIRONMENT=development
DEBUG=true
DATABASE_URL=sqlite:///./arac_degerleme.db
JWT_SECRET_KEY=<uretimde-mutlaka-degistirilmeli>
# Google ID token doğrulaması. Boşsa yalnızca development ortamında
# `demo:<e-posta>[:<ad>]` biçimindeki geliştirme belirteçleri kabul edilir.
GOOGLE_CLIENT_ID=<istemci-kimligi>.apps.googleusercontent.com
```

**`frontend/.env`** (arayüz):

```ini
# "Google ile Giriş Yap" düğmesi. Tanımsızsa düğme hiç gösterilmez ve
# yalnızca e-posta/şifre girişi kalır; uygulama çalışmaya devam eder.
VITE_GOOGLE_CLIENT_ID=<istemci-kimligi>.apps.googleusercontent.com
```

Her iki dosya da `.gitignore` kapsamındadır (`.env`, `.env.*`) ve depoya
eklenmez. Google Cloud Console'da **Yetkili JavaScript kaynakları** listesine
`http://localhost:5173` (geliştirme) eklenmelidir.

---

## Yasal Bilgilendirme

Araç Değer tarafından üretilen değerleme sonuçları istatistiksel model çıktısıdır; resmî ekspertiz raporu veya alım–satım teklifi niteliği taşımaz. Vergi, harç ve sigorta tutarları 2026 yılı resmî tarifelerine göre hesaplanır ve yasal düzenlemelerle değişebilir. Kesin tutarlar için ilgili kurumlara (noterlik, vergi dairesi, sigorta şirketi) başvurulmalıdır.
