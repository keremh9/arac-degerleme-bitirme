"""Veri temizleme, özellik mühendisliği ve ön işleme pipeline'ı.

Tasarım kararı: tüm dönüştürücüler (``OneHotEncoder``, ``TargetEncoder``,
``StandardScaler``) tek bir ``sklearn.pipeline.Pipeline`` içinde kurulur.
Böylece ``fit`` yalnızca eğitim katmanında çağrılır ve test verisi hiçbir
şekilde ön işleme istatistiklerine sızmaz (data leakage yoktur).
"""

from __future__ import annotations

import logging

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler, TargetEncoder

from ml.config import (
    CATEGORICAL_FEATURES,
    HIGH_CARDINALITY_FEATURES,
    LOW_CARDINALITY_FEATURES,
    MODEL_NUMERIC_FEATURES,
    NUMERIC_FEATURES,
    REFERENCE_YEAR,
    TARGET_COLUMN,
)

logger = logging.getLogger(__name__)

# Fiyat için makul kabul aralığı (TL). Bu aralık dışındaki kayıtlar hatalı
# giriş kabul edilir. Sınırlar veriden bağımsız, iş bilgisiyle belirlenmiştir.
MIN_VALID_PRICE_TL = 150_000
MAX_VALID_PRICE_TL = 12_000_000

# Yaş ve kilometre için fiziksel/ticari sınırlar.
MIN_MODEL_YEAR = REFERENCE_YEAR - 40
MAX_MODEL_YEAR = REFERENCE_YEAR + 1
MAX_KM = 700_000

# Emsal (peer-group) filtresi: aynı marka/model/yıl grubundaki ilanların
# log-fiyat dağılımından IQR yöntemiyle uzaklaşan kayıtlar hatalı giriş kabul
# edilir. Sınır, medyan ± PEER_IQR_MULTIPLIER * IQR olarak hesaplanır.
PEER_IQR_MULTIPLIER = 2.5
MIN_PEER_GROUP_SIZE = 8  # Bu sayıdan küçük gruplarda filtre uygulanmaz.


def add_engineered_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Türetilmiş özellikleri ekler.

    Bu fonksiyon hem eğitim hem de çıkarım (inference) sırasında aynen
    çağrılır; böylece API'nin ürettiği özellik vektörü eğitimdekiyle birebir
    aynı şemaya sahip olur.
    """
    engineered = frame.copy()

    vehicle_age = REFERENCE_YEAR - engineered["model_year"]
    engineered["vehicle_age"] = vehicle_age.clip(lower=0)

    # Kilometre / yaş oranı: aracın ne kadar "yıpratıldığını" gösterir.
    # Yaşı 0 olan araçlarda bölme hatasını önlemek için yaş 1 kabul edilir.
    safe_age = vehicle_age.clip(lower=1)
    engineered["km_per_year"] = engineered["km"] / safe_age

    engineered["has_damage_record"] = (engineered["damage_record"] > 0).astype(int)

    # Litre başına güç: motor verimliliği / donanım seviyesi göstergesi.
    # Elektrikli araçlarda motor hacmi 0 olduğundan nötr değer (0) atanır.
    engine_liters = engineered["engine_cc"].replace(0, np.nan) / 1000.0
    engineered["power_per_liter"] = (engineered["engine_power_hp"] / engine_liters).fillna(0.0)

    return engineered


def _peer_bounds(frame: pd.DataFrame, keys: list[str]) -> tuple[pd.Series, pd.Series, pd.Series]:
    """Verilen gruplama anahtarları için alt/üst fiyat sınırlarını döndürür.

    Sınırlar log-fiyat uzayında, medyan ± k * IQR olarak hesaplanır ve her
    satıra kendi grubunun sınırı eşlenir (reindex ile, satır sırası korunur).
    """
    stats = frame.groupby(keys)[TARGET_COLUMN].agg(
        median=lambda s: np.log(s).median(),
        q1=lambda s: np.log(s).quantile(0.25),
        q3=lambda s: np.log(s).quantile(0.75),
        size="size",
    )
    iqr = (stats["q3"] - stats["q1"]).clip(lower=0.05)  # Tek fiyatlı gruplarda sıfıra bölmeyi önler
    stats["lower"] = stats["median"] - PEER_IQR_MULTIPLIER * iqr
    stats["upper"] = stats["median"] + PEER_IQR_MULTIPLIER * iqr

    row_index = pd.MultiIndex.from_frame(frame[keys]) if len(keys) > 1 else pd.Index(frame[keys[0]])
    aligned = stats.reindex(row_index)

    def _column(name: str) -> pd.Series:
        return pd.Series(aligned[name].to_numpy(), index=frame.index, dtype=float)

    return _column("lower"), _column("upper"), _column("size")


def _remove_peer_outliers(frame: pd.DataFrame) -> pd.DataFrame:
    """Emsal grubuna göre uçuk fiyatlı ilanları ayıklar.

    Global bir fiyat aralığı yeterli değildir: 400.000 TL bir Dacia Duster için
    normal, bir Mercedes C Serisi için hatalı giriştir. Bu nedenle karşılaştırma
    aynı marka-model-model yılı grubu içinde, log-fiyat üzerinden yapılır.
    Log dönüşümü fiyat dağılımının sağa çarpıklığını dengeler; IQR ise
    ortalamaya değil medyana dayandığı için aykırı değerlerden etkilenmez.

    Nadir model/yıl kombinasyonlarında (grup MIN_PEER_GROUP_SIZE'den küçükse)
    IQR güvenilmez olur. Bu satırlar tamamen filtresiz bırakılmaz; sırasıyla
    marka+model ve marka seviyesine düşülür. Her satır için yalnızca ilk
    yeterli büyüklükteki seviye kullanılır - böylece hiçbir satır en kaba
    seviyenin geniş aralığı sayesinde filtreyi atlayamaz.
    """
    log_price = np.log(frame[TARGET_COLUMN])

    levels = [
        ["brand", "model", "model_year"],
        ["brand", "model"],
        ["brand"],
    ]

    keep = pd.Series(False, index=frame.index)  # sonuç: tutulacak satırlar
    unresolved = pd.Series(True, index=frame.index)  # seviye bekleyen satırlar

    for keys in levels:
        if not unresolved.any():
            break

        lower, upper, size = _peer_bounds(frame, keys)

        # Bu seviyede yeterli gözlemi olan satırlar için karar verilir.
        decidable = unresolved & (size >= MIN_PEER_GROUP_SIZE)
        if decidable.any():
            within = log_price.between(lower, upper)
            keep = keep | (decidable & within)
            unresolved = unresolved & ~decidable

    # Hiçbir seviyede yeterli emsal bulunamadıysa kayıt global aralık
    # filtresinden geçtiği için korunur.
    keep = keep | unresolved

    removed = int((~keep).sum())
    if removed:
        logger.info("Emsal filtresi: %d uçuk fiyatlı ilan çıkarıldı.", removed)

    return frame.loc[keep]


def clean_listings(frame: pd.DataFrame) -> pd.DataFrame:
    """Ham ilan verisini modellemeye uygun hâle getirir.

    Adımlar:
        1. Tekrar eden ilanların kaldırılması (aynı araç, aynı fiyat).
        2. Hedef değişkenin geçerli aralığa kırpılması ve uç değerlerin atılması.
        3. Fiziksel olarak imkânsız değerlerin temizlenmesi (negatif km vb.).
        4. Metin alanlarının normalize edilmesi (boşluk, büyük/küçük harf).
        5. Eksik teknik alanların iş kurallarıyla doldurulması.

    Not: Eksik değer doldurma burada yalnızca *iş kuralı* gerektiren alanlar
    için yapılır. İstatistiksel doldurma (medyan vb.) pipeline içindedir ki
    test verisinden öğrenilmesin.
    """
    if frame.empty:
        raise ValueError("Temizlenecek veri seti boş.")

    cleaned = frame.copy()
    initial_rows = len(cleaned)

    # --- 1. Metin normalizasyonu -----------------------------------------
    text_columns = [col for col in CATEGORICAL_FEATURES if col in cleaned.columns]
    for column in text_columns:
        cleaned[column] = (
            cleaned[column].astype("string").str.strip().str.replace(r"\s+", " ", regex=True)
        )

    # --- 2. Tekrarlanan ilanlar ------------------------------------------
    # listing_id dışındaki tüm sütunlar aynıysa bu bir tekrar yüklemedir.
    dedupe_subset = [col for col in cleaned.columns if col != "listing_id"]
    cleaned = cleaned.drop_duplicates(subset=dedupe_subset, keep="first")

    # --- 3. Hedef değişken -----------------------------------------------
    # Sayısal olmayan fiyatlar ve geçerli aralık dışındaki değerler atılır.
    cleaned[TARGET_COLUMN] = pd.to_numeric(cleaned[TARGET_COLUMN], errors="coerce")
    price_mask = cleaned[TARGET_COLUMN].between(MIN_VALID_PRICE_TL, MAX_VALID_PRICE_TL)
    cleaned = cleaned.loc[price_mask]

    # --- 4. Fiziksel sınırlar ---------------------------------------------
    cleaned["model_year"] = pd.to_numeric(cleaned["model_year"], errors="coerce")
    cleaned["km"] = pd.to_numeric(cleaned["km"], errors="coerce")

    valid_rows = (
        cleaned["model_year"].between(MIN_MODEL_YEAR, MAX_MODEL_YEAR)
        & cleaned["km"].between(0, MAX_KM)
        & cleaned["brand"].notna()
        & cleaned["model"].notna()
    )
    cleaned = cleaned.loc[valid_rows]

    # --- 5. Eksik teknik alanlar ------------------------------------------
    # Boya/değişen parça sayısı girilmemişse "bilgi yok" varsayımıyla 0 atanır;
    # hasar kaydı varsa en az 1 boyanan parça olduğu kabul edilir.
    cleaned["painted_parts"] = cleaned["painted_parts"].fillna(0).clip(0, 20).astype(int)
    cleaned["changed_parts"] = cleaned["changed_parts"].fillna(0).clip(0, 12).astype(int)
    cleaned["damage_record"] = (
        cleaned["damage_record"].fillna(0).clip(0, 1).astype(int)
    )
    has_damage = cleaned["damage_record"] == 1
    cleaned.loc[has_damage & (cleaned["painted_parts"] == 0), "painted_parts"] = 1

    cleaned["engine_cc"] = pd.to_numeric(cleaned["engine_cc"], errors="coerce")
    cleaned["engine_power_hp"] = pd.to_numeric(cleaned["engine_power_hp"], errors="coerce")

    # --- 6. Emsal bazlı aykırı değer filtresi ------------------------------
    cleaned = _remove_peer_outliers(cleaned)

    # --- 7. Özellik mühendisliği ------------------------------------------
    cleaned = add_engineered_features(cleaned)

    cleaned = cleaned.reset_index(drop=True)

    removed = initial_rows - len(cleaned)
    logger.info(
        "Temizleme tamamlandı: %d -> %d satır (%d kayıt çıkarıldı, %.1f%%)",
        initial_rows,
        len(cleaned),
        removed,
        100 * removed / max(initial_rows, 1),
    )

    return cleaned


def build_preprocessor(*, scale_numeric: bool = False) -> ColumnTransformer:
    """Ön işleme dönüştürücüsünü kurar.

    Args:
        scale_numeric: Sayısal sütunlar standardize edilsin mi? Ridge gibi
            düzenlileştirme kullanan doğrusal modeller ölçekten etkilenir;
            ağaç tabanlı modeller (LightGBM/XGBoost) etkilenmez ve ölçekleme
            gereksiz hesaplama maliyeti yaratır.

    Returns:
        ``fit`` edilmeye hazır bir ``ColumnTransformer``.
    """
    numeric_steps: list[tuple[str, object]] = [
        ("imputer", SimpleImputer(strategy="median")),
    ]
    if scale_numeric:
        numeric_steps.append(("scaler", StandardScaler()))

    numeric_pipeline = Pipeline(numeric_steps)

    categorical_pipeline = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Bilinmiyor")),
            (
                "onehot",
                # handle_unknown="ignore": çıkarım sırasında eğitimde görülmemiş
                # bir kategori gelirse (yeni bir marka/model) hata yerine sıfır
                # vektörü üretilir.
                OneHotEncoder(handle_unknown="ignore", sparse_output=False, dtype=np.float64),
            ),
        ]
    )

    # TargetEncoder hedef değişkeni kullanır; bu yüzden yalnızca eğitim
    # katmanında fit edilmelidir. Pipeline bunu garanti eder.
    high_cardinality_pipeline = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Bilinmiyor")),
            (
                "target_encoder",
                TargetEncoder(
                    target_type="continuous",
                    smooth="auto",
                    cv=5,
                    shuffle=True,
                    random_state=42,
                ),
            ),
        ]
    )

    return ColumnTransformer(
        transformers=[
            ("num", numeric_pipeline, MODEL_NUMERIC_FEATURES),
            ("cat_low", categorical_pipeline, LOW_CARDINALITY_FEATURES),
            ("cat_high", high_cardinality_pipeline, HIGH_CARDINALITY_FEATURES),
        ],
        remainder="drop",
        verbose_feature_names_out=False,
    )


def split_features_target(frame: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    """Özellik matrisi ile hedef değişkeni ayırır.

    Hedefin logaritması alınmaz: fiyat dağılımı sağa çarpık olduğundan
    modellerin çoğu için log dönüşümü faydalıdır, ancak işletme açısından
    hata metriklerinin TL cinsinden raporlanması gerekir. Bu nedenle
    modeller ham fiyat üzerinde eğitilir ve metrikler TL cinsinden verilir.
    """
    missing = [col for col in MODEL_NUMERIC_FEATURES + CATEGORICAL_FEATURES if col not in frame.columns]
    if missing:
        raise KeyError(f"Veri setinde eksik sütunlar: {missing}")

    features = frame[MODEL_NUMERIC_FEATURES + CATEGORICAL_FEATURES].copy()
    target = frame[TARGET_COLUMN].astype(float)
    return features, target
