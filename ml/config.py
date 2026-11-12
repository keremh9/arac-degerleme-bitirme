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
