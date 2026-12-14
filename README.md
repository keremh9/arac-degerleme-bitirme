# Araç Değer

**Türkiye ikinci el otomobil pazarı için kurumsal değerleme ve piyasa analizi platformu.**

Araç Değer, TÜBİTAK 2209-A kapsamında açık kaynak olarak yayımlanmış 197.873 satırlık gerçek ilan veri seti üzerinde eğitilmiş bir makine öğrenmesi modeliyle (LightGBM, **R² = 0,9724**) araç fiyatı tahmin eder; tahminin yanında konformal güven aralığı, SHAP tabanlı karar açıklaması, gerçek veri setinden emsal karşılaştırması ve 2026 yılı resmî tarifelerine göre hesaplanmış devir/vergi/sigorta gider özeti üretir.

---

## Proje Özeti

Platform, ikinci el araç alım–satımında fiyatın **neden** oluştuğunu ve işlemin **toplam maliyetini** birlikte gösteren dört adımlı bir akış sunar:

1. **Açılış ve Piyasa Nabzı** — gerçek veri setinden beslenen dört gösterge kartı (analiz edilen ilan sayısı, model doğruluğu, kapsanan marka/model sayısı, Türkiye geneli medyan piyasa değeri) ve metodoloji bilgilendirmesi.
2. **Araç Seçimi** — veri setinden türetilmiş hiyerarşik katalog üzerinden Marka → Model → Yıl → Paket seçimi. Serbest metin girişi kapalıdır; seçim yalnızca katalogdan yapılır.
3. **Kilometre ve Ağır Hasar** — 0–400.000 km arası kaydırmalı kilometre seçimi ve ağır hasar kaydı beyanı.
4. **Sonuç ve Analiz Raporu** — net piyasa değeri, konformal güven aralığı, beş bantlı gösterge, SHAP karar analizi, emsal karşılaştırması, fiyat koçu ve 2026 gider/vergi özeti.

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
│   │   ├── auth.py                 /auth/*  (Faz 2 için hazır, arayüzde pasif)
│   │   ├── listings.py             /listings/*  (Faz 2 için hazır, pasif)
│   │   └── saved.py                /saved-listings/*  (Faz 2 için hazır, pasif)
│   ├── services/
│   │   ├── valuation.py            Model yükleme, tahmin, aralık
│   │   ├── catalog.py              Hiyerarşik katalog (Marka→Model→Yıl→Paket)
│   │   ├── expenses.py             2026 gider/vergi hesabı (deterministik)
│   │   └── market.py               Piyasa özeti ve trendler
│   ├── db/
│   │   ├── database.py             Motor ve oturum fabrikası
│   │   ├── models.py               SQLAlchemy modelleri
│   │   └── seed.py                 Yalnızca demo kullanıcı; sahte ilan yok
│   └── data/
│       ├── tarifeler_2026.json     2026 resmî noter/MTV/sigorta tarifeleri
│       └── ek_katalog.json         Veri setinde bulunmayan popüler modeller
│
├── frontend/                       React + TypeScript + Vite
│   └── src/
│       ├── App.tsx                 Hash tabanlı 4 sayfa yönlendirme, akış durumu
│       ├── api/
│       │   ├── client.ts           API istemcisi, hata normalizasyonu
│       │   └── types.ts            Backend şemasının TS karşılıkları
│       ├── components/
│       │   ├── Header.tsx          Logo, adım göstergesi, pasif "Üye Girişi"
│       │   ├── HomePage.tsx        Sayfa 1 — açılış ve piyasa nabzı
│       │   ├── SelectPage.tsx      Sayfa 2 — 4 kolonlu katalog seçimi
│       │   ├── KmDamagePage.tsx    Sayfa 3 — kilometre ve hasar
│       │   ├── ReportPage.tsx      Sayfa 4 — rapor akışı ve veri çekme
│       │   ├── ReportParts.tsx     Değer kartı, SHAP, emsal, koç, gider tablosu
│       │   ├── Footer.tsx          Kaynak ve yasal bilgilendirme
│       │   └── ui.tsx              Ortak yükleme/boş/hata bileşenleri
│       ├── lib/
│       │   ├── flow.ts             Akış durumu, adım tanımları, km sabitleri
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

Değerleme uç noktaları ziyaretçiye açıktır. `auth`, `listings` ve `saved` router'ları Faz 2 için kod olarak hazırdır; Faz 1 arayüzünde bilinçli olarak pasiftir.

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

Vite geliştirme sunucusu `/api` ile başlayan istekleri `http://localhost:8000` adresine yönlendirir (`/api` öneki kaldırılarak). Üretim derlemesi için:

```bash
npm run build      # tsc -b && vite build
```

### 3. Testler

```bash
python -m pytest tests/ -q
```

Test paketi; katalog hiyerarşisini, düşük veri işaretlemesini, 2026 tarife dosyasının bütünlüğünü, noter/MTV/sigorta hesaplarını resmî referans tutarlarla karşılaştırmayı, bilinmeyen araç için 422 davranışını ve API uç noktalarını kapsar.

### Ortam Değişkenleri (isteğe bağlı)

Proje kökünde `.env` dosyası oluşturulabilir:

```ini
ENVIRONMENT=development
DEBUG=true
DATABASE_URL=sqlite:///./arac_degerleme.db
JWT_SECRET_KEY=<uretimde-mutlaka-degistirilmeli>
GOOGLE_CLIENT_ID=<google-giris-entegrasyonu-icin>
```

---

## Yasal Bilgilendirme

Araç Değer tarafından üretilen değerleme sonuçları istatistiksel model çıktısıdır; resmî ekspertiz raporu veya alım–satım teklifi niteliği taşımaz. Vergi, harç ve sigorta tutarları 2026 yılı resmî tarifelerine göre hesaplanır ve yasal düzenlemelerle değişebilir. Kesin tutarlar için ilgili kurumlara (noterlik, vergi dairesi, sigorta şirketi) başvurulmalıdır.
