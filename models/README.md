# `models/` — üretim model artefaktları (depoya eklenmez)

Eğitim sonucunda üretilen ikili dosyalar ve metrik raporları. `joblib` dosyaları büyük ve
makineye bağımlı olduğu için **depoya eklenmez** (`.gitignore`); klasörde yalnızca `.gitkeep`
izlenir. Yeni bir klonda bu klasör boştur — `ml/` altındaki eğitim betikleriyle üretilir.

## Dosyalar

| Dosya | Üretici | Görev |
|---|---|---|
| `lgbm_real_v2.joblib` | `python -m ml.tune_real` | **Üretim modeli.** Gerçek veri üzerinde eğitilmiş LightGBM pipeline'ı (ön işleme dönüştürücüsüyle birlikte) |
| `preprocessor_real_v2.joblib` | `python -m ml.tune_real` | v2 ön işleme dönüştürücüsü (imputer + encoder) |
| `interval_calibrator_v2.joblib` | `python -m ml.calibrate` | Konformal aralık kalibratörü — %80 kapsama, dört gelir segmenti + yenilik katsayısı |
| `lgbm_real_v1.joblib` / `preprocessor_real_v1.joblib` | `python -m ml.train_real` | v1 modeli (elle ayarlanmış parametreler) — v2 yoksa yedek olarak kullanılır |
| `lgbm_real_v2_metrics.json` | `python -m ml.tune_real` | v2 test ve çapraz doğrulama metrikleri |
| `lgbm_real_v1_metrics.json` | `python -m ml.train_real` | v1 metrikleri |
| `model_comparison_v1_v2.json` | `python -m ml.tune_real` | v1/v2 karşılaştırması ve seçim gerekçesi (`cv_rmse_mean`) |
| `interval_calibration_report.json` | `python -m ml.calibrate` | Hedeflenen/gerçekleşen kapsama, aralık genişlikleri, segment sınırları |

## Yükleme sırası

`ml/explain.py` ve `backend/services/valuation.py` süreç başlarken modeli **bir kez** yükler:
`V2_MODEL_PATH` varsa v2, yoksa v1 kullanılır. Model, SHAP açıklayıcısı ve kalibratör uygulama
ömrü boyunca bellekte kalır.

## Ölçümler

| | Değer |
|---|---|
| v2 test | R² **0,9724** · RMSE 157.986,66 TL · MAE 78.385,83 TL |
| v2 5 katlı CV | R² 0,9679 ± 0,0039 · RMSE 172.329,21 ± 11.719,13 TL |
| Aralık kapsaması | hedef %80 → gerçekleşen **%80,49** · medyan genişlik 179.298 TL |
| Seçim ölçütü | `cv_rmse_mean` (test seti seçimde kullanılmadı) |

Üretim modeli: **LightGBM v2**, `models/lgbm_real_v2.joblib`.
