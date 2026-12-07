"""Kimlik doğrulama uç noktaları: kayıt, giriş, Google girişi, profil."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from backend.config import get_settings
from backend.db.models import User
from backend.dependencies import CurrentUser, DbSession
from backend.schemas import (
    GoogleLoginRequest,
    LoginRequest,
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

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])


def _token_response(user: User) -> TokenResponse:
    """Kullanıcı için JWT üretip standart yanıt paketini kurar."""
    settings = get_settings()
    token = create_access_token(str(user.id), extra={"email": user.email})
    return TokenResponse(
        access_token=token,
        expires_in=settings.jwt_expires_minutes * 60,
        user=UserOut.model_validate(user),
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
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    logger.info("Yeni kullanıcı kaydı: id=%s", user.id)
    return _token_response(user)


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

    return _token_response(user)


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

    return _token_response(user)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser) -> UserOut:
    """Giriş yapmış kullanıcının profilini döndürür."""
    return UserOut.model_validate(user)
