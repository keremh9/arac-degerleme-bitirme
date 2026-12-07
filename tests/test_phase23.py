"""Faz 2.3 modüllerinin doğrulama testleri.

Kapsam:
    * ``ml.explain`` — SHAP katkılarının toplanabilirliği ve kaynak sütuna
      geri eşleme.
    * ``ml.uncertainty`` — konformal aralığın kapsaması ve sınır geçerliliği
      (negatif alt sınır veya ters aralık üretmemesi).

Model artefaktları ``models/`` altında yoksa ağır testler atlanır; böylece
depo taze klonlandığında test paketi kırılmaz.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from ml.config import (
    INTERVAL_CALIBRATOR_PATH,
    MIN_REAL_PRICE_TL,
    REAL_MODEL_PATH,
    V2_MODEL_PATH,
)

pytestmark = pytest.mark.skipif(
    not (REAL_MODEL_PATH.exists() or V2_MODEL_PATH.exists()),
    reason="Model artefaktı yok; önce `python -m ml.train_real` çalıştırın.",
)


BASE_VEHICLE = {
    "model_year": 2021,
    "km": 60_000,
    "engine_cc": 1598.0,
    "engine_power_hp": 115.0,
    "door_count": 4.0,
    "damage_record": 0,
    "damage_unspecified": 0,
    "brand": "Volkswagen",
    "model": "Golf",
    "equipment": "1.6 TDi Comfortline",
    "fuel_type": "Dizel",
    "transmission": "Otomatik",
    "body_type": "Hatchback",
    "color": "Beyaz",
    "city": "İstanbul",
    "seller_type": "Sahibinden",
    "drive_type": "Önden Çekişli",
}


def _vehicle(**overrides) -> dict:
    vehicle = dict(BASE_VEHICLE)
    vehicle.update(overrides)
    return vehicle


# ---------------------------------------------------------------------------
# SHAP açıklama modülü
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def explainer():
    from ml.explain import ValuationExplainer

    return ValuationExplainer.load()


def test_shap_additivity_holds(explainer):
    """Taban değer + tüm katkıların toplamı, tahmine eşit olmalı."""
    result = explainer.explain(_vehicle())
    assert result["additivity_error"] < 1.0
    assert result["prediction"] > 0


def test_shap_returns_sorted_factors(explainer):
    """``factors`` büyükten küçüğe sıralı, pozitif/negatif listeler doğru."""
    result = explainer.explain(_vehicle())

    contributions = [factor["contribution"] for factor in result["factors"]]
    assert contributions == sorted(contributions, reverse=True)

    assert all(item["contribution"] > 0 for item in result["top_positive"])
    assert all(item["contribution"] < 0 for item in result["top_negative"])


def test_shap_factors_map_to_source_columns(explainer):
    """OneHot ile açılan seviyeler kaynak sütunda toplanmalı; sızıntı olmamalı."""
    result = explainer.explain(_vehicle())
    features = {factor["feature"] for factor in result["factors"]}

    # Ham sütun adları görünmeli, "brand_Volkswagen" gibi türevler görünmemeli.
    assert "brand" in features
    assert "model_year" in features
    assert not any("_" in name and name.split("_")[0] == "brand" for name in features)


def test_shap_handles_unseen_categories(explainer):
    """Eğitimde görülmemiş marka/model çökme yaratmamalı."""
    result = explainer.explain(_vehicle(brand="BilinmeyenMarka", model="BilinmeyenModel"))
    assert result["additivity_error"] < 1.0
    assert result["prediction"] > 0


def test_shap_handles_missing_numeric(explainer):
    """Eksik teknik alanlar imputer tarafından karşılanmalı."""
    result = explainer.explain(
        _vehicle(engine_cc=np.nan, engine_power_hp=np.nan, door_count=np.nan)
    )
    assert result["additivity_error"] < 1.0


def test_explain_payload_is_json_serializable(explainer):
    """``/explain`` uç noktası yanıtı doğrudan serileştirebilmeli."""
    import json

    result = explainer.explain(_vehicle())
    json.dumps(result)  # hata fırlatmamalı


# ---------------------------------------------------------------------------
# Güven aralığı
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def calibration():
    """Kaydedilmiş kalibratörü ve açıklanacak modeli yükler (hız için)."""
    import joblib

    from ml.explain import resolve_model_paths
    from ml.uncertainty import IntervalCalibrator

    if not INTERVAL_CALIBRATOR_PATH.exists():
        pytest.skip("Kalibratör yok; önce `python -m ml.calibrate` çalıştırın.")

    model_path, _ = resolve_model_paths()
    pipeline = joblib.load(model_path)
    return IntervalCalibrator.load(INTERVAL_CALIBRATOR_PATH), pipeline


def test_interval_ordering(calibration):
    """Alt sınır ≤ tahmin ≤ üst sınır olmalı."""
    from ml.data_adapter import add_real_engineered_features, prepare_features

    calibrator, pipeline = calibration
    features = prepare_features(add_real_engineered_features(pd.DataFrame([_vehicle()])))
    prediction = float(pipeline.predict(features)[0])

    band = calibrator.predict_interval(features, prediction)
    assert band["lower"] <= band["prediction"] <= band["upper"]
    assert band["width"] > 0


def test_interval_lower_bound_never_unrealistic(calibration):
    """Alt sınır piyasa eşiğinin altına inmemeli, negatif olmamalı."""
    from ml.data_adapter import add_real_engineered_features, prepare_features

    calibrator, pipeline = calibration

    for overrides in (
        {"model_year": 1975, "km": 690_000, "engine_cc": 900.0, "engine_power_hp": 40.0},
        {"brand": "Yok", "model": "Yok", "equipment": None},
        {"engine_cc": np.nan, "engine_power_hp": np.nan, "drive_type": None},
    ):
        features = prepare_features(
            add_real_engineered_features(pd.DataFrame([_vehicle(**overrides)]))
        )
        prediction = float(pipeline.predict(features)[0])
        band = calibrator.predict_interval(features, prediction)

        assert band["lower"] >= MIN_REAL_PRICE_TL
        assert band["lower"] > 0
        assert band["upper"] >= band["lower"]


def test_interval_width_scales_with_price(calibration):
    """Genişlik fiyat segmentine göre artmalı (ucuz araçta dar, pahalıda geniş)."""
    widths, predictions = [], []
    for model_year, km in ((2005, 400_000), (2025, 10_000)):
        features = pd.DataFrame(
            [
                {
                    **_vehicle(model_year=model_year, km=km),
                }
            ]
        )
        from ml.data_adapter import add_real_engineered_features, prepare_features

        prepared = prepare_features(add_real_engineered_features(features))
        calibrator_obj, pipeline = calibration
        prediction = float(pipeline.predict(prepared)[0])
        band = calibrator_obj.predict_interval(prepared, prediction)
        widths.append(band["width"])
        predictions.append(prediction)

    assert predictions[1] > predictions[0], "Test kurgusu hatalı: yeni araç daha pahalı olmalı"
    assert widths[1] > widths[0], "Ucuz araçta aralık daha dar olmalıydı"


def test_interval_respects_max_relative_width(calibration):
    """Aralık, tahminin aşırı bir katına genişlememeli (mantıksızlık koruması)."""
    from ml.data_adapter import add_real_engineered_features, prepare_features

    calibrator, pipeline = calibration
    features = prepare_features(add_real_engineered_features(pd.DataFrame([_vehicle()])))
    prediction = float(pipeline.predict(features)[0])
    band = calibrator.predict_interval(features, prediction)

    assert band["width"] <= prediction * 1.5


def test_coverage_validation(calibration):
    """Ampirik kapsama istenen düzeye yakın olmalı; sınırlar geçerli kalmalı."""
    from sklearn.model_selection import train_test_split

    from ml.config import RANDOM_STATE
    from ml.data_adapter import load_real_dataset, split_feature_target
    from ml.uncertainty import evaluate_coverage

    calibrator, pipeline = calibration
    frame, _ = load_real_dataset()
    features, target = split_feature_target(frame)
    _, x_test, _, y_test = train_test_split(
        features, target, test_size=0.02, random_state=RANDOM_STATE
    )

    result = evaluate_coverage(calibrator, pipeline, x_test, y_test)

    assert result["any_negative_lower"] is False
    assert result["any_inverted_interval"] is False
    assert result["min_lower_bound"] >= MIN_REAL_PRICE_TL
    # %80 istenmişse gerçekleşen kapsama makul bir bantta olmalı.
    assert 0.65 <= result["empirical_coverage"] <= 0.92


def test_conformal_quantile_finite_sample_correction():
    """Küçük örneklemde yüzdelik, istenen düzeyin altına düşmemeli."""
    from ml.uncertainty import _conformal_quantile

    residuals = np.arange(1, 101, dtype=float)
    quantile = _conformal_quantile(residuals, 0.80)

    covered = (residuals <= quantile).mean()
    assert covered >= 0.80
