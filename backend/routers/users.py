"""Kullanıcıya özel uç noktalar: galeri logosu ve galeri başvurusu.

Tüm uç noktalar giriş ister; işlem her zaman **kendi** hesabı üzerinedir
(yol parametresi yoktur, dolayısıyla başka bir kullanıcının kaydına erişim
mümkün değildir).
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from sqlalchemy import select

from backend.db.models import (
    APPLICATION_PENDING,
    ROLE_ADMIN,
    ROLE_DEALER,
    DealerApplication,
    User,
)
from backend.dependencies import CurrentUser, DbSession
from backend.schemas import DealerApplicationCreate, DealerApplicationOut, UserOut
from backend.services import uploads

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/users", tags=["users"])


async def _replace_logo(user: User, db, file: UploadFile) -> UserOut:
    """Logo dosyasını doğrular, diske yazar ve kullanıcının logosunu günceller.

    Yeni logo diske yazıldıktan ve veritabanı güncellendikten **sonra** eski
    logo silinir: bir hata olursa kullanıcı logosuz kalmaz.
    """
    data = await file.read()
    label = file.filename or "logo"

    if not data:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"“{label}” boş bir dosya.",
        )
    if len(data) > uploads.MAX_LOGO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Logo 2 MB sınırını aşıyor. Daha küçük bir görsel seçin.",
        )

    extension = uploads.sniff_extension(data)
    if extension is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"“{label}” desteklenen bir görsel değil. Yalnızca "
                f"{uploads.ALLOWED_LABELS} yükleyebilirsiniz."
            ),
        )

    previous = user.dealer_logo_url
    user.dealer_logo_url = uploads.save_logo(data, extension)
    db.commit()
    db.refresh(user)

    # Eski dosya artık hiçbir kayıtta referans edilmiyor.
    if previous and previous != user.dealer_logo_url:
        uploads.delete_logo(previous)

    logger.info("Galeri logosu yüklendi: kullanıcı=%s", user.id)
    from backend.routers.auth import _user_out

    return _user_out(user, db)


def _remove_logo(user: User, db) -> UserOut:
    """Kullanıcının logosunu ve diskteki dosyasını kaldırır."""
    previous = user.dealer_logo_url
    user.dealer_logo_url = None
    db.commit()
    db.refresh(user)
    if previous:
        uploads.delete_logo(previous)
    logger.info("Galeri logosu kaldırıldı: kullanıcı=%s", user.id)
    from backend.routers.auth import _user_out

    return _user_out(user, db)


@router.post(
    "/me/dealer-logo",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Galeri logosu yükle",
)
async def upload_dealer_logo(
    user: CurrentUser,
    db: DbSession,
    file: UploadFile = File(..., description="1 adet JPG/PNG/WebP, en fazla 2 MB"),
) -> UserOut:
    """Onaylı galeri hesabının logosunu yükler ve profilini döndürür.

    Kurallar:
        * Yalnızca ``dealer`` (veya ``admin``) rolü.
        * Tür dosyanın ilk baytlarından doğrulanır (JPEG/PNG/WebP).
        * En fazla 2 MB.
    """
    if user.role not in (ROLE_DEALER, ROLE_ADMIN):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Galeri logosu yalnızca onaylı galeri hesapları yükleyebilir. "
                "Bireysel hesaplar önce galeri başvurusunda bulunmalıdır."
            ),
        )
    return await _replace_logo(user, db, file)


@router.post(
    "/me/dealer-application/logo",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Galeri başvurusu için logo yükle",
)
async def upload_application_logo(
    user: CurrentUser,
    db: DbSession,
    file: UploadFile = File(..., description="1 adet JPG/PNG/WebP, en fazla 2 MB"),
) -> UserOut:
    """Bireysel üyenin galeri başvurusunda seçtiği logoyu yükler.

    Logo kullanıcının ``dealer_logo_url`` alanına yazılır; yönetici başvuru
    kartında bu logoyu görür ve başvuru onaylandığında galeri logosu hazır
    olur. İlanlarda logo yalnızca onaylı galeri hesaplarında gösterilir.
    """
    return await _replace_logo(user, db, file)


@router.delete(
    "/me/dealer-application/logo",
    response_model=UserOut,
    summary="Galeri logosunu kaldır",
)
def delete_logo(user: CurrentUser, db: DbSession) -> UserOut:
    """Kullanıcının kendi galeri/basvuru logosunu kaldırır."""
    return _remove_logo(user, db)


@router.post(
    "/me/dealer-application",
    response_model=DealerApplicationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Onaylı galeri başvurusu gönder",
)
def create_dealer_application(
    payload: DealerApplicationCreate, db: DbSession, user: CurrentUser
) -> DealerApplicationOut:
    """Bireysel üyenin galeri başvurusunu kaydeder.

    Kurallar:
        * ``dealer`` veya ``admin`` rolündeki hesap başvuramaz (409): zaten
          onaylıdır.
        * Bekleyen bir başvuru varken yeni başvuru açılamaz (409) —
          yöneticiye aynı kişiden iki talep düşmemeli.
        * Reddedilen başvurudan sonra yeniden başvuru serbesttir.
    """
    if user.role in (ROLE_DEALER, ROLE_ADMIN):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Hesabınız zaten onaylı galeri yetkisine sahip.",
        )

    pending = db.scalars(
        select(DealerApplication).where(
            DealerApplication.user_id == user.id,
            DealerApplication.status == APPLICATION_PENDING,
        )
    ).first()
    if pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bekleyen bir galeri başvurunuz zaten var. Sonuçlandığında bilgilendirileceksiniz.",
        )

    application = DealerApplication(
        user_id=user.id,
        dealer_name=payload.dealer_name,
        yetki_belgesi_no=payload.yetki_belgesi_no,
        vergi_dairesi=payload.vergi_dairesi,
        vergi_no=payload.vergi_no,
        adres=payload.adres,
        # Serbest açıklama geriye dönük `tax_or_note` sütununda saklanır.
        tax_or_note=payload.aciklama,
        status=APPLICATION_PENDING,
    )
    db.add(application)
    db.commit()
    db.refresh(application)

    logger.info("Galeri başvurusu alındı: kullanıcı=%s başvuru=%s", user.id, application.id)
    out = DealerApplicationOut.model_validate(application)
    out.user_full_name = user.full_name
    out.user_email = user.email
    return out


@router.get(
    "/me/dealer-application",
    response_model=DealerApplicationOut | None,
    summary="En son galeri başvurum",
)
def get_dealer_application(db: DbSession, user: CurrentUser) -> DealerApplicationOut | None:
    """Kullanıcının en son başvurusunu döndürür; hiç başvurmadıysa ``null``.

    Arayüz "Başvurunuz yönetici incelemesinde" durumunu bununla kurar.
    """
    application = db.scalars(
        select(DealerApplication)
        .where(DealerApplication.user_id == user.id)
        .order_by(DealerApplication.created_at.desc())
        .limit(1)
    ).first()
    if application is None:
        return None

    out = DealerApplicationOut.model_validate(application)
    out.user_full_name = user.full_name
    out.user_email = user.email
    return out
