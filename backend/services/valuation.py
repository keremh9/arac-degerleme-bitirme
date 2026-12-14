"""Değerleme servisi: Faz 2.2/2.3 modellerinin backend'e tek köprüsü.

Uç noktalar ``ml/`` içindeki sınıfları doğrudan çağırmaz; bu servis üzerinden
çağırır. Nedenleri:

* **Tek yerden önbellek.** Model, ön işleme dönüştürücüsü, SHAP açıklayıcısı
  ve aralık kalibratörü süreç ömrü boyunca bir kez yüklenir.
* **Tek yerden iş kuralları.** Fırsat eşiği, yuvarlama ve "tahmin + aralık"
  paketlemesi her uç noktada tekrarlanmaz.
* **Test edilebilirlik.** Testler servisi taklit (mock) ederek API
  davranışını model olmadan doğrulayabilir.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import numpy as np
import pandas as pd

from backend.config import get_settings
from ml.config import REAL_CATEGORICAL_FEATURES
from ml.data_adapter import add_real_engineered_features, prepare_features
from ml.explain import get_explainer
from ml.uncertainty import get_calibrator

logger = logging.getLogger(__name__)

# Modelin ham girdi olarak beklediği (türetilmemiş) sütunlar.
RAW_NUMERIC_INPUTS = [
    "model_year",
    "km",
    "engine_cc",
    "engine_power_hp",
    "door_count",
    "damage_record",
    "damage_unspecified",
]
RAW_CATEGORICAL_INPUTS = list(REAL_CATEGORICAL_FEATURES)


@dataclass
class ValuationResult:
    """Bir aracın değerleme çıktısı."""

    prediction: float
    lower: float
    upper: float
    coverage: float
    novelty_score: float
    notes: list[str]

    def as_dict(self) -> dict[str, Any]:
        return {
            "prediction": round(self.prediction, 2),
            "lower": round(self.lower, 2),
            "upper": round(self.upper, 2),
            "coverage": round(self.coverage, 4),
            "novelty_score": round(self.novelty_score, 4),
            "notes": list(self.notes),
        }


def vehicle_frame(vehicle: dict[str, Any] | pd.Series) -> pd.DataFrame:
    """Ham araç sözlüğünü modele verilecek tek satırlık çerçeveye çevirir.

    Eksik alanların **hepsi** açıkça NaN olarak yerleştirilir: modele eksik
    sütun yerine "değeri yok" demek, imputer'ın devreye girmesini sağlar.
    Aksi hâlde pandas eksik anahtarı sütun olarak hiç oluşturmaz ve
    ``prepare_features`` hata verir.
    """
    row = dict(vehicle) if not isinstance(vehicle, pd.Series) else vehicle.to_dict()

    normalized: dict[str, Any] = {}
    for column in RAW_NUMERIC_INPUTS:
        normalized[column] = _to_float(row.get(column))
    for column in RAW_CATEGORICAL_INPUTS:
        normalized[column] = _to_text(row.get(column))

    return pd.DataFrame([normalized])


def _to_float(value: Any) -> float | None:
    """Değeri float'a çevirir; boş/geçersiz değerler ``None`` (NaN) olur."""
    if value is None or value == "":
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return None if np.isnan(result) else result


def _to_text(value: Any) -> str | None:
    """Kategorik değeri temiz metne çevirir; boş değerler ``None`` olur."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


class ValuationService:
    """Model, açıklayıcı ve aralık kalibratörünü birlikte kullanan servis."""

    def __init__(self, explainer, calibrator, deal_threshold_pct: float) -> None:
        self.explainer = explainer
        self.calibrator = calibrator
        self.deal_threshold_pct = deal_threshold_pct

    @classmethod
    def load(cls) -> ValuationService:
        """Artefaktları yükler. Model yoksa anlaşılır bir hata verir."""
        try:
            explainer = get_explainer()
        except FileNotFoundError as error:
            raise RuntimeError(
                "Değerleme modeli yüklenemedi. Önce `python -m ml.train_real` ve "
                "`python -m ml.tune_real` çalıştırın."
            ) from error

        try:
            calibrator = get_calibrator()
        except FileNotFoundError as error:
            raise RuntimeError(
                "Güven aralığı kalibratörü yüklenemedi. Önce `python -m ml.calibrate` çalıştırın."
            ) from error

        return cls(explainer, calibrator, get_settings().deal_threshold_pct)

    # -- Çekirdek ----------------------------------------------------------
    def valuate(self, vehicle: dict[str, Any] | pd.Series, *, coverage: float | None = None) -> ValuationResult:
        """Araç için nokta tahmini ve güven aralığı üretir.

        Eksik veya nadir girdilerde **çökmez**: sayısal eksikler imputer'ın
        medyanıyla, kategorik eksikler "Bilinmiyor" ile doldurulur; nadir
        girdilerde aralık genişler ve ``notes`` alanında açıklanır.
        """
        frame = vehicle_frame(vehicle)
        enriched = add_real_engineered_features(frame)
        features = prepare_features(enriched)

        prediction = float(self.explainer.pipeline.predict(features)[0])
        band = self.calibrator.predict_interval(features, prediction, coverage=coverage)

        return ValuationResult(
            prediction=band["prediction"],
            lower=band["lower"],
            upper=band["upper"],
            coverage=band["coverage"],
            novelty_score=band["novelty_score"],
            notes=band["notes"],
        )

    def explain(self, vehicle: dict[str, Any] | pd.Series, *, top_k: int = 6) -> dict[str, Any]:
        """SHAP tabanlı özellik katkılarını döndürür."""
        return self.explainer.explain(vehicle, top_k=top_k)

    def valuate_and_explain(
        self, vehicle: dict[str, Any] | pd.Series, *, top_k: int = 6
    ) -> dict[str, Any]:
        """Tek çağrıda değerleme + açıklama (ilan oluşturmada kullanılır)."""
        result = self.valuate(vehicle)
        return {
            "valuation": result.as_dict(),
            "explanation": self.explain(vehicle, top_k=top_k),
        }

    # -- İş kuralları ------------------------------------------------------
    def deal_metrics(self, asking_price: float, prediction: float) -> tuple[float, bool]:
        """Piyasa farkı yüzdesini ve fırsat bayrağını hesaplar.

        ``diff_pct = (istenen - tahmin) / tahmin * 100``. Negatif değer,
        ilanın model tahmininden **ucuz** olduğu anlamına gelir.

        Fırsat kuralı: fark, ``-deal_threshold_pct`` veya daha negatifse
        (varsayılan %10 ve altı) ilan fırsat sayılır.
        """
        if prediction <= 0:
            return 0.0, False

        diff_pct = ((asking_price - prediction) / prediction) * 100.0
        is_deal = diff_pct <= -abs(self.deal_threshold_pct)
        return round(diff_pct, 2), bool(is_deal)

    def summarize_explanation(self, explanation: dict[str, Any]) -> str:
        """SHAP çıktısını sade Türkçe bir cümleye çevirir.

        Örnek: "Fiyatı en çok model ve model yılı yukarı çekiyor; kilometre ve
        donanım aşağı çekiyor."

        Metin arayüzde düz cümle olarak gösterilir; bu yüzden **Markdown
        işaretlemesi içermez** (yıldız, alt çizgi vb.).
        """
        positives = [factor["label"] for factor in explanation.get("top_positive", [])[:3]]
        negatives = [factor["label"] for factor in explanation.get("top_negative", [])[:3]]

        parts: list[str] = []
        if positives:
            parts.append("Fiyatı en çok " + _join_labels(positives) + " yukarı çekiyor")
        if negatives:
            parts.append(_join_labels(negatives) + " aşağı çekiyor")
        if not parts:
            return "Fiyatı belirgin biçimde etkileyen tek bir faktör öne çıkmadı."

        return "; ".join(parts) + "."


def _join_labels(labels: list[str]) -> str:
    """Etiketleri Türkçe "ve" bağlacıyla birleştirir (işaretlemesiz düz metin)."""
    named = [label.lower() for label in labels]
    if len(named) == 1:
        return named[0]
    return ", ".join(named[:-1]) + " ve " + named[-1]


@lru_cache(maxsize=1)
def get_valuation_service() -> ValuationService:
    """Servisi süreç ömrü boyunca tek örnek olarak tutar."""
    return ValuationService.load()
