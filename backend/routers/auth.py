"""Kimlik doğrulama uç noktaları: kayıt, giriş, Google girişi, profil."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from backend.config import get_settings
from backend.db.models import ROLE_DEALER, DealerApplication, User
from backend.dependencies import CurrentUser, DbSession
from backend.schemas import (
    GoogleLoginRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
)
from backend.security import (
    GoogleAuthError,
    create_access_token,
    hash_password,
    verify_google_id_token,
    verify_password,
)
from backend.services import roles

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])


def _user_out(user: User, db=None) -> UserOut:
    """Kullanıcıyı, rol ve telefon uyarısı bayraklarıyla birlikte şemaya çevirir.

    ``needs_phone`` yalnızca Google ile gelen ve numarası olmayan kullanıcıyı
    işaretler: bu kişiler ilan vermeden önce numaralarına yönlendirilir.
    E-posta/şifre kaydında numara alanı formda zaten sorulur.

    ``is_super_admin`` ve ``dealer_application_status`` rol kurallarının
    arayüzde doğru gösterilmesi içindir: süper yöneticinin rol seçicisi
    kilitlenir, başvurusu bekleyen üye "incelemede" durumunu görür.
    """
    out = UserOut.model_validate(user)
    out.needs_phone = bool(user.google_sub and not user.phone)
    out.is_super_admin = roles.is_super_admin(user)
    out.dealer_application_status = _application_status(db, user)
    return out


def _application_status(db, user: User) -> str | None:
    """Kullanıcının **en son** galeri başvurusunun durumu (yoksa ``None``).

    Yalnızca bireysel üyeler için okunur; onaylı galeri ve yönetici için
    başvuru durumu arayüzde kullanılmaz.
    """
    if db is None or user.role == ROLE_DEALER:
        return None

    row = db.scalars(
        select(DealerApplication)
        .where(DealerApplication.user_id == user.id)
        .order_by(DealerApplication.created_at.desc())
        .limit(1)
    ).first()
    return row.status if row is not None else None


def _token_response(user: User, db=None) -> TokenResponse:
    """Kullanıcı için JWT üretip standart yanıt paketini kurar."""
    settings = get_settings()
    token = create_access_token(str(user.id), extra={"email": user.email})
    return TokenResponse(
        access_token=token,
        expires_in=settings.jwt_expires_minutes * 60,
        user=_user_out(user, db),
    )


def _get_user_by_email(db, email: str) -> User | None:
    """E-postayı büyük/küçük harf duyarsız arar."""
    return db.scalar(select(User).where(User.email == email.lower().strip()))


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: DbSession) -> TokenResponse:
    """E-posta ve şifreyle yeni hesap oluşturur.

    Aynı e-posta zaten kayıtlıysa 409 döner. E-posta doğrulaması **yapılmaz**
    (kapsam dışı); şifre PBKDF2 ile hashlenerek saklanır.
    """
    email = payload.email.lower().strip()

    if _get_user_by_email(db, email) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bu e-posta adresi zaten kayıtlı.",
        )

    user = User(
        email=email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        phone=payload.phone,
        # İzin yalnızca numara kayıtlıysa anlamlıdır; numara yoksa bayrak
        # açık kalsa bile ilan yanıtlarında numara üretilmez.
        allow_phone_contact=bool(payload.allow_phone_contact and payload.phone),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # Kurucu süper yönetici ilk kez kayıt oluyorsa rolü burada atanır.
    roles.sync_user_role(db, user)

    logger.info("Yeni kullanıcı kaydı: id=%s rol=%s", user.id, user.role)
    return _token_response(user, db)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: DbSession) -> TokenResponse:
    """E-posta ve şifreyle giriş yapar.

    Kullanıcı yoksa ve şifre yanlışsa **aynı** hata mesajı döner: aksi hâlde
    hangi e-postaların kayıtlı olduğu dışarıdan öğrenilebilirdi
    (kullanıcı numaralandırma / user enumeration).
    """
    user = _get_user_by_email(db, payload.email)

    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-posta veya şifre hatalı.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hesap devre dışı bırakılmış.",
        )

    # Süper yönetici kilidi: her girişte rol kurala göre tazelenir.
    roles.sync_user_role(db, user)
    return _token_response(user, db)


@router.post("/google", response_model=TokenResponse)
def google_login(payload: GoogleLoginRequest, db: DbSession) -> TokenResponse:
    """Google ID token'ı ile giriş yapar; hesap yoksa oluşturur.

    ``GOOGLE_CLIENT_ID`` tanımlıysa gerçek token doğrulaması yapılır. Tanımlı
    değilse yalnızca geliştirme ortamında ``demo:<e-posta>[:<ad>]`` biçimindeki
    belirteç kabul edilir.
    """
    try:
        identity = verify_google_id_token(payload.id_token)
    except GoogleAuthError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
        ) from error

    email = identity["email"]
    google_sub = identity["sub"]

    # Önce Google kimliğine, sonra e-postaya bakılır. E-posta ile bulunan hesap
    # Google kimliğiyle ilişkilendirilir (hesap birleştirme).
    user = db.scalar(select(User).where(User.google_sub == google_sub))

    if user is None:
        user = _get_user_by_email(db, email)

    if user is None:
        user = User(
            email=email,
            full_name=identity.get("name"),
            google_sub=google_sub,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        logger.info("Google ile yeni kullanıcı: id=%s", user.id)
    else:
        changed = False
        if user.google_sub is None:
            user.google_sub = google_sub
            changed = True
        if user.full_name is None and identity.get("name"):
            user.full_name = identity["name"]
            changed = True
        if changed:
            db.commit()
            db.refresh(user)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hesap devre dışı bırakılmış.",
        )

    # Süper yönetici kilidi: her girişte rol kurala göre tazelenir.
    roles.sync_user_role(db, user)
    return _token_response(user, db)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser, db: DbSession) -> UserOut:
    """Giriş yapmış kullanıcının profilini döndürür."""
    return _user_out(user, db)


@router.patch("/me", response_model=UserOut, summary="Profilimi güncelle")
def update_me(payload: ProfileUpdateRequest, db: DbSession, user: CurrentUser) -> UserOut:
    """Ad soyad, telefon numarası ve telefon iletişim iznini günceller.

    Kurallar:
        * Yalnızca verilen alanlar değişir (``exclude_unset``).
        * ``phone`` gönderilip ``null``/boş metin verilirse numara silinir ve
          izin de kapatılır — numarası olmayan bir "izin" anlamsızdır.
        * İzin verilmek isteniyor ama numara yoksa **422**: kullanıcı izin
          verdiğini sanıp numarasını eklemeyi unutmamalı.
    """
    changes = payload.model_dump(exclude_unset=True)

    if "phone" in changes:
        user.phone = changes["phone"]
        if user.phone is None:
            # Numarasız izin tutarsız olurdu; birlikte kapatılır.
            user.allow_phone_contact = False

    if "full_name" in changes:
        user.full_name = changes["full_name"]

    if "dealer_name" in changes:
        # Galeri adı yalnızca dealer (ve yönetici) rolünde anlamlıdır.
        if user.role not in (ROLE_DEALER, "admin"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "Galeri adı yalnızca onaylı galeri hesapları için "
                    "güncellenebilir. Önce galeri başvurusunda bulunun."
                ),
            )
        user.dealer_name = changes["dealer_name"]

    if "dealer_address" in changes:
        # Galeri adresi de ticari kimliğin parçasıdır: yalnızca onaylı galeri
        # (ve yönetici) hesabı yazabilir; boş metin adresi siler.
        if user.role not in (ROLE_DEALER, "admin"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "Galeri adresi yalnızca onaylı galeri hesapları için "
                    "güncellenebilir. Önce galeri başvurusunda bulunun."
                ),
            )
        user.dealer_address = changes["dealer_address"]

    if "allow_phone_contact" in changes and changes["allow_phone_contact"] is not None:
        requested = bool(changes["allow_phone_contact"])
        if requested and not user.phone:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "Telefon iletişim izni için önce kayıtlı bir telefon numarası "
                    "gerekiyor. Numarayı ekleyip izni birlikte gönderin."
                ),
            )
        user.allow_phone_contact = requested

    db.commit()
    db.refresh(user)
    logger.info("Profil güncellendi: id=%s", user.id)
    return _user_out(user, db)
