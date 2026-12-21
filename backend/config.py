"""Backend yapılandırması.

Tüm ayarlar ortam değişkenlerinden okunur ve tek bir örnek üzerinden erişilir.
Varsayılanlar **yerel geliştirme** içindir: güvenli ama üretim için yeterli
olmayan değerler (örn. geliştirme JWT anahtarı) bilinçli olarak seçilmiştir ki
yanlışlıkla üretime çıkıldığında fark edilsin.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Servis ayarları. ``.env`` dosyası ve ortam değişkenleri okunur."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Genel ------------------------------------------------------------
    app_name: str = "Araç Değerleme ve Piyasa Analiz Platformu"
    environment: str = "development"
    debug: bool = True

    # --- Veritabanı -------------------------------------------------------
    # Varsayılan: proje kökündeki yerel SQLite dosyası.
    database_url: str = f"sqlite:///{(PROJECT_ROOT / 'arac_degerleme.db').as_posix()}"

    # --- JWT --------------------------------------------------------------
    # Üretimde MUTLAKA ortam değişkeniyle değiştirilmelidir.
    jwt_secret_key: str = "gelistirme-ortami-anahtari-degistirilmeli"
    jwt_algorithm: str = "HS256"
    jwt_expires_minutes: int = 60 * 24 * 7  # 7 gün

    # --- Google girişi ----------------------------------------------------
    # Tanımlıysa Google ID token'ı gerçekten doğrulanır. Boşsa demo akışı
    # devreye girer (yalnızca development ortamında izin verilir).
    google_client_id: str | None = None

    # --- E-posta (OTP) ----------------------------------------------------
    # ``SMTP_HOST`` ve ``SMTP_USER`` tanımlıysa doğrulama kodları gerçek SMTP
    # ile gönderilir (STARTTLS). Tanımlı değilse geliştirme modunda kod
    # backend günlüğüne yazılır; testler de bu yolu kullanır.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_pass: str | None = None
    # Gönderen adı sabittir ("Araç Değer"); adres SMTP_USER'dır.
    smtp_from_name: str = "Araç Değer"

    # --- E-posta doğrulama kodları (OTP) ----------------------------------
    email_code_ttl_minutes: int = 10
    email_code_max_attempts: int = 5
    email_code_resend_seconds: int = 60

    # --- Yüklenen dosyalar ------------------------------------------------
    # İlan fotoğrafları bu klasörün ``listings/`` alt klasörüne yazılır ve
    # ``/uploads`` yolundan statik olarak sunulur. Testler geçici bir klasöre
    # yönlendirir; depoya hiçbir yüklenmiş dosya girmez (.gitignore).
    uploads_dir: str = str(PROJECT_ROOT / "backend" / "uploads")

    # --- Roller -----------------------------------------------------------
    # Kurucu süper yönetici. Bu e-posta ile kayıt olan / giriş yapan hesap
    # her zaman ``admin`` rolüne senkronize edilir ve rolü hiçbir API
    # isteğiyle düşürülemez (bkz. ``backend/services/roles.py``).
    super_admin_email: str = "keremhkn7@gmail.com"

    # --- İş kuralları -----------------------------------------------------
    # İlan fiyatı, model tahmininin bu yüzdesi veya daha altındaysa fırsat.
    deal_threshold_pct: float = 10.0
    # Emsal sorgusunda kabul edilen yıl ve kilometre toleransı.
    comparable_year_tolerance: int = 2
    comparable_km_tolerance: int = 60_000
    comparable_limit: int = 10

    # --- Test -------------------------------------------------------------
    # Testler bu bayrağı açarak demo Google akışını etkinleştirir.
    allow_google_demo: bool = False


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Ayarları süreç ömrü boyunca tek örnek olarak tutar."""
    return Settings()
