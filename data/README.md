# `data/` — veri setleri (depoya eklenmez)

Ham ve işlenmiş araç ilanı verileri burada tutulur. Dosyaların tamamı `.gitignore`
kapsamındadır: **hiçbir veri dosyası depoya eklenmez**, yalnızca klasörleri ayakta tutan
`.gitkeep` dosyaları izlenir. Bu, veri setinin telif/lisans koşullarını korur.

## Klasörler

| Yol | İçerik |
|---|---|
| `raw/tubitak/arac_veriseti.csv` | Ham TÜBİTAK 2209-A veri seti — 202.282 satır / 25 sütun, Türkçe sütun adlarıyla |
| `raw/tubitak/train*.csv`, `val*.csv`, `test*.csv` | Kaynağın kendi hazır bölünmeleri (proje bunları kullanmaz; bölünme `ml/` içinde %80/%20 ve `random_state=42` ile yapılır) |
| `raw/tubitak/_KAYNAK_README.md` | Veri setinin kaynak açıklaması |
| `raw/listings_raw.csv` | Faz 1 sentetik veri (`ml/simulate_data.py` çıktısı) |
| `processed/listings_clean.csv` | Faz 1 sentetik verinin temizlenmiş hâli |

## Veri seti künyesi

| Özellik | Değer |
|---|---|
| Kaynak | `tambiyusuf/car-market-analysis-tubitak` — TÜBİTAK 2209-A kapsamında açık kaynak yayımlanan ikinci el ilan verisi |
| Ham satır / sütun | 202.282 / 25 |
| Temizlik sonrası | 197.873 satır (tam tekrar %0,16; iş kuralları ile aykırı fiyat/yıl/km %1,99) |
| Eğitim / test | 158.298 / 39.575 (%80 / %20, `random_state=42`) |
| Kapsam | 44 marka, 532 model, 82 şehir, 19 renk |
| Kişisel veri | Yok — ad, telefon, plaka, şasi numarası bulunmaz (KVKK) |

## Yeniden üretim

Veri setini bu klasöre koyduktan sonra:

```bash
python -m ml.eda_tubitak     # keşifsel analiz → reports/faz2_tubitak_eda_raporu.md
python -m ml.train_real      # v1 modeli
python -m ml.tune_real       # v2 modeli
python -m ml.calibrate       # konformal aralık kalibrasyonu
```

Sütun eşlemesi ve temizlik kuralları [`ml/data_adapter.py`](../ml/data_adapter.py), yol
tanımları [`ml/config.py`](../ml/config.py) içindedir. Veri kaynağı değişirse yalnızca
`data_adapter.py` güncellenir; ön işleme ve eğitim kodu değişmez.
