"""SHAP tabanlı tahmin açıklama modülü.

Her fiyat tahmininin **hangi özellikten ne kadar etkilendiğini** TL cinsinden
hesaplar. Tasarım hedefi, faz 3'teki ``/explain`` uç noktasının bu modülü
doğrudan çağırabilmesidir: giriş ham araç özellikleridir, çıkış JSON'a
serileştirilebilir düz sözlüklerdir — uç nokta SHAP veya sklearn detayı bilmez.

Yöntem: LightGBM'in ağaç yapısı üzerinde ``shap.TreeExplainer``. Diğer
seçenekler (KernelExplainer, PermutationExplainer) modele tekrar tekrar
sorgu atar; ağaç modeli için tam ve hızlı sonuç veren TreeExplainer tercih
edilir.

**Önemli ayrıntı — TargetEncoder:** Ön işleme, ``model`` ve ``equipment``
sütunlarını hedef kodlamayla tek bir sayıya indirir. SHAP değerleri bu
dönüştürülmüş uzayda hesaplanır ve oradan TL'ye taşınır; bu yüzden
"model" katkısı tek bir toplam olarak raporlanır (alt kategorilere
ayrıştırılamaz). OneHot ile genişleyen düşük kardinaliteli sütunlarda ise
tüm seviyeler aynı kaynak sütuna geri toplanır.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import joblib
import numpy as np
import pandas as pd

from ml.config import (
    REAL_CATEGORICAL_FEATURES,
    REAL_MODEL_PATH,
    REAL_PREPROCESSOR_PATH,
    V2_MODEL_PATH,
    V2_PREPROCESSOR_PATH,
)
from ml.data_adapter import add_real_engineered_features, prepare_features

logger = logging.getLogger(__name__)


def resolve_model_paths(model_path=None, preprocessor_path=None) -> tuple:
    """Açıklanacak modelin yollarını belirler.

    Varsayılan davranış **en iyi mevcut modeli** seçmektir: v2 (hiperparametre
    optimizasyonlu) varsa o, yoksa v1. Böylece Faz 2.3 sonrası hiçbir çağrı
    güncellenmek zorunda kalmadan optimize edilmiş modeli açıklar.
    """
    if model_path is not None:
        return model_path, preprocessor_path or V2_PREPROCESSOR_PATH

    if V2_MODEL_PATH.exists():
        return V2_MODEL_PATH, V2_PREPROCESSOR_PATH

    return REAL_MODEL_PATH, REAL_PREPROCESSOR_PATH

PREPROCESSOR_STEP = "preprocessor"
MODEL_STEP = "model"

# Raporlanan faktör sayısı: şelale grafiğinde okunabilir kalan üst sınır.
DEFAULT_TOP_K = 6

# İnsan okunur etiketler: API yanıtında teknik sütun adı yerine bunlar döner.
FEATURE_LABELS = {
    "model_year": "Model yılı",
    "km": "Kilometre",
    "engine_cc": "Motor hacmi",
    "engine_power_hp": "Motor gücü",
    "door_count": "Kapı sayısı",
    "damage_record": "Ağır hasar kaydı",
    "damage_unspecified": "Hasar bilgisi belirtilmemiş",
    "vehicle_age": "Araç yaşı",
    "km_per_year": "Yıllık ortalama kilometre",
    "power_per_liter": "Litre başına güç",
    "km_per_age_bucket": "Yıllık kilometre bandı",
    "brand": "Marka",
    "fuel_type": "Yakıt tipi",
    "transmission": "Vites",
    "body_type": "Kasa tipi",
    "color": "Renk",
    "city": "Şehir",
    "seller_type": "Satıcı tipi",
    "drive_type": "Çekiş tipi",
    "model": "Model",
    "equipment": "Donanım / paket",
}


@dataclass
class FeatureContribution:
    """Tek bir özelliğin tahmine katkısı (TL cinsinden)."""

    feature: str
    label: str
    value: Any
    contribution: float

    def as_dict(self) -> dict[str, Any]:
        return {
            "feature": self.feature,
            "label": self.label,
            "value": self.value,
            "contribution": round(self.contribution, 2),
        }


@dataclass
class Explanation:
    """Bir araç için tam açıklama paketi."""

    prediction: float
    base_value: float
    factors: list[FeatureContribution]

    def as_dict(self) -> dict[str, Any]:
        return {
            "prediction": round(self.prediction, 2),
            "base_value": round(self.base_value, 2),
            "factors": [factor.as_dict() for factor in self.factors],
        }


# ---------------------------------------------------------------------------
# Kaynak sütuna geri eşleme
# ---------------------------------------------------------------------------
def _source_feature(transformed_name: str, known_names: set[str]) -> str:
    """Dönüştürülmüş özellik adını kaynak sütun adına indirger.

    ``brand_Volkswagen`` -> ``brand`` ; ``model`` (hedef kodlanmış) -> ``model``.

    Kural: ``OneHotEncoder`` bir sütunu ``<kaynak>_<seviye>`` biçiminde
    genişletir. Bir dönüştürülmüş ad, ancak **hem** kendisi ham bir sütun
    değilse **hem de** ``<kaynak>_`` önekini taşıyorsa o kaynağa bağlanır.

    Bu iki koşul birlikte gerekir: ``model_year`` ham bir sayısal sütundur ve
    adı ``model_`` önekiyle başladığı için tek başına önek kuralı onu yanlışlıkla
    ``model`` sütununa bağlardı — iki ayrı özellik tek faktörde birleşir ve
    açıklama yanıltıcı olurdu.
    """
    if transformed_name in known_names:
        return transformed_name

    prefix_matches = [
        name
        for name in REAL_CATEGORICAL_FEATURES
        if transformed_name.startswith(f"{name}_")
    ]
    if prefix_matches:
        return max(prefix_matches, key=len)

    return transformed_name


def _raw_value(raw_row: pd.Series, feature: str) -> Any:
    """Kullanıcıya gösterilecek ham değeri döndürür (JSON uyumlu)."""
    if feature not in raw_row.index:
        return None
    value = raw_row[feature]
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return None
    if isinstance(value, (np.integer, np.floating)):
        return value.item()
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    return str(value)


# ---------------------------------------------------------------------------
# Açıklayıcı
# ---------------------------------------------------------------------------
class ValuationExplainer:
    """Eğitilmiş LightGBM pipeline'ı için SHAP açıklayıcısı.

    Kullanım::

        explainer = ValuationExplainer.load()
        result = explainer.explain({"brand": "Volkswagen", "model": "Golf", ...})
        result["top_positive"]   # fiyatı artıran ilk 3 faktör
        result["top_negative"]   # fiyatı düşüren ilk 3 faktör

    Örnek:
        Model nesnesi ve ön işleme dönüştürücüsü ayrı ayrı tutulur: SHAP,
        ön işleme çıktısı (sayısal matris) üzerinde çalışır, tahmin ise
        pipeline'ın bütünüyle alınır. İkisi aynı ``fit`` anından geldiği için
        tutarlıdır.
    """

    def __init__(self, pipeline, preprocessor, booster_explainer) -> None:
        self.pipeline = pipeline
        self.preprocessor = preprocessor
        self._explainer = booster_explainer
        self._feature_names = list(preprocessor.get_feature_names_out())

    # -- Yükleme -----------------------------------------------------------
    @classmethod
    def load(
        cls,
        model_path=None,
        preprocessor_path=None,
    ) -> ValuationExplainer:
        """Artefaktları diskten yükler ve SHAP açıklayıcısını kurar.

        Yollar verilmezse ``resolve_model_paths`` en iyi mevcut modeli seçer.
        """
        import shap

        model_path, preprocessor_path = resolve_model_paths(model_path, preprocessor_path)

        if not model_path.exists():
            raise FileNotFoundError(
                f"Model artefaktı bulunamadı: {model_path}. "
                "Önce `python -m ml.train_real` çalıştırın."
            )

        pipeline = joblib.load(model_path)
        preprocessor = joblib.load(preprocessor_path)

        booster = pipeline.named_steps[MODEL_STEP]
        explainer = shap.TreeExplainer(booster)

        logger.info("SHAP açıklayıcısı hazır: %d dönüştürülmüş özellik", len(preprocessor.get_feature_names_out()))
        return cls(pipeline, preprocessor, explainer)

    # -- Çekirdek ----------------------------------------------------------
    def _transform(self, vehicles: pd.DataFrame) -> tuple[pd.DataFrame, np.ndarray, float]:
        """Ham araç çerçevesini model girdisine ve dönüştürülmüş matrise çevirir."""
        enriched = add_real_engineered_features(vehicles)
        features = prepare_features(enriched)
        transformed = np.asarray(self.preprocessor.transform(features))
        prediction = float(self.pipeline.predict(features)[0])
        return features, transformed, prediction

    def explain(
        self,
        vehicle: dict[str, Any] | pd.Series,
        *,
        top_k: int = DEFAULT_TOP_K,
    ) -> dict[str, Any]:
        """Tek bir araç için SHAP tabanlı açıklama üretir.

        Args:
            vehicle: Aracın **ham** özellikleri. Zorunlu alanlar
                ``REAL_MODEL_NUMERIC_FEATURES`` ve ``REAL_CATEGORICAL_FEATURES``
                içindeki türetilmemiş sütunlardır; eksik alanlar ``None``/NaN
                olarak geçirilebilir (pipeline imputer'ı devralır).
            top_k: Her yönde raporlanacak faktör sayısı.

        Returns:
            JSON'a serileştirilebilir sözlük: ``prediction``, ``base_value``,
            ``factors`` (büyükten küçüğe), ``top_positive``, ``top_negative``,
            ``total_positive``, ``total_negative``.
        """
        raw_row = vehicle if isinstance(vehicle, pd.Series) else pd.Series(vehicle)
        vehicles = pd.DataFrame([raw_row.to_dict()])

        features, transformed, prediction = self._transform(vehicles)

        # Dönüştürülmüş uzayda SHAP değerleri (TL).
        shap_row = np.asarray(self._explainer.shap_values(transformed))[0]
        base_value = float(np.asarray(self._explainer.expected_value).reshape(-1)[0])

        # Tek seviyeli sütunlarda katkı = değer - taban; TargetEncoder ve
        # tek OneHot sütunlarında bu doğrudan okunur.
        contributions = pd.Series(shap_row, index=self._feature_names)

        # OneHot ile açılan seviyeleri kaynak sütunda topla. ``known`` ham
        # (dönüştürülmemiş) özellik adlarıdır; ayrım için gereklidir.
        known = set(features.columns)
        grouped = contributions.groupby(
            [_source_feature(name, known) for name in self._feature_names]
        ).sum()

        enriched = add_real_engineered_features(vehicles).iloc[0]

        factors = [
            FeatureContribution(
                feature=feature,
                label=FEATURE_LABELS.get(feature, feature),
                value=_raw_value(enriched, feature),
                contribution=float(value),
            )
            for feature, value in grouped.items()
        ]
        factors.sort(key=lambda factor: factor.contribution, reverse=True)

        positive = [factor.as_dict() for factor in factors if factor.contribution > 0][:top_k]
        negative = [factor.as_dict() for factor in factors if factor.contribution < 0][-top_k:][::-1]

        explanation = Explanation(
            prediction=prediction,
            base_value=base_value,
            factors=factors,
        )

        payload = explanation.as_dict()
        payload["top_positive"] = positive
        payload["top_negative"] = negative
        payload["total_positive"] = round(float(grouped[grouped > 0].sum()), 2)
        payload["total_negative"] = round(float(grouped[grouped < 0].sum()), 2)

        # Kontrol: taban + toplam katkı, tahmine eşit olmalı (SHAP'in
        # toplanabilirlik (additivity) özelliği). Kayan nokta toleransı bırakılır.
        payload["additivity_error"] = round(
            abs(base_value + float(grouped.sum()) - prediction), 2
        )
        return payload

    def explain_many(
        self,
        vehicles: pd.DataFrame,
        *,
        top_k: int = DEFAULT_TOP_K,
    ) -> list[dict[str, Any]]:
        """Birden fazla araç için açıklama üretir (emsal tablosu için)."""
        return [self.explain(row, top_k=top_k) for _, row in vehicles.iterrows()]


@lru_cache(maxsize=1)
def get_explainer() -> ValuationExplainer:
    """Süreç içinde tek bir açıklayıcı örneği tutar.

    Model yüklemesi ve ``TreeExplainer`` kurulumu yüz milisaniye mertebesinde
    olmasına rağmen her istekte tekrarlanması gereksizdir; uç nokta bu
    fonksiyonu çağırarak süreç ömrü boyunca aynı nesneyi kullanır.
    """
    return ValuationExplainer.load()
