# `ml/` — veri adaptasyonu, model eğitimi ve açıklanabilirlik

Modelleme katmanının tamamı. `ml/config.py` **tek doğruluk kaynağıdır**: yollar, kategorik
alan listeleri, iş kuralları ve özellik şeması buradan okunur.

Servis tarafında (`backend/services/valuation.py`) yalnızca `data_adapter`, `explain` ve
`uncertainty` modülleri çağrılır; eğitim betikleri üretim yolunda çalışmaz.

## Akış

```
data/raw/tubitak/arac_veriseti.csv
        │  data_adapter.py      (Türkçe sütun adları → proje şeması, temizlik, iş kuralları)
        ▼
   temiz çerçeve  ──▶ preprocessing.py  (sızıntısız Pipeline: imputer + encoder + scaler)
        │
        ├── train_real.py   → models/lgbm_real_v1.joblib + lgbm_real_v1_metrics.json
        └── tune_real.py    → models/lgbm_real_v2.joblib + lgbm_real_v2_metrics.json
                                   │
                             calibrate.py  → models/interval_calibrator_v2.joblib
                                             models/interval_calibration_report.json
```

## Dosyalar

| Dosya | Görev |
|---|---|
| `config.py` | Proje yolları (`models/`, `data/`), özellik listeleri, kategorik alanlar, 15 il, iş kuralları. Model dosya adları da burada (`V2_MODEL_PATH` varsa v2, yoksa v1 kullanılır) |
| `data_adapter.py` | Ham TÜBİTAK CSV'sini proje şemasına çevirir: sütun eşlemesi (`Marka → brand`, `UstModel → model`), Türkçe kategori normalizasyonu, türetilmiş özellikler (`add_real_engineered_features`), temizlik (tam tekrar %0,16; iş kuralları %1,99; opsiyonel IQR %0,97 — varsayılan kapalı) |
| `preprocessing.py` | `OneHotEncoder` + `TargetEncoder` + `SimpleImputer` içeren tek bir sklearn `Pipeline`. `fit` yalnızca eğitim katında çağrılır — test verisinden istatistik öğrenilmez |
| `train.py` | Faz 1 sentetik verisi üzerinde Ridge / LightGBM / XGBoost karşılaştırması (protokol doğrulaması) |
| `train_real.py` | Gerçek veri üzerinde LightGBM **v1**: tek bölünme, 5 katlı CV, test metrikleri, artefakt kaydı |
| `tune_real.py` | **v2**: aynı protokol altında 14 adaylı hiperparametre araması. Seçim **yalnızca** `cv_rmse_mean`'e göre; test seti aramada hiç kullanılmaz |
| `uncertainty.py` | Çapraz konformal tahmin: eğitim katında 5 katın dışarıda kalan (out-of-fold) tahminleriyle mutlak artıklar toplanır; %80 aralık dört gelir segmentinde kalibre edilir, seyrek araçlar için yenilik katsayısıyla genişletilir |
| `calibrate.py` | Kalibratörü üretip kaydeder ve **test setinde** kapsamayı doğrular (`--coverage` ile hedef değiştirilebilir) |
| `explain.py` | `shap.TreeExplainer` (LightGBM ağaç yapısı üzerinde tam ve hızlı). Girdi ham araç özellikleri, çıktı JSON'a serileştirilebilir sözlük — uç nokta SHAP detayı bilmez. Toplam katkılar TL cinsindendir |
| `simulate_data.py` | Faz 1 sentetik ilan üreteci (çarpımsal faktör modeli + log-normal gürültü). Yalnızca pipeline doğrulaması için |
| `eda_tubitak.py` | Veri setinin boyutu, eksiklik oranları, dağılımlar ve `ml/config.py` şemasıyla uyumu; çıktısı `reports/faz2_tubitak_eda_raporu.md` |
| `artifacts/` | Faz 1 model çıktıları (`.gitignore` kapsamında, depoya eklenmez) |

## Komutlar

```bash
python -m ml.train_real    # v1
python -m ml.tune_real     # v2 (14 aday)
python -m ml.calibrate     # konformal aralık
python -m ml.eda_tubitak   # EDA raporu
```

## Ölçümler (özet)

| | Değer |
|---|---|
| Temiz veri | 197.873 satır · 44 marka · 532 model |
| Eğitim / test | 158.298 / 39.575 |
| v2 test | R² **0,9724** · RMSE 157.986,66 TL · MAE 78.385,83 TL |
| v2 5 katlı CV | R² 0,9679 ± 0,0039 · RMSE 172.329,21 ± 11.719,13 TL |
| Aralık kapsaması | hedef %80 → gerçekleşen %80,49 · medyan genişlik 179.298 TL |

> **Uyarı:** `pip install shap` numpy'yi 2.x'e yükseltir ve kilitli `numpy==1.26.4` bozulur.
> Kurulumdan sonra `pip install "numpy==1.26.4" "shap==0.46.0"` komutunu birlikte çalıştırın.
