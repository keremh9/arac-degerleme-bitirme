"""Araç değerleme modellerinin eğitimi ve karşılaştırılması.

Üç model aynı eğitim/test bölünmesi ve aynı çapraz doğrulama katlarında
değerlendirilir:

* **Ridge Regression** - doğrusal referans model (yorumlanabilirlik tabanı)
* **LightGBM** - histogram tabanlı gradyan artırma
* **XGBoost** - düzenlileştirilmiş gradyan artırma

Metrikler: RMSE, MAE, R² (hem test hem 5 katlı çapraz doğrulama).

Kullanım:
    python -m ml.train                 # veri yoksa üretir, sonra eğitir
    python -m ml.train --regenerate    # veriyi sıfırdan üretir
"""

from __future__ import annotations

import argparse
import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.base import RegressorMixin
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline

from ml.config import (
    ARTIFACTS_DIR,
    BEST_MODEL_PATH,
    COMPARISON_CSV_PATH,
    CV_FOLDS,
    METRICS_JSON_PATH,
    PROCESSED_DATASET_PATH,
    RANDOM_STATE,
    RAW_DATASET_PATH,
    TEST_SIZE,
)
from ml.preprocessing import build_preprocessor, clean_listings, split_features_target
from ml.simulate_data import generate_synthetic_listings

logger = logging.getLogger(__name__)


@dataclass
class ModelResult:
    """Tek bir modelin değerlendirme sonucu."""

    name: str
    estimator: Pipeline
    train_seconds: float
    test_rmse: float
    test_mae: float
    test_r2: float
    cv_rmse_mean: float
    cv_rmse_std: float
    cv_mae_mean: float
    cv_r2_mean: float
    cv_r2_std: float
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def cv_rmse(self) -> float:
        """Çapraz doğrulama RMSE ortalaması; model seçiminde birincil ölçüt."""
        return self.cv_rmse_mean

    def as_dict(self) -> dict[str, Any]:
        return {
            "model": self.name,
            "test_rmse": round(self.test_rmse, 2),
            "test_mae": round(self.test_mae, 2),
            "test_r2": round(self.test_r2, 4),
            "cv_rmse_mean": round(self.cv_rmse_mean, 2),
            "cv_rmse_std": round(self.cv_rmse_std, 2),
            "cv_mae_mean": round(self.cv_mae_mean, 2),
            "cv_r2_mean": round(self.cv_r2_mean, 4),
            "cv_r2_std": round(self.cv_r2_std, 4),
            "train_seconds": round(self.train_seconds, 2),
            **self.extra,
        }


# ---------------------------------------------------------------------------
# Model tanımları
# ---------------------------------------------------------------------------
def build_ridge() -> Pipeline:
    """Doğrusal referans model.

    Ölçekleme ZORUNLU: Ridge cezası katsayıların büyüklüğüne duyarlıdır,
    ölçeklenmemiş kilometre (yüz binler) ile boya sayısı (0-12) aynı cezaya
    tabi tutulursa kilometre katsayısı ezilir.
    """
    return Pipeline(
        [
            ("preprocessor", build_preprocessor(scale_numeric=True)),
            ("model", Ridge(alpha=10.0, random_state=RANDOM_STATE)),
        ]
    )


def build_lightgbm() -> Pipeline:
    """LightGBM regresyon modeli.

    Ağaç tabanlı olduğu için ölçekleme gerekmez; nümerik imputation yeterli.
    Düşük öğrenme oranı + yüksek iterasyon, küçük veri setinde aşırı
    öğrenmeyi (overfitting) engeller.
    """
    from lightgbm import LGBMRegressor

    return Pipeline(
        [
            ("preprocessor", build_preprocessor(scale_numeric=False)),
            (
                "model",
                LGBMRegressor(
                    n_estimators=700,
                    learning_rate=0.03,
                    num_leaves=31,
                    max_depth=-1,
                    min_child_samples=25,
                    subsample=0.85,
                    subsample_freq=1,
                    colsample_bytree=0.8,
                    reg_alpha=0.1,
                    reg_lambda=1.0,
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                    verbose=-1,
                ),
            ),
        ]
    )


def build_xgboost() -> Pipeline:
    """XGBoost regresyon modeli."""
    from xgboost import XGBRegressor

    return Pipeline(
        [
            ("preprocessor", build_preprocessor(scale_numeric=False)),
            (
                "model",
                XGBRegressor(
                    n_estimators=700,
                    learning_rate=0.03,
                    max_depth=6,
                    min_child_weight=5,
                    subsample=0.85,
                    colsample_bytree=0.8,
                    reg_alpha=0.1,
                    reg_lambda=1.0,
                    objective="reg:squarederror",
                    tree_method="hist",
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                ),
            ),
        ]
    )


MODEL_BUILDERS = {
    "Ridge": build_ridge,
    "LightGBM": build_lightgbm,
    "XGBoost": build_xgboost,
}


# ---------------------------------------------------------------------------
# Veri hazırlığı
# ---------------------------------------------------------------------------
def load_dataset(*, regenerate: bool = False) -> pd.DataFrame:
    """Ham veriyi yükler; yoksa (veya istenirse) sentetik veri üretir."""
    if regenerate or not RAW_DATASET_PATH.exists():
        logger.info("Ham veri seti bulunamadı, sentetik veri üretiliyor: %s", RAW_DATASET_PATH)
        frame = generate_synthetic_listings()
        RAW_DATASET_PATH.parent.mkdir(parents=True, exist_ok=True)
        frame.to_csv(RAW_DATASET_PATH, index=False)
        logger.info("%d satır üretildi.", len(frame))
    else:
        logger.info("Ham veri seti okunuyor: %s", RAW_DATASET_PATH)
        frame = pd.read_csv(RAW_DATASET_PATH)

    return frame


def prepare_data(
    frame: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series]:
    """Temizler, böler ve özellik/hedef ayrımını yapar.

    Bölme, ön işleme pipeline'ı kurulmadan ÖNCE yapılır. Böylece TargetEncoder
    ve imputer istatistikleri yalnızca eğitim setinden öğrenilir.
    """
    cleaned = clean_listings(frame)

    PROCESSED_DATASET_PATH.parent.mkdir(parents=True, exist_ok=True)
    cleaned.to_csv(PROCESSED_DATASET_PATH, index=False)
    logger.info("Temiz veri seti kaydedildi: %s (%d satır)", PROCESSED_DATASET_PATH, len(cleaned))

    features, target = split_features_target(cleaned)

    x_train, x_test, y_train, y_test = train_test_split(
        features,
        target,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        shuffle=True,
    )
    logger.info("Eğitim: %d satır | Test: %d satır", len(x_train), len(x_test))

    return x_train, x_test, y_train, y_test


# ---------------------------------------------------------------------------
# Eğitim ve değerlendirme
# ---------------------------------------------------------------------------
def evaluate_model(
    name: str,
    pipeline: Pipeline,
    x_train: pd.DataFrame,
    x_test: pd.DataFrame,
    y_train: pd.Series,
    y_test: pd.Series,
    cv: KFold,
) -> ModelResult:
    """Bir modeli eğitir, test ve çapraz doğrulama metriklerini hesaplar."""
    logger.info("[%s] eğitim başlıyor...", name)
    started = time.perf_counter()
    pipeline.fit(x_train, y_train)
    train_seconds = time.perf_counter() - started

    predictions = pipeline.predict(x_test)
    test_rmse = float(np.sqrt(mean_squared_error(y_test, predictions)))
    test_mae = float(mean_absolute_error(y_test, predictions))
    test_r2 = float(r2_score(y_test, predictions))

    # Çapraz doğrulama: aynı katlar tüm modellerde kullanılır (karşılaştırma adaleti).
    # Not: Pipeline her katta yeniden fit edildiği için ön işleme sızıntısı olmaz.
    neg_rmse = cross_val_score(
        pipeline, x_train, y_train, cv=cv, scoring="neg_root_mean_squared_error", n_jobs=1
    )
    neg_mae = cross_val_score(
        pipeline, x_train, y_train, cv=cv, scoring="neg_mean_absolute_error", n_jobs=1
    )
    r2 = cross_val_score(pipeline, x_train, y_train, cv=cv, scoring="r2", n_jobs=1)

    cv_rmse = -neg_rmse
    cv_mae = -neg_mae

    logger.info(
        "[%s] test RMSE=%.0f TL | MAE=%.0f TL | R2=%.4f | CV RMSE=%.0f (±%.0f) | %.1fs",
        name,
        test_rmse,
        test_mae,
        test_r2,
        cv_rmse.mean(),
        cv_rmse.std(),
        train_seconds,
    )

    return ModelResult(
        name=name,
        estimator=pipeline,
        train_seconds=train_seconds,
        test_rmse=test_rmse,
        test_mae=test_mae,
        test_r2=test_r2,
        cv_rmse_mean=float(cv_rmse.mean()),
        cv_rmse_std=float(cv_rmse.std()),
        cv_mae_mean=float(cv_mae.mean()),
        cv_r2_mean=float(r2.mean()),
        cv_r2_std=float(r2.std()),
    )


def build_comparison_table(results: list[ModelResult]) -> pd.DataFrame:
    """Modelleri CV RMSE'ye göre sıralı bir tabloya dönüştürür."""
    table = pd.DataFrame([result.as_dict() for result in results])
    return table.sort_values("cv_rmse_mean", ascending=True).reset_index(drop=True)


def _pretty_print_table(table: pd.DataFrame) -> None:
    """Karşılaştırma tablosunu terminalde okunur biçimde yazdırır."""
    display_columns = [
        "model",
        "test_rmse",
        "test_mae",
        "test_r2",
        "cv_rmse_mean",
        "cv_rmse_std",
        "cv_r2_mean",
    ]
    header = f"{'Model':<10}{'Test RMSE':>13}{'Test MAE':>13}{'Test R²':>10}{'CV RMSE':>13}{'CV std':>10}{'CV R²':>9}"
    print()
    print(header)
    print("-" * len(header))
    for _, row in table.iterrows():
        print(
            f"{row['model']:<10}"
            f"{row['test_rmse']:>13,.0f}"
            f"{row['test_mae']:>13,.0f}"
            f"{row['test_r2']:>10.4f}"
            f"{row['cv_rmse_mean']:>13,.0f}"
            f"{row['cv_rmse_std']:>10,.0f}"
            f"{row['cv_r2_mean']:>9.4f}"
        )
    print()


def train_all(*, regenerate: bool = False) -> tuple[pd.DataFrame, list[ModelResult]]:
    """Tüm modelleri eğitir ve karşılaştırma tablosunu döndürür."""
    frame = load_dataset(regenerate=regenerate)
    x_train, x_test, y_train, y_test = prepare_data(frame)

    # Tüm modeller için TEK bir KFold nesnesi: aynı katlar, aynı sıra.
    cv = KFold(n_splits=CV_FOLDS, shuffle=True, random_state=RANDOM_STATE)

    results: list[ModelResult] = []
    for name, builder in MODEL_BUILDERS.items():
        pipeline = builder()
        result = evaluate_model(name, pipeline, x_train, x_test, y_train, y_test, cv)
        results.append(result)

    table = build_comparison_table(results)
    _pretty_print_table(table)

    return table, results


def save_artifacts(table: pd.DataFrame, results: list[ModelResult]) -> ModelResult:
    """En iyi modeli ve metrik özetini diske yazar."""
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    table.to_csv(COMPARISON_CSV_PATH, index=False)
    logger.info("Karşılaştırma tablosu kaydedildi: %s", COMPARISON_CSV_PATH)

    best_name = table.iloc[0]["model"]
    best_result = next(result for result in results if result.name == best_name)

    # En iyi model pipeline'ın tamamı olarak kaydedilir (ön işleme dahil).
    # API katmanı ham alanlarla doğrudan bu nesneyi çağırabilir.
    joblib.dump(best_result.estimator, BEST_MODEL_PATH, compress=3)
    logger.info("En iyi model (%s) kaydedildi: %s", best_name, BEST_MODEL_PATH)

    summary = {
        "generated_by": "ml/train.py",
        "random_state": RANDOM_STATE,
        "cv_folds": CV_FOLDS,
        "test_size": TEST_SIZE,
        "best_model": best_name,
        "selection_metric": "cv_rmse_mean",
        "models": table.to_dict(orient="records"),
    }
    METRICS_JSON_PATH.write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    logger.info("Metrik özeti kaydedildi: %s", METRICS_JSON_PATH)

    return best_result


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Ridge, LightGBM ve XGBoost modellerini eğitip karşılaştırır."
    )
    parser.add_argument(
        "--regenerate",
        action="store_true",
        help="Ham veri setini sıfırdan üret (mevcut dosyanın üzerine yazar)",
    )
    parser.add_argument(
        "--models",
        nargs="+",
        choices=list(MODEL_BUILDERS),
        default=list(MODEL_BUILDERS),
        help="Yalnızca belirtilen modelleri eğit",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%H:%M:%S",
    )

    if set(args.models) != set(MODEL_BUILDERS):
        for name in list(MODEL_BUILDERS):
            if name not in args.models:
                MODEL_BUILDERS.pop(name)

    table, results = train_all(regenerate=args.regenerate)
    best = save_artifacts(table, results)

    print(f"Seçilen model: {best.name}")
    print(f"  Test RMSE : {best.test_rmse:,.0f} TL")
    print(f"  Test MAE  : {best.test_mae:,.0f} TL")
    print(f"  Test R²   : {best.test_r2:.4f}")
    print(f"  CV RMSE   : {best.cv_rmse_mean:,.0f} ± {best.cv_rmse_std:,.0f} TL")


if __name__ == "__main__":
    main()
