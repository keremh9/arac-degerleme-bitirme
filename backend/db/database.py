"""Veritabanı oturumu ve başlatma yardımcıları."""

from __future__ import annotations

import logging
from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from backend.config import get_settings
from backend.db.models import Base

logger = logging.getLogger(__name__)

_engine: Engine | None = None
_SessionLocal: sessionmaker | None = None


def _enable_sqlite_foreign_keys(engine: Engine) -> None:
    """SQLite'ta yabancı anahtar kısıtlarını etkinleştirir.

    SQLite varsayılan olarak ``ON DELETE CASCADE`` kurallarını uygulamaz;
    bağlantı başına açıkça açılması gerekir. Bu olmadan bir kullanıcı silindiğinde
    ilanları öksüz kalırdı.
    """
    if engine.dialect.name != "sqlite":
        return

    @event.listens_for(engine, "connect")
    def _set_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def get_engine() -> Engine:
    """Süreç ömrü boyunca tek bir engine döndürür."""
    global _engine
    if _engine is None:
        settings = get_settings()
        connect_args = (
            {"check_same_thread": False}
            if settings.database_url.startswith("sqlite")
            else {}
        )
        _engine = create_engine(settings.database_url, connect_args=connect_args, future=True)
        _enable_sqlite_foreign_keys(_engine)
        logger.info("Veritabanı motoru hazır: %s", settings.database_url)
    return _engine


def get_session_factory() -> sessionmaker:
    """Oturum fabrikasını (tek örnek) döndürür."""
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)
    return _SessionLocal


def get_db() -> Iterator[Session]:
    """FastAPI bağımlılığı: istek başına bir oturum açar ve kapatır."""
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()


def init_db() -> None:
    """Tabloları oluşturur (varsa dokunmaz) ve hafif göçleri uygular."""
    engine = get_engine()
    Base.metadata.create_all(bind=engine)
    _apply_light_migrations(engine)
    _sync_super_admin()


def _sync_super_admin() -> None:
    """Açılışta kurucu süper yöneticinin rolünü ``admin``'e çeker.

    Göçlerden **sonra** çağrılır: ``role`` sütunu yeni eklenmiş olabilir.
    Hata uygulamayı düşürmez; yalnızca günlüğe yazılır.
    """
    from backend.services.roles import sync_super_admin

    session = get_session_factory()()
    try:
        sync_super_admin(session)
    except Exception:  # noqa: BLE001 - rol senkronizasyonu açılışı engellemesin
        logger.exception("Süper yönetici rolü senkronize edilemedi.")
    finally:
        session.close()


# Faz 2 ile eklenen sütunlar. ``create_all`` yalnızca **yeni** tabloları kurar;
# mevcut bir SQLite dosyasına sütun eklemez. Bu yüzden eksik sütunlar burada
# güvenli biçimde (ALTER TABLE ... ADD COLUMN) eklenir: mevcut satırlar
# korunur, varsayılanı NULL olur ve işlem birden çok kez çalıştırılabilir.
_ADDED_COLUMNS: dict[str, list[tuple[str, str]]] = {
    "listings": [("photo_urls", "TEXT")],
    # Faz 2.5: satıcı iletişim bilgileri. SQLite'ta boolean INTEGER'dır;
    # varsayılan 0 yani "izin yok" — rıza açıkça verilmeden numara gösterilmez.
    "users": [
        ("phone", "VARCHAR(30)"),
        ("allow_phone_contact", "BOOLEAN NOT NULL DEFAULT 0"),
        # Faz 3: rol tabanlı yetkilendirme. NOT NULL + varsayılan 'user'
        # olduğu için mevcut tüm hesaplar bireysel üye olarak kalır.
        ("role", "VARCHAR(16) NOT NULL DEFAULT 'user'"),
        ("dealer_name", "VARCHAR(200)"),
        ("dealer_logo_url", "VARCHAR(500)"),
        # Faz 5.2: ilan detayında gösterilen opsiyonel galeri adresi.
        ("dealer_address", "VARCHAR(300)"),
        # Kayıtta e-posta doğrulama (OTP). Göçle eklenen **mevcut** hesaplar
        # doğrulanmış sayılır (varsayılan 1); yalnızca bundan sonra açılan
        # e-posta/şifre hesapları kodla doğrulanır.
        ("email_verified", "BOOLEAN NOT NULL DEFAULT 1"),
    ],
    # Faz 5.2: gerçekçi galeri başvurusu künyesi. Eski başvurularda NULL kalır.
    "dealer_applications": [
        ("yetki_belgesi_no", "VARCHAR(50)"),
        ("vergi_dairesi", "VARCHAR(150)"),
        ("vergi_no", "VARCHAR(11)"),
        ("adres", "VARCHAR(500)"),
    ],
}


def _table_columns(engine: Engine, table: str) -> set[str]:
    """Mevcut tablonun sütun adlarını okur."""
    with engine.connect() as connection:
        rows = connection.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()
    return {str(row[1]) for row in rows}


def _apply_light_migrations(engine: Engine) -> None:
    """Eksik sütunları ekler. Yalnızca SQLite için gereklidir."""
    if engine.dialect.name != "sqlite":
        return

    for table, columns in _ADDED_COLUMNS.items():
        existing = _table_columns(engine, table)
        if not existing:  # tablo yoksa create_all zaten kurmuştur
            continue
        for column, sql_type in columns:
            if column in existing:
                continue
            with engine.begin() as connection:
                connection.exec_driver_sql(
                    f"ALTER TABLE {table} ADD COLUMN {column} {sql_type}"
                )
            logger.info("Göç uygulandı: %s.%s sütunu eklendi.", table, column)


def reset_engine() -> None:
    """Motor ve oturum fabrikasını sıfırlar. **Yalnızca testler için.**

    Testler geçici bir SQLite dosyasına yönlendirme yaparken önbelleğe alınmış
    engine'i temizlemek gerekir; aksi hâlde önceki veritabanına bağlı kalınır.
    """
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _SessionLocal = None
