"""FastAPI uygulaması: uç noktaları birleştirir ve açılışta veritabanını hazırlar."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, text

from backend.config import get_settings
from backend.db.database import get_session_factory, init_db
from backend.db.models import Listing
from backend.db.seed import seed_database
from backend.routers import admin, auth, listings, saved, users, valuation
from backend.schemas import HealthOut

logger = logging.getLogger(__name__)

VERSION = "3.1.0"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Açılış/kapanış işleri.

    Açılışta tablolar oluşturulur ve demo verisi (idempotent) eklenir. Seed'in
    başarısız olması uygulamayı **düşürmez**: vitrin boş kalır ama servis
    ayakta olur ve hata günlüğe yazılır.
    """
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%H:%M:%S",
    )

    init_db()

    session = get_session_factory()()
    try:
        seed_database(session)
    except Exception:
        logger.exception("Seed verisi eklenemedi; servis boş vitrinle devam ediyor.")
    finally:
        session.close()

    # Katalog yanıt önbelleğini açılışta ısıt: marka listesi ve her markanın
    # model listesi bellekte hazır olsun; ilk GET /api/catalog isteği disk/DB
    # beklemeden dönsün. Veri seti yoksa servis ayakta kalır ve istek anında
    # 503 döner.
    try:
        from backend.services.catalog import warm_catalog_cache

        warm_catalog_cache()
    except Exception:  # noqa: BLE001
        logger.warning("Katalog önbelleği açılışta ısıtılamadı; ilk istekte yüklenecek.")

    yield


def create_app() -> FastAPI:
    """Uygulama örneğini kurar. Testler de bu fabrikayı kullanır."""
    settings = get_settings()

    app = FastAPI(
        title=settings.app_name,
        version=VERSION,
        description=(
            "İkinci el araç değerleme, açıklanabilirlik (SHAP), güven aralığı, "
            "emsal analizi ve ilan yönetimi API'si."
        ),
        lifespan=lifespan,
    )

    # Arayüz ayrı bir kökenden (Vite dev sunucusu) çağıracağı için CORS gerekli.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"] if settings.debug else [],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(admin.router)
    app.include_router(valuation.router)
    app.include_router(listings.router)
    app.include_router(saved.router)

    # --- Yüklenen fotoğraflar --------------------------------------------
    # İlan fotoğrafları ``/uploads/listings/<uuid>.<ext>`` yolundan sunulur.
    # Klasör açılışta oluşturulur; StaticFiles mevcut olmayan bir klasörle
    # kurulamayacağı için burada hazırlanır.
    uploads_dir = Path(settings.uploads_dir)
    (uploads_dir / "listings").mkdir(parents=True, exist_ok=True)
    (uploads_dir / "logos").mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=str(uploads_dir)), name="uploads")

    @app.get("/health", response_model=HealthOut, tags=["system"], summary="Servis sağlığı")
    def health() -> HealthOut:
        """Servisin, modelin ve veritabanının durumunu bildirir."""
        database_ok = True
        listing_count = 0
        try:
            session = get_session_factory()()
            try:
                session.execute(text("SELECT 1"))
                listing_count = int(session.scalar(select(func.count(Listing.id))) or 0)
            finally:
                session.close()
        except Exception:
            database_ok = False
            logger.exception("Sağlık kontrolünde veritabanı hatası.")

        model_loaded = True
        try:
            from backend.services.valuation import get_valuation_service

            get_valuation_service()
        except Exception:  # noqa: BLE001
            model_loaded = False

        return HealthOut(
            status="ok" if (database_ok and model_loaded) else "degraded",
            environment=settings.environment,
            model_loaded=model_loaded,
            database_ok=database_ok,
            listing_count=listing_count,
            version=VERSION,
        )

    @app.get("/", tags=["system"], summary="Kök")
    def root() -> dict[str, Any]:
        """Kök yol: servis kimliği ve dokümantasyon bağlantısı."""
        return {
            "name": settings.app_name,
            "version": VERSION,
            "docs": "/docs",
            "health": "/health",
        }

    return app


app = create_app()
