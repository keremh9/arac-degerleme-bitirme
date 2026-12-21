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
| `security.py` | PBKDF2 parola hashleme/doğrulama, JWT üretimi ve çözümü, Google `access_token` doğrulaması (`userinfo`) |
| `dependencies.py` | FastAPI bağımlılıkları: veritabanı oturumu, zorunlu (`CurrentUser`) ve opsiyonel kimlik |
| `routers/` | API uç noktaları (aşağıda) |
| `services/` | İş mantığı katmanı (aşağıda) |
| `db/` | SQLAlchemy modelleri, oturum fabrikası, açılış göçleri, seed |
| `data/` | `tarifeler_2026.json` (resmî 2026 tarifeleri) ve `ek_katalog.json` (veri setinde olmayan 29 popüler model) |
| `uploads/` | Yüklenen ilan fotoğrafları ve galeri logoları — **kullanıcı verisi, depoya eklenmez**; yalnızca `.gitkeep` izlenir |

## `routers/`

| Dosya | Uç noktalar |
|---|---|
| `valuation.py` | `POST /predict`, `POST /predict/what-if`, `POST /explain`, `POST /expenses`, `GET /catalog`, `GET /catalog/specs`, `GET /comparables`, `GET /market-trends` |
| `auth.py` | `POST /auth/register`, `POST /auth/login`, `POST /auth/google`, `GET /auth/me`, `PATCH /auth/me` |
| `listings.py` | `GET/POST/PATCH/PUT/DELETE /listings`, `GET /listings/{id}`, `POST /listings/upload-photos`, `POST /listings/preview-price`, `POST /listings/compare`. `GET /listings` filtreleri: `brand`, `model`, `package`, `dealer`, `min_price`, `max_price`, `min_year`, `max_year`, `min_km`, `max_km`, `damage=clear\|recorded`, `only_dealers=true`, `mine=true`, `deals_only=true`; sıralama `sort=newest\|price_asc\|price_desc\|km_asc`. Yanıtlar `seller_role`, `dealer_name`, `dealer_logo_url`, `dealer_address` taşır |
| `users.py` | `GET/POST /users/me/dealer-application`, `POST /users/me/dealer-logo` (yalnızca galeri/yönetici, PNG/JPEG/WebP, en fazla 2 MB) |
| `admin.py` | `GET /admin/users?q=`, `PATCH /admin/users/{id}/role`, `POST /admin/dealer-applications/{id}/decide`. Hepsi `role == "admin"` gerektirir |
| `saved.py` | `GET /saved-listings`, `POST /saved-listings/{id}`, `DELETE /saved-listings/{id}` |

## `services/`

| Dosya | Sorumluluk |
|---|---|
| `valuation.py` | `ml/` katmanına tek köprü. Model, ön işleme dönüştürücüsü, SHAP açıklayıcısı ve aralık kalibratörü süreç ömrü boyunca **bir kez** yüklenir; tahmin + aralık paketlemesi ve fırsat eşiği tek yerde uygulanır |
| `catalog.py` | Marka → Model → Yıl → Paket hiyerarşisi gerçek veri setinden üretilir; 5 kayıttan az kombinasyonlar `dusuk_veri: true` ile işaretlenir, `ek_katalog.json` modelleri `kayit_sayisi: 0` ile eklenir. `seviye=paket` için `yil` verilmezse `all_packages` tüm yılların paketlerini birleştirir (ilan filtreleriyle aynı liste) |
| `expenses.py` | Saf ve deterministik 2026 gider hesabı: noter devir (nispi harç + noter ücreti + tescil + yazı ücreti), plaka basım, yıllık MTV (I) sayılı tarife, trafik sigortası + kasko referans bandı. Hiçbir tutar kodda sabit değildir |
| `market.py` | Temizlenmiş veri setini tembel (lazy) yükler; emsal sorguları ve piyasa özeti/trendleri üretir |
| `privacy.py` | Satıcı adı maskeleme (`Kerem H.`), telefon normalizasyonu (`05321234567`), görünen biçim ve `tel:` bağlantısı. Gizlilik kuralının tek uygulama noktası |
| `roles.py` | Rol kurallarının tek kaynağı: `admin`/`dealer`/`user`, rol başına aktif ilan limiti (3 / 30 / sınırsız), süper yönetici e-posta kilidi, ilan düzenleme-silme yetkisi |
| `uploads.py` | Fotoğraf doğrulama (**magic byte**, uzantı değil), UUID4 adıyla diske yazma, silme, URL yardımcıları; galeri logosu için ayrı `uploads/logos/` akışı ve 2 MB sınırı |

## `db/`

| Dosya | İçerik |
|---|---|
| `models.py` | `users` (e-posta/şifre + Google, telefon ve iletişim izni, **rol / galeri adı / galeri logosu / galeri adresi**), `listings` (tahmin ve aralık **oluşturma anında dondurulur**), `saved_listings` (bileşik PK), `valuation_history`, `dealer_applications` (galeri başvuruları) |
| `database.py` | Motor ve oturum fabrikası; açılışta `_apply_light_migrations` ile `ALTER TABLE` — mevcut SQLite dosyası veri kaybı olmadan güncellenir; ardından süper yönetici e-postası `admin` rolüne senkronlanır |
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
