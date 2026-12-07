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
    """Tabloları oluşturur (varsa dokunmaz)."""
    Base.metadata.create_all(bind=get_engine())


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
