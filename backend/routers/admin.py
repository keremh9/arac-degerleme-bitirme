"""Yönetici uç noktaları: üye listesi, rol ataması ve galeri başvuruları.

Bu dosyadaki **her** uç nokta ``role == 'admin'`` ister. Yetki denetimi tek bir
bağımlılıkta (``require_admin``) toplanmıştır; handler'lar kendi rollerini
kontrol etmez.

Kurucu süper yönetici (``SUPER_ADMIN_EMAIL``) korumalıdır:

* Rolü ``PATCH /admin/users/{id}/role`` ile **değiştirilemez** (403).
* Hiçbir yönetim işlemi bu hesabı devre dışı bırakamaz veya silemez.
"""

from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select

from backend.db.models import (
    APPLICATION_APPROVED,
    APPLICATION_PENDING,
    APPLICATION_REJECTED,
    ROLE_ADMIN,
    ROLE_DEALER,
    DealerApplication,
    Listing,
    User,
)
from backend.dependencies import CurrentUser, DbSession
from backend.schemas import (
    AdminUserOut,
    AdminUsersOut,
    DealerApplicationDecision,
    DealerApplicationOut,
    RoleUpdateRequest,
)
from backend.services import roles, uploads

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"])


def require_admin(user: CurrentUser) -> User:
    """Yönetici olmayan isteği 403 ile reddeder."""
    if user.role != ROLE_ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu işlem için yönetici yetkisi gerekiyor.",
        )
    return user


AdminUser = Annotated[User, Depends(require_admin)]


def _application_out(app: DealerApplication, user: User | None) -> DealerApplicationOut:
    """Başvuruyu, başvuranın adı/e-postasıyla birlikte şemaya çevirir."""
    out = DealerApplicationOut.model_validate(app)
    if user is not None:
        out.user_full_name = user.full_name
        out.user_email = user.email
        out.user_dealer_logo_url = user.dealer_logo_url
    return out


# Türkçe büyük/küçük harf katlama tablosu.
#
# Neden gerekli: SQLite'ın ``lower()`` işlevi yalnızca ASCII harfleri
# katlar. "Bireysel Üye" değeri ``lower()`` sonrası hâlâ "Üye" taşır ve
# "üye" araması eşleşmez. Arama bu yüzden veritabanında değil Python
# tarafında yapılır; yönetici panelinde üye sayısı bu maliyeti kaldırır.
_FOLD = str.maketrans(
    {
        "İ": "i",
        "I": "i",
        "ı": "i",
        "Ş": "s",
        "ş": "s",
        "Ğ": "g",
        "ğ": "g",
        "Ç": "c",
        "ç": "c",
        "Ö": "o",
        "ö": "o",
        "Ü": "u",
        "ü": "u",
    }
)


def _fold(text: str | None) -> str:
    """Türkçe karakterleri sadeleştirip küçük harfe indirir."""
    return (text or "").translate(_FOLD).lower()


def _matches(user: User, needle: str) -> bool:
    """Üye adı, e-postası veya galeri adı arama metnini içeriyor mu?"""
    return any(
        needle in _fold(value)
        for value in (user.email, user.full_name, user.dealer_name)
    )


@router.get("/users", response_model=AdminUsersOut, summary="Üyeler ve galeri başvuruları")
def list_users(
    db: DbSession,
    _admin: AdminUser,
    q: str | None = Query(default=None, max_length=200, description="Ad veya e-posta araması"),
    limit: int = Query(default=200, ge=1, le=500),
) -> AdminUsersOut:
    """Kayıtlı üyeleri (ilan sayısıyla) ve **bekleyen** galeri başvurularını döndürür.

    Arama Türkçe karakter katlamalı ve büyük/küçük harf duyarsızdır; ad soyad,
    e-posta ve galeri adını birlikte tarar (bkz. ``_fold``). Sonuçlar en yeni
    kayıt önce olacak biçimde sıralanır ve ``limit`` aramadan **sonra**
    uygulanır: aksi hâlde eşleşen kayıt ilk sayfanın dışında kalabilirdi.
    """
    statement = select(User).order_by(User.created_at.desc())
    users = list(db.scalars(statement).all())

    if q and q.strip():
        needle = _fold(q.strip())
        users = [user for user in users if _matches(user, needle)]

    users = users[:limit]

    # Aktif ilan sayıları tek sorguda toplanır (N+1 yok).
    counts: dict[int, int] = {}
    if users:
        rows = db.execute(
            select(Listing.owner_id, func.count(Listing.id))
            .where(
                Listing.owner_id.in_([user.id for user in users]),
                Listing.is_active.is_(True),
            )
            .group_by(Listing.owner_id)
        ).all()
        counts = {owner_id: int(count) for owner_id, count in rows}

    admin_email = roles.super_admin_email()
    user_rows = [
        AdminUserOut(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=user.role,  # type: ignore[arg-type]
            dealer_name=user.dealer_name,
            dealer_logo_url=user.dealer_logo_url,
            dealer_address=user.dealer_address,
            listing_count=counts.get(user.id, 0),
            created_at=user.created_at,
            is_super_admin=roles.normalize_email(user.email) == admin_email,
        )
        for user in users
    ]

    applications = _pending_applications(db)

    return AdminUsersOut(
        users=user_rows,
        applications=applications,
        pending_application_count=len(applications),
    )


def _pending_applications(db) -> list[DealerApplicationOut]:
    """Bekleyen başvuruları, başvuran bilgisiyle döndürür (eskiden yeniye)."""
    rows = db.execute(
        select(DealerApplication, User)
        .outerjoin(User, DealerApplication.user_id == User.id)
        .where(DealerApplication.status == APPLICATION_PENDING)
        .order_by(DealerApplication.created_at.asc())
    ).all()
    return [_application_out(app, user) for app, user in rows]


@router.patch(
    "/users/{user_id}/role",
    response_model=AdminUserOut,
    summary="Üye rolünü değiştir",
)
def update_user_role(
    user_id: int,
    payload: RoleUpdateRequest,
    db: DbSession,
    admin: AdminUser,
) -> AdminUserOut:
    """Üyenin rolünü kalıcı olarak günceller.

    Kurallar:
        * Süper yöneticinin rolü değiştirilemez (403).
        * Yönetici kendi rolünü de düşüremez: kilitlenmeyi önlemek için
          kendi hesabında yalnızca ``admin`` değerini gönderebilir.
        * ``admin`` yapılan üye ilan sınırından muaf olur; ``dealer``
          yapılan üyenin galeri adı boşsa e-posta önekiyle doldurulmaz —
          galeri adını kendisi belirler.
    """
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Üye bulunamadı.")

    if roles.is_super_admin(target):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kurucu yönetici hesabının rolü değiştirilemez.",
        )

    if target.id == admin.id and payload.role != ROLE_ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Kendi yöneticilik yetkinizi kaldıramazsınız. Bu işlemi "
                "başka bir yönetici yapmalıdır."
            ),
        )

    # 'dealer' rolünden çıkarken galeri kimliği temizlenir: onaysız bir
    # hesabın vitrinde "Onaylı Galeri" rozetiyle görünmesi yanıltıcı olurdu.
    previous_role = target.role
    target.role = payload.role
    if payload.role != ROLE_DEALER and previous_role == ROLE_DEALER:
        target.dealer_name = None
        target.dealer_logo_url = None
        target.dealer_address = None

    db.commit()
    db.refresh(target)
    logger.info(
        "Rol güncellendi: üye=%s %s → %s (yönetici=%s)",
        target.id,
        previous_role,
        target.role,
        admin.id,
    )

    active_count = int(
        db.scalar(
            select(func.count(Listing.id)).where(
                Listing.owner_id == target.id,
                Listing.is_active.is_(True),
            )
        )
        or 0
    )
    return AdminUserOut(
        id=target.id,
        email=target.email,
        full_name=target.full_name,
        role=target.role,  # type: ignore[arg-type]
        dealer_name=target.dealer_name,
        dealer_logo_url=target.dealer_logo_url,
        dealer_address=target.dealer_address,
        listing_count=active_count,
        created_at=target.created_at,
        is_super_admin=roles.is_super_admin(target),
    )


@router.delete(
    "/users/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Üyeyi ve bağlı verilerini kalıcı olarak sil",
)
def delete_user(
    user_id: int,
    db: DbSession,
    admin: AdminUser,
) -> None:
    """Üyeyi, ilişkili tüm kayıtları ve yerel fotoğraf dosyalarını siler.

    Kurallar:
        * Yönetici kendi hesabını silemez (400) — oturum anında düşerdi.
        * Kurucu süper yönetici hesabı silinemez (403).
        * Son kalan yönetici hesabı silinemez (400): sistem yönetimsiz kalmasın.

    Temizlenen kayıtlar: ilanlar (ve favori kayıtları), galeri başvuruları,
    e-posta doğrulama kodları, favori ilan kayıtları. Değerleme geçmişi
    satırları korunur, yalnızca ``user_id`` boşaltılır (denetim kaydı).
    Veritabanı silme işlemi başarılı olduktan **sonra** ilan fotoğrafları ve
    galeri logosu diskten kaldırılır; demo görselleri paylaşıldığı için korunur.
    """
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Üye bulunamadı.")

    if target.id == admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kendi hesabınızı silemezsiniz.",
        )

    if roles.is_super_admin(target):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kurucu yönetici hesabı silinemez.",
        )

    if target.role == ROLE_ADMIN:
        admin_count = int(
            db.scalar(select(func.count(User.id)).where(User.role == ROLE_ADMIN)) or 0
        )
        if admin_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Son kalan yönetici hesabı silinemez.",
            )

    # Diskten silinecek yerel dosyalar: ilanların fotoğrafları + galeri logosu.
    photos: list[str] = []
    for listing in target.listings:
        photos.extend(uploads.loads_urls(listing.photo_urls))
        if listing.photo_url:
            photos.append(listing.photo_url)
    logo_url = target.dealer_logo_url

    # ORM ilişkileri (cascade delete-orphan) ilan, favori, başvuru ve OTP
    # kodlarını birlikte siler; değerleme geçmişi SET NULL ile korunur.
    email = target.email
    db.delete(target)
    db.commit()

    uploads.delete_photos(photos)
    uploads.delete_logo(logo_url)

    logger.info("Üye silindi: id=%s e-posta=%s (yönetici=%s)", user_id, email, admin.id)


@router.post(
    "/dealer-applications/{app_id}/decide",
    response_model=DealerApplicationOut,
    summary="Galeri başvurusunu sonuçlandır",
)
def decide_application(
    app_id: int,
    payload: DealerApplicationDecision,
    db: DbSession,
    _admin: AdminUser,
) -> DealerApplicationOut:
    """Başvuruyu onaylar veya reddeder.

    Onay: başvuru ``approved`` olur, kullanıcının rolü ``dealer`` yapılır ve
    formdaki galeri adı profilindeki ``dealer_name`` alanına yazılır. Böylece
    kullanıcı bir sonraki girişinde galeri kimliğiyle görünür.

    Zaten sonuçlanmış başvuru yeniden işlenemez (409).
    """
    application = db.get(DealerApplication, app_id)
    if application is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Başvuru bulunamadı.")

    if application.status != APPLICATION_PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bu başvuru zaten sonuçlandırılmış.",
        )

    user = db.get(User, application.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Başvuruyu yapan üye bulunamadı.",
        )

    if payload.action == "approve":
        application.status = APPLICATION_APPROVED
        # Yönetici rolü asla dealer'a düşürülmez: süper yönetici korunur.
        if not roles.is_super_admin(user) and user.role != ROLE_ADMIN:
            user.role = ROLE_DEALER
        user.dealer_name = application.dealer_name
        # Galeri profili adressiz kalmasın: başvurudaki işyeri adresi kopyalanır.
        if not (user.dealer_address or "").strip() and application.adres:
            user.dealer_address = application.adres
    else:
        application.status = APPLICATION_REJECTED

    db.commit()
    db.refresh(application)
    db.refresh(user)

    logger.info(
        "Galeri başvurusu %s: id=%s üye=%s rol=%s",
        application.status,
        application.id,
        user.id,
        user.role,
    )
    return _application_out(application, user)
