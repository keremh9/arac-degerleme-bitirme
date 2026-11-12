"""İkinci el araç ilan verisini simüle eden modül.

Gerçek bir ilan platformundan veri çekilmeden önce pipeline'ı uçtan uca
çalıştırabilmek için, Türkiye ikinci el otomotiv piyasasının bilinen
dinamiklerini (marka/model segmenti, yaş, kilometre, yakıt tipi, hasar kaydı,
satıcı tipi) taklit eden sentetik bir veri seti üretir.

Fiyat, çarpımsal bir faktör modeliyle hesaplanır ve üzerine piyasa gürültüsü
(log-normal) eklenir. Böylece modellerin yakalaması gereken doğrusal olmayan
ilişkiler gerçekçi kalır.

Kullanım:
    python -m ml.simulate_data            # varsayılan 6000 kayıt
    python -m ml.simulate_data --rows 20000 --seed 7
"""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

import numpy as np
import pandas as pd

from ml.config import (
    BODY_TYPES,
    BRANDS,
    CITIES,
    COLORS,
    FUEL_TYPES,
    MODELS,
    N_SAMPLES,
    RAW_DATASET_PATH,
    REFERENCE_YEAR,
    RANDOM_STATE,
    SELLER_TYPES,
    TRANSMISSIONS,
)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Simülasyon katsayıları
# ---------------------------------------------------------------------------
# 2025 itibarıyla kompakt sınıf sıfır aracın yaklaşık liste fiyatı (TL).
BASE_NEW_PRICE_TL = 1_150_000.0

# Marka prestij/sektör çarpanı.
BRAND_TIER: dict[str, float] = {
    "Audi": 1.55,
    "BMW": 1.60,
    "Mercedes": 1.68,
    "Volkswagen": 1.30,
    "Toyota": 1.26,
    "Honda": 1.20,
    "Skoda": 1.15,
    "Nissan": 1.02,
    "Seat": 1.05,
    "Ford": 1.05,
    "Kia": 1.00,
    "Hyundai": 1.00,
    "Peugeot": 0.98,
    "Opel": 0.95,
    "Renault": 0.95,
    "Citroen": 0.92,
    "Fiat": 0.85,
    "Dacia": 0.80,
}

# Model bazlı gövde/segment çarpanı.
MODEL_FACTOR: dict[str, float] = {
    "A4": 1.28,
    "C Serisi": 1.38,
    "3 Serisi": 1.32,
    "C3": 0.84,
    "Duster": 0.94,
    "Egea": 0.90,
    "Focus": 1.05,
    "Civic": 1.15,
    "i20": 0.80,
    "Ceed": 0.95,
    "Qashqai": 1.16,
    "Corsa": 0.84,
    "208": 0.88,
    "Clio": 0.86,
    "Megane": 1.00,
    "Leon": 1.05,
    "Octavia": 1.10,
    "Corolla": 1.12,
    "Golf": 1.16,
    "Polo": 0.90,
}

# Modelin ait olduğu motor hacmi aralığı (cc).
MODEL_ENGINE_RANGE: dict[str, tuple[int, int]] = {
    "i20": (1000, 1600),
    "Corsa": (1000, 1600),
    "Polo": (1000, 1600),
    "Clio": (900, 1500),
    "208": (1000, 1600),
    "C3": (1000, 1600),
    "Egea": (1300, 1600),
    "Focus": (1000, 2000),
    "Golf": (1000, 2000),
    "Leon": (1000, 2000),
    "Octavia": (1000, 2000),
    "Corolla": (1200, 2000),
    "Civic": (1500, 2000),
    "Megane": (1300, 1600),
    "Ceed": (1400, 1600),
    "Duster": (1000, 1500),
    "Qashqai": (1300, 1600),
    "A4": (1600, 3000),
    "3 Serisi": (1600, 3000),
    "C Serisi": (1600, 3000),
}

FUEL_FACTOR: dict[str, float] = {
    "Benzin": 1.00,
    "Dizel": 1.03,
    "Hibrit": 1.12,
    "Elektrik": 1.18,
}

TRANSMISSION_FACTOR: dict[str, float] = {
    "Manuel": 1.00,
    "Otomatik": 1.08,
    "Yarı Otomatik": 1.04,
}

BODY_FACTOR: dict[str, float] = {
    "Sedan": 1.00,
    "Hatchback": 0.96,
    "SUV": 1.15,
    "Station Wagon": 1.02,
    "MPV": 1.05,
    "Coupe": 1.12,
}

COLOR_FACTOR: dict[str, float] = {
    "Beyaz": 1.02,
    "Siyah": 1.01,
    "Gri": 1.00,
    "Gümüş": 0.99,
    "Mavi": 0.99,
    "Lacivert": 0.98,
    "Kırmızı": 0.97,
    "Yeşil": 0.96,
}

CITY_FACTOR: dict[str, float] = {
    "İstanbul": 1.03,
    "Ankara": 1.01,
    "İzmir": 1.01,
    "Bursa": 1.00,
    "Kocaeli": 1.00,
    "Antalya": 1.00,
    "Adana": 0.99,
    "Konya": 0.99,
    "Gaziantep": 0.99,
    "Eskişehir": 0.99,
    "Samsun": 0.99,
    "Kayseri": 0.98,
    "Denizli": 0.98,
    "Mersin": 0.98,
    "Trabzon": 0.98,
}

SELLER_FACTOR: dict[str, float] = {
    "Galeri": 1.03,
    "Sahibinden": 0.99,
}

# Yıllık değer kaybı oranı ve taban (bir araç değerinin %22'sinin altına inmez).
ANNUAL_DEPRECIATION = 0.905
MIN_AGE_FACTOR = 0.22

# Kilometre aşınması: km başına değer kaybı katsayısı ve taban.
KM_PENALTY_PER_KM = 9.0e-7
MIN_KM_FACTOR = 0.55

# Boya/değişen parça cezaları (parça başına).
PAINTED_PART_PENALTY = 0.014
CHANGED_PART_PENALTY = 0.034
MAX_PAINTED_PARTS = 12
MAX_CHANGED_PARTS = 8

# Şasi/hasar kaydı bulunan araçlarda ek iskonto.
DAMAGE_RECORD_PENALTY = 0.06

# Piyasa gürültüsü (log-normal sigma) - ilan fiyatlarındaki pazarlık payı.
MARKET_NOISE_SIGMA = 0.075


def _build_base_price_frame(rng: np.random.Generator, n: int) -> pd.DataFrame:
    """Marka, model ve gövde tipini tutarlı biçimde örnekler."""
    brands = rng.choice(BRANDS, size=n, replace=True)

    # Her marka için yalnızca o markaya ait modeller seçilir -> tutarlılık.
    brand_models: dict[str, list[str]] = {brand: [] for brand in BRANDS}
    for model_name in MODELS:
        # Model adlarından marka eşlemesi katsayı tablosuna göre kurulur.
        owner = _MODEL_OWNER[model_name]
        brand_models.setdefault(owner, []).append(model_name)

    models = np.empty(n, dtype=object)
    for brand in np.unique(brands):
        mask = brands == brand
        candidates = brand_models[brand]
        models[mask] = rng.choice(candidates, size=mask.sum(), replace=True)

    return pd.DataFrame({"brand": brands, "model": models})


# Model -> geçerli gövde tipleri (ilan tutarlılığı için).
MODEL_BODY_TYPES: dict[str, list[str]] = {
    "A4": ["Sedan"],
    "3 Serisi": ["Sedan"],
    "C Serisi": ["Sedan", "Coupe"],
    "C3": ["Hatchback"],
    "Duster": ["SUV"],
    "Egea": ["Sedan", "Hatchback", "Station Wagon"],
    "Focus": ["Hatchback", "Sedan", "Station Wagon"],
    "Civic": ["Sedan", "Hatchback"],
    "i20": ["Hatchback"],
    "Ceed": ["Hatchback", "Station Wagon"],
    "Qashqai": ["SUV"],
    "Corsa": ["Hatchback"],
    "208": ["Hatchback"],
    "Clio": ["Hatchback"],
    "Megane": ["Sedan", "Hatchback", "Station Wagon"],
    "Leon": ["Hatchback"],
    "Octavia": ["Sedan", "Station Wagon"],
    "Corolla": ["Sedan", "Hatchback", "Station Wagon"],
    "Golf": ["Hatchback"],
    "Polo": ["Hatchback"],
}

# Model -> marka eşlemesi (sentetik veri setinde tutarlı marka/model çiftleri).
_MODEL_OWNER: dict[str, str] = {
    "A4": "Audi",
    "3 Serisi": "BMW",
    "C Serisi": "Mercedes",
    "C3": "Citroen",
    "Duster": "Dacia",
    "Egea": "Fiat",
    "Focus": "Ford",
    "Civic": "Honda",
    "i20": "Hyundai",
    "Ceed": "Kia",
    "Qashqai": "Nissan",
    "Corsa": "Opel",
    "208": "Peugeot",
    "Clio": "Renault",
    "Megane": "Renault",
    "Leon": "Seat",
    "Octavia": "Skoda",
    "Corolla": "Toyota",
    "Golf": "Volkswagen",
    "Polo": "Volkswagen",
}


def generate_synthetic_listings(
    n_samples: int = N_SAMPLES,
    seed: int = RANDOM_STATE,
) -> pd.DataFrame:
    """Gerçekçi ikinci el araç ilanları üretir.

    Args:
        n_samples: Üretilecek ilan sayısı.
        seed: Yeniden üretilebilirlik için rastgelelik tohumu.

    Returns:
        Ham veri şemasında bir ``pandas.DataFrame``. Fiyat sütunu hedef
        değişkendir; kirli veri (kopya, eksik değer, uç değer) bilinçli olarak
        dahil edilmiştir ki temizleme adımları anlamlı olsun.
    """
    if n_samples < 1:
        raise ValueError("n_samples en az 1 olmalıdır.")

    rng = np.random.default_rng(seed)

    frame = _build_base_price_frame(rng, n_samples)

    # --- Yıl ve kilometre -------------------------------------------------
    # Araçların çoğu son 15 model yılında; genç araçlarda km beklentisi düşük.
    model_year = rng.choice(
        np.arange(REFERENCE_YEAR - 19, REFERENCE_YEAR + 1),
        size=n_samples,
        p=_model_year_probabilities(REFERENCE_YEAR - 19, REFERENCE_YEAR),
    )
    vehicle_age = REFERENCE_YEAR - model_year

    # Yıllık ortalama 15.000 km + bireysel sapma.
    annual_km_mean = 15_000
    km = rng.normal(annual_km_mean * vehicle_age, 9_000 * np.maximum(vehicle_age, 1) ** 0.6)
    km = np.clip(km, 0, 480_000).round(-2)  # İlanlarda km genelde 100'ün katı yazılır.

    # --- Özellikler -------------------------------------------------------
    fuel_type = rng.choice(FUEL_TYPES, size=n_samples, p=[0.44, 0.36, 0.13, 0.07])
    transmission = rng.choice(TRANSMISSIONS, size=n_samples, p=[0.46, 0.42, 0.12])
    # Gövde tipi modelle uyumlu olmalı: "Golf Sedan" gibi imkânsız kombinasyonlar
    # üretilmemesi için her model kendi geçerli gövde tiplerinden seçilir.
    body_type = np.empty(n_samples, dtype=object)
    for model_name, candidates in MODEL_BODY_TYPES.items():
        mask = (frame["model"] == model_name).to_numpy()
        if mask.any():
            body_type[mask] = rng.choice(candidates, size=mask.sum())
    color = rng.choice(COLORS, size=n_samples, p=[0.34, 0.18, 0.19, 0.11, 0.09, 0.05, 0.03, 0.01])
    city = rng.choice(CITIES, size=n_samples)
    seller_type = rng.choice(SELLER_TYPES, size=n_samples, p=[0.42, 0.58])

    # Hasar kaydı: daha yaşlı ve daha çok km yapmış araçlarda görülme sıklığı artar.
    damage_prob = np.clip(0.07 + 0.011 * vehicle_age, 0.07, 0.34)
    has_damage_record = rng.random(n_samples) < damage_prob

    # Boyanan parça sayısı hasar kaydıyla ilişkili.
    painted_parts = np.where(
        has_damage_record,
        rng.integers(1, MAX_PAINTED_PARTS + 1, n_samples),
        rng.binomial(MAX_PAINTED_PARTS, np.clip(0.05 + 0.012 * vehicle_age, 0.05, 0.35)),
    )
    changed_parts = np.where(
        has_damage_record,
        rng.integers(0, MAX_CHANGED_PARTS + 1, n_samples),
        rng.binomial(MAX_CHANGED_PARTS, np.clip(0.02 + 0.006 * vehicle_age, 0.02, 0.18)),
    )
    damage_record = has_damage_record.astype(int)

    # --- Motor hacmi ve güç ----------------------------------------------
    engine_cc = np.empty(n_samples, dtype=int)
    for model_name, (low, high) in MODEL_ENGINE_RANGE.items():
        mask = (frame["model"] == model_name).to_numpy()
        if mask.any():
            engine_cc[mask] = rng.integers(low, high + 1, mask.sum())

    # Elektrikli araçlarda motor hacmi kavramı yoktur -> 0 olarak işaretlenir.
    engine_cc = np.where(fuel_type == "Elektrik", 0, engine_cc)

    # Güç, motor hacmine ve dolaylı olarak markaya bağlıdır (~70-110 hp/litre).
    hp_per_liter = rng.normal(92, 18, n_samples)
    engine_power_hp = np.where(
        engine_cc > 0,
        engine_cc / 1000.0 * hp_per_liter,
        rng.normal(170, 45, n_samples),  # Elektrikli: batarya gücü
    ).round(-1).astype(int)
    engine_power_hp = np.clip(engine_power_hp, 65, 520)

    # --- Fiyat ------------------------------------------------------------
    brand_tier = frame["brand"].map(BRAND_TIER).to_numpy()
    model_factor = frame["model"].map(MODEL_FACTOR).to_numpy()

    age_factor = np.maximum(MIN_AGE_FACTOR, ANNUAL_DEPRECIATION**vehicle_age)
    km_factor = np.maximum(MIN_KM_FACTOR, 1.0 - KM_PENALTY_PER_KM * km)
    painted_factor = (1.0 - PAINTED_PART_PENALTY) ** painted_parts
    changed_factor = (1.0 - CHANGED_PART_PENALTY) ** changed_parts
    damage_factor = np.where(damage_record == 1, 1.0 - DAMAGE_RECORD_PENALTY, 1.0)

    # Donanım sınıfına bağlı küçük bir "versiyon" etkisi; modellerin açıklaması
    # zor kalan varyansı temsil eder.
    trim_effect = rng.normal(1.0, 0.045, n_samples)

    price = (
        BASE_NEW_PRICE_TL
        * brand_tier
        * model_factor
        * age_factor
        * km_factor
        * pd.Series(fuel_type).map(FUEL_FACTOR).to_numpy()
        * pd.Series(transmission).map(TRANSMISSION_FACTOR).to_numpy()
        * pd.Series(body_type).map(BODY_FACTOR).to_numpy()
        * pd.Series(color).map(COLOR_FACTOR).to_numpy()
        * pd.Series(city).map(CITY_FACTOR).to_numpy()
        * pd.Series(seller_type).map(SELLER_FACTOR).to_numpy()
        * painted_factor
        * changed_factor
        * damage_factor
        * trim_effect
        * rng.lognormal(0.0, MARKET_NOISE_SIGMA, n_samples)
    )
    # İlan fiyatları 1.000 TL'ye yuvarlanır.
    price = (price / 1000).round() * 1000

    listings = pd.DataFrame(
        {
            "listing_id": [f"L{idx:07d}" for idx in range(1, n_samples + 1)],
            "brand": frame["brand"],
            "model": frame["model"],
            "model_year": model_year,
            "km": km,
            "fuel_type": fuel_type,
            "transmission": transmission,
            "body_type": body_type,
            "color": color,
            "city": city,
            "seller_type": seller_type,
            "engine_cc": engine_cc,
            "engine_power_hp": engine_power_hp,
            "painted_parts": painted_parts.astype(int),
            "changed_parts": changed_parts.astype(int),
            "damage_record": damage_record,
            "price": price,
        }
    )

    return _inject_data_quality_issues(listings, rng)


def _model_year_probabilities(min_year: int, max_year: int) -> np.ndarray:
    """Model yılı dağılımı: son yıllar daha yoğun, eski yıllar seyrekleşir."""
    years = np.arange(min_year, max_year + 1)
    age = max_year - years
    weights = 0.55 ** (age / 4.0)
    weights[-1] *= 1.6  # Neredeyse sıfır araçlar ilanda ayrı bir yoğunluk oluşturur
    return weights / weights.sum()


def _inject_data_quality_issues(
    listings: pd.DataFrame,
    rng: np.random.Generator,
    *,
    duplicate_ratio: float = 0.015,
    missing_ratio: float = 0.02,
    outlier_ratio: float = 0.004,
) -> pd.DataFrame:
    """Ham veri setine gerçekçi veri kalitesi problemleri ekler.

    Amaç, ``ml.preprocessing.clean_listings`` fonksiyonunun çözmek zorunda
    olduğu durumları (tekrar eden ilanlar, eksik teknik alanlar, hatalı
    girilmiş uçuk fiyatlar) sentetik veride de temsil etmektir.
    """
    dirty = listings.copy()

    # 1) Eksik teknik alanlar: boya/değişen parça bilgisi sık sık girilmez.
    for column, ratio in (("painted_parts", missing_ratio), ("changed_parts", missing_ratio * 1.6)):
        mask = rng.random(len(dirty)) < ratio
        dirty.loc[mask, column] = np.nan

    # 2) Hatalı fiyat girişleri: kullanıcı fazladan sıfır yazar veya "pazarlık
    #    payı" için fiyatı 1.000 TL gibi anlamsız bir değere çeker.
    n_outliers = max(1, int(len(dirty) * outlier_ratio))
    outlier_idx = rng.choice(len(dirty), size=n_outliers, replace=False)
    split = len(outlier_idx) // 2
    dirty.loc[dirty.index[outlier_idx[:split]], "price"] *= rng.uniform(8, 25)
    dirty.loc[dirty.index[outlier_idx[split:]], "price"] = rng.uniform(30_000, 90_000, len(outlier_idx) - split)

    # 3) Tekrarlanan ilanlar (aynı araç birden fazla kez yüklenmiş).
    n_duplicates = max(1, int(len(dirty) * duplicate_ratio))
    duplicate_rows = dirty.sample(n=n_duplicates, random_state=int(rng.integers(0, 2**31 - 1)))
    dirty = pd.concat([dirty, duplicate_rows], ignore_index=True)

    # 4) Karışık sıra: dosya büyüdükçe eklenen satırlar sonda kalmasın.
    dirty = dirty.sample(frac=1.0, random_state=int(rng.integers(0, 2**31 - 1))).reset_index(drop=True)

    return dirty


def main() -> None:
    parser = argparse.ArgumentParser(description="Sentetik ikinci el araç ilan verisi üretir.")
    parser.add_argument("--rows", type=int, default=N_SAMPLES, help="Üretilecek ilan sayısı")
    parser.add_argument("--seed", type=int, default=RANDOM_STATE, help="Rastgelelik tohumu")
    parser.add_argument(
        "--output",
        type=str,
        default=str(RAW_DATASET_PATH),
        help="Çıktı CSV yolu",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s | %(message)s")

    frame = generate_synthetic_listings(n_samples=args.rows, seed=args.seed)

    target = Path(args.output)
    target.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(target, index=False)

    logger.info("%d satır üretildi -> %s", len(frame), target)
    logger.info("Fiyat aralığı: %.0f - %.0f TL", frame["price"].min(), frame["price"].max())


if __name__ == "__main__":
    main()
