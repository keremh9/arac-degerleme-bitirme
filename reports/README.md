# `reports/` — analiz ve değerlendirme raporları

Projenin veri ve modelleme kararlarını belgeleyen metin raporları.

| Dosya | İçerik |
|---|---|
| `faz2_tubitak_eda_raporu.md` | TÜBİTAK 2209-A ikinci el araç veri setinin keşifsel analizi: boyut ve sütunlar, eksiklik oranları, hedef değişkenin dağılımı (ham çarpıklık 134,65 → log dönüşümü sonrası 0,20), boya/değişen parça alanlarının veri setinde bulunmaması, `ml/config.py` şemasıyla uyum ve güncellenmesi gereken kategori listeleri |

Rapor `python -m ml.eda_tubitak` ile yeniden üretilebilir; çıktı `data/raw/tubitak/`
altındaki ham veri setinden hesaplanır.

Model metrikleri ve karşılaştırma tabloları [`models/`](../models/README.md) altındaki JSON
dosyalarında tutulur; ana özet [kök `README.md`](../README.md) içindedir.
