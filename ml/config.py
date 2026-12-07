"""Proje genelinde paylaşılan sabitler, yollar ve veri şeması.

Bu modül tek doğruluk kaynağıdır (single source of truth): ham veri üretimi,
ön işleme pipeline'ı ve eğitim betiği aynı şemayı buradan okur.
"""

from __future__ import annotations

from pathlib import Path

# ---------------------------------------------------------------------------
# Yollar
# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_RAW_DIR = PROJECT_ROOT / "data" / "raw"
DATA_PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
ARTIFACTS_DIR = PROJECT_ROOT / "ml" / "artifacts"

RAW_DATASET_PATH = DATA_RAW_DIR / "listings_raw.csv"
PROCESSED_DATASET_PATH = DATA_PROCESSED_DIR / "listings_clean.csv"

METRICS_JSON_PATH = ARTIFACTS_DIR / "model_metrics.json"
COMPARISON_CSV_PATH = ARTIFACTS_DIR / "model_comparison.csv"
BEST_MODEL_PATH = ARTIFACTS_DIR / "best_model.joblib"

# ---------------------------------------------------------------------------
# Eğitim ayarları
# ---------------------------------------------------------------------------
RANDOM_STATE = 42
TEST_SIZE = 0.20
CV_FOLDS = 5

# Simülasyon ayarları
N_SAMPLES = 6_000
REFERENCE_YEAR = 2025  # Fiyatlar bu yıla göre hesaplanır

TARGET_COLUMN = "price"

# ---------------------------------------------------------------------------
# Veri şeması
# ---------------------------------------------------------------------------
# Model girişinde kullanılan sütunlar (hedef ve serbest metin alanları hariç).
NUMERIC_FEATURES = [
    "model_year",
    "km",
    "engine_cc",
    "engine_power_hp",
    "painted_parts",
    "changed_parts",
    "damage_record",
]

# Düşük kardinaliteli (az sayıda benzersiz değer) kategorik sütunlar -> OneHotEncoder
LOW_CARDINALITY_FEATURES = [
    "brand",
    "fuel_type",
    "transmission",
    "body_type",
    "color",
    "city",
    "seller_type",
]

# Yüksek kardinaliteli kategorik sütunlar -> TargetEncoder
HIGH_CARDINALITY_FEATURES = ["model"]

CATEGORICAL_FEATURES = LOW_CARDINALITY_FEATURES + HIGH_CARDINALITY_FEATURES

# Özellik mühendisliği ile türetilen sütunlar; eğitim sırasında hesaplanır,
# böylece ham veride saklanmaz ve API katmanı aynı fonksiyonu yeniden kullanır.
ENGINEERED_FEATURES = [
    "vehicle_age",
    "km_per_year",
    "has_damage_record",
    "power_per_liter",
]

# Pipeline'a giren tüm nümerik sütunlar
MODEL_NUMERIC_FEATURES = NUMERIC_FEATURES + ENGINEERED_FEATURES

# Kategori seviyeleri: TargetEncoder'ın eğitim verisinden bağımsız, sabit
# bir sözlükle çalışmasını sağlar. Bu sayede yeniden üretilebilirlik korunur
# ve tanımsız değerler transform sırasında güvenli biçimde ele alınır.
BRANDS = [
    "Audi",
    "BMW",
    "Citroen",
    "Dacia",
    "Fiat",
    "Ford",
    "Honda",
    "Hyundai",
    "Kia",
    "Mercedes",
    "Nissan",
    "Opel",
    "Peugeot",
    "Renault",
    "Seat",
    "Skoda",
    "Toyota",
    "Volkswagen",
]

MODELS = [
    "A4",
    "C Serisi",
    "3 Serisi",
    "C3",
    "Duster",
    "Egea",
    "Focus",
    "Civic",
    "i20",
    "Ceed",
    "Qashqai",
    "Corsa",
    "208",
    "Clio",
    "Megane",
    "Leon",
    "Octavia",
    "Corolla",
    "Golf",
    "Polo",
]

FUEL_TYPES = ["Benzin", "Dizel", "Hibrit", "Elektrik"]
TRANSMISSIONS = ["Manuel", "Otomatik", "Yarı Otomatik"]
BODY_TYPES = ["Sedan", "Hatchback", "SUV", "Station Wagon", "MPV", "Coupe"]
COLORS = [
    "Beyaz",
    "Siyah",
    "Gri",
    "Gümüş",
    "Mavi",
    "Kırmızı",
    "Lacivert",
    "Yeşil",
]
CITIES = [
    "İstanbul",
    "Ankara",
    "İzmir",
    "Bursa",
    "Antalya",
    "Kocaeli",
    "Adana",
    "Konya",
    "Gaziantep",
    "Eskişehir",
    "Samsun",
    "Trabzon",
    "Kayseri",
    "Denizli",
    "Mersin",
]
SELLER_TYPES = ["Galeri", "Sahibinden"]

# ---------------------------------------------------------------------------
# Faz 2.2 — Gerçek veri (TÜBİTAK 2209-A) şeması
# ---------------------------------------------------------------------------
# Aşağıdaki sabitler Faz 1'in sentetik şemasını DEĞİŞTİRMEZ; gerçek veri
# hattı kendi şemasını burada tanımlar. Böylece Faz 1 betikleri
# (simulate_data.py, train.py) aynen çalışmaya devam eder.

TUBITAK_DIR = DATA_RAW_DIR / "tubitak"
TUBITAK_RAW_PATH = TUBITAK_DIR / "arac_veriseti.csv"

# Üretim artefaktları (Faz 2.2): eğitim çıktıları ml/artifacts/ yerine kök
# dizindeki models/ altında tutulur; backend bu yolları doğrudan yükleyecek.
MODELS_DIR = PROJECT_ROOT / "models"
REAL_MODEL_PATH = MODELS_DIR / "lgbm_real_v1.joblib"
REAL_PREPROCESSOR_PATH = MODELS_DIR / "preprocessor_real_v1.joblib"
REAL_METRICS_PATH = MODELS_DIR / "lgbm_real_v1_metrics.json"

# Faz 2.3: hiperparametre optimizasyonuyla üretilen v2 artefaktları. Aynı veri,
# aynı bölünme ve aynı CV protokolü kullanıldığı için v1 ile doğrudan
# karşılaştırılabilir. Üretimde varsayılan olarak v2 kullanılır.
V2_MODEL_PATH = MODELS_DIR / "lgbm_real_v2.joblib"
V2_PREPROCESSOR_PATH = MODELS_DIR / "preprocessor_real_v2.joblib"
V2_METRICS_PATH = MODELS_DIR / "lgbm_real_v2_metrics.json"
COMPARISON_V1_V2_PATH = MODELS_DIR / "model_comparison_v1_v2.json"

# Faz 2.3: güven aralığı kalibratörü (çapraz konformal artıklar).
INTERVAL_CALIBRATOR_PATH = MODELS_DIR / "interval_calibrator_v2.joblib"

# --- İş kuralları ---------------------------------------------------------
# Sınırlar Faz 2.1 EDA bulgularına göre gerçek dağılıma kalibre edilmiştir.
MIN_REAL_PRICE_TL = 150_000
MAX_REAL_PRICE_TL = 12_000_000
MIN_REAL_MODEL_YEAR = 1970  # 1985 sınırı geçerli klasik araç ilanlarını eliyordu
MAX_REAL_MODEL_YEAR = REFERENCE_YEAR + 1
MAX_REAL_KM = 700_000

# --- Özellik şeması -------------------------------------------------------
REAL_NUMERIC_FEATURES = [
    "model_year",
    "km",
    "engine_cc",
    "engine_power_hp",
    "door_count",
    "damage_record",
    "damage_unspecified",
]

REAL_LOW_CARDINALITY_FEATURES = [
    "brand",
    "fuel_type",
    "transmission",
    "body_type",
    "color",
    "city",
    "seller_type",
    "drive_type",
]

# Yüksek kardinaliteli alanlar: 544 benzersiz UstModel ve ~4.700 benzersiz
# donanım/paket metni. OneHot bu kardinalitede seyrek ve gürültülü bir matris
# üretirdi; hedef kodlama (TargetEncoder) her seviyeyi tek bir sayıya indirir.
REAL_HIGH_CARDINALITY_FEATURES = ["model", "equipment"]

REAL_CATEGORICAL_FEATURES = (
    REAL_LOW_CARDINALITY_FEATURES + REAL_HIGH_CARDINALITY_FEATURES
)

# Ham veride bulunmayan, eğitim sırasında türetilen alanlar.
REAL_ENGINEERED_FEATURES = [
    "vehicle_age",
    "km_per_year",
    "power_per_liter",
    "km_per_age_bucket",
]

REAL_MODEL_NUMERIC_FEATURES = REAL_NUMERIC_FEATURES + REAL_ENGINEERED_FEATURES

# Emsal (peer-group) IQR filtresi gerçek veride %0,97 oranında satır eliyor;
# yani etkisi ölçüm gürültüsü düzeyinde kalıyor. Bu nedenle varsayılan olarak
# KAPALI tutulur ve yalnızca açıkça istenirse çalıştırılır.
ENABLE_PEER_IQR_DEFAULT = False

