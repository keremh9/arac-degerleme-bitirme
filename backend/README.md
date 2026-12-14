# `backend/` — FastAPI servisi

Araç Değer platformunun tüm sunucu tarafı: değerleme, 2026 gider/vergi hesabı, katalog,
üyelik, ilan yönetimi, fotoğraf yükleme ve piyasa verisi. Uygulama `backend.main:app`
üzerinden çalışır (`uvicorn backend.main:app --reload --port 8000`).

Değerleme uç noktaları **ziyaretçiye açıktır**; ilan oluşturma, güncelleme, silme, fotoğraf
yükleme ve favori işlemleri `Authorization: Bearer <JWT>` başlığı ister.

## Dosya ve klasörler

| Yol | Görev |
|---|---|
| `main.py` | Uygulama fabrikası; router'ları birleştirir, `/health` ve `/` tanımlar, açılışta tabloları oluşturur, `/uploads` statik yolunu bağlar |
| `config.py` | Tüm ayarların tek kaynağı (`Settings`). Ortam değişkenlerinden okunur; varsayılanlar bilinçli olarak yalnızca geliştirme içindir |
| `schemas.py` | Pydantic v2 istek/yanıt modelleri (araç girdisi, kimlik doğrulama, ilan ve servis yanıtları) |
| `security.py` | PBKDF2 parola hashleme/doğrulama, JWT üretimi ve çözümü, Google `id_token` doğrulaması |
| `dependencies.py` | FastAPI bağımlılıkları: veritabanı oturumu, zorunlu (`CurrentUser`) ve opsiyonel kimlik |
| `routers/` | API uç noktaları (aşağıda) |
| `services/` | İş mantığı katmanı (aşağıda) |
| `db/` | SQLAlchemy modelleri, oturum fabrikası, açılış göçleri, seed |
| `data/` | `tarifeler_2026.json` (resmî 2026 tarifeleri) ve `ek_katalog.json` (veri setinde olmayan 29 popüler model) |
| `uploads/` | Yüklenen ilan fotoğrafları — **kullanıcı verisi, depoya eklenmez**; yalnızca `.gitkeep` izlenir |

## `routers/`

| Dosya | Uç noktalar |
|---|---|
| `valuation.py` | `POST /predict`, `POST /predict/what-if`, `POST /explain`, `POST /expenses`, `GET /catalog`, `GET /catalog/specs`, `GET /comparables`, `GET /market-trends` |
| `auth.py` | `POST /auth/register`, `POST /auth/login`, `POST /auth/google`, `GET /auth/me`, `PATCH /auth/me` |
| `listings.py` | `GET/POST/PATCH/DELETE /listings`, `GET /listings/{id}`, `POST /listings/upload-photos`, `POST /listings/preview-price`, `POST /listings/compare` |
| `saved.py` | `GET /saved-listings`, `POST /saved-listings/{id}`, `DELETE /saved-listings/{id}` |

## `services/`

| Dosya | Sorumluluk |
|---|---|
| `valuation.py` | `ml/` katmanına tek köprü. Model, ön işleme dönüştürücüsü, SHAP açıklayıcısı ve aralık kalibratörü süreç ömrü boyunca **bir kez** yüklenir; tahmin + aralık paketlemesi ve fırsat eşiği tek yerde uygulanır |
| `catalog.py` | Marka → Model → Yıl → Paket hiyerarşisi gerçek veri setinden üretilir; 5 kayıttan az kombinasyonlar `dusuk_veri: true` ile işaretlenir, `ek_katalog.json` modelleri `kayit_sayisi: 0` ile eklenir |
| `expenses.py` | Saf ve deterministik 2026 gider hesabı: noter devir (nispi harç + noter ücreti + tescil + yazı ücreti), plaka basım, yıllık MTV (I) sayılı tarife, trafik sigortası + kasko referans bandı. Hiçbir tutar kodda sabit değildir |
| `market.py` | Temizlenmiş veri setini tembel (lazy) yükler; emsal sorguları ve piyasa özeti/trendleri üretir |
| `privacy.py` | Satıcı adı maskeleme (`Kerem H.`), telefon normalizasyonu (`05321234567`), görünen biçim ve `tel:` bağlantısı. Gizlilik kuralının tek uygulama noktası |
| `uploads.py` | Fotoğraf doğrulama (**magic byte**, uzantı değil), UUID4 adıyla diske yazma, silme, URL yardımcıları |

## `db/`

| Dosya | İçerik |
|---|---|
| `models.py` | `users` (e-posta/şifre + Google, telefon ve iletişim izni), `listings` (tahmin ve aralık **oluşturma anında dondurulur**), `saved_listings` (bileşik PK), `valuation_history` |
| `database.py` | Motor ve oturum fabrikası; açılışta `_apply_light_migrations` ile `ALTER TABLE` — mevcut SQLite dosyası veri kaybı olmadan güncellenir |
| `seed.py` | Yalnızca demo kullanıcı. **Sahte ilan, stok fotoğraf veya uydurma fiyat üretilmez** |

## Çalıştırma

```bash
# proje kökünden
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

- Swagger: <http://localhost:8000/docs>
- Sağlık: <http://localhost:8000/health> — servis, model ve veritabanı durumunu döner

Ortam değişkenleri proje kökündeki `.env` dosyasından okunur (`DATABASE_URL`,
`JWT_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `ENVIRONMENT`, `DEBUG`). Dosya depoya eklenmez.

Testler: proje kökünden `python -m pytest tests/ -q`.
