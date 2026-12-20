# `tests/` — pytest test paketi

194 test. Tamamı SQLite üzerinde geçici bir veritabanı ve `httpx` TestClient ile çalışır;
gerçek model artefaktlarını gerektirmeden servisler taklit (mock) edilerek doğrulanır.

```bash
python -m pytest tests/ -q       # tüm paket
python -m pytest tests/test_phase25_privacy.py -v
```

`pytest.ini` proje kökündedir (`testpaths = tests`, kısa iz, `UserWarning` yok sayılır).

| Dosya | Test | Kapsam |
|---|---|---|
| `test_phase1_catalog_expenses.py` | 34 | Katalog hiyerarşisi (Marka → Model → Yıl → Paket), düşük veri işareti, 2026 tarife dosyasının bütünlüğü, noter devir / plaka / MTV / sigorta tutarlarının resmî referanslarla karşılaştırılması, bilinmeyen araç için `422` |
| `test_phase23.py` | 12 | SHAP katkılarının toplanabilirliği (additivity), konformal aralığın genişliği ve kapsaması, aralık ters dönmemesi |
| `test_phase3_api.py` | 52 | Tüm API uç noktaları, kayıt/giriş/JWT, ilan oluşturma-listeleme-güncelleme-silme, yetki sınırları (`401` / `403`), kaydetme uç noktaları |
| `test_phase2_membership.py` | 18 | Üyelik akışı, fotoğraf doğrulama (adet, boyut, magic byte), çok fotoğraflı ilan oluşturma, kısmi yükleme başarısızlığında hiçbir dosyanın kalmaması, serbest başlık/açıklama kalıcılığı |
| `test_phase25_privacy.py` | 19 | Satıcı maskelemesi (e-posta ve tam soyad sızıntısı yok), telefon normalizasyonu ve görünen biçim, `PATCH /auth/me` davranışı, telefon iletişim izninin ilan yanıtlarına etkisi, izinsiz numarada `422` |
| `test_phase4_roles.py` | 34 | Rol tabanlı yetkilendirme: kurucu yönetici kilidi, rol başına ilan limitleri, galeri logosu, galeri başvurusu onay/ret, yönetici uç noktaları |
| `test_phase52_filters.py` | 25 | İlan filtreleri (`package`, yıl/km/fiyat aralığı, `damage`, `dealer`, `sort`), katalog `paket` seviyesinin yılsız birleştirilmesi, galeri adresi izinleri ve `PATCH /listings/{id}` şehir alanı |

Ek doğrulama (depoda betik olarak tutulmaz, elle çalıştırılır):

- `npx tsc -b --noEmit` ve `npm run build` — frontend derleme/tip denetimi
- Playwright ile tarayıcı turu: 1440 px ve 390 px, aydınlık ve gece modu — konsol hatası,
  yatay taşma ve WCAG altı kontrast sayısı sıfır olmalı
