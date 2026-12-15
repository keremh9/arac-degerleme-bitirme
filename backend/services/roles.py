"""Rol yetkilendirmesinin tek kaynağı.

Bu modül üç şeyi garanti eder:

* **Kurucu süper yönetici kilidi** — ``SUPER_ADMIN_EMAIL`` ile eşleşen hesap
  her zaman ``admin`` rolündedir. Senkronizasyon hem uygulama açılışında hem
  de o hesap giriş/kayıt/Google akışından geçtiğinde çalışır.
* **Rol düşürme koruması** — hiçbir API isteği süper yöneticinin rolünü
  değiştiremez (``is_super_admin`` ile uç noktalar önceden reddeder).
* **İlan limiti kuralı** — rol başına aktif ilan üst sınırı ve kullanıcıya
  gösterilecek Türkçe mesaj tek yerde yazılır.

Yetki kararları burada, uygulaması uç noktalarda: handler'lar yalnızca
``can_manage_listing`` ve ``listing_limit_message`` çağırır, kendi kurallarını
yeniden yazmaz.
"""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.db.models import LISTING_LIMITS, ROLE_ADMIN, ROLES, User

logger = logging.getLogger(__name__)


def super_admin_email() -> str:
    """Kurucu süper yöneticinin e-postası (küçük harf, kırpılmış)."""
    return get_settings().super_admin_email.strip().lower()


def normalize_email(email: str | None) -> str:
    """E-postayı karşılaştırma biçimine getirir."""
    return (email or "").strip().lower()


def is_super_admin(user: User | None) -> bool:
    """Kullanıcı kurucu süper yönetici mi?

    Yalnızca e-posta karşılaştırılır: rol alanı bu hesap için zaten
    senkronize edilir, ama e-posta kuralın kendisidir.
    """
    if user is None:
        return False
    return normalize_email(user.email) == super_admin_email()


def sync_super_admin(db: Session) -> User | None:
    """Süper yönetici hesabı varsa rolünü ``admin``'e çeker.

    Kayıt yoksa **oluşturulmaz**: varsayılan e-posta gerçek bir kişiye ait
    olabilir ve sahipsiz bir hesap açmak yanlış olurdu. Hesap ilk kez kayıt
    olduğunda ``auth.sync_user_role`` devreye girer.

    Returns:
        Senkronize edilen kullanıcı ya da hesap yoksa ``None``.
    """
    email = super_admin_email()
    if not email:
        return None

    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        return None

    if user.role != ROLE_ADMIN:
        logger.info(
            "Süper yönetici rolü senkronize edildi: id=%s (%s → admin)",
            user.id,
            user.role,
        )
        user.role = ROLE_ADMIN
        db.commit()
        db.refresh(user)
    return user


def sync_user_role(db: Session, user: User) -> User:
    """Kimlik doğrulama sonrası rolü kurala göre düzeltir.

    Şu an tek kural süper yönetici kilididir; ileride başka otomatik rol
    kuralları eklenirse tek yer burasıdır. Değişiklik yoksa commit edilmez.
    """
    if is_super_admin(user) and user.role != ROLE_ADMIN:
        logger.info("Süper yönetici rolü atandı: id=%s", user.id)
        user.role = ROLE_ADMIN
        db.commit()
        db.refresh(user)
    return user


def validate_role(value: str) -> str:
    """Rol değerini doğrular; tanınmıyorsa ``ValueError``."""
    role = (value or "").strip().lower()
    if role not in ROLES:
        raise ValueError(f"Geçersiz rol: {value!r}. Beklenen: {', '.join(ROLES)}.")
    return role


def listing_limit(role: str) -> int | None:
    """Rolün aktif ilan üst sınırı (``None`` = sınırsız).

    Bilinmeyen bir rol gelirse en kısıtlayıcı varsayılan (bireysel üye)
    uygulanır: yetki verirken değil, kısıtlarken yanıl.
    """
    return LISTING_LIMITS.get((role or "").strip().lower(), LISTING_LIMITS["user"])


def listing_limit_message(role: str, limit: int) -> str:
    """Limite takılan kullanıcıya gösterilecek Türkçe metin."""
    if role == "dealer":
        return f"Onaylı galeri hesapları en fazla {limit} aktif ilan yayınlayabilir."
    return f"Bireysel hesaplar en fazla {limit} aktif ilan yayınlayabilir."


def limit_reached_message(role: str) -> str | None:
    """Role göre limit aşım mesajı; sınırsız rolde ``None``."""
    limit = listing_limit(role)
    if limit is None:
        return None
    return listing_limit_message(role, limit)


def can_manage_listing(user: User | None, owner_id: int) -> bool:
    """İlanı düzenleme/silme yetkisi.

    Kural: ilanın sahibi **veya** ``admin``. Galeri rolü ek bir yetki
    vermez — onaylı galeri de yalnızca kendi ilanlarını yönetir.
    """
    if user is None:
        return False
    return user.role == ROLE_ADMIN or user.id == owner_id
