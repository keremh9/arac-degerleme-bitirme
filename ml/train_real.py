"""Gerçek TÜBİTAK verisi üzerinde LightGBM modelinin eğitimi.

Faz 1'de kurulan protokolü (tek bölünme, tek çapraz doğrulama nesnesi,
sızıntısız pipeline) gerçek veriye taşır. Adımlar:

    1. ``ml.data_adapter`` ile ham veriyi proje şemasına uyarla ve temizle.
    2. Özellik/hedef matrislerini ayır, eğitim/test olarak böl.
    3. Ön işleme + model pipeline'ını yalnızca eğitim katında ``fit`` et.
    4. Test metriklerini (RMSE, MAE, R²) ve 5 katlı CV metriklerini hesapla.
    5. Modeli ve ön işleme dönüştürücüsünü ``models/`` altına kaydet.

Kullanım:
    python -m ml.train_real
    python -m ml.train_real --enable-peer-iqr    # emsal IQR filtresini aç
"""

from __future__ import annotations

import argparse
import json
import logging
import time

import joblib
import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline

from ml.config import (
    CV_FOLDS,
    MODELS_DIR,
    RANDOM_STATE,
    REAL_METRICS_PATH,
    REAL_MODEL_PATH,
    REAL_PREPROCESSOR_PATH,
    TEST_SIZE,
)
from ml.data_adapter import build_real_preprocessor, load_real_dataset, split_feature_target

logger = logging.getLogger(__name__)

PREPROCESSOR_STEP = "preprocessor"
MODEL_STEP = "model"


def build_lightgbm_pipeline() -> Pipeline:
    """Ön işleme + LightGBM regresyon pipeline'ı.

    Hiperparametreler Faz 1'deki baseline ile aynı tutulur: 202 bin satırlık
    gerçek veride de düşük öğrenme oranı + yüksek iterasyon, yüksek
    kardinaliteli kategorik kodlamanın yarattığı aşırı öğrenme (overfitting)
    riskini sınırlar.
    """
    from lightgbm import LGBMRegressor

    return Pipeline(
        [
            (PREPROCESSOR_STEP, build_real_preprocessor(scale_numeric=False)),
            (
                MODEL_STEP,
                LGBMRegressor(
                    n_estimators=1200,
                    learning_rate=0.03,
                    num_leaves=63,
                    max_depth=-1,
                    min_child_samples=40,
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


def _evaluate(pipeline: Pipeline, x_train, x_test, y_train, y_test, cv) -> dict[str, float]:
    """Modeli eğitir ve test + çapraz doğrulama metriklerini döndürür."""
    started = time.perf_counter()
    pipeline.fit(x_train, y_train)
    train_seconds = time.perf_counter() - started

    predictions = pipeline.predict(x_test)
    test_rmse = float(np.sqrt(mean_squared_error(y_test, predictions)))
    test_mae = float(mean_absolute_error(y_test, predictions))
    test_r2 = float(r2_score(y_test, predictions))

    # Çapraz doğrulama: pipeline her katta yeniden fit edilir, böylece ön
    # işleme istatistikleri hiçbir katın dışına sızmaz.
    cv_rmse = -cross_val_score(
        pipeline, x_train, y_train, cv=cv, scoring="neg_root_mean_squared_error", n_jobs=1
    )
    cv_mae = -cross_val_score(
        pipeline, x_train, y_train, cv=cv, scoring="neg_mean_absolute_error", n_jobs=1
    )
    cv_r2 = cross_val_score(pipeline, x_train, y_train, cv=cv, scoring="r2", n_jobs=1)

    return {
        "train_seconds": round(train_seconds, 2),
        "test_rmse": round(test_rmse, 2),
        "test_mae": round(test_mae, 2),
        "test_r2": round(test_r2, 4),
        "cv_rmse_mean": round(float(cv_rmse.mean()), 2),
        "cv_rmse_std": round(float(cv_rmse.std()), 2),
        "cv_mae_mean": round(float(cv_mae.mean()), 2),
        "cv_r2_mean": round(float(cv_r2.mean()), 4),
        "cv_r2_std": round(float(cv_r2.std()), 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Gerçek TÜBİTAK verisi üzerinde LightGBM modelini eğitir."
    )
    parser.add_argument(
        "--enable-peer-iqr",
        action="store_true",
        help="Emsal IQR filtresini uygula (varsayılan: kapalı, gerçek veride %%0,97 eleme)",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%H:%M:%S",
    )

    # --- 1. Veri hazırlığı -------------------------------------------------
    frame, report = load_real_dataset(enable_peer_iqr=args.enable_peer_iqr)

    # Bölme, ön işleme pipeline'ı kurulmadan ÖNCE yapılır. Böylece
    # TargetEncoder ve imputer istatistikleri yalnızca eğitim setinden öğrenilir.
    features, target = split_feature_target(frame)
    x_train, x_test, y_train, y_test = train_test_split(
        features, target, test_size=TEST_SIZE, random_state=RANDOM_STATE, shuffle=True
    )
    logger.info("Eğitim: %d satır | Test: %d satır", len(x_train), len(x_test))

    # --- 2. Eğitim ve değerlendirme ----------------------------------------
    cv = KFold(n_splits=CV_FOLDS, shuffle=True, random_state=RANDOM_STATE)
    pipeline = build_lightgbm_pipeline()
    metrics = _evaluate(pipeline, x_train, x_test, y_train, y_test, cv)

    logger.info(
        "Test RMSE=%.0f TL | MAE=%.0f TL | R2=%.4f | CV RMSE=%.0f (±%.0f) | %.1fs",
        metrics["test_rmse"],
        metrics["test_mae"],
        metrics["test_r2"],
        metrics["cv_rmse_mean"],
        metrics["cv_rmse_std"],
        metrics["train_seconds"],
    )

    # --- 3. Artefaktların kaydı --------------------------------------------
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    # Model ve ön işleme dönüştürücüsü ayrı ayrı kaydedilir: SHAP analizi ham
    # özellik ↔ dönüştürülmüş özellik eşlemesini kurmak için ön işleme
    # adımına tek başına erişmelidir. Model dosyası pipeline'ın tamamını
    # içerdiği için API tek başına onu yükleyip ham alanlarla çalışabilir.
    joblib.dump(pipeline, REAL_MODEL_PATH, compress=3)
    joblib.dump(pipeline.named_steps[PREPROCESSOR_STEP], REAL_PREPROCESSOR_PATH, compress=3)
    logger.info("Model kaydedildi: %s", REAL_MODEL_PATH)
    logger.info("Ön işleme dönüştürücüsü kaydedildi: %s", REAL_PREPROCESSOR_PATH)

    summary = {
        "model": "LightGBM",
        "artifacts": {
            "model": str(REAL_MODEL_PATH.relative_to(MODELS_DIR.parent)),
            "preprocessor": str(REAL_PREPROCESSOR_PATH.relative_to(MODELS_DIR.parent)),
        },
        "dataset": {
            "source": "data/raw/tubitak/arac_veriseti.csv",
            "raw_rows": report.input_rows,
            "clean_rows": report.output_rows,
            "train_rows": int(len(x_train)),
            "test_rows": int(len(x_test)),
        },
        "cleaning": report.as_dict(),
        "settings": {
            "random_state": RANDOM_STATE,
            "test_size": TEST_SIZE,
            "cv_folds": CV_FOLDS,
            "enable_peer_iqr": args.enable_peer_iqr,
        },
        "metrics": metrics,
    }
    REAL_METRICS_PATH.write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    logger.info("Metrik özeti kaydedildi: %s", REAL_METRICS_PATH)

    print()
    print(f"  Test RMSE : {metrics['test_rmse']:,.0f} TL")
    print(f"  Test MAE  : {metrics['test_mae']:,.0f} TL")
    print(f"  Test R²   : {metrics['test_r2']:.4f}")
    print(f"  CV RMSE   : {metrics['cv_rmse_mean']:,.0f} ± {metrics['cv_rmse_std']:,.0f} TL")
    print()


if __name__ == "__main__":
    main()
