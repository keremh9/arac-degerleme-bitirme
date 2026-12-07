# Makine Öğrenmesi Tabanlı Dinamik Araç Değerleme ve Piyasa Analiz Platformu

> İkinci el araç alıcıları, satıcıları ve küçük ölçekli galeriler için güncel piyasa verilerine dayalı **dinamik fiyat tahmini**, **değerleme güven aralığı** ve **açıklanabilirlik (SHAP)** sunan web platformu.

**Durum:** Faz 3 tamamlandı — optimize edilmiş LightGBM modeli (test R² = 0,9724), SHAP açıklaması ve %80 konformal güven aralığı (ampirik kapsama %80,49) bir FastAPI servisi olarak sunuluyor: SQLite, JWT + Google girişi, ilan yönetimi ve fırsat vitrini. 64 test geçiyor.

---

## İçindekiler

1. [Projenin Amacı ve Kapsamı](#1-projenin-amacı-ve-kapsamı)
2. [Teknoloji Yığını](#2-teknoloji-yığını)
3. [Dizin Yapısı](#3-dizin-yapısı)
4. [Kurulum](#4-kurulum)
5. [Veri Şeması ve Sentetik Veri Simülasyonu](#5-veri-şeması-ve-sentetik-veri-simülasyonu)
6. [Ön İşleme Pipeline'ı ve Veri Sızıntısı Önlemleri](#6-ön-işleme-pipelineı-ve-veri-sızıntısı-önlemleri)
7. [Aykırı Değer Tespiti: Hiyerarşik IQR Yöntemi](#7-aykırı-değer-tespiti-hiyerarşik-iqr-yöntemi)
8. [Model Eğitimi ve Değerlendirme Protokolü](#8-model-eğitimi-ve-değerlendirme-protokolü)
9. [Baseline Model Sonuçları](#9-baseline-model-sonuçları)
10. [Üretilen Artefaktlar ve Çıkarım (Inference) Doğrulaması](#10-üretilen-artefaktlar-ve-çıkarım-inference-doğrulaması)
11. [Kullanım](#11-kullanım)
12. [Tasarım İlkeleri (Frontend)](#12-tasarım-ilkeleri-frontend)
13. [Metodolojik Notlar ve Sınırlamalar](#13-metodolojik-notlar-ve-sınırlamalar)
14. [Açıklanabilirlik, Belirsizlik ve Optimizasyon (Faz 2.3)](#14-açıklanabilirlik-belirsizlik-ve-optimizasyon-faz-23)
15. [Model Sürümleri: v1 ve v2 Karşılaştırması](#15-model-sürümleri-v1-ve-v2-karşılaştırması)
16. [Backend Servisi (Faz 3)](#16-backend-servisi-faz-3)
17. [Web Arayüzü (Faz 4)](#17-web-arayüzü-faz-4)
18. [Yol Haritası](#18-yol-haritası)
19. [Geliştirme Günlüğü (Changelog)](#geliştirme-günlüğü-changelog)

---

## 1. Projenin Amacı ve Kapsamı

İkinci el otomotiv piyasasında fiyat oluşumu, çok sayıda değişkenin (marka prestiji, model segmenti, yaş, kilometre, hasar kaydı, donanım seviyesi, satıcı tipi, coğrafi konum) doğrusal olmayan biçimde etkileştiği bir problemdir. Geleneksel ekspertiz yöntemleri bu etkileşimi sezgisel olarak ele alır; buna karşın istatistiksel modeller fiyatı **tahmin** edebilir, ancak çoğu zaman **neden** o fiyatı ürettiğini açıklayamaz.

Bu proje iki boşluğu aynı anda hedefler:

- **Niceliksel çıktı:** Nokta tahmini yerine, belirsizliği ölçülmüş bir **değerleme bandı** (alt sınır – tahmin – üst sınır).
- **Niteliksel çıktı:** Her tahmin için, hangi özelliğin fiyatı ne yönde ve ne kadar etkilediğini gösteren **SHAP tabanlı açıklama**.

Kapsam, 6 aylık tek kişilik bir lisans bitirme projesi olarak belirlenmiştir.

---

## 2. Teknoloji Yığını

| Katman | Teknoloji | Sürüm (doğrulanmış) |
|---|---|---|
| Dil | Python | 3.12.5 |
| Veri işleme | pandas / numpy | 2.3.3 / 1.26.4 |
| Makine öğrenmesi | scikit-learn | 1.7.2 |
| Gradyan artırma | LightGBM / XGBoost | 4.7.0 / 3.4.1 |
| Açıklanabilirlik | SHAP | 0.46.0 |
| Model kalıcılığı | joblib | 1.5.2 |
| Backend | FastAPI + Uvicorn + Pydantic | 0.128.8 / 0.31.1 / 2.12.5 |
| Veritabanı | SQLite (SQLAlchemy) | 2.1.10 |
| Kimlik doğrulama | PyJWT / google-auth | 2.15.1 / 2.47.0 |
| Frontend | React (Vite) | *(Faz 4)* |

---

## 3. Dizin Yapısı

```
arac-degerleme-bitirme/
├── README.md                     # Bu dosya
├── requirements.txt              # Bağımlılıklar (sürüm aralıkları kilitli)
├── .gitignore                    # Veri ve model artefaktları hariç tutulur
│
├── data/
│   ├── raw/                      # Ham ilan verisi (CSV) — git'e eklenmez
│   │   └── listings_raw.csv
│   └── processed/                # Temizlenmiş veri — yeniden üretilebilir, git'e eklenmez
│       └── listings_clean.csv
│
├── ml/
│   ├── __init__.py
│   ├── config.py                 # Tek doğruluk kaynağı: yollar, şema, sabitler
│   ├── simulate_data.py          # Sentetik ilan verisi üreteci (Faz 1)
│   ├── preprocessing.py          # Temizleme + özellik mühendisliği + Pipeline
│   ├── eda_tubitak.py            # Gerçek veri keşifsel analizi (Faz 2.1)
│   ├── data_adapter.py           # TÜBİTAK -> proje şeması eşleştirici (Faz 2.2)
│   ├── train_real.py             # Gerçek veri üzerinde LightGBM eğitimi (Faz 2.2)
│   ├── explain.py                # SHAP tabanlı tahmin açıklaması (Faz 2.3)
│   ├── uncertainty.py            # Konformal güven aralığı (Faz 2.3)
│   ├── tune_real.py              # Hiperparametre optimizasyonu, v1/v2 (Faz 2.3)
│   ├── train.py                  # Eğitim, çapraz doğrulama, model seçimi
│   └── artifacts/                # Eğitilmiş modeller ve metrikler — git'e eklenmez
│       ├── best_model.joblib
│       ├── model_comparison.csv
│       └── model_metrics.json
│
├── models/                       # Faz 2.2/2.3 üretim artefaktları — git'e eklenmez
│   ├── lgbm_real_v1.joblib       # Faz 2.2 modeli (referans)
│   ├── preprocessor_real_v1.joblib
│   ├── lgbm_real_v2.joblib       # Faz 2.3 optimize edilmiş model
│   ├── preprocessor_real_v2.joblib
│   └── model_comparison_v1_v2.json
│
├── tests/                        # Doğrulama testleri (pytest)
│   ├── test_phase23.py           # Faz 2.3: SHAP + güven aralığı
│   └── test_phase3_api.py        # Faz 3: API, auth, ilan, favori, SQLite
│
├── backend/                      # (Faz 3) FastAPI servisi
│   ├── main.py                   # Uygulama fabrikası, /health, CORS, seed
│   ├── config.py                 # Ortam değişkenleri (JWT, Google, eşikler)
│   ├── schemas.py                # Pydantic istek/yanıt şemaları
│   ├── security.py               # PBKDF2 parola hash, JWT, Google token
│   ├── dependencies.py           # Zorunlu/opsiyonel kimlik bağımlılıkları
│   ├── db/
│   │   ├── models.py             # users, listings, saved_listings, valuation_history
│   │   ├── database.py           # Engine/oturum, SQLite foreign_keys
│   │   └── seed.py               # Idempotent demo verisi
│   ├── routers/
│   │   ├── auth.py               # /auth/register, /login, /google, /me
│   │   ├── valuation.py          # /predict, /what-if, /explain, /comparables, /market-trends
│   │   ├── listings.py           # /listings CRUD, /preview-price, /compare
│   │   └── saved.py              # /saved-listings
│   └── services/
│       ├── valuation.py          # ML köprüsü: tahmin + aralık + SHAP + fırsat kuralı
│       └── market.py             # Emsal sorgusu ve piyasa özetleri
│
└── frontend/                     # (Faz 4) React arayüzü
    └── src/
```

### Mimari karar: `ml/config.py` neden tek doğruluk kaynağıdır?

Yol tanımları, veri şeması (hangi sütun hangi dönüştürücüye gider), kategori seviyeleri ve eğitim ayarları tek bir modülde toplanmıştır. Gerekçe operasyoneldir: aynı sütun listesi eğitim betiğinde, API şemasında (Pydantic) ve arayüz formunda ayrı ayrı tanımlanırsa, üç tanım zamanla birbirinden kopar ve **eğitim–çıkarım şeması kayması (training-serving skew)** ortaya çıkar. Bu tür kaymalar genellikle sessizdir: model hata vermez, yalnızca yanlış tahmin üretir. Tek kaynak bu riski yapısal olarak ortadan kaldırır.

---

## 4. Kurulum

```bash
# 1. Sanal ortam
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate

# 2. Bağımlılıklar
pip install -r requirements.txt

# 3. Uçtan uca çalıştırma (veri yoksa üretir, sonra eğitir)
python -m ml.train

# 4. Gerçek veri hattı ve doğrulama testleri
python -m ml.train_real
python -m pytest
```

---

## 5. Veri Şeması ve Sentetik Veri Simülasyonu

### 5.1 Neden sentetik veri?

Gerçek ilan platformları (sahibinden.com, arabam.com) kazıma (scraping) faaliyetini kullanım şartlarıyla yasaklar ve veri lisansı belirsizdir. Faz 1'in amacı **modelleme altyapısını doğrulamak** olduğundan, Türkiye ikinci el piyasasının bilinen dinamiklerini taklit eden bir üreteç yazılmıştır. Bu yaklaşımın akademik gerekçesi, verinin ampirik gerçekliğinden çok **sürecin uçtan uca çalıştığının** gösterilmesidir; üreteç, gerçek veri geldiğinde aynı şemayı koruyacak biçimde ayrı bir modül olarak izole edilmiştir.

### 5.2 Şema (17 sütun)

| Sütun | Tip | Rol | Açıklama |
|---|---|---|---|
| `listing_id` | metin | Kimlik | İlan kimliği; modele girmez |
| `brand` | kategorik (18) | Düşük kardinalite | OneHotEncoder |
| `model` | kategorik (20) | **Yüksek kardinalite** | TargetEncoder |
| `model_year` | tamsayı | Nümerik | 2006–2025 |
| `km` | tamsayı | Nümerik | 0–480.000 |
| `fuel_type` | kategorik (4) | Düşük kardinalite | Benzin, Dizel, Hibrit, Elektrik |
| `transmission` | kategorik (3) | Düşük kardinalite | Manuel, Otomatik, Yarı Otomatik |
| `body_type` | kategorik (6) | Düşük kardinalite | Sedan, Hatchback, SUV, … |
| `color` | kategorik (8) | Düşük kardinalite | |
| `city` | kategorik (15) | Düşük kardinalite | |
| `seller_type` | kategorik (2) | Düşük kardinalite | Galeri, Sahibinden |
| `engine_cc` | tamsayı | Nümerik | Elektrikli araçlarda 0 |
| `engine_power_hp` | tamsayı | Nümerik | |
| `painted_parts` | tamsayı | Nümerik | Boyanan parça sayısı (0–12) |
| `changed_parts` | tamsayı | Nümerik | Değişen parça sayısı (0–8) |
| `damage_record` | ikili | Nümerik | Şasi/hasar kaydı (0/1) |
| **`price`** | **sürekli** | **HEDEF** | TL |

### 5.3 Fiyat oluşum modeli

Fiyat, **çarpımsal bir faktör modeli** ile üretilir. Bu tercih bilinçlidir: ikinci el araç fiyatlamasında etkiler toplamalı değil, çoğunlukla oransaldır (bir SUV, sedanın %15 fazlasıdır; sedandan 100.000 TL fazla değildir). Model:

```
fiyat = TABAN × marka_tier × model_faktör × yaş_faktör × km_faktör
        × yakıt × şanzıman × gövde × renk × şehir × satıcı
        × boya_ceza × değişen_ceza × hasar_ceza
        × donanım_etiketi × piyasa_gürültüsü
```

Temel bileşenler:

- **`TABAN = 1.150.000 TL`** — 2025 itibarıyla kompakt sınıf sıfır araç referansı.
- **Yaş etkisi:** `0.905^yaş`, taban `0.22` ile sınırlandırılmış (yıllık ~%9,5 değer kaybı; bir araç değerinin %22'sinin altına inmez).
- **Kilometre etkisi:** `max(0.55, 1 − 9×10⁻⁷ × km)` — km başına değer kaybı, taban %55.
- **Hasar kaydı:** ayrıca %6 ek iskonto; boyanan parça başına %1,4 ve değişen parça başına %3,4 ceza.
- **Piyasa gürültüsü:** `lognormal(0, 0.075)` — ilan fiyatlarındaki pazarlık payını temsil eder.

### 5.4 Tutarlılık kısıtları (*concrete realism*)

Sentetik veri üreteçlerinin en yaygın hatası, değişkenleri bağımsız örneklemektir; bu durumda "Golf Sedan" veya "Duster Coupe" gibi **fiziksel olarak var olmayan** araçlar üretilir. Model bu kombinasyonları da öğrenir ve gerçek veriye geçildiğinde performans düşer. Bu nedenle üç kısıt uygulanmıştır:

1. **Marka–model eşlemesi:** Her model yalnızca kendi markasından örneklenir (`_MODEL_OWNER`).
2. **Model–gövde tipi eşlemesi:** Her model kendi geçerli gövde tiplerinden seçilir (`MODEL_BODY_TYPES`) — Golf yalnızca Hatchback, A4 yalnızca Sedan.
3. **Model–motor hacmi aralığı:** `MODEL_ENGINE_RANGE` ile i20 için 1000–1600 cc gibi gerçekçi aralıklar zorlanır.

Ek olarak, kilometrenin araç yaşıyla, hasar kaydının da yaşla **ilişkili** olması sağlanmıştır: genç araçlarda km beklentisi düşük; hasar kaydı olasılığı `0.07 + 0.011 × yaş` ile artar. Bu bağımlılıklar, modellerin gerçek dünyadaki korelasyon yapısını öğrenmesi için gereklidir.

### 5.5 Kasıtlı veri kalitesi problemleri

Ham veri setine, temizleme adımlarının anlamlı olması için **bilinçli olarak** kirli kayıtlar enjekte edilir (`_inject_data_quality_issues`):

| Problem | Oran | Gerçek hayattaki karşılığı |
|---|---|---|
| Eksik `painted_parts` / `changed_parts` | ~%2 / ~%3,2 | Satıcı teknik detayı girmez |
| Uçuk fiyat (×8–25 fazla) | ~%0,2 | Kullanıcı fazladan sıfır yazar |
| Anlamsız düşük fiyat (30–90 bin TL) | ~%0,2 | "Pazarlık payı" için sembolik fiyat |
| Tekrarlanan ilanlar | ~%1,5 | Aynı araç birden fazla yüklenir |

Üretim sonucu tipik çıktı: **6.090 satır** (6.000 orijinal + 90 tekrar).

---

## 6. Ön İşleme Pipeline'ı ve Veri Sızıntısı Önlemleri

### 6.1 Temel ilke

Projenin en kritik mimari kuralı şudur:

> **Test verisi, hiçbir ön işleme istatistiğine sızmamalıdır.**

Bu nedenle sıralama kesindir: **önce böl, sonra pipeline'ı kur ve yalnızca eğitim setinde `fit` et.**

```
ham veri → temizlik → train/test split → [Pipeline.fit(X_train)] → [Pipeline.predict(X_test)]
```

Her `cross_val_score` çağrısında `Pipeline` katın eğitim kısmında **yeniden fit edilir**; bu, çapraz doğrulamada da sızıntı olmamasını garanti eder.

### 6.2 Dönüştürücü ataması

`build_preprocessor()` üç paralel dal içeren bir `ColumnTransformer` döndürür:

| Dal | Sütunlar | Dönüştürücü zinciri | Gerekçe |
|---|---|---|---|
| `num` | 7 ham + 4 türetilmiş | `SimpleImputer(median)` → *(opsiyonel)* `StandardScaler` | Medyan, aykırı değerlere ortalamadan dayanıklıdır |
| `cat_low` | 7 sütun | `SimpleImputer(constant)` → `OneHotEncoder` | Düşük kardinalite; OHE boyut patlaması yaratmaz |
| `cat_high` | `model` | `SimpleImputer(constant)` → `TargetEncoder` | 20 seviye → OHE yerine hedef kodlaması |

**`TargetEncoder` neden yalnızca `cat_high` için?** `model` sütunu, OneHotEncoder ile genişletildiğinde seyrek (sparse) ve yüksek boyutlu bir gösterim üretir; ayrıca her model kategorisi için yalnızca birkaç yüz gözlem bulunduğundan ağaç modelleri bu seyrek sütunlarda zayıf bölünmeler öğrenir. `TargetEncoder`, kategoriyi hedefin koşullu ortalamasıyla temsil eder ve `smooth="auto"` ile az gözlemli kategorilerde **genel ortalamaya doğru büzülme (shrinkage)** uygular.

> **Sızıntı uyarısı:** `TargetEncoder` hedef değişkeni doğrudan kullanır ve sızıntıya en açık dönüştürücüdür. Bu risk iki mekanizmayla kontrol altındadır: (i) yalnızca eğitim katında `fit` edilir, (ii) `cv=5` iç çapraz doğrulama ile **out-of-fold** kodlama yapar — yani bir satırın kodlaması hesaplanırken kendi hedefi kullanılmaz.

**`handle_unknown="ignore"`** parametresi, çıkarım sırasında eğitimde görülmemiş bir kategori gelirse (yeni bir marka veya model) hata vermek yerine sıfır vektörü üretilmesini sağlar. Bu, API'nin çökmemesi için zorunludur.

### 6.3 Neden Ridge ölçekleme alır, ağaç modelleri almaz?

`build_preprocessor(scale_numeric: bool)` parametresi bu ayrımı açık hâle getirir:

- **Ridge:** L2 cezası katsayıların **büyüklüğüne** duyarlıdır. Ölçeklenmemiş veride `km` (yüz binler) ile `painted_parts` (0–12) aynı cezaya tabi tutulursa kilometre katsayısı ezilir ve düzenlileştirme yanlı hâle gelir. → `StandardScaler` **zorunlu**.
- **LightGBM / XGBoost:** Bölünmeler sıralamaya (rank) duyarlıdır, mutlak ölçeğe duyarsızdır. Ölçekleme yalnızca gereksiz hesaplama maliyeti ekler. → `StandardScaler` **atlanır**.

### 6.4 Özellik mühendisliği (4 türetilmiş özellik)

`add_engineered_features()` hem eğitimde hem çıkarımda **aynen** çağrılır — böylece API'nin ürettiği vektör eğitimdekiyle birebir aynı şemaya sahip olur.

| Özellik | Formül | Neden |
|---|---|---|
| `vehicle_age` | `2025 − model_year` (≥0) | Ağaçlar yıl üzerinden yaşı dolaylı öğrenir; açık yaş özelliği bölünmeleri sadeleştirir |
| `km_per_year` | `km / max(yaş, 1)` | Yıpranma **yoğunluğu**; 5 yılda 300.000 km ile 15 yılda 300.000 km farklı araçlardır |
| `has_damage_record` | `damage_record > 0` | İkili göstergesi; ağaçlar için sürekli değişkenden daha keskin bölünme |
| `power_per_liter` | `hp / (cc/1000)`, elektrikli → 0 | Motor verimliliği/donanım seviyesi göstergesi; elektrikli araçlarda `cc=0` olduğu için bölme hatası nötr değerle engellenir |

### 6.5 Temizlik adımları (`clean_listings`)

| # | Adım | Kural |
|---|---|---|
| 1 | Metin normalizasyonu | Boşluk kırpma, çoklu boşluk sadeleştirme |
| 2 | Tekrar kaldırma | `listing_id` dışındaki tüm sütunlar aynıysa tekrar |
| 3 | Hedef filtreleme | `150.000 ≤ price ≤ 12.000.000` TL |
| 4 | Fiziksel sınırlar | `1985 ≤ yıl ≤ 2026`, `0 ≤ km ≤ 700.000`, marka/model zorunlu |
| 5 | İş kuralı doldurma | Eksik boya/değişen → 0; hasar kaydı varsa boya ≥ 1 |
| 6 | **Emsal filtresi** | Hiyerarşik IQR (bkz. Bölüm 7) |
| 7 | Özellik mühendisliği | 4 türetilmiş özellik |

> **Tasarım ayrımı:** Bu adımda yalnızca **iş kuralı** gerektiren doldurmalar yapılır. İstatistiksel doldurma (medyan) bilinçli olarak pipeline içinde bırakılmıştır ki test verisinden öğrenilmesin.

Örnek çalıştırma: **6.090 → 5.787 satır** (%5,0 kayıt çıkarıldı).

---

## 7. Aykırı Değer Tespiti: Hiyerarşik IQR Yöntemi

Bu bölüm, Faz 1'de **en çok iterasyon gerektiren** ve metodolojik açıdan en öğretici kısımdır.

### 7.1 Problem: global eşik neden yetersiz?

İlk uygulamada fiyatlar yalnızca global bir aralıkla (`150 bin – 12 milyon TL`) filtreleniyordu. Bu yaklaşım **yapısal olarak yetersizdir**, çünkü fiyatın makul olup olmadığı bağlama bağlıdır:

- **400.000 TL** bir Dacia Duster (2020) için **normaldir**.
- **400.000 TL** bir Mercedes C Serisi (2023) için **hatalı giriştir**.

Global eşik bu iki durumu ayırt edemez. Sonuç: 22 katı fiyatlı tek bir kayıt bile RMSE'yi (kareli hata metriği) domine eder.

### 7.2 Çözüm: emsal grubu içinde log-fiyat IQR

Karşılaştırma, **aynı marka-model-model yılı** grubu içinde yapılır:

1. **Log dönüşümü:** Fiyat dağılımı sağa çarpıktır; `log(fiyat)` çarpıklığı dengeler ve çarpımsal gürültüyü toplamalı hâle getirir.
2. **IQR (çeyrekler açıklığı):** `Q3 − Q1`. Ortalamaya değil **medyana** dayandığı için aykırı değerlerin kendisinden etkilenmez.
3. **Karar sınırı:** `medyan ± 2,5 × IQR`. Bu aralığın dışındaki ilan hatalı giriş kabul edilir.

```
alt_sınır = median(log fiyat) − 2.5 × IQR
üst_sınır = median(log fiyat) + 2.5 × IQR
```

`IQR` değeri `0.05` ile alt sınırlanır (tek fiyatlı gruplarda sıfıra bölünmeyi önlemek için).

### 7.3 Hiyerarşi: nadir kombinasyonlar sorunu

`(marka, model, yıl)` gruplarının çoğu yeterince büyüktür, ancak nadir kombinasyonlar (ör. *Skoda Octavia 2007*) yalnızca 3 gözlem içerebilir. Bu durumda IQR güvenilmezdir.

**Yanlış çözüm (ilk deneme):** Küçük grupları filtre dışı bırakmak. Sonuç: bu kayıtlar **hiç temizlenmeden** geçti ve 7,66 milyon TL'lik bir Octavia 2007 modelde kaldı.

**Doğru çözüm:** Hiyerarşik geri düşüş (*hierarchical fallback*). Her satır için **yalnızca ilk yeterli büyüklükteki seviye** kullanılır:

| Seviye | Anahtar | Minimum grup boyu |
|---|---|---|
| 1 | `brand + model + model_year` | 8 |
| 2 | `brand + model` | 8 |
| 3 | `brand` | 8 |

Kritik nokta şudur: seviyeler **OR ile birleştirilmez**. OR ile birleştirme, herhangi bir satırın en kaba seviyenin (marka) geniş aralığından geçip filtreyi atlamasına izin verir. Bunun yerine her satır bir seviyeye **atanır** ve kararı o seviye verir. Hiçbir seviyede 8 gözlem bulunamazsa kayıt, global aralık filtresinden geçtiği için korunur.

### 7.4 Etki

| | Önce | Sonra |
|---|---|---|
| Filtreyle çıkarılan kayıt | 4 (etkisiz) | **196** |
| Maksimum fiyat | 7.661.223 TL | 4.145.000 TL |
| LightGBM test RMSE | 242.010 TL | **112.395 TL** |
| Test RMSE / MAE oranı | 2,99 *(tutarsız)* | **1,46** *(sağlıklı)* |
| CV RMSE standart sapması | ±91.388 TL | **±23.494 TL** |

> **Teşhis yöntemi:** RMSE'nin MAE'ye oranı, regresyonda en hızlı aykırı değer teşhisidir. Sağlıklı bir modelde bu oran ~1,1–1,5 aralığındadır. 3,0 gibi bir değer, birkaç kaydın kareli hatayı domine ettiğini gösterir. Benzer şekilde, test RMSE'sinin CV RMSE'sinden çok yüksek olması da tek bir uçuk test kaydına işaret eder.

---

## 8. Model Eğitimi ve Değerlendirme Protokolü

### 8.1 Karşılaştırma adaleti

Üç model **aynı** koşullarda değerlendirilir:

- Aynı `train_test_split` (`test_size=0.20`, `random_state=42`, shuffle).
- **Aynı `KFold` nesnesi** (`n_splits=5`, `shuffle=True`, `random_state=42`) — tüm modeller birebir aynı katlarda test edilir. Bu, model karşılaştırmasında varyansı azaltır ve farkların gerçekten modelden geldiğini garanti eder.
- Aynı özellik matrisi ve aynı hedef.

Bölünme sonucu: **4.629 eğitim / 1.158 test** satırı.

### 8.2 Modeller ve hiperparametre gerekçeleri

**Ridge Regression** — *doğrusal referans model*
```python
Ridge(alpha=10.0)
```
Amacı en iyi performans değil, **taban çizgisi (baseline)** oluşturmaktır. Ağaç modellerinin kazancının ne kadarının doğrusal olmayan etkileşimlerden geldiğini ölçmeyi sağlar.

**LightGBM** — *histogram tabanlı gradyan artırma*
```python
LGBMRegressor(
    n_estimators=700, learning_rate=0.03,   # düşük LR + yüksek iterasyon
    num_leaves=31, min_child_samples=25,     # küçük veride aşırı öğrenme kontrolü
    subsample=0.85, subsample_freq=1,        # satır örnekleme
    colsample_bytree=0.8,                    # sütun örnekleme
    reg_alpha=0.1, reg_lambda=1.0,           # L1 + L2
)
```
`num_leaves=31` ve `min_child_samples=25` kombinasyonu, ~4.600 satırlık bir veri setinde yaprak başına ~150 gözlem bırakır; bu, gürültüye uymayı (overfitting) engeller. `learning_rate=0.03` + `n_estimators=700` ise yavaş ama kararlı bir öğrenme sağlar.

**XGBoost** — *düzenlileştirilmiş gradyan artırma*
```python
XGBRegressor(
    n_estimators=700, learning_rate=0.03, max_depth=6,
    min_child_weight=5, subsample=0.85, colsample_bytree=0.8,
    reg_alpha=0.1, reg_lambda=1.0,
    objective="reg:squarederror", tree_method="hist",
)
```
`tree_method="hist"` histogram tabanlı bölünme kullanır ve LightGBM ile adil bir karşılaştırma zemini oluşturur.

### 8.3 Metrikler

| Metrik | Formül | Yorum |
|---|---|---|
| **RMSE** | `√(mean((y−ŷ)²))` | Kareli hata; büyük hatalara duyarlı. TL cinsinden. |
| **MAE** | `mean(|y−ŷ|)` | Ortalama mutlak hata; yorumlanması kolay. TL cinsinden. |
| **R²** | `1 − SS_res/SS_tot` | Açıklanan varyans oranı. |

### 8.4 Model seçim ölçütü

**Seçim `cv_rmse_mean` üzerinden yapılır**, test RMSE'si üzerinden değil. Gerekçe: test seti tek bir 1.158 satırlık örneklemdir ve tek bir bölünmenin varyansı yüksektir; 5 katlı çapraz doğrulama ortalaması çok daha kararlı bir tahmindir. Test metrikleri **raporlanır** ancak **seçimde kullanılmaz** — aksi hâlde test seti bir hiperparametre gibi "harcanmış" olur (test set leakage).

---

## 9. Baseline Model Sonuçları

`random_state=42`, 5 katlı çapraz doğrulama, 4.629/1.158 bölünmesi ile:

| Sıra | Model | Test RMSE (TL) | Test MAE (TL) | Test R² | CV RMSE (TL) | CV std | CV R² | Eğitim (sn) |
|---|---|---|---|---|---|---|---|---|
| **1** | **LightGBM** | **112.395** | **77.053** | **0,9660** | **122.091** | ±23.494 | **0,9589** | 0,76 |
| 2 | XGBoost | 115.825 | 78.653 | 0,9639 | 123.091 | ±22.827 | 0,9583 | 0,83 |
| 3 | Ridge | 223.098 | 159.141 | 0,8661 | 232.254 | ±19.638 | 0,8534 | 0,02 |

### 9.1 Bulguların yorumu

1. **Ağaç modelleri Ridge'i ~%47 RMSE iyileşmesiyle geçiyor.** Bu fark, fiyat oluşumunun güçlü biçimde **doğrusal olmayan** olduğunu doğrular. En açık örnek: kilometre etkisi doğrusal değil, tabanlı (floor) bir fonksiyondur — model bunu öğrenmiştir.

2. **LightGBM ve XGBoost istatistiksel olarak eşdeğerdir** (CV RMSE farkı ~1.000 TL, CV std ±23.000 TL). Bu beklenen bir sonuçtur; iki algoritma aynı gradyan artırma ailesindendir ve hiperparametreler benzer şekilde ayarlanmıştır. Fark, ağaç büyüme stratejisinden (leaf-wise vs. depth-wise) kaynaklanır.

3. **Test ve CV metriklerinin uyumu sağlıklıdır.** LightGBM için test RMSE 112.395, CV RMSE 122.091 — fark %8. Aykırı değer filtresi çalışmadan önce bu oran tutarsızdı (242.010 vs 122.382, %98 fark).

4. **Ridge'in CV std'si daha düşük (±19.638).** Bu bir üstünlük değildir: Ridge'in hatası zaten yüksek olduğu için katsayıların değişkenliği azdır. Düşük varyans, yüksek yanlılığın (bias) işaretidir.

### 9.2 Seçilen model

**LightGBM**, `cv_rmse_mean` ölçütüne göre seçildi ve pipeline'ın tamamı (ön işleme dâhil) `ml/artifacts/best_model.joblib` dosyasına kaydedildi.

> **Neden pipeline'ın tamamı kaydediliyor?** Yalnızca `model` nesnesi kaydedilseydi, API katmanı ham alanları önce `add_engineered_features` ile zenginleştirip sonra `preprocessor.transform` ile dönüştürmek zorunda kalırdı. Bu, eğitim–çıkarım şeması kayması için açık bir kapıdır. Pipeline'ı bir bütün olarak kaydetmek, API'nin **ham alanlarla** doğrudan `predict` çağırmasını sağlar.

---

## 10. Üretilen Artefaktlar ve Çıkarım (Inference) Doğrulaması

### 10.1 Artefaktlar

| Dosya | İçerik |
|---|---|
| `ml/artifacts/best_model.joblib` | En iyi model + ön işleme pipeline'ı (tek nesne) |
| `ml/artifacts/model_comparison.csv` | Sıralanmış karşılaştırma tablosu |
| `ml/artifacts/model_metrics.json` | Makine okunur metrik özeti (API ve raporlama için) |

`model_metrics.json` şeması:

```json
{
  "generated_by": "ml/train.py",
  "random_state": 42,
  "cv_folds": 5,
  "test_size": 0.2,
  "best_model": "LightGBM",
  "selection_metric": "cv_rmse_mean",
  "models": [ { "model": "LightGBM", "test_rmse": 112395.34, ... } ]
}
```

### 10.2 Çıkarım smoke testi

Kaydedilen modelin yeniden yüklenip **ham alanlarla** tahmin üretme yeteneği doğrulanmıştır. Üç senaryo:

| Senaryo | Beklenen davranış | Tahmin |
|---|---|---|
| VW Golf 2021, 48.000 km, Dizel/Otomatik, hasarsız | Yüksek değer | **1.284.336 TL** |
| Dacia Duster 2015, 210.000 km, 3 boya + 1 değişen, hasar kayıtlı | Düşük değer; cezaların birikmesi | **255.716 TL** |
| Tesla Model Y 2023, 20.000 km, **eğitimde görülmemiş marka** | Çökmemeli; `handle_unknown="ignore"` devreye girmeli | **1.559.247 TL** |

Üçüncü senaryo özellikle önemlidir: `Tesla` eğitim verisinde hiç yoktur. Model hata vermemiş, marka bilgisini "bilinmiyor" olarak ele alıp makul bir tahmin üretmiştir. Bu, API'nin üretimde çökmeyeceğinin kanıtıdır.

---

## 11. Kullanım

### 11.1 Gerçek veri hattı (Faz 2.2 / 2.3)

```bash
# LightGBM v1 modelini gerçek veride eğit
python -m ml.train_real

# Emsal IQR filtresini açarak eğit (varsayılan kapalı)
python -m ml.train_real --enable-peer-iqr

# Hiperparametre araması yap, v2 artefaktlarını üret
python -m ml.tune_real --n-iter 14

# Doğrulama testleri
python -m pytest
```

### 11.2 Backend servisi (Faz 3)

```bash
# Servisi başlat (açılışta tablo + demo verisi)
uvicorn backend.main:app --reload --port 8000

# Sağlık kontrolü
curl http://localhost:8000/health

# Demo hesabıyla giriş
curl -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@example.com","password":"demo12345"}'

# Fırsat vitrini (ziyaretçiye açık)
curl "http://localhost:8000/listings?deals_only=true"
```

### 11.3 Faz 1 sentetik hat

```bash
# Uçtan uca eğitim (ham veri yoksa üretir)
python -m ml.train

# Veriyi sıfırdan üret ve eğit
python -m ml.train --regenerate

# Yalnızca belirli modelleri eğit
python -m ml.train --models Ridge LightGBM

# Yalnızca veri üret
python -m ml.simulate_data --rows 20000 --seed 7 --output data/raw/listings_raw.csv
```

Örnek çıktı:

```
Model         Test RMSE     Test MAE   Test R²      CV RMSE    CV std    CV R²
------------------------------------------------------------------------------
LightGBM        112,395       77,053    0.9660      122,091    23,494   0.9589
XGBoost         115,825       78,653    0.9639      123,091    22,827   0.9583
Ridge           223,098      159,141    0.8661      232,254    19,638   0.8534

Seçilen model: LightGBM
```

---

## 12. Tasarım İlkeleri (Frontend)

Arayüz, `sahibinden.com` ve `arabam.com` sadeliğinde **gerçek bir ikinci el araç platformu** düzenine göredir: açık gri-mavi zemin, beyaz kartlar, koyu lacivert metin, kehribar vurgu ve tek font. Sıcak kâğıt/krem tema, serif başlık ve plaka rozeti dönemi kapanmıştır.

- **Yasaklar:** Gradyan (metin veya zemin), neon parlama, dekoratif emoji, ağır gölge, mor/indigo.
- **Tipografi (tek aile):** Uygulamanın tamamı — başlıklar, gövde, tablolar, düğmeler — **Inter** ile dizilir. Fraunces, IBM Plex Sans ve plaka rozeti kaldırılmıştır; `--font-display` ve `--font-body` aynı yığını gösterir. IBM Plex Mono yalnızca sayısal hizalama gerektirmeyen yerlerde kullanılmaz; fiyat/km/yıl değerleri `tabular-nums` ve tr-TR biçimindedir. Inter `@fontsource-variable/inter` paketinden yüklenir; latin-ext alt kümesi Türkçe karakterleri (ğ, ş, ı, İ, ö, ü, ç) kapsar.
- **Renk:** Zemin `#F8FAFC`, kartlar `#FFFFFF`, metin `#0F172A`, kehribar vurgu `#D97706`. Kehribar iki role ayrılmıştır: `--brand` `#D97706` çizgi/odak halkası için, `--brand-strong` `#B45309` düğme dolgusu için (beyaz metinle 5,0:1). Piyasa altı fırsatlar mat zümrüt `#1C6B46`, piyasa üstü fiyatlar kiremit `#A6382A` ile işaretlenir.
- **Yerleşim (çoklu sayfa):** İşlevler alt alta yığılmaz; her biri kendi görünümünde açılır — `vitrin` (varsayılan), `degerle`, `ilan-ver`, `kaydedilenler`, `karsilastir`. Vitrinde solda sabit ~240px marka menüsü (ilan sayılarıyla) ve fırsat filtresi, sağda ilan ızgarası durur. Değerleme ve ilan verme sayfalarında solda form, sağda rapor/koç bulunur; değerleme raporu üç sekmelidir (SHAP / senaryo / emsaller).
- **Yüzey:** Köşe yarıçapları 4 / 8 / 12 / 16px; hap biçimli yuvarlaklık yalnızca etiketlerde. Gölge hafif ve nötr (`--shadow-xs` … `--shadow-lg`); ağır gölge yok.
- **Araç görselleri:** Kartlarda gerçek araç fotoğrafı kullanılır. `frontend/src/utils/carImages.ts` marka+model eşleştirmesi yapar; eşleşmeyen modellerde kasa tipine (sedan / hatchback / SUV) uygun yedek görsele, o da yoksa genel yedeğe düşer. `onError` ikinci güvencedir; arayüzde kırık görsel oluşmaz. Görseller `frontend/public/cars/` altındadır.
- **Favicon:** `frontend/public/favicon.svg` — kehribar yuvarlatılmış kare üzerinde beyaz "D".
- **Alt bilgi:** Kurumsal / Hizmetler / Yardım sütunları ve telif satırı.

> **Erişilebilirlik tabanı (vazgeçilmez):** Gövde metni 4,5:1, form denetimi sınırları 3:1 (WCAG 1.4.11), görünür klavye odak halkaları, `prefers-reduced-motion` desteği, en az 24px dokunma hedefi, mobilde yatay kaydırma yok, her alanda `<label>`.

Belirteçler `frontend/src/theme.css` içinde tanımlıdır; bileşenlerde sabit renk veya ölçü kullanılmaz. Dekoratif ayırıcı (`--line-strong`) ile form denetimi sınırı (`--control-line` `#7D8DA3`) ayrı belirteçlerdir; ikincisi zeminde 3,2:1, beyazda 3,4:1 kontrast sağlar.

---

## 13. Metodolojik Notlar ve Sınırlamalar

Akademik dürüstlük açısından açıkça belirtilmesi gereken noktalar:

1. **Veri sentetiktir.** Bölüm 9'daki R² = 0,966 değeri, üretecin tanımladığı faktör modelinin modeller tarafından **öğrenilebilir** olduğunu gösterir; gerçek piyasa performansını **göstermez**. Gerçek veri, üreteçte bulunmayan gürültü, eksiklik ve kayıt dışı dinamikler içerir. Gerçek veriye geçişte performansın belirgin biçimde düşmesi beklenir ve bu bir başarısızlık değil, beklenen bir sonuçtur.

2. **Emsal filtresi bölünmeden önce çalışır.** `clean_listings` içindeki hiyerarşik IQR filtresi, `train_test_split` öncesinde tüm veri seti üzerinde uygulanır; yani test setinin fiyat bilgisini "görür". Bu durum **hedef sızıntısı değildir** (filtre yalnızca satır **çıkarır**; hiçbir hedef istatistiği modele taşınmaz), ancak test setinin dağılımı dolaylı olarak etkilenir. Daha titiz bir değerlendirme için filtre eğitim katında `fit` edilip test katına yalnızca `transform` uygulanmalıdır. Bu, Faz 2'de ele alınacaktır.

3. **Test seti seçimde kullanılmadı.** Model seçimi CV RMSE üzerinden yapılmıştır; test metrikleri yalnızca raporlanmıştır. Bu, sızıntısız bir protokoldür.

4. **Hiperparametreler manuel ayarlanmıştır.** `RandomizedSearchCV` / `Optuna` tabanlı optimizasyon Faz 2 kapsamındadır. Mevcut ayarlar bilinçli olarak muhafazakâr seçilmiştir.

5. **Fiyat ham ölçekte modellenmiştir.** Log-hedef regresyonu genellikle daha iyi R² ve oransal hata verir; ancak işletme açısından hata metriklerinin **TL cinsinden** raporlanması gerekir. Faz 2'de her iki yaklaşım karşılaştırılacaktır.

6. **Güven aralığı henüz yok.** "Değerleme bandı" için quantile regresyon veya konformal tahmin (conformal prediction) Faz 2'de eklenecektir. Mevcut artefakt yalnızca nokta tahmini üretir.

---

## 14. Açıklanabilirlik, Belirsizlik ve Optimizasyon (Faz 2.3)

Üç bileşen, bir tahmini **karar verilebilir** hâle getirir: hangi faktörlerin
fiyatı ittiği (SHAP), bu tahminin ne kadar oynayabileceği (güven aralığı) ve
modelin kendisinin yeterince iyi ayarlanıp ayarlanmadığı (hiperparametre).

### 14.1 SHAP Açıklama Modülü (`ml/explain.py`)

Her tahmin için özellik katkılarını **TL cinsinden** hesaplar. Yöntem,
`LightGBM` ağaç yapısı üzerinde `shap.TreeExplainer`'dır; `KernelExplainer`'a
kıyasla modele tekrar tekrar sorgu atmaz ve tam sonuç verir.

Faz 3'ün `/explain` uç noktası için arayüz:

```python
from ml.explain import get_explainer

explainer = get_explainer()          # süreç ömrü boyunca tek örnek (lru_cache)
result = explainer.explain({          # ham araç özellikleri
    "brand": "Volkswagen", "model": "Golf", "model_year": 2021, "km": 60_000, ...
})

result["prediction"]        # 1.642.599,37
result["base_value"]        # 1.009.962,60  (modelin ortalama tahmini)
result["top_positive"]      # fiyatı artıran ilk 6 faktör
result["top_negative"]      # fiyatı düşüren ilk 6 faktör
result["additivity_error"]  # 0,0 — taban + katkı toplamı = tahmin
```

**İki teknik ayrıntı:**

- **Kaynak sütuna geri eşleme.** `OneHotEncoder` bir sütunu `brand_Volkswagen`
  biçiminde genişletir; bu seviyeler tek bir `brand` faktöründe toplanır, aksi
  hâlde kullanıcı aynı özelliğin onlarca satırını görür. Eşleme, "adı ham bir
  sütun değilse **ve** `sütun_` öneki taşıyorsa" kuralıyla yapılır. İki koşul
  birlikte gerekir: `model_year` ham bir sütundur, tek başına önek kuralı onu
  yanlışlıkla `model` sütununa bağlar ve iki ayrı özellik tek faktörde birleşirdi
  (bu hata geliştirme sırasında test tarafından yakalanmıştır).
- **TargetEncoder sınırı.** `model` (544 seviye) ve `equipment` (~4.700 seviye)
  hedef kodlamayla tek bir sayıya indirildiğinden bu iki faktör alt kategorilere
  ayrıştırılamaz. Bu bilinçli bir ödünçtür: yüksek kardinalitede `OneHot` seyrek
  ve gürültülü bir matris üretirdi.

Toplanabilirlik (additivity) her çağrıda doğrulanır ve `additivity_error`
alanında döner; sıfırdan büyük bir değer, açıklamanın tahminle tutarsız
olduğunu gösterir.

### 14.2 Güven Aralığı (`ml/uncertainty.py`)

Nokta tahmini karar vermek için yetersizdir. Yöntem **çapraz konformal
tahmindir** (cross-conformal): eğitim seti 5 kata bölünür, her kat için
dışarıda kalan tahminler üretilir, mutlak artıklar toplanır ve aralık
genişliği bunların `(1-α)` yüzdeliği olarak alınır. Artıkların normal
dağıldığı varsayılmaz; kapsama oranı test setinde **doğrulanabilir**.

İki düzeltme uygulanır:

| Düzeltme | Gerekçe |
|---|---|
| **Segment bazlı genişlik** | Hata mutlak ölçekte fiyatla büyür. Tek global genişlik ucuz araçta fazla geniş, pahalıda fazla dar kalır. Tahmin dörttebirlik dilimlerine ayrılır, her dilim kendi genişliğini alır. |
| **Nadirlik payı** | Eğitimde görülmemiş kategori veya eksik teknik alan içeren araçta model daha az güvenilirdir. Pay, alışılmadık araçların artıklarından **ampirik olarak** ölçülür (×1,32), üst sınırı ×2,0'dır. |

**Mantıksızlık korumaları** (uç/nadir girdilerde test edilmiştir):

- Alt sınır `MIN_REAL_PRICE_TL` (150.000 TL) altına **inmez** — model bu
  eşiğin altındaki kayıtları hiç görmemiştir.
- Aralık, tahminin `%150`'sinden geniş olamaz.
- Ters aralık (üst < alt) üretilmez.
- Alt sınır sıfıra veya negatife düşmez.

Uç senaryolarda doğrulanan davranış:

| Senaryo | Tahmin | Alt | Üst | Genişlik |
|---|---|---|---|---|
| Normal (VW Golf 2021) | 1.642.599 | 1.441.706 | 1.843.493 | 401.786 |
| Görülmemiş marka + model | 1.733.576 | 1.497.447 | 1.969.705 | 472.258 |
| Tüm teknik alanlar eksik | 1.674.336 | 1.468.638 | 1.880.034 | 411.396 |
| Çok eski, 900.000 km | 403.380 | 340.830 | 465.929 | 125.100 |
| Lüks uç (S 500, 2026) | 6.517.404 | 6.298.893 | 6.735.915 | 437.022 |
| En ucuz makul (Fiat 126) | 494.472 | 396.874 | 592.071 | 195.197 |

Genişlik fiyatla birlikte büyür (ucuz segmentte 125 bin, lüks segmentte 437
bin) ve görülmemiş marka girdisinde genişler. Alt sınır hiçbir senaryoda
150.000 TL'nin altına inmez.

**Ampirik kapsama (test seti, 39.575 satır):** istenen %80 → gerçekleşen
**%80,36**. Negatif alt sınır yok, ters aralık yok, minimum alt sınır
150.000 TL.

### 14.3 Hiperparametre Optimizasyonu (`ml/tune_real.py`)

`RandomizedSearchCV` ile 9 hiperparametre boyutunda arama yapılır. **Arama
pipeline üzerinde** yürütülür, çıplak model üzerinde değil: ham özellikler
kategorik metin sütunları içerdiğinden model bunları doğrudan kabul etmez ve
pipeline'a vermek her katın dönüştürücülerini yalnızca kendi eğitim kısmında
fit etmesini garanti eder (sızıntı yok).

**Değerlendirme disiplini:** seçim yalnızca `cv_rmse_mean` üzerinden yapılır;
test seti arama sırasında **hiç kullanılmaz**, yalnızca en sonda v1 ve v2 için
raporlanır. Aksi hâlde test seti bir hiperparametre gibi harcanır (Bölüm 8.4).

`python -m ml.tune_real` betiği v1'i de aynı protokolle yeniden ölçer
(CV RMSE 173.921 — referans 173.930 ile 9 TL fark), böylece karşılaştırmanın
"aynı kutu" üzerinde yapıldığı kanıtlanır.

Ayrıntılı v1/v2 sonuçları için Bölüm 15.2'ye bakın.

---

## 15. Model Sürümleri: v1 ve v2 Karşılaştırması

### 15.1 Protokol

| Bileşen | Değer |
|---|---|
| Veri | 197.873 temiz satır (Faz 2.2 ile aynı) |
| Bölünme | %80 / %20, `random_state=42`, `shuffle=True` |
| Eğitim / test | 158.298 / 39.575 satır |
| Çapraz doğrulama | 5 katlı `KFold`, aynı katlar |
| Seçim ölçütü | `cv_rmse_mean` — test seti seçimde **kullanılmadı** |
| Arama | `RandomizedSearchCV`, 14 aday × 5 kat = 70 fit |

v1, Faz 2.2'de elle ayarlanmış muhafazakâr parametrelerdir. v2, aynı protokol
altında 9 hiperparametre boyutunda yapılan aramanın kazananıdır.

### 15.2 Sonuçlar

| Sürüm | Test RMSE | Test MAE | Test R² | CV RMSE | CV std | CV R² | Eğitim (sn) |
|---|---|---|---|---|---|---|---|
| v1 | 158.779 | 79.262 | 0,9721 | 173.921 | ±11.203 | 0,9673 | 4,96 |
| **v2** | **157.987** | **78.386** | **0,9724** | **172.329** | ±11.719 | **0,9679** | 9,59 |
| **Fark** | **−793 (−%0,50)** | −876 | +0,0003 | **−1.592 (−%0,92)** | — | +0,0006 | ×1,9 |

**Seçilen: v2.** CV RMSE'de 1.592 TL (−%0,92) iyileşme; test RMSE'sinde de
aynı yönde −793 TL. Test ve CV metrikleri **aynı yönde** hareket ettiği için
iyileşme tek bir şanslı bölünmenin ürünü değildir.

v2'nin kazanan parametreleri:

```python
{
    "n_estimators": 1600,      # daha fazla ağaç
    "learning_rate": 0.015,    # daha yavaş öğrenme (gürültüye karşı)
    "num_leaves": 127,         # daha geniş ağaç
    "min_child_samples": 20,   # daha küçük yapraklar
    "subsample": 0.70,         # daha agresif satır örnekleme
    "colsample_bytree": 0.60,  # daha agresif sütun örnekleme
    "reg_lambda": 8.0,         # 8× daha güçlü L2 cezası
    "reg_alpha": 0.1,
}
```

**Yorum:** Arama, daha büyük ve daha yavaş öğrenen bir modeli daha güçlü
düzenlileştirmeyle dengeledi — yani yüksek kardinaliteli `TargetEncoder`
sütunlarının yarattığı ezberleme riskine karşı koydu. `reg_lambda`'nın 1,0'dan
8,0'a çıkması bunun en açık göstergesidir.

Kazanç mütevazıdır (%0,92). Bu beklenen bir sonuçtur: v1 zaten elle
kalibre edilmiş makul bir başlangıçtı ve gerçek veri setinde 158 bin satırla
ciddi bir aşırı öğrenme yoktu. Kazancın büyüklüğünden çok **yönünün
tutarlılığı** önemlidir — CV ve test aynı yönde iyileşti.

### 15.3 Üretilen artefaktlar

| Dosya | İçerik | Git durumu |
|---|---|---|
| `models/lgbm_real_v2.joblib` | Optimize edilmiş pipeline (ön işleme + model) | İzlenmez |
| `models/preprocessor_real_v2.joblib` | v2 ön işleme dönüştürücüsü (SHAP için) | İzlenmez |
| `models/lgbm_real_v2_metrics.json` | v2 + v1 metrikleri, parametreler, delta | İzlenmez |
| `models/model_comparison_v1_v2.json` | Yan yana karşılaştırma ve protokol kaydı | İzlenmez |
| `models/interval_calibrator_v2.joblib` | Konformal aralık kalibratörü | İzlenmez |
| `models/interval_calibration_report.json` | Kapsama doğrulaması ve segment genişlikleri | İzlenmez |

Artefaktlar `.gitignore` kapsamındadır: ikili dosyalar makineye bağımlıdır ve
`python -m ml.train_real` / `python -m ml.tune_real` / `python -m ml.calibrate`
komutlarıyla yeniden üretilir.

`ml/explain.py` ve `ml/uncertainty.py` varsayılan olarak **v2**'yi kullanır
(v2 yoksa v1'e düşer), böylece Faz 3 uç noktaları optimize edilmiş modeli
otomatik olarak açıklar.

---

## 16. Backend Servisi (Faz 3)

FastAPI servisi, Faz 2.2/2.3 modellerini HTTP üzerinden sunar. Backend,
`ml/` içindeki sınıfları **doğrudan çağırmaz**; `backend/services/valuation.py`
tek köprüdür. Böylece model yükleme, iş kuralları (fırsat eşiği, yuvarlama)
ve paketleme tek yerde kalır.

### 16.1 Çalıştırma

```bash
# Bağımlılıklar
pip install -r requirements.txt

# Servisi başlat (açılışta tablolar oluşturulur + demo verisi eklenir)
uvicorn backend.main:app --reload --port 8000

# Dokümantasyon:  http://localhost:8000/docs
# Sağlık:         http://localhost:8000/health
```

Demo hesapları (seed ile otomatik oluşur, parola `demo12345`):
`demo@example.com` (Demo Galeri) ve `ayse@example.com` (Ayşe Yılmaz).

### 16.2 Veritabanı şeması

| Tablo | İçerik | Not |
|---|---|---|
| `users` | `email`, `password_hash`, `google_sub`, `full_name` | Aynı kişi hem şifre hem Google ile girebilir |
| `listings` | Araç özellikleri, `asking_price`, `predicted_price`, `lower/upper_bound`, `diff_pct`, `is_deal` | Değerleme **snapshot** olarak dondurulur |
| `saved_listings` | `(user_id, listing_id)` bileşik PK | Aynı ilanın iki kez kaydını DB düzeyinde engeller |
| `valuation_history` | Her değerleme isteği | `user_id` nullable (ziyaretçiler de değerleme yapar) |

**Neden snapshot?** İlan oluşturulduğu andaki tahmin ve fırsat etiketi saklanır.
Model yeniden eğitildiğinde geçmiş ilanların "%15 fırsat" etiketi sessizce
değişmez. Yalnızca fiyat veya araç özellikleri **güncellendiğinde** değerleme
yeniden hesaplanır (`PATCH /listings/{id}`).

SQLite varsayılan olarak yabancı anahtar kısıtlarını uygulamaz; bağlantı
başına `PRAGMA foreign_keys=ON` açılır. Bu olmadan bir kullanıcı silindiğinde
ilanları öksüz kalırdı.

### 16.3 Kimlik doğrulama

| Uç nokta | Yöntem | Not |
|---|---|---|
| `POST /auth/register` | E-posta + şifre | Şifre PBKDF2-HMAC-SHA256, 600.000 iterasyon, rastgele tuz |
| `POST /auth/login` | E-posta + şifre | JWT döner (HS256, 7 gün) |
| `POST /auth/google` | Google ID token | Hesap yoksa oluşturur, varsa ilişkilendirir |
| `GET /auth/me` | Bearer JWT | Profil |

**Parola hashleme.** `passlib`/`bcrypt` yerine standart kütüphanedeki PBKDF2
kullanıldı: ek derleme gerektiren bağımlılık getirmez, FIPS onaylıdır ve
yüksek iterasyon sayısıyla brute-force maliyeti sağlar. Karşılaştırma
`hmac.compare_digest` ile sabit zamanlıdır.

**Kullanıcı numaralandırma koruması.** Olmayan e-posta ile yanlış şifre
**aynı** 401 mesajını döndürür; aksi hâlde hangi e-postaların kayıtlı olduğu
dışarıdan öğrenilebilirdi.

**Google girişi.** `GOOGLE_CLIENT_ID` tanımlıysa gerçek doğrulama yapılır
(imza, issuer, audience, süre). Tanımlı değilse yalnızca geliştirme ortamında
`demo:<e-posta>[:<ad>]` biçimindeki belirteç kabul edilir. **Üretimde bu akış
kapalıdır** — yapılandırma olmadan kimlik doğrulamayı atlamak güvenlik açığı
olurdu.

### 16.4 Erişim kuralları

| İşlem | Ziyaretçi | Üye |
|---|---|---|
| Değerleme (`/predict`), açıklama (`/explain`), what-if | ✓ | ✓ |
| Emsal (`/comparables`), piyasa trendleri (`/market-trends`) | ✓ | ✓ |
| İlan listeleme ve detay, fırsat vitrini, kıyaslama | ✓ | ✓ |
| Fiyat önizleme (`/listings/preview-price`) | ✓ | ✓ |
| İlan oluşturma / güncelleme / silme | ✗ (401) | ✓ yalnızca sahibi |
| İlan kaydetme (`/saved-listings`) | ✗ (401) | ✓ |

### 16.5 Uç noktalar

**Değerleme**
- `POST /predict` — nokta tahmini + alt/üst güven aralığı. Eksik teknik alanlar
  imputer ile doldurulur; görülmemiş markada çökmez, aralık genişler.
  Her istek `valuation_history` tablosuna yazılır.
- `POST /predict/what-if` — baz araç + `changes` sözlüğü (km, model_year,
  damage_record…). `delta_tl` ve `delta_pct` döner.
- `POST /explain` — SHAP katkıları + sade Türkçe `summary`.
- `GET /comparables` — aynı marka/model, yakın yıl/km emsalleri (mesafe sıralı).
- `GET /market-trends` — fiyat istatistikleri, marka/yakıt kırılımı, yıl trendi.
- `GET /health` — model, veritabanı ve ilan sayısı durumu.

**İlanlar**
- `POST /listings` — modeli anında çalıştırır; tahmin, aralık, `diff_pct` ve
  `is_deal` hesaplayıp kaydeder.
- `PATCH /listings/{id}` — yalnızca sahibi. Fiyat/araç alanı değişirse
  değerleme **yeniden hesaplanır**.
- `DELETE /listings/{id}` — yalnızca sahibi; favori kayıtları da silinir.
- `GET /listings` — `deals_only=true` fırsat vitrini (en ucuz önce),
  `brand`, `model`, fiyat aralığı, `owner_me` filtreleri.
- `GET /listings/{id}` — detay + kıyaslama + emsaller + SHAP "neden ucuz/pahalı".
- `POST /listings/compare` — 2–3 ilanı yan yana; `cheapest_listing_id` ve
  `best_deal_listing_id` işaretlenir.
- `POST /listings/preview-price` — kaydetmeden fiyat koçu.

**Favoriler** — `GET/POST/DELETE /saved-listings[/{id}]`.

### 16.6 Fırsat kuralı

`diff_pct = (istenen - tahmin) / tahmin × 100`. Negatif değer, ilanın model
tahmininden **ucuz** olduğunu gösterir. Fırsat: `diff_pct ≤ -threshold`
(varsayılan `DEAL_THRESHOLD_PCT=10`).

Seed verisindeki fiyatlar bu kurala göre **gerçekten** üretilir: fırsat
ilanları tahminin %85'i, normal ilanlar %105'i. Vitrinde elle yazılmış sahte
bir "fırsat" etiketi yoktur.

### 16.7 Yapılandırma

Tüm ayarlar ortam değişkeni veya `.env` ile verilir (`backend/config.py`):

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DATABASE_URL` | `sqlite:///arac_degerleme.db` | Veritabanı bağlantısı |
| `JWT_SECRET_KEY` | geliştirme anahtarı | **Üretimde değiştirilmeli** |
| `JWT_EXPIRES_MINUTES` | 10080 (7 gün) | Belirteç ömrü |
| `GOOGLE_CLIENT_ID` | *(boş)* | Doluysa gerçek Google doğrulaması |
| `DEAL_THRESHOLD_PCT` | 10.0 | Fırsat eşiği (%) |
| `ENVIRONMENT` | `development` | `production` demo Google akışını kapatır |

---

## 17. Web Arayüzü (Faz 4)

`frontend/` altında React 18 + TypeScript + Vite uygulaması, Faz 3 servisine bağlanır.

### 17.1 Çalıştırma

İki terminal gerekir: biri API, diğeri arayüz için.

```bash
# Terminal 1 — Faz 3 servisi
python -m uvicorn backend.main:app --port 8000

# Terminal 2 — arayüz
cd frontend
npm install
npm run dev          # http://localhost:5173
```

Vite geliştirme sunucusu `/api` önekli istekleri `http://localhost:8000` adresine yönlendirir (`vite.config.ts`). Üretim derlemesi için:

```bash
cd frontend
npm run build        # dist/ üretir; önce tsc ile tip denetimi yapar
npm run preview      # derlenmiş sürümü yerel olarak sunar
```

Farklı bir API adresi kullanılacaksa `VITE_API_BASE_URL` verilebilir; verilmezse göreli `/api` kullanılır.

### 17.2 Ekran akışı

Her ana işlev kendi görünümünde açılır; aynı ekranda hem değerleme, hem ilan verme, hem vitrin görünmez. Üst çubuktan geçilir.

| Görünüm | Ne yapar | Giriş gerekir mi |
|---|---|---|
| **İlan vitrini** (varsayılan) | Solda marka menüsü (ilan sayılarıyla) + fırsat filtresi + yıl/fiyat filtresi; sağda ilan ızgarası. Üst çubuktaki arama bu listeyi anlık süzer | Hayır |
| **Araç Değerle** | Solda boş form, sağda yalnızca kısa yönlendirme. "Fiyatı Hesapla"ya basılınca aynı sütunda araç fotoğrafı + tahmin + %80 aralık ve üç sekme açılır: Fiyat Etkenleri (SHAP) / Senaryo (What-If) / Benzer Emsaller | Hayır |
| **İlan Ver** | Solda araç formu + fotoğraf bağlantısı + istenen fiyat. Sağdaki canlı fiyat koçu **yalnızca istenen fiyat girildiğinde** belirir | Yayınlamak için evet |
| **Kaydettiklerim** | Üyenin favori ilanları, kayıt kaldırma | Evet |
| **Karşılaştırma** | 2–3 ilan yan yana; en avantajlı ve en düşük fiyatlı işaretlenir | Hayır |

İlanda `Neden ucuz?` (fırsat ilanlarında) veya `Fiyat analizi` sağdan çekmece açar: model tahmini, TL/% farkı, SHAP etkenleri ve emsal ortancası. Her ilanda `Kaydet` ve `Karşılaştır` vardır; 2–3 seçim sayfanın altındaki şeritte birikir.

Giriş gerektiren bir eylem ziyaretçi tarafından tetiklenirse giriş paneli açılır ve **işlem bekletilir**: giriş bitince kaldığı yerden çalışır, kullanıcı girdiği bilgileri kaybetmez.

### 17.3 Kimlik doğrulama

- E-posta/şifre ile kayıt ve giriş (`/auth/register`, `/auth/login`); parola sunucuda PBKDF2 ile hashlenir, tarayıcıya yalnızca JWT döner.
- JWT `localStorage`'da tutulur ve isteklerde `Authorization: Bearer <token>` olarak gönderilir. Depolama kapalıysa (gizli pencere) oturum yalnızca bellekte yaşar ve uygulama ziyaretçi olarak çalışmaya devam eder.
- **Demo hesabı:** `demo@example.com` / `demo12345` — giriş panelindeki "Demo hesabıyla gir" düğmesi tek tıkla oturum açar.
- **Google girişi:** `VITE_GOOGLE_CLIENT_ID` tanımlıysa gerçek Google Identity akışı kullanılır; tanımlı değilse geliştirme belirteci (`demo:<eposta>`) sunucuya gönderilir. Sunucu tarafında `ALLOW_GOOGLE_DEMO` kapalıysa bu yol reddedilir.
- E-posta veya telefon doğrulama adımı yoktur.

### 17.4 Dosya düzeni

```
frontend/
  index.html          # favicon.svg ve kök bağlantı
  vite.config.ts      # /api → :8000 proxy
  public/
    favicon.svg       # kehribar kare + beyaz "D"
    cars/             # marka/model fotoğrafları (28 görsel, Wikimedia Commons)
  src/
    theme.css         # tüm tasarım belirteçleri (renk, tipografi, aralık, yarıçap, hareket)
    styles/           # app.css, forms.css, report.css, tables.css, feedback.css
    api/              # client.ts (fetch, JWT, hata çevirisi), endpoints.ts, types.ts
    state/session.tsx # oturum bağlamı
    lib/              # tr-TR biçimlendirme, form ↔ API dönüşümü
    utils/carImages.ts# marka/model → fotoğraf eşleştirmesi + kasa tipi yedeği
    data/catalogue.ts # veri setindeki gerçek marka/model listesi (44 marka, 553 üst model)
    components/       # Header, Footer, Showcase, ListingCard, ReasonDrawer,
                      # ValuationPage, CreateListingPage, SavedPage, CompareScreen,
                      # CompareTray, VehicleForm, ReportPanel, WhatIfSimulator,
                      # AuthPanel, ui
    App.tsx, main.tsx
```

### 17.5 Arayüz durumları

- **Yükleniyor:** dönen çark yerine iskelet satırlar.
- **Boş durum:** tek cümle + tek eylem.
- **Hata:** ne olduğu ve ne yapılması gerektiği yazılır (örn. "Sunucuya ulaşılamadı. Arka ucun http://localhost:8000 adresinde çalıştığını kontrol edin.").
- **Form doğrulama:** hatalı alan `aria-invalid` ile işaretlenir; mesaj alan adını söyler.

### 17.6 Doğrulama

`npx tsc -p tsconfig.app.json --noEmit` tip hatası vermez; `npm run build` başarılıdır. Arayüz gerçek tarayıcıda uçtan uca denenmiştir: vitrin listeleme, arama, marka ve fırsat filtreleri, değerleme (tahmin + üç sekme), çekmece, giriş paneli, kaydetme, Kaydettiklerim, karşılaştırma ve ilan yayınlama akışlarının tamamı çalışır; konsolda hata yoktur.

Düzen 1440, 1024 ve 390 px genişliklerde ölçülmüştür: üçünde de `scrollWidth === clientWidth` (yatay taşma yok), 24px'ten küçük dokunma hedefi yok, ilan kartlarındaki fotoğrafların tamamı yüklenir (kırık görsel yok). Marka menüsü 1080 px altında yatay çipe dönüşür; ilan ızgarası 3 → 2 → 1 karta düşer.

---

## 18. Yol Haritası

| Faz | Kapsam | Durum |
|---|---|---|
| **1** | Proje iskeleti, sentetik veri, sızıntısız pipeline, baseline modeller, README | **Tamamlandı** |
| **2.1** | TÜBİTAK 2209-A gerçek veri seti entegrasyonu ve EDA | **Tamamlandı** |
| **2.2** | `ml/data_adapter.py`, gerçek veride iş kuralları ve LightGBM modeli (`models/`) | **Tamamlandı** |
| **2.3** | SHAP açıklama modülü, güven aralığı (konformal), hiperparametre optimizasyonu ve v1/v2 karşılaştırması | **Tamamlandı** |
| **3** | FastAPI servisi, SQLite katmanı, kimlik doğrulama (JWT + Google), değerleme/what-if/emsal/ilan/favori uç noktaları, API testleri | **Tamamlandı** |
| **4** | React + Vite arayüzü: split workspace, değerleme raporu, ilan oluşturma ve fiyat koçu, fırsat panosu, kaydedilenler, kıyaslama | **Tamamlandı** |
| 5 | Docker, dağıtım, tez dokümantasyonu | Planlandı |

---

## Geliştirme Günlüğü (Changelog)

### 16 Kasım 2026 — Faz 4: React + Vite Arayüzü Tamamlandı

Faz 3 servisine bağlanan arayüz `frontend/` altında kuruldu.

**Eklenen parçalar**

| Alan | Dosya |
|---|---|
| Tasarım belirteçleri | `src/theme.css` + `src/styles/*.css` |
| API katmanı | `src/api/client.ts`, `endpoints.ts`, `types.ts` |
| Oturum | `src/state/session.tsx` |
| Bileşenler | `Header`, `VehicleForm`, `ReportPanel`, `WhatIfSimulator`, `ListingForm`, `DealsBoard`, `SavedPanel`, `CompareScreen`, `CompareTray`, `AuthPanel` |

**Doğrulama:** `tsc --noEmit` temiz, `npm run build` başarılı; gerçek tarayıcıda tüm uç noktalar 200, konsolda hata yok, 1440/390 px'te yatay taşma yok, tasarım kuralı denetimi (yasak font/gölge/gradyan, turuncu sayısı, tabular hizalama) geçti.

### 13 Kasım 2026, Saat 17:30 — Faz 3: FastAPI Servisi ve SQLite Katmanı Tamamlandı

Faz 2.2/2.3 modelleri HTTP üzerinden sunuldu; veritabanı, kimlik doğrulama, ilan yönetimi ve fırsat araçları eklendi.

**Üretilen dosyalar**

| Dosya | İçerik |
|---|---|
| `backend/main.py` | Uygulama fabrikası, CORS, `/health`, açılışta tablo + seed |
| `backend/config.py` | Ortam değişkenleri (JWT, Google, fırsat eşiği, emsal toleransı) |
| `backend/schemas.py` | Pydantic şemaları (araç, auth, ilan, kıyaslama) |
| `backend/security.py` | PBKDF2 parola hash, JWT, Google ID token doğrulama |
| `backend/dependencies.py` | Zorunlu/opsiyonel kimlik bağımlılıkları |
| `backend/db/models.py` | `users`, `listings`, `saved_listings`, `valuation_history` |
| `backend/db/database.py` | Engine/oturum, SQLite `foreign_keys=ON` |
| `backend/db/seed.py` | Idempotent demo verisi (2 kullanıcı, 6 ilan) |
| `backend/services/valuation.py` | ML köprüsü: tahmin + aralık + SHAP + fırsat kuralı |
| `backend/services/market.py` | Emsal sorgusu ve piyasa özetleri |
| `backend/routers/` | `auth`, `valuation`, `listings`, `saved` |
| `tests/test_phase3_api.py` | 52 API testi |

**Öne çıkan kararlar**

- **Tek ML köprüsü.** Uç noktalar `ml/` sınıflarını doğrudan çağırmaz; `services/valuation.py` üzerinden çağırır. Model/servis önbelleği ve iş kuralları tek yerde.
- **Değerleme snapshot'ı.** İlan oluşturulduğunda tahmin ve fırsat etiketi **dondurulur**; model güncellenince geçmiş ilanların etiketi sessizce değişmez. Yalnızca fiyat/araç alanı güncellenirse yeniden hesaplanır.
- **Seed fiyatları modelden türetilir.** Fırsat ilanları tahminin %85'i, normal ilanlar %105'i — vitrindeki fırsatlar kurala gerçekten uyar (%15, %14, %12).
- **PBKDF2, passlib yerine.** Ek derleme gerektiren bağımlılık getirmeden 600.000 iterasyonlu, sabit zamanlı karşılaştırmalı hashleme.
- **Kullanıcı numaralandırma koruması.** Olmayan e-posta ile yanlış şifre aynı 401 mesajını döndürür.
- **Google demo akışı üretimde kapalı.** `GOOGLE_CLIENT_ID` yoksa yalnızca `ENVIRONMENT=development` iken `demo:` belirteçleri kabul edilir.
- **`EmailStr` `.local` alan adını reddeder.** Geliştirme sırasında testler bu yüzden 422 aldı; e-posta alanları `example.com`'a (RFC 2606 ayrılmış) taşındı.

**Doğrulama**

- `python -m pytest`: **64 test geçiyor** (12 Faz 2.3 + 52 Faz 3).
- Kapsam: auth (kayıt/giriş/Google/me), ziyaretçi–üye yetki sınırları, ilan CRUD, sahiplik 403'leri, fırsat filtresi ve sıralaması, favori idempotency, CASCADE silme, kıyaslama, fiyat önizleme, seed idempotency, `valuation_history` kaydı.
- `ruff` ile `backend/` ve `tests/` temiz.

---

### 13 Kasım 2026, Saat 16:10 — Faz 2.3: Açıklanabilirlik, Belirsizlik ve Optimizasyon Tamamlandı

Bir tahmini karar verilebilir kılan üç bileşen eklendi: SHAP açıklaması, konformal güven aralığı ve hiperparametre optimizasyonu.

**Üretilen dosyalar**

| Dosya | İçerik |
|---|---|
| `ml/explain.py` | SHAP tabanlı tahmin açıklaması; `/explain` için temiz arayüz |
| `ml/uncertainty.py` | Çapraz konformal güven aralığı ve kapsama doğrulaması |
| `ml/tune_real.py` | Hiperparametre araması, v2 artefaktları, v1/v2 karşılaştırması |
| `ml/calibrate.py` | Aralık kalibratörünü üretip diske kaydeder |
| `tests/test_phase23.py` | 12 doğrulama testi (SHAP + aralık) |
| `pytest.ini` | Test yapılandırması |

**1. SHAP açıklama modülü**

- `shap.TreeExplainer` ile ağaç yapısı üzerinde tam ve hızlı SHAP değerleri; `KernelExplainer` gibi modele tekrar tekrar sorgu atmıyor.
- `explain()` ham araç özelliklerini alıp JSON'a serileştirilebilir sözlük döndürüyor: `prediction`, `base_value`, `factors`, `top_positive`, `top_negative`.
- OneHot ile açılan seviyeler kaynak sütunda toplanıyor (`brand_Volkswagen` → `brand`).
- **Yakalanan hata:** İlk sürümde önek kuralı `model_year` adlı ham sayısal sütunu `model_` önekiyle eşleştirip `model` faktörüne bağlıyordu; iki ayrı özellik tek faktörde birleşiyordu. Kural "adı ham sütun değilse **ve** önek taşıyorsa" biçiminde düzeltildi. Bu hatayı test yakaladı.
- Toplanabilirlik her çağrıda doğrulanıyor (`additivity_error` = 0,0).

**2. Güven aralığı**

- Çapraz konformal tahmin: eğitim katı 5 kata bölünüp dışarıda kalan tahminlerden mutlak artıklar toplanıyor; dağılım varsayımı yok.
- Segment bazlı genişlik (dörttebirlik dilimler) + ampirik nadirlik payı (×1,32, üst sınır ×2,0).
- Mantıksızlık korumaları: alt sınır 150.000 TL'nin altına inmiyor, aralık tahminin %150'sinden geniş olamıyor, ters aralık üretilmiyor.
- **Doğrulama:** 6 uç senaryoda (görülmemiş marka, tüm teknik alanlar eksik, 900.000 km, lüks S 500, en ucuz makul araç) tüm sınırlar geçerli.
- **Ampirik kapsama (v2, test seti 39.575 satır):** istenen %80 → gerçekleşen **%80,49**.

**3. Hiperparametre optimizasyonu**

- `RandomizedSearchCV`, 14 aday × 5 kat, pipeline üzerinde (sızıntı yok).
- Seçim yalnızca `cv_rmse_mean` üzerinden; test seti aramada kullanılmadı.
- v1 aynı protokolle yeniden ölçüldü (CV RMSE 173.921 — referans 173.930 ile 9 TL fark), karşılaştırmanın aynı kutu üzerinde olduğu kanıtlandı.

| Sürüm | Test RMSE | Test MAE | Test R² | CV RMSE | CV std | CV R² |
|---|---|---|---|---|---|---|
| v1 | 158.779 | 79.262 | 0,9721 | 173.921 | ±11.203 | 0,9673 |
| **v2** | **157.987** | **78.386** | **0,9724** | **172.329** | ±11.719 | **0,9679** |
| Fark | −793 (−%0,50) | −876 | +0,0003 | −1.592 (−%0,92) | — | +0,0006 |

Kazanç mütevazı ama **CV ve test aynı yönde**; tek bir şanslı bölünmenin ürünü değil. `reg_lambda` 1,0 → 8,0 çıkması, aramanın yüksek kardinaliteli `TargetEncoder` sütunlarına karşı düzenlileştirmeyi güçlendirdiğini gösteriyor.

**Ek not:** `shap` kurulurken `pip` bağımlılık çözücüsü `numpy`'yi 2.4.6'ya yükseltti ve projenin kilitli sürümünü (1.26.4) bozdu. `numpy==1.26.4` ve `shap==0.46.0` birlikte sabitlenerek geri alındı; tüm yığın (pandas 2.3.3, sklearn 1.7.2, LightGBM 4.7.0) yeniden doğrulandı.

---

### 13 Kasım 2026, Saat 15:20 — Faz 2.2: Gerçek Veri Adaptörü ve LightGBM Modeli Tamamlandı

Faz 2.1'in EDA bulguları doğrudan uygulanarak TÜBİTAK veri seti modellemeye hazır hâle getirilmiş ve ilk gerçek veri modeli eğitilmiştir.

**Üretilen dosyalar**

| Dosya | İçerik |
|---|---|
| `ml/data_adapter.py` | Kaynak şema → proje şeması eşleştirici, iş kuralları, özellik mühendisliği ve sızıntısız ön işleme pipeline'ı |
| `ml/train_real.py` | Gerçek veri üzerinde LightGBM eğitimi (`python -m ml.train_real`) |
| `models/lgbm_real_v1.joblib` | Eğitilmiş model (pipeline'ın tamamı; ham alanlarla çalışır) |
| `models/preprocessor_real_v1.joblib` | Ön işleme dönüştürücüsü (SHAP için ayrı erişim) |
| `models/lgbm_real_v1_metrics.json` | Temizleme raporu, bölünme boyutları ve tüm metrikler |

**Veri temizliği — ölçülen eleme oranları**

| Adım | Kayıt | Oran |
|---|---|---|
| Ham veri | 202.282 | %100 |
| Tam tekrar eleme | 329 | %0,16 |
| İş kuralları (fiyat / yıl / km / kimlik / ikinci el) | 4.076 | %2,02 |
| **Temiz veri** | **197.873** | **%97,82** |

İş kurallarının kırılımı: fiyat aralığı dışı 3.741, eksik fiyat 1, yıl aralığı dışı 1, km aralığı dışı 354, eksik marka/model 2, sıfır araç 111.

**Uygulanan kararlar**

- **Emsal IQR filtresi varsayılan olarak KAPALI** (`enable_peer_iqr: bool = False`). Faz 1'in kendi parametreleriyle (2,5×IQR, min. 8 gözlem) gerçek veride yalnızca **%0,95** satır eliyor — ölçüm gürültüsü düzeyinde. Mekanizma korunmuş, `--enable-peer-iqr` ile açılabilir.
- **`UstModel` model kimliği olarak kullanıldı** (544 benzersiz değer, TargetEncoder). Ham `Model` sütunu aslında motor hacmi metni taşıyor.
- **`Model` + `AltModel` birleştirilerek `equipment` donanım metni üretildi** (~4.700 benzersiz değer, TargetEncoder). Örnek: `"1.5 dCi Touch"`.
- **`MotorHacmi` kurtarması:** 6.201 eksik değerin **3.699'u** aracın kendi `Model` metninden regex ile (`1.6`, `1,4 TSi`) dolduruldu. Kalan **2.238** değer bilinçli olarak NaN bırakıldı; eğitim katında pipeline'ın medyan imputer'ı tarafından yalnızca eğitim verisinden öğrenilerek doldurulur.
- **`Otv`, `Takas`, `Plaka`, `Ilce`, `Tarih` özellik setine alınmadı.** `Otv` fiyatın bileşeni olduğu için hedef sızıntısı yaratır; diğerleri aracın değil ilanın özelliğidir.
- **`AgirHasarKaydi` iki sütuna ayrıldı:** `damage_record` (Var=1) ve `damage_unspecified` (Belirtilmemiş=1). "Belirtilmemiş" bilgi yokluğudur, "hasar yok" değildir.

**Model ve metrikler**

Protokol Faz 1 ile aynıdır: tek ve aynı eğitim/test bölünmesi (%80/%20, `random_state=42`), 5 katlı `KFold`, ön işleme yalnızca eğitim katında `fit`.

| Metrik | Test | 5 katlı CV |
|---|---|---|
| RMSE | 158.779 TL | 173.930 ± 11.191 TL |
| MAE | 79.262 TL | 81.175 TL |
| R² | 0,9721 | 0,9673 ± 0,0037 |

Eğitim 158.298, test 39.575 satır üzerinde yapılmıştır. Eğitim süresi 13,5 sn.

**Doğrulama**

- Artefaktlar yeniden yüklenip ham alanlarla test edildi: VW Golf 2021/60.000 km → 1.642.599 TL; 2005 model 500.000 km → 503.387 TL; eğitimde görülmemiş marka (Tesla) ve tümüyle eksik teknik alanlar → çökme yok, `handle_unknown="ignore"` devrede.
- Marka duyarlılığı doğrulandı (Fiat 1.303.000 TL ↔ Mercedes-Benz 1.889.000 TL, aynı diğer özelliklerle).
- Sızıntı kontrolü: ön işleme yalnızca eğitim katında `fit` ediliyor; CV her katta pipeline'ı yeniden kuruyor. Temizlik (iş kuralları) bölünmeden önce çalışır ve yalnızca satır çıkarır — hiçbir hedef istatistiği modele taşınmaz.

---

### 13 Kasım 2026, Saat 14:41 — Faz 2.1: TÜBİTAK 2209-A Gerçek Veri Seti Entegrasyonu ve EDA Tamamlandı

Faz 1'de sentetik olarak üretilen ilan verisinin yerine, TÜBİTAK 2209-A programı kapsamında derlenen gerçek ikinci el araç veri seti (`tambiyusuf/car-market-analysis-tubitak`) entegre edilmiş ve modellemeye uygunluğu niceliksel olarak değerlendirilmiştir. Bu adımda **yalnızca keşifsel veri analizi (EDA) ve şema uyum incelemesi** gerçekleştirilmiş; veri adaptörü, ön işleme kalibrasyonu ve model eğitimi Adım 2.2'ye bırakılmıştır.

**Üretilen dosyalar**

| Dosya | İçerik |
|---|---|
| `ml/eda_tubitak.py` | Tekrarlanabilir EDA betiği (`python -m ml.eda_tubitak`); raporu otomatik üretir |
| `reports/faz2_tubitak_eda_raporu.md` | 12 bölümlük EDA raporu; sütun profili, şema eşleştirmesi ve eylem planı |

**Temel bulgular**

- **Ölçek:** 202.282 ilan × 25 sütun (Faz 1 sentetik verisine kıyasla ≈33 kat). Ham dosyalar `data/raw/*` kuralı gereği depoya dâhil edilmemiştir.
- **Hedef değişken:** Ham fiyat aşırı sağa çarpık (çarpıklık = 134,65); `log1p` dönüşümü sonrası çarpıklık **0,20**'ye inmektedir. Bu, Adım 2.2'de log-hedef regresyonunu istatistiksel olarak gerekçelendirir.
- **Kritik eksiklik:** Faz 1 şemasının açıklanabilirlik omurgası olan `painted_parts` ve `changed_parts` alanları veri setinde **bulunmamaktadır**. Tek hasar göstergesi üç kategorili `AgirHasarKaydi` sütunudur (Yok %48,68 / Belirtilmemiş %47,95 / Var %3,37). SHAP çözünürlüğünün bu alanda düşeceği kayda geçirilmiştir.
- **Kardinalite artışı:** `config.py` sabit listeleri gerçek veriyle uyuşmamaktadır — marka 18 → 44, şehir 15 → 82, renk 8 → 19, üst model 20 → 544. Ayrıca `Benzin&LPG`, `Bayiden`/`Galeriden` ve `Pickup` gibi yeni kategoriler mevcuttur.
- **Veri kalitesi:** 329 tam tekrar (%0,16); `Km` alanında 1e8 mertebesinde fiziksel olarak imkânsız değerler; 1969 model araçlar (Faz 1'in 1985 sınırını ihlal eder); `Otv` sütunu hedef sızıntısı riski taşıdığından özellik setine alınmamalıdır.
- **İş kuralları:** Faz 1 sınırları birlikte uygulandığında 4.285 kayıt (%2,12) elenmekte, 197.997 kayıt kalmaktadır — eleme oranı kabul edilebilir düzeydedir.
- **Hazır bölünmeler:** Kaynak projenin kronolojik `train/val/test` dosyaları (134.409 / 28.802 / 28.803 = 192.014 satır) incelenmiş, kümeler arasında fiyat medyanı ve yıl ortalaması bakımından denge doğrulanmıştır. Projemizde rastgele bölme kullanıldığından bu metodolojik fark karşılaştırmalarda dikkate alınmalıdır.

**Doğrulama**

- `ml/eda_tubitak.py` sözdizimi ve `main()` girişi doğrulandı; betik raporu uçtan uca üretmektedir.
- `git check-ignore` ile `data/raw/tubitak/` altındaki tüm ham dosyaların (≈136 MB) `.gitignore` kapsamında olduğu teyit edildi.

**Sonraki adım (Faz 2.2):** `ml/data_adapter.py` ile sütun eşleştirmesi ve kategorik normalizasyon, `config.py` şemasının gerçek veriye göre güncellenmesi, log-hedef üzerinde üç modelin yeniden eğitimi ve emsal IQR filtresinin gerçek veriye kalibrasyonu.

---

### 13 Kasım 2026, Saat 02:36 — Faz 1 Tamamlandı

Faz 1 kapsamında proje iskeleti kurulmuş, sentetik ilan verisi üreteci yazılmış, veri sızıntısını önleyen ön işleme pipeline'ı inşa edilmiş ve üç baseline model aynı protokol altında eğitilip karşılaştırılmıştır. Aşağıda yapılan işlemler, karşılaşılan hatalar ve nihai metrikler sırasıyla kaydedilmiştir.

#### 1. Tasarım kısıtlarının belirlenmesi

- Arayüz kısıtları Faz 3'e (frontend) ertelendi ancak şimdiden Bölüm 12'de belgelendi; amaç, arayüzü sonradan "düzeltmek" yerine doğrudan doğru kısıtlarla başlatmaktır.
- Şablon görünümlü tasarım kalıpları dışlandı: mor/indigo gradyan yasağı, Inter/Roboto yasağı, JetBrains Mono zorunluluğu (sayısal veriler için), `#F8F9FA` zemin + `#E2E8F0` çerçeve, tek otoriter vurgu rengi, split workspace düzeni.
- Öncelik sırası erişilebilirlik → dokunma hedefleri → performans → stil → yerleşim → tipografi/renk olarak sabitlendi; veri yoğun panel için yüksek bilgi yoğunluğu uygun bulundu.
- Bu ürünün **Operate** (kullanım odaklı) bir arayüz olduğu belirlendi: hırs, gösterişte değil **hassasiyet ve ölçülülükte** tezahür etmeli.

#### 2. Dizin iskeletinin kurulması

- `data/raw/`, `data/processed/`, `ml/artifacts/`, `backend/routers/`, `backend/db/`, `frontend/src/` dizinleri oluşturuldu.
- Git'in boş dizinleri izlememesi nedeniyle `data/raw/.gitkeep`, `data/processed/.gitkeep`, `ml/artifacts/.gitkeep` eklendi.

#### 3. `.gitignore` yapılandırması

- **Veri:** `data/raw/*` ve `data/processed/*` hariç tutuldu (`.gitkeep` istisnasıyla). Ham veri lisans/telif nedeniyle, işlenmiş veri ise yeniden üretilebilir olduğu için depolanmaz.
- **Model artefaktları:** `ml/artifacts/*` hariç tutuldu — `.joblib` dosyaları büyük ve kütüphane sürümüne bağımlıdır.
- **Python:** `__pycache__/`, `*.py[cod]`, `.venv/`, `.pytest_cache/`, `.ruff_cache/`, `.ipynb_checkpoints/` vb.
- **Veritabanı/log:** `*.db`, `*.sqlite`, `*.log`.
- **Frontend:** `node_modules/`, `frontend/dist/`, `frontend/.vite/`.
- **Sırlar:** `.env`, `.env.*` (`.env.example` istisnasıyla).
- **Doğrulama:** `git status` ile `data/` ve `artifacts/` içeriğinin kapsam dışı kaldığı teyit edildi.

#### 4. `requirements.txt`

- Sürümler, geliştirme ortamında **fiilen doğrulanan** değerlerle kilitlendi: `pandas==2.3.3`, `numpy==1.26.4`, `scikit-learn==1.7.2`, `joblib==1.5.2`, `fastapi==0.128.8`, `uvicorn[standard]==0.31.1`, `pydantic==2.12.5`.
- LightGBM ve XGBoost aralık olarak tanımlandı (`>=4.6.0,<5.0.0` / `>=2.1.0,<4.0.0`) ve kurulumda **LightGBM 4.7.0**, **XGBoost 3.4.1** sürümleri doğrulandı.
- SHAP, SQLAlchemy, pytest ve ruff Faz 2/3 için şimdiden eklendi.

#### 5. `ml/config.py` — tek doğruluk kaynağı

- Tüm yollar (`PROJECT_ROOT` üzerinden türetilmiş), eğitim ayarları (`RANDOM_STATE=42`, `TEST_SIZE=0.20`, `CV_FOLDS=5`), hedef sütun ve kategori seviyeleri tek modülde toplandı.
- Özellikler üç gruba ayrıldı: `NUMERIC_FEATURES` (7), `LOW_CARDINALITY_FEATURES` (7), `HIGH_CARDINALITY_FEATURES` (`model`).
- 4 türetilmiş özellik `ENGINEERED_FEATURES` altında tanımlandı; `MODEL_NUMERIC_FEATURES` bunların birleşimidir.
- **Gerekçe:** Şemanın eğitim, API ve arayüzde ayrı ayrı tanımlanması, kaçınılmaz olarak **eğitim–çıkarım şeması kaymasına** yol açar. Bu tür kayma sessizdir — model hata vermez, yalnızca yanlış tahmin üretir.

#### 6. `ml/simulate_data.py` — sentetik veri üreteci

- Çarpımsal faktör modeli kuruldu: `TABAN (1.150.000 TL) × marka × model × yaş × km × yakıt × şanzıman × gövde × renk × şehir × satıcı × cezalar × donanım × gürültü`.
- Yaş etkisi `0.905^yaş` (taban %22), km etkisi km başına `9×10⁻⁷` (taban %55), hasar kaydı ek %6, boyanan parça %1,4, değişen parça %3,4 ceza olarak tanımlandı.
- Piyasa gürültüsü `lognormal(0, 0.075)` ile modellendi.
- **Bağımlılıklar kuruldu:** hasar kaydı olasılığı yaşla (`0.07 + 0.011×yaş`), kilometre araç yaşıyla ilişkilendirildi.
- **Gerçekçilik kısıtları:** marka–model eşlemesi, model–gövde tipi eşlemesi ve model–motor hacmi aralığı zorlandı (bkz. 13 Kasım düzeltmesi, madde 9).
- Kasıtlı veri kalitesi problemleri enjekte edildi: eksik teknik alanlar (%2), uçuk fiyat (×8–25), anlamsız düşük fiyat, tekrarlanan ilanlar (%1,5).
- CLI arayüzü eklendi: `--rows`, `--seed`, `--output`.

#### 7. `ml/preprocessing.py` — ön işleme pipeline'ı

- `add_engineered_features()`: `vehicle_age`, `km_per_year`, `has_damage_record`, `power_per_liter`. Elektrikli araçlarda `cc=0` bölme hatası nötr değerle engellendi.
- `clean_listings()`: 7 adımlı temizlik (metin normalizasyonu → tekrar kaldırma → hedef filtreleme → fiziksel sınırlar → iş kuralı doldurma → emsal filtresi → özellik mühendisliği).
- `build_preprocessor(scale_numeric)`: üç dallı `ColumnTransformer` — `num` (imputer → opsiyonel scaler), `cat_low` (imputer → OHE), `cat_high` (imputer → TargetEncoder).
- **`TargetEncoder`** için `cv=5`, `smooth="auto"`, `target_type="continuous"` ayarlandı; out-of-fold kodlama ile sızıntı engellendi.
- **`handle_unknown="ignore"`** ile eğitimde görülmemiş kategorilerin çökme yerine sıfır vektörü üretmesi sağlandı.
- `split_features_target()`: log dönüşümü **bilinçli olarak uygulanmadı** gerekçesiyle belgelendi (metriklerin TL cinsinden raporlanması zorunluluğu).

#### 8. `ml/train.py` — eğitim ve karşılaştırma

- `ModelResult` dataclass'ı ile metrikler tiplendirildi; `as_dict()` ile JSON/CSV çıktısına hazır hâle getirildi.
- Üç model builder: `build_ridge()`, `build_lightgbm()`, `build_xgboost()`.
- **Karşılaştırma adaleti:** tüm modeller için **tek bir `KFold` nesnesi** paylaşıldı.
- `evaluate_model()`: fit süresi, test RMSE/MAE/R² ve 5 katlı CV RMSE/MAE/R² hesaplandı.
- **Model seçimi `cv_rmse_mean` üzerinden**, test metrikleri yalnızca raporlama amaçlı — test setinin "harcanmasını" önlemek için.
- Artefakt kaydı: pipeline'ın **tamamı** `best_model.joblib` olarak kaydedildi (API'nin ham alanlarla çalışabilmesi için).
- `--regenerate` ve `--models` CLI seçenekleri eklendi.

#### 9. Karşılaşılan hata: sentetik veride tutarsız araç kombinasyonları

- **Belirti:** İlk smoke testte "Volkswagen Golf **Sedan**" gibi fiziksel olarak var olmayan bir kayıt görüldü. Nedeni: `body_type` bağımsız olarak örnekleniyordu.
- **Etki:** Model, gerçek dünyada bulunmayan kombinasyonları öğrenir; gerçek veriye geçişte performans düşer.
- **Çözüm:** `MODEL_BODY_TYPES` sözlüğü eklendi; her model kendi geçerli gövde tiplerinden seçilir (Golf → yalnızca Hatchback, A4 → yalnızca Sedan, C Serisi → Sedan/Coupe).
- **Doğrulama:** `--regenerate` sonrası tutarsız kombinasyon kalmadı.

#### 10. Karşılaşılan hata: uçuk fiyatlı kayıtların temizlikten geçmesi

- **Belirti:** İlk eğitimde test RMSE = 333.249 TL, MAE = 177.187 TL, **oran 1,88**; CV std ±71.473 TL. İkinci denemede test RMSE 242.010 TL, MAE 81.053 TL, **oran 2,99** — tutarsız.
- **Teşhis:** RMSE'nin MAE'ye oranı 1,1–1,5 aralığında olmalıdır. 3,0 değeri, az sayıda kaydın kareli hatayı domine ettiğini gösterir. Emsal medyanına göre **22 katı** fiyatlı kayıtlar (ör. 7,66 milyon TL'lik *Skoda Octavia 2007*) temizlikten geçmişti.
- **Kök neden:** Fiyat yalnızca **global** bir aralıkla (`150 bin – 12 milyon TL`) filtreleniyordu. Global eşik bağlamı ayırt edemez: 400.000 TL bir Duster için normal, bir C Serisi için hatasızdır.
- **Çözüm (1. deneme — yetersiz):** Emsal grubu (`marka+model+yıl`) içinde log-fiyat üzerinden `medyan ± 2,5×IQR` filtresi eklendi. Sonuç: yalnızca 4 kayıt çıkarıldı; metrikler **altı haneye kadar birebir aynı** kaldı.
- **İkinci kök neden:** Filtre sessizce hiçbir şey yapmıyordu. İki ayrı kusur tespit edildi:
  1. `Series.map` çok sütunlu (tuple) anahtarlarda `NaN` döndürüyordu — sınırlar satırlara eşlenemiyordu.
  2. Seviyeler **OR** ile birleştiriliyordu; bu, her satırın en kaba seviyenin (marka) geniş aralığından geçip filtreyi atlamasına izin veriyordu.
- **Çözüm (2. deneme — nihai):** Filtre `_peer_bounds()` + hiyerarşik atama olarak yeniden yazıldı:
  - Sınırlar `groupby` + `reindex` ile satırlara eşlendi (tuple `map` sorunu ortadan kalktı).
  - Her satır **tam olarak bir** seviyeye atanır: `marka+model+yıl` → `marka+model` → `marka` (her biri için minimum 8 gözlem koşulu).
  - Seviyeler OR ile birleştirilmez; kararı yalnızca atanan seviye verir.
  - Hiçbir seviyede yeterli emsal yoksa kayıt, global aralıktan geçtiği için korunur.
- **Sonuç:** 196 kayıt çıkarıldı; maksimum fiyat 7.661.223 → 4.145.000 TL; LightGBM test RMSE 242.010 → **112.395 TL** (%54 iyileşme); RMSE/MAE oranı 2,99 → **1,46**; CV std ±91.388 → **±23.494 TL**.

#### 11. Nihai baseline metrikleri (Faz 1 çıktısı)

`random_state=42`, 5 katlı CV, 4.629 eğitim / 1.158 test satırı:

| Model | Test RMSE (TL) | Test MAE (TL) | Test R² | CV RMSE (TL) | CV std | CV R² | Süre (sn) |
|---|---|---|---|---|---|---|---|
| **LightGBM** ✅ | **112.395** | **77.053** | **0,9660** | **122.091** | ±23.494 | **0,9589** | 0,76 |
| XGBoost | 115.825 | 78.653 | 0,9639 | 123.091 | ±22.827 | 0,9583 | 0,83 |
| Ridge | 223.098 | 159.141 | 0,8661 | 232.254 | ±19.638 | 0,8534 | 0,02 |

**Veri seti özeti:** 6.090 ham → 5.787 temiz satır (%5,0 çıkarıldı); 18 marka, 20 model, 2006–2025 model yılı; medyan fiyat 860.000 TL, ortalama 975.901 TL; hasar kaydı oranı %9,7.

#### 12. Smoke test (çıkarım doğrulaması)

Kaydedilen `best_model.joblib` yeniden yüklenip **ham alanlarla** test edildi:

| Senaryo | Tahmin | Değerlendirme |
|---|---|---|
| VW Golf 2021, 48.000 km, Dizel/Otomatik, hasarsız | 1.284.336 TL | Beklenen yüksek değer ✓ |
| Dacia Duster 2015, 210.000 km, 3 boya + 1 değişen, hasarlı | 255.716 TL | Cezaların birikimi doğru yansımış ✓ |
| Tesla Model Y 2023 (eğitimde **görülmemiş marka**) | 1.559.247 TL | Çökme yok; `handle_unknown="ignore"` devrede ✓ |

#### 13. Yapılandırma ve doğrulama

- `git init` ile depo başlatıldı; `.gitignore` davranışı doğrulandı — `data/`, `ml/artifacts/` ve `__pycache__/` kapsam dışında, `.gitkeep` dosyaları izleniyor.
- `ruff` kurulu olmadığından statik analiz adımı **çalıştırılamadı**; Faz 2'de eklenecektir.
- **Bilinen eksik:** GitHub CLI (`gh`) bu makinede kurulu değil ve `GH_TOKEN`/`GITHUB_TOKEN` ortam değişkeni tanımlı değil. Git kimlik bilgisi yöneticisi (`manager`) mevcut ancak `git push` öncesi kimlik doğrulama gerekiyor. Bu nedenle Faz 1 commit'i **yerel olarak** tamamlandı; uzak depo bağlantısı Faz 1'in devamı olarak yapılacaktır.

#### 14. Faz 1 çıktıları (özet)

- ✅ Çalışan uçtan uca eğitim hattı (`python -m ml.train`)
- ✅ Sızıntısız ön işleme pipeline'ı (split → fit → transform sırası)
- ✅ Hiyerarşik IQR tabanlı emsal aykırı değer filtresi
- ✅ Üç modelin adil karşılaştırması (aynı split, aynı KFold)
- ✅ Ham alanlarla çalışan, yeniden yüklenebilir model artefaktı
- ✅ Karşılaştırma tablosu (`model_comparison.csv`) ve metrik özeti (`model_metrics.json`)
- ✅ Kapsamlı README ve bu geliştirme günlüğü

#### 15. Faz 2 için açık maddeler

1. **SHAP açıklama modülü** — `ColumnTransformer` çıktısındaki özellik adlarının orijinal sütunlara geri eşlenmesi gerekiyor (OHE sonrası isimler `brand_Audi` biçiminde genişliyor).
2. **Güven aralığı** — quantile regresyon veya konformal tahmin (conformal prediction) ile değerleme bandı.
3. **Emsal filtresinin eğitim katına taşınması** — Bölüm 13, madde 2'de belirtilen metodolojik iyileştirme.
4. **Hiperparametre optimizasyonu** — `RandomizedSearchCV` veya Optuna.
5. **Log-hedef regresyonunun karşılaştırılması.**
6. **Gerçek veri entegrasyonu** — şema `config.py`'de sabitlendiği için yalnızca üreteç değiştirilecek.
7. **`ruff` / `pytest` kurulumu** ve statik analiz.

---

*Son güncelleme: 13 Kasım 2026, 17:30 — Faz 3 tamamlandı (FastAPI servisi, SQLite, kimlik doğrulama, ilan ve fırsat uç noktaları).*## 18. Yol Haritası

| Faz | Kapsam | Durum |
|---|---|---|
| **1** | Proje iskeleti, sentetik veri, sızıntısız pipeline, baseline modeller, README | **Tamamlandı** |
| **2.1** | TÜBİTAK 2209-A gerçek veri seti entegrasyonu ve EDA | **Tamamlandı** |
| **2.2** | `ml/data_adapter.py`, gerçek veride iş kuralları ve LightGBM modeli (`models/`) | **Tamamlandı** |
| **2.3** | SHAP açıklama modülü, güven aralığı (konformal), hiperparametre optimizasyonu ve v1/v2 karşılaştırması | **Tamamlandı** |
| **3** | FastAPI servisi, SQLite katmanı, kimlik doğrulama (JWT + Google), değerleme/what-if/emsal/ilan/favori uç noktaları, API testleri | **Tamamlandı** |
| **4** | React + Vite arayüzü: split workspace, değerleme raporu, ilan oluşturma ve fiyat koçu, fırsat panosu, kaydedilenler, kıyaslama | **Tamamlandı** |
| 5 | Docker, dağıtım, tez dokümantasyonu | Planlandı |

---


