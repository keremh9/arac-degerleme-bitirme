"""LightGBM hiperparametre optimizasyonu ve v1/v2 karşılaştırması.

Faz 2.2'de eğitilen ``v1`` modeli elle ayarlanmış muhafazakâr parametrelerle
kurulmuştu. Bu betik aynı veri, aynı bölünme ve aynı çapraz doğrulama
protokolü altında daha geniş bir arama yaparak ``v2`` modelini üretir.

**Değerlendirme disiplini (README Bölüm 8.4):** model seçimi yalnızca
``cv_rmse_mean`` üzerinden yapılır. Test seti arama sırasında **hiç
kullanılmaz**; yalnızca en sonda v1 ve v2 için raporlanır. Aksi hâlde test
seti bir hiperparametre gibi harcanır ve karşılaştırma anlamsızlaşır.

Kullanım:
    python -m ml.tune_real                 # arama + v2 artefaktları
    python -m ml.tune_real --n-iter 20     # daha geniş arama
"""

from __future__ import annotations

import argparse
import json
import logging
import time
from typing import Any

import joblib
import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, RandomizedSearchCV, train_test_split

from ml.config import (
    CV_FOLDS,
    MODELS_DIR,
    RANDOM_STATE,
    TEST_SIZE,
)
from ml.data_adapter import (
    build_real_preprocessor,
    load_real_dataset,
    split_feature_target,
)
from ml.train_real import MODEL_STEP, PREPROCESSOR_STEP, build_lightgbm_pipeline

logger = logging.getLogger(__name__)

V2_MODEL_PATH = MODELS_DIR / "lgbm_real_v2.joblib"
V2_PREPROCESSOR_PATH = MODELS_DIR / "preprocessor_real_v2.joblib"
V2_METRICS_PATH = MODELS_DIR / "lgbm_real_v2_metrics.json"
COMPARISON_PATH = MODELS_DIR / "model_comparison_v1_v2.json"

# v1 parametreleri: Faz 2.2'de kullanılan referans set.
V1_PARAMS: dict[str, Any] = {
    "n_estimators": 1200,
    "learning_rate": 0.03,
    "num_leaves": 63,
    "max_depth": -1,
    "min_child_samples": 40,
    "subsample": 0.85,
    "subsample_freq": 1,
    "colsample_bytree": 0.8,
    "reg_alpha": 0.1,
    "reg_lambda": 1.0,
}

# Arama uzayı. Aralıklar bilinçli olarak daraltılmıştır: 158 bin satırda
# çok derin ağaçlar (num_leaves > 255) ezberlemeye, çok yüksek öğrenme
# oranları ise dengesiz yakınsamaya yol açar.
PARAM_DISTRIBUTIONS: dict[str, list[Any]] = {
    "n_estimators": [800, 1200, 1600, 2000],
    "learning_rate": [0.015, 0.02, 0.03, 0.045],
    "num_leaves": [31, 63, 95, 127, 191],
    "min_child_samples": [20, 30, 40, 60, 90],
    "subsample": [0.7, 0.8, 0.85, 0.95],
    "colsample_bytree": [0.6, 0.7, 0.8, 0.9],
    "reg_alpha": [0.0, 0.1, 0.5, 1.0],
    "reg_lambda": [0.5, 1.0, 3.0, 8.0],
}


def _score(y_true, predictions) -> dict[str, float]:
    """Test metriklerini TL cinsinden hesaplar."""
    return {
        "rmse": round(float(np.sqrt(mean_squared_error(y_true, predictions))), 2),
        "mae": round(float(mean_absolute_error(y_true, predictions)), 2),
        "r2": round(float(r2_score(y_true, predictions)), 4),
    }


def _cv_metrics(pipeline, x_train, y_train) -> dict[str, float]:
    """Aynı KFold nesnesiyle eğitim katında çapraz doğrulama metrikleri."""
    from sklearn.model_selection import cross_val_score

    cv = KFold(n_splits=CV_FOLDS, shuffle=True, random_state=RANDOM_STATE)
    rmse = -cross_val_score(pipeline, x_train, y_train, cv=cv, scoring="neg_root_mean_squared_error")
    mae = -cross_val_score(pipeline, x_train, y_train, cv=cv, scoring="neg_mean_absolute_error")
    r2 = cross_val_score(pipeline, x_train, y_train, cv=cv, scoring="r2")
    return {
        "rmse_mean": round(float(rmse.mean()), 2),
        "rmse_std": round(float(rmse.std()), 2),
        "mae_mean": round(float(mae.mean()), 2),
        "r2_mean": round(float(r2.mean()), 4),
        "r2_std": round(float(r2.std()), 4),
    }


def search_hyperparameters(
    x_train, y_train, *, n_iter: int
) -> RandomizedSearchCV:
    """Eğitim katında rastgele arama yapar.

    Arama **pipeline üzerinde** yürütülür, çıplak model üzerinde değil: ham
    özellikler kategorik metin sütunları içerir ve ``LGBMRegressor`` bunları
    doğrudan kabul etmez. Pipeline'ı aramaya vermek, her katın kendi ön işleme
    dönüştürücüsünü yalnızca o katın eğitim kısmında fit etmesini de garanti
    eder (sızıntı yok).

    Hiperparametre adları ``model__`` önekiyle verilir.

    ``n_jobs`` aramada paralelleştirilir, modelin kendi iç paralelliği
    kapatılır (``n_jobs=1``). Aksi hâlde N aday × tüm çekirdekler çekişmeye
    girer ve arama beklenenden yavaş çalışır.
    """
    from lightgbm import LGBMRegressor
    from sklearn.pipeline import Pipeline

    estimator = Pipeline(
        [
            (PREPROCESSOR_STEP, build_real_preprocessor(scale_numeric=False)),
            (
                MODEL_STEP,
                LGBMRegressor(
                    objective="regression",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                    verbose=-1,
                ),
            ),
        ]
    )

    search = RandomizedSearchCV(
        estimator=estimator,
        param_distributions={
            **{f"{MODEL_STEP}__{key}": values for key, values in PARAM_DISTRIBUTIONS.items()},
            f"{MODEL_STEP}__subsample_freq": [1],
            f"{MODEL_STEP}__max_depth": [-1],
        },
        n_iter=n_iter,
        scoring="neg_root_mean_squared_error",
        cv=KFold(n_splits=CV_FOLDS, shuffle=True, random_state=RANDOM_STATE),
        random_state=RANDOM_STATE,
        n_jobs=-1,
        refit=True,
        verbose=1,
    )
    search.fit(x_train, y_train)
    return search


def main() -> None:
    parser = argparse.ArgumentParser(description="LightGBM hiperparametre optimizasyonu (v2).")
    parser.add_argument("--n-iter", type=int, default=14, help="Denenecek parametre kombinasyonu sayısı")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%H:%M:%S",
    )

    # --- Veri: v1 ile BİREBİR aynı bölünme --------------------------------
    frame, report = load_real_dataset()
    features, target = split_feature_target(frame)
    x_train, x_test, y_train, y_test = train_test_split(
        features, target, test_size=TEST_SIZE, random_state=RANDOM_STATE, shuffle=True
    )
    logger.info("Eğitim: %d satır | Test: %d satır", len(x_train), len(x_test))

    # --- v1 referansı: aynı protokolle yeniden ölç ------------------------
    logger.info("v1 referansı ölçülüyor...")
    v1_pipeline = build_lightgbm_pipeline()
    started = time.perf_counter()
    v1_pipeline.fit(x_train, y_train)
    v1_train_seconds = time.perf_counter() - started
    v1_test = _score(y_test, v1_pipeline.predict(x_test))
    v1_cv = _cv_metrics(v1_pipeline, x_train, y_train)
    logger.info("v1: test RMSE=%.0f | CV RMSE=%.0f", v1_test["rmse"], v1_cv["rmse_mean"])

    # --- Arama ------------------------------------------------------------
    logger.info("Hiperparametre araması başlıyor (%d kombinasyon × %d kat)...", args.n_iter, CV_FOLDS)
    search = search_hyperparameters(x_train, y_train, n_iter=args.n_iter)

    # Arama pipeline üzerinde yürüdüğü için parametre adları "model__" öneki
    # taşır; LGBMRegressor'a doğrudan vermek için önek temizlenir.
    prefix = f"{MODEL_STEP}__"
    best_params = {
        key.removeprefix(prefix): value for key, value in search.best_params_.items()
    }
    logger.info("En iyi CV RMSE (arama): %.0f TL", -search.best_score_)
    logger.info("En iyi parametreler: %s", best_params)

    # --- v2: en iyi parametrelerle sızıntısız pipeline --------------------
    from lightgbm import LGBMRegressor
    from sklearn.pipeline import Pipeline

    v2_pipeline = Pipeline(
        [
            (PREPROCESSOR_STEP, build_real_preprocessor(scale_numeric=False)),
            (
                MODEL_STEP,
                LGBMRegressor(
                    **best_params,
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                    verbose=-1,
                ),
            ),
        ]
    )
    started = time.perf_counter()
    v2_pipeline.fit(x_train, y_train)
    v2_train_seconds = time.perf_counter() - started
    v2_test = _score(y_test, v2_pipeline.predict(x_test))
    v2_cv = _cv_metrics(v2_pipeline, x_train, y_train)
    logger.info("v2: test RMSE=%.0f | CV RMSE=%.0f", v2_test["rmse"], v2_cv["rmse_mean"])

    # --- Karşılaştırma ----------------------------------------------------
    delta_rmse = v2_cv["rmse_mean"] - v1_cv["rmse_mean"]
    improvement = 100.0 * delta_rmse / v1_cv["rmse_mean"]

    comparison = {
        "protocol": {
            "test_size": TEST_SIZE,
            "random_state": RANDOM_STATE,
            "cv_folds": CV_FOLDS,
            "selection_metric": "cv_rmse_mean",
            "note": "Test seti model seçiminde kullanılmadı; yalnızca raporlandı.",
        },
        "dataset": {"clean_rows": report.output_rows, "train_rows": len(x_train), "test_rows": len(x_test)},
        "v1": {
            "params": V1_PARAMS,
            "test": v1_test,
            "cv": v1_cv,
            "train_seconds": round(v1_train_seconds, 2),
        },
        "v2": {
            "params": best_params,
            "test": v2_test,
            "cv": v2_cv,
            "train_seconds": round(v2_train_seconds, 2),
            "search_candidates": args.n_iter,
            "search_best_cv_rmse": round(float(-search.best_score_), 2),
        },
        "delta": {
            "cv_rmse_abs": round(delta_rmse, 2),
            "cv_rmse_pct": round(improvement, 3),
            "test_rmse_abs": round(v2_test["rmse"] - v1_test["rmse"], 2),
            "test_rmse_pct": round(100.0 * (v2_test["rmse"] - v1_test["rmse"]) / v1_test["rmse"], 3),
            "selected": "v2" if delta_rmse < 0 else "v1",
        },
    }

    # --- Kayıt ------------------------------------------------------------
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(v2_pipeline, V2_MODEL_PATH, compress=3)
    joblib.dump(v2_pipeline.named_steps[PREPROCESSOR_STEP], V2_PREPROCESSOR_PATH, compress=3)
    V2_METRICS_PATH.write_text(json.dumps(comparison, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    COMPARISON_PATH.write_text(json.dumps(comparison, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    logger.info("v2 modeli kaydedildi: %s", V2_MODEL_PATH)
    logger.info("v2 ön işleme dönüştürücüsü kaydedildi: %s", V2_PREPROCESSOR_PATH)
    logger.info("Karşılaştırma kaydedildi: %s", COMPARISON_PATH)

    print()
    print(f"{'':8s}{'Test RMSE':>13s}{'Test MAE':>13s}{'Test R2':>10s}{'CV RMSE':>13s}{'CV std':>10s}{'CV R2':>9s}")
    print("-" * 76)
    for name, test, cv in (("v1", v1_test, v1_cv), ("v2", v2_test, v2_cv)):
        print(
            f"{name:8s}{test['rmse']:>13,.0f}{test['mae']:>13,.0f}{test['r2']:>10.4f}"
            f"{cv['rmse_mean']:>13,.0f}{cv['rmse_std']:>10,.0f}{cv['r2_mean']:>9.4f}"
        )
    print()
    print(f"CV RMSE değişimi: {delta_rmse:+,.0f} TL ({improvement:+.2f}%) -> seçilen: {comparison['delta']['selected']}")
    print()


if __name__ == "__main__":
    main()
