"""Güven aralığı kalibratörünü üretip diske kaydeder.

Çapraz konformal artıklar modelin **eğitim katında** hesaplanır; test seti
kalibrasyona hiç dâhil edilmez. Kaydedilen kalibratör, Faz 3'ün ``/predict``
uç noktası tarafından ``get_calibrator()`` ile yüklenir.

Ayrıca kalibrasyonun kendisi test setinde doğrulanır ve özet olarak yazılır.

Kullanım:
    python -m ml.calibrate
    python -m ml.calibrate --coverage 0.9
"""

from __future__ import annotations

import argparse
import json
import logging

import joblib
from sklearn.model_selection import train_test_split

from ml.config import (
    INTERVAL_CALIBRATOR_PATH,
    MODELS_DIR,
    RANDOM_STATE,
    TEST_SIZE,
    V2_MODEL_PATH,
)
from ml.data_adapter import load_real_dataset, split_feature_target
from ml.uncertainty import DEFAULT_COVERAGE, IntervalCalibrator, evaluate_coverage

logger = logging.getLogger(__name__)

REPORT_PATH = MODELS_DIR / "interval_calibration_report.json"


def main() -> None:
    parser = argparse.ArgumentParser(description="Çapraz konformal aralık kalibrasyonu.")
    parser.add_argument(
        "--coverage",
        type=float,
        default=DEFAULT_COVERAGE,
        help="İstenen kapsama oranı (varsayılan 0.80)",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%H:%M:%S",
    )

    if not V2_MODEL_PATH.exists():
        raise FileNotFoundError(
            f"v2 modeli bulunamadı: {V2_MODEL_PATH}. Önce `python -m ml.tune_real` çalıştırın."
        )

    # v1/v2 ile birebir aynı bölünme: kalibrasyon ve değerlendirme aynı
    # kutu üzerinde yapılmalı ki sonuçlar karşılaştırılabilir olsun.
    frame, _ = load_real_dataset()
    features, target = split_feature_target(frame)
    x_train, x_test, y_train, y_test = train_test_split(
        features, target, test_size=TEST_SIZE, random_state=RANDOM_STATE, shuffle=True
    )
    logger.info("Kalibrasyon: %d satır | Doğrulama: %d satır", len(x_train), len(x_test))

    pipeline = joblib.load(V2_MODEL_PATH)

    calibrator = IntervalCalibrator.fit(pipeline, x_train, y_train, coverage=args.coverage)
    calibrator.save(INTERVAL_CALIBRATOR_PATH)

    report = evaluate_coverage(calibrator, pipeline, x_test, y_test)
    report["calibrator_path"] = str(INTERVAL_CALIBRATOR_PATH.relative_to(MODELS_DIR.parent))
    report["train_rows"] = len(x_train)
    report["segment_edges"] = [round(float(edge), 2) for edge in calibrator.segment_edges]
    report["segment_widths"] = [round(float(width), 2) for width in calibrator.segment_widths]
    report["novelty_inflation"] = round(float(calibrator.novelty_inflation), 4)

    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    logger.info("Kalibrasyon raporu kaydedildi: %s", REPORT_PATH)

    print()
    print(f"  İstenen kapsama  : %{100 * report['requested_coverage']:.0f}")
    print(f"  Gerçekleşen      : %{100 * report['empirical_coverage']:.2f}")
    print(f"  Ortalama genişlik: {report['mean_width']:,.0f} TL")
    print(f"  Minimum alt sınır: {report['min_lower_bound']:,.0f} TL")
    print(f"  Negatif alt sınır: {'VAR' if report['any_negative_lower'] else 'yok'}")
    print()


if __name__ == "__main__":
    main()
