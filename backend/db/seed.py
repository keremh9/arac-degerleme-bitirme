"""Başlangıç (seed) verisi: yalnızca demo **hesabı**, sahte ilan yok.

Faz 1'de ürün, veri setinden fiyatlanmış sahte ilanlarla doldurulmuyor.
Vitrin ve ilan yayınlama akışı Faz 2'de üyelikle birlikte gelecek. Bu
dosyada yalnızca testlerin ve geliştirme oturumlarının kullanabileceği tek
bir demo kullanıcı tanımlıdır; ilan, fotoğraf veya fiyat üretilmez.

**Idempotent:** Uygulama her ayağa kalkışında çağrılır, ancak demo kullanıcısı
zaten varsa hiçbir şey yapmaz.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import User
from backend.security import hash_password

logger = logging.getLogger(__name__)

DEMO_PASSWORD = "demo12345"

# Demo hesabı. Alan adı olarak ``example.com`` kullanılır: RFC 2606 ile
# ayrılmış, gerçek bir kutuya gitmeyen ve e-posta doğrulayıcılarının kabul
# ettiği bir alan adıdır.
SEED_USERS: list[dict[str, Any]] = [
    {
        "email": "demo@example.com",
        "full_name": "Demo Kullanıcı",
        "password": DEMO_PASSWORD,
    },
]

# Sahte ilan tanımı yoktur. Liste, arayüzün ve testlerin sabit bir API'ye
# güvenebilmesi için boş tutulur.
SEED_LISTINGS: list[dict[str, Any]] = []


def _get_or_create_user(db: Session, spec: dict[str, Any]) -> User:
    """Kullanıcıyı e-postaya göre bulur, yoksa oluşturur."""
    existing = db.scalar(select(User).where(User.email == spec["email"]))
    if existing is not None:
        return existing

    user = User(
        email=spec["email"],
        full_name=spec["full_name"],
        password_hash=hash_password(spec["password"]),
        # Geliştirme demo hesabı hazır kurulmuş bir hesaptır; kod istemez.
        email_verified=True,
    )
    db.add(user)
    db.flush()  # id almak için; commit çağıran tarafta yapılır
    return user


def seed_database(db: Session, *, force: bool = False) -> dict[str, int]:
    """Demo hesabını ekler. Zaten eklenmişse hiçbir şey yapmaz.

    Args:
        db: Aktif oturum.
        force: True ise mevcut demo verisi olsa bile yeniden oluşturur.
            (Testlerde temiz kurulum için kullanılır.)

    Returns:
        Eklenen kullanıcı ve ilan sayısını içeren sözlük. İlan her zaman 0'dır.
    """
    already_seeded = db.scalar(select(User).where(User.email == SEED_USERS[0]["email"]))
    if already_seeded is not None and not force:
        logger.info("Demo hesabı zaten mevcut; seed atlanıyor.")
        return {"users": 0, "listings": 0}
    users = [_get_or_create_user(db, spec) for spec in SEED_USERS]
    db.commit()
    logger.info("Seed tamamlandı: %d kullanıcı, 0 ilan", len(users))
    return {"users": len(users), "listings": 0}
