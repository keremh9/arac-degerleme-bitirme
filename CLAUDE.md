# Proje: Makine Öğrenmesi Tabanlı Dinamik Araç Değerleme ve Piyasa Analiz Platformu

## Proje Özeti ve Hedef
- **Amaç:** İkinci el araç alıcıları, satıcıları ve küçük ölçekli galeriler için güncel piyasa verilerine dayalı dinamik fiyat tahmini, değerleme güven aralığı ve açıklanabilirlik (SHAP) sunan web platformu.
- **Kapsam:** 6 aylık tek kişilik lisans bitirme projesi.

## Teknoloji Yığını (Tech Stack)
- **Makine Öğrenmesi & Veri Bilimi:** Python 3.11+, pandas, numpy, scikit-learn (Ridge Regression), XGBoost, LightGBM, SHAP, joblib.
- **Backend:** FastAPI, Uvicorn, Pydantic, SQLite (SQLAlchemy / sqlite3).
- **Frontend:** React (Vite + TypeScript veya JavaScript + Tailwind CSS).

## Dizin Yapısı
- data/raw/: Ham ilan veri setleri (CSV/JSON) - Git'e eklenmez.
- data/processed/: Temizlenmiş ve özellik mühendisliği (feature engineering) uygulanmış veri setleri.
- ml/: Keşifçi veri analizi (EDA), veri ön işleme pipeline'ı, Ridge/LightGBM/XGBoost model eğitim betikleri ve SHAP analiz modülleri.
- ml/artifacts/: Eğitilmiş .joblib modelleri ve ön işleme dönüştürücüleri.
- ackend/: FastAPI uç noktaları (/predict, /explain, /market-trends), şemalar ve SQLite veritabanı katmanı.
- rontend/: Kullanıcı arayüzü (araç özellik giriş formu, tahmini fiyat, SHAP faktör grafikleri ve piyasa trendleri).

## Geliştirme Kuralları
- Tüm makine öğrenmesi modelleri (Ridge, LightGBM, XGBoost) aynı eğitim/test bölünmesi (train/test split) ve çapraz doğrulama (cross-validation) metrikleriyle (RMSE, MAE, R2) karşılaştırılmalıdır.
- Ön işleme adımları (OneHotEncoder, TargetEncoder, ölçeklendirme) veri sızıntısını (data leakage) önlemek için mutlaka sklearn.pipeline.Pipeline içinde kurulmalıdır.
- Her tahmin isteğinde en iyi performans gösteren modelin yanı sıra SHAP değerleri (hangi özelliğin fiyatı ne kadar artırdığı/azalttığı) JSON olarak döndürülmelidir.
- Kod içi açıklamalar ve API hata mesajları temiz, okunabilir ve modüler olmalıdır.

## Frontend ve UI/UX Tasarım Standartları
- Frontend geliştirirken mutlaka .claude/skills/frontend-design/SKILL.md dosyasındaki kuralları uygula.
- Arayüz "yapay zeka tarafından üretilmiş şablon" gibi değil; gerçek bir otomotiv veri analitiği ve ekspertiz yazılımı gibi sade, mat, keskin hatlı ve veri odaklı görünmelidir.
