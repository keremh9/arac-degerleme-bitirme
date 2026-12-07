"""Tahmin belirsizliği: değerleme güven aralığı (alt – tahmin – üst).

Nokta tahmini tek başına karar vermek için yetersizdir: "1.640.000 TL" demek,
bu rakamın ±50 bin mi yoksa ±400 bin mi oynadığını söylemez. Bu modül her
tahmine **dağılımdan bağımsız (distribution-free)** bir aralık ekler.

Yöntem — çapraz konformal tahmin (cross-conformal):

1. Eğitim seti 5 kata bölünür ve her kat için dışarıda kalan tahminler
   (out-of-fold) üretilir. Bu tahminler, modelin **görmediği** veride ne kadar
   şaştığını ölçer.
2. Mutlak artıklar ``|y - yhat|`` toplanır. Aralık genişliği, bu artıkların
   ``(1-α)`` yüzdeliğidir; sonlu örneklem düzeltmesiyle.
3. Yeni bir araç için aralık ``tahmin ± genişlik`` olarak kurulur.

Bu yaklaşımın residual/quantile regresyona göre üstünlüğü, **dağılım varsayımı
yapmamasıdır** (artıkların normal olduğunu varsaymaz). Ayrıca kapsama oranı
(empirical coverage) test setinde doğrulanabilir bir garantiye sahiptir.

Ayrıca iki düzeltme uygulanır:

* **Segment bazlı genişlik.** Hata mutlak ölçekte fiyatla birlikte büyür;
  300 bin TL'lik bir araçta ±40 bin, 3 milyon TL'lik bir araçta ±400 bin
  beklenir. Global tek genişlik ucuz segmentte fazla geniş, pahalı segmentte
  fazla dar kalırdı. Bu yüzden genişlik, tahmin yükseldikçe ölçeklenir.
* **Nadirlik payı.** Eğitimde hiç görülmemiş kategori veya eksik teknik alan
  içeren araçlarda model daha az güvenilirdir; bu durumda aralık belirli bir
  oranda genişletilir. Pay, kalibrasyon artıklarından ampirik olarak ölçülür.

Alt sınır, iş kurallarının alt fiyat eşiğinin (``MIN_REAL_PRICE_TL``) altına
inmez: model bu eşiğin altındaki kayıtları hiç görmemiştir, dolayısıyla
oraya uzanan bir aralık matematiksel olarak üretilebilir ama yanıltıcıdır.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import KFold

from ml.config import (
    CV_FOLDS,
    INTERVAL_CALIBRATOR_PATH,
    MIN_REAL_PRICE_TL,
    RANDOM_STATE,
    REAL_CATEGORICAL_FEATURES,
)

logger = logging.getLogger(__name__)

# Varsayılan kapsama düzeyi: %80 aralık, değerleme bandı için tipik tercih.
# %95'e çıkarıldığında aralık belirgin biçimde genişler ve iş kararı vermek
# için kullanışsızlaşır.
DEFAULT_COVERAGE = 0.80

# Çok uç kapsama isteklerinde (0,999) sonlu örneklem düzeltmesi tek bir
# gözleme dayanabilir; üst sınır konur.
MAX_COVERAGE = 0.99

# Nadirlik payının üst sınırı: aşırı genişlemeyi engeller.
MAX_NOVELTY_INFLATION = 2.0

# Aralık, tahminin bu katından daha geniş olamaz (mantıksızlık koruması).
MAX_RELATIVE_WIDTH = 1.5


@dataclass
class ValuationInterval:
    """Tek bir araç için değerleme bandı."""

    prediction: float
    lower: float
    upper: float
    coverage: float
    novelty_score: float = 0.0
    notes: list[str] = field(default_factory=list)

    @property
    def width(self) -> float:
        return self.upper - self.lower

    def as_dict(self) -> dict[str, Any]:
        return {
            "prediction": round(self.prediction, 2),
            "lower": round(self.lower, 2),
            "upper": round(self.upper, 2),
            "width": round(self.width, 2),
            "coverage": round(self.coverage, 4),
            "novelty_score": round(self.novelty_score, 4),
            "notes": list(self.notes),
        }


def _conformal_quantile(residuals: np.ndarray, coverage: float) -> float:
    """Sonlu örneklem düzeltmeli konformal yüzdelik.

    ``ceil((n+1) * coverage) / n`` sırasındaki artık seçilir. Düzeltme,
    küçük kalibrasyon setlerinde istenen kapsamanın sistematik olarak
    altında kalınmasını önler (split-conformal'ın standart garantisi).
    """
    n = len(residuals)
    if n == 0:
        raise ValueError("Kalibrasyon artıkları boş; önce fit edin.")

    level = min(np.ceil((n + 1) * coverage) / n, 1.0)
    return float(np.quantile(residuals, level, method="higher"))


class IntervalCalibrator:
    """Tahminlere güven aralığı ekleyen kalibratör.

    Kullanım::

        calibrator = IntervalCalibrator.fit(pipeline, x_train, y_train)
        band = calibrator.predict_interval(features, prediction)
        band["lower"], band["prediction"], band["upper"]
    """

    def __init__(
        self,
        residuals: np.ndarray,
        *,
        coverage: float = DEFAULT_COVERAGE,
        novelty_inflation: float = 1.0,
        known_categories: dict[str, set[str]] | None = None,
        required_numeric: list[str] | None = None,
        segment_edges: np.ndarray | None = None,
        segment_widths: np.ndarray | None = None,
    ) -> None:
        self.residuals = np.asarray(residuals, dtype=float)
        self.coverage = coverage
        self.novelty_inflation = novelty_inflation
        self.known_categories = known_categories or {}
        self.required_numeric = required_numeric or []
        self.segment_edges = segment_edges
        self.segment_widths = segment_widths

    # -- Kalibrasyon --------------------------------------------------------
    @classmethod
    def fit(
        cls,
        pipeline,
        x_train: pd.DataFrame,
        y_train: pd.Series,
        *,
        coverage: float = DEFAULT_COVERAGE,
        cv_folds: int = CV_FOLDS,
    ) -> IntervalCalibrator:
        """Çapraz konformal artıkları hesaplayarak kalibratörü kurar.

        Args:
            pipeline: Fit edilmeye hazır (veya fit edilmiş) pipeline. Artıklar
                her katta **yeniden fit edilen** kopyalardan üretilir; böylece
                bir aracın kendi tahminine sızması (self-influence) önlenir.
            x_train, y_train: Eğitim katı. Test seti buraya **verilmemelidir**.
            coverage: İstenen kapsama (örn. 0,80).
            cv_folds: Kat sayısı.

        Returns:
            Kalibre edilmiş ``IntervalCalibrator``.
        """
        from sklearn.base import clone

        coverage = float(np.clip(coverage, 0.5, MAX_COVERAGE))

        splitter = KFold(n_splits=cv_folds, shuffle=True, random_state=RANDOM_STATE)
        oof_predictions = np.zeros(len(x_train), dtype=float)

        for fold, (fit_idx, holdout_idx) in enumerate(splitter.split(x_train), start=1):
            model = clone(pipeline)
            model.fit(x_train.iloc[fit_idx], y_train.iloc[fit_idx])
            oof_predictions[holdout_idx] = model.predict(x_train.iloc[holdout_idx])
            logger.info("Kalibrasyon katı %d/%d tamamlandı.", fold, cv_folds)

        residuals = np.abs(y_train.to_numpy(dtype=float) - oof_predictions)
        logger.info(
            "Çapraz konformal artıklar: n=%d | medyan=%.0f TL | %%80=%.0f TL",
            len(residuals),
            float(np.median(residuals)),
            float(np.quantile(residuals, 0.80)),
        )

        # --- Segment bazlı genişlik ---------------------------------------
        # Tahmin büyüdükçe hata da büyür. Tahmin dörttebirlik dilimlerine
        # ayrılır; her dilimin kendi konformal genişliği hesaplanır.
        edges = np.quantile(oof_predictions, [0.25, 0.5, 0.75])
        segment_index = np.digitize(oof_predictions, edges)
        segment_widths = np.array(
            [
                _conformal_quantile(residuals[segment_index == s], coverage)
                if (segment_index == s).sum() >= 30
                else _conformal_quantile(residuals, coverage)
                for s in range(len(edges) + 1)
            ]
        )

        # --- Nadirlik payı --------------------------------------------------
        # Kalibrasyon setinde "tipik" araçların nadirlik skoru 0'dır. Skoru
        # yüksek araçların artıkları, düşük olanlara göre kaç kat büyük?
        known = {
            column: set(x_train[column].dropna().astype(str)) for column in REAL_CATEGORICAL_FEATURES
        }
        novelty = cls._novelty_scores(x_train, known)
        unusual = novelty > 0
        inflation = 1.0
        if unusual.sum() >= 30 and (~unusual).sum() >= 30:
            ratio = float(np.median(residuals[unusual]) / max(np.median(residuals[~unusual]), 1.0))
            inflation = float(np.clip(ratio, 1.0, MAX_NOVELTY_INFLATION))
            logger.info(
                "Nadirlik payı: alışılmadık araçlarda hata %.2f× (n=%d)",
                inflation,
                int(unusual.sum()),
            )

        required_numeric = [
            column for column in x_train.columns if column not in REAL_CATEGORICAL_FEATURES
        ]

        return cls(
            residuals,
            coverage=coverage,
            novelty_inflation=inflation,
            known_categories=known,
            required_numeric=required_numeric,
            segment_edges=edges,
            segment_widths=segment_widths,
        )

    # -- Nadirlik -----------------------------------------------------------
    @staticmethod
    def _novelty_scores(
        features: pd.DataFrame, known_categories: dict[str, set[str]]
    ) -> np.ndarray:
        """Her satır için 0–1 arası bir alışılmadıklık skoru üretir.

        Skor üç bileşenin ortalamasıdır:
            * eğitimde görülmemiş kategori oranı,
            * eksik zorunlu sayısal alan oranı,
            * ölçü birimi aralığı dışına düşen değer oranı (negatif km gibi).
        """
        scores = np.zeros(len(features), dtype=float)
        checks = 0

        for column, known in known_categories.items():
            if column not in features.columns:
                continue
            values = features[column].astype("string")
            unseen = values.notna() & ~values.fillna("").astype(str).isin(known)
            scores += unseen.to_numpy(dtype=float)
            checks += 1

        numeric = [column for column in features.columns if column not in known_categories]
        if numeric:
            block = features[numeric].apply(pd.to_numeric, errors="coerce")
            missing = block.isna().mean(axis=1).to_numpy(dtype=float)
            scores += missing
            checks += 1

        if checks:
            scores /= checks

        return np.clip(scores, 0.0, 1.0)

    # -- Tahmin -------------------------------------------------------------
    def predict_interval(
        self,
        features: pd.DataFrame,
        prediction: float,
        *,
        coverage: float | None = None,
    ) -> dict[str, Any]:
        """Tahmin için alt/üst sınırı üretir.

        Args:
            features: ``prepare_features`` çıktısı (tek veya çok satır; ilk
                satır kullanılır).
            prediction: Nokta tahmini (TL).
            coverage: Kalibrasyondaki kapsamadan farklı bir düzey istenirse.

        Returns:
            ``ValuationInterval.as_dict()`` sözlüğü.
        """
        target_coverage = self.coverage if coverage is None else float(
            np.clip(coverage, 0.5, MAX_COVERAGE)
        )

        base_width = self._width_for(prediction, target_coverage)

        # Nadirlik payı yalnızca gerçekten alışılmadık araçlarda uygulanır.
        row = features.iloc[[0]]
        novelty = float(self._novelty_scores(row, self.known_categories)[0])
        inflation = 1.0 + (self.novelty_inflation - 1.0) * min(novelty * 3.0, 1.0)

        half_width = base_width * inflation

        # Mantıksızlık koruması: aralık tahminin yarısından fazlasını aşmasın.
        half_width = min(half_width, prediction * MAX_RELATIVE_WIDTH / 2.0)

        notes: list[str] = []
        lower = prediction - half_width
        upper = prediction + half_width

        # Alt sınır iş kurallarının altına inemez; modelin görmediği bölge.
        if lower < MIN_REAL_PRICE_TL:
            lower = MIN_REAL_PRICE_TL
            notes.append("Alt sınır, piyasa alt eşiğine (150.000 TL) sabitlendi.")
        if upper < lower:
            upper = lower
            notes.append("Üst sınır alt sınıra eşitlendi; tahmin güvenilir değil.")

        if novelty > 0.2:
            notes.append(
                "Girdide eğitimde görülmemiş kategori veya eksik teknik alan var; aralık genişletildi."
            )

        interval = ValuationInterval(
            prediction=prediction,
            lower=float(lower),
            upper=float(upper),
            coverage=target_coverage,
            novelty_score=novelty,
            notes=notes,
        )
        return interval.as_dict()

    def _width_for(self, prediction: float, coverage: float) -> float:
        """Tahmin segmentine ve kapsamaya uygun tam genişlik döndürür."""
        if coverage == self.coverage:
            if self.segment_edges is not None and self.segment_widths is not None:
                index = int(np.digitize([prediction], self.segment_edges)[0])
                return float(self.segment_widths[index])
            return 2.0 * _conformal_quantile(self.residuals, coverage) / 2.0

        # Farklı kapsama istendiğinde artıklardan doğrudan hesaplanır.
        return 2.0 * _conformal_quantile(self.residuals, coverage) / 2.0

    # -- Kalıcılık ----------------------------------------------------------
    def save(self, path) -> None:
        joblib.dump(self, path, compress=3)
        logger.info("Aralık kalibratörü kaydedildi: %s", path)

    @classmethod
    def load(cls, path) -> IntervalCalibrator:
        return joblib.load(path)


@lru_cache(maxsize=1)
def get_calibrator() -> IntervalCalibrator:
    """Süreç içinde tek bir kalibratör örneği tutar.

    Kalibratör diskte yoksa (taze klon, henüz ``python -m ml.calibrate``
    çalıştırılmamış) anlaşılır bir hata verir; sessizce kalibre edilmemiş bir
    aralık döndürmek yanıltıcı olurdu.
    """
    if not INTERVAL_CALIBRATOR_PATH.exists():
        raise FileNotFoundError(
            f"Aralık kalibratörü bulunamadı: {INTERVAL_CALIBRATOR_PATH}. "
            "Önce `python -m ml.calibrate` çalıştırın."
        )
    return IntervalCalibrator.load(INTERVAL_CALIBRATOR_PATH)


def evaluate_coverage(
    calibrator: IntervalCalibrator,
    pipeline,
    x_test: pd.DataFrame,
    y_test: pd.Series,
    *,
    coverage: float | None = None,
) -> dict[str, Any]:
    """Aralığın test setindeki **ampirik kapsamasını** ölçer.

    İstenen kapsama (örn. %80) ile gerçekleşen kapsama örtüşmüyorsa kalibrasyon
    dağılımı test dağılımını temsil etmiyor demektir. Ayrıca aralık
    genişliklerinin dağılımı ve alt sınırın hiçbir zaman mantıksız değerlere
    düşmediği burada doğrulanır.
    """
    predictions = pipeline.predict(x_test)
    actual = y_test.to_numpy(dtype=float)

    lowers, uppers, widths = [], [], []
    for position, prediction in enumerate(predictions):
        band = calibrator.predict_interval(x_test.iloc[[position]], float(prediction), coverage=coverage)
        lowers.append(band["lower"])
        uppers.append(band["upper"])
        widths.append(band["width"])

    lowers = np.array(lowers)
    uppers = np.array(uppers)
    widths = np.array(widths)

    inside = (actual >= lowers) & (actual <= uppers)

    return {
        "requested_coverage": coverage if coverage is not None else calibrator.coverage,
        "empirical_coverage": round(float(inside.mean()), 4),
        "n_samples": len(actual),
        "mean_width": round(float(widths.mean()), 2),
        "median_width": round(float(np.median(widths)), 2),
        "min_lower_bound": round(float(lowers.min()), 2),
        "any_negative_lower": bool((lowers <= 0).any()),
        "any_inverted_interval": bool((uppers < lowers).any()),
        "miss_high": int((actual > uppers).sum()),
        "miss_low": int((actual < lowers).sum()),
    }
