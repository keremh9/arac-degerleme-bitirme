"""Kimlik doğrulama uç noktaları: kayıt, e-posta doğrulama (OTP), giriş, Google, profil.

Kayıt akışı (e-posta doğrulama):
    1. ``POST /auth/register`` hesabı ``email_verified = False`` açar, 6 haneli
       tek kullanımlık kod üretir (10 dk) ve CID gömülü logolu e-postayla
       gönderir. Yanıt **belirteç içermez**: kullanıcı önce e-postasını
       doğrulamalıdır.
    2. ``POST /auth/verify-email`` kod doğruysa hesabı doğrular ve oturum
       belirtecini döndürür (kullanıcı doğrudan giriş yapmış olur).
    3. ``POST /auth/resend-verification`` yeni kod gönderir (60 sn sınırı).
    4. Doğrulanmamış hesapla ``POST /auth/login`` denenirse 403 döner ve
       yanıt başlığında ``X-Auth-Status: email_not_verified`` taşınır; arayüz
       kullanıcıyı aynı kod ekranına alır (adres başlıkta taşınmaz: HTTP
       başlıkları latin-1 olduğundan Türkçe karakterli e-postalar 500 verirdi;
       arayüz adresi giriş formundan zaten biliyor).

Google ile giriş yapan kullanıcılar Google adresini zaten doğruladığı için
``email_verified = True`` olur ve onlara kod sorulmaz.
"""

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
    ResendVerificationRequest,
    TokenResponse,
    UserOut,
    VerifyEmailRequest,
)
from backend.security import (
    GoogleAuthError,
    create_access_token,
    hash_password,
    verify_google_access_token,
    verify_password,
)
from backend.services import email_sender, email_verification, roles

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

# Doğrulanmamış hesapla giriş denendiğinde yanıt başlığı. Arayüz bu başlığı
# görünce hata mesajı göstermek yerine kod doğrulama ekranını açar.
NOT_VERIFIED_HEADER = "X-Auth-Status"
NOT_VERIFIED_VALUE = "email_not_verified"


def _not_verified_error(email: str, db=None, user=None) -> HTTPException:
    """Doğrulanmamış hesap için 403: arayüz kod ekranına yönlendirir.

    ``X-Resend-After`` başlığı, yeni kod istenmeden önce beklenmesi gereken
    kalan saniyedir (60 sn sınırı); arayüz geri sayımı bununla başlatır.

    E-posta adresi başlıkta taşınmaz: arayüz adresi zaten giriş formundan
    bilir ve HTTP başlıkları yalnızca latin-1 kodlanabildiğinden Türkçe
    karakterli adresler (örn. ``sağlık@sağlık.gov.tr``) başlığa yazılırsa
    yanıt 500 hatası verir. Bu nedenle ``email`` parametresi yalnızca imza
    uyumluluğu için korunur.
    """
    headers = {NOT_VERIFIED_HEADER: NOT_VERIFIED_VALUE}
    if db is not None and user is not None:
        wait = email_verification.resend_wait_seconds(db, user)
        if wait > 0:
            headers["X-Resend-After"] = str(wait)
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            "E-posta adresiniz henüz doğrulanmadı. Kayıt sırasında gönderilen "
            "6 haneli doğrulama kodunu girin."
        ),
        headers=headers,
    )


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


@router.post("/register", status_code=status.HTTP_201_CREATED, summary="Kayıt ol (e-posta doğrulaması gerekir)")
def register(payload: RegisterRequest, db: DbSession) -> dict:
    """E-posta ve şifreyle yeni hesap oluşturur ve doğrulama kodu gönderir.

    Aynı e-posta zaten kayıtlıysa 409 döner. Hesap ``email_verified = False``
    açılır; 6 haneli tek kullanımlık kod (10 dk) e-postayla gönderilir.
    **Belirteç dönmez**: kullanıcı önce ``POST /auth/verify-email`` ile
    kodunu doğrular. Şifre PBKDF2 ile hashlenerek saklanır.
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
        email_verified=False,
    )
    db.add(user)
    db.flush()

    code = email_verification.issue_code(db, user)
    db.commit()
    db.refresh(user)

    # Kurucu süper yönetici ilk kez kayıt oluyorsa rolü burada atanır.
    roles.sync_user_role(db, user)

    # Kod e-posta ile gider; SMTP tanımlı değilse geliştirme günlüğüne yazılır.
    sent = email_sender.send_verification_email(email, code)

    logger.info(
        "Yeni kullanıcı kaydı: id=%s rol=%s e-posta_gönderildi=%s",
        user.id,
        user.role,
        sent,
    )
    settings = get_settings()
    return {
        "email": email,
        "verification_required": True,
        "message": (
            f"E-posta adresinize 6 haneli doğrulama kodu gönderildi. "
            f"Kod {settings.email_code_ttl_minutes} dakika geçerlidir."
        ),
        "resend_after_seconds": settings.email_code_resend_seconds,
    }


@router.post("/verify-email", response_model=TokenResponse, summary="E-posta doğrulama kodunu onayla")
def verify_email(payload: VerifyEmailRequest, db: DbSession) -> TokenResponse:
    """6 haneli kodu doğrular; başarılıysa hesabı doğrular ve giriş yaptırır.

    Hatalı, süresi dolmuş veya deneme sınırı aşılmış kod 400 döner. Kod
    kullanıcı **yoksa da** aynı genel mesaj döner (kullanıcı numaralandırması
    önlenir).
    """
    user = _get_user_by_email(db, payload.email)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Doğrulama kodu hatalı veya süresi doldu.",
        )

    if user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bu e-posta adresi zaten doğrulanmış. Giriş yapabilirsiniz.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hesap devre dışı bırakılmış.",
        )

    result = email_verification.verify_code(db, user, payload.code.strip())
    if not result.ok:
        status_code = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if result.reason == "locked"
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=status_code, detail=result.message or "Doğrulama kodu hatalı.")

    roles.sync_user_role(db, user)
    return _token_response(user, db)


@router.post("/resend-verification", summary="Doğrulama kodunu yeniden gönder")
def resend_verification(payload: ResendVerificationRequest, db: DbSession) -> dict:
    """Yeni bir 6 haneli kod üretip gönderir.

    * Son koddan bu yana 60 saniye geçmediyse **429** ve ``Retry-After``
      başlığı ile kalan saniye döner.
    * Hesap zaten doğrulanmışsa 409 döner.
    * E-posta kayıtlı değilse de 200 ve genel mesaj döner (kullanıcı
      numaralandırması önlenir); kod gönderilmez.

    200 yanıtı ``{message, resend_after_seconds}`` taşır; arayüz geri sayımı
    bu değerle başlatır.
    """
    settings = get_settings()
    email = payload.email.lower().strip()
    user = _get_user_by_email(db, email)

    if user is None:
        return {
            "message": "Bu e-posta adresi kayıtlıysa yeni bir doğrulama kodu gönderildi.",
            "resend_after_seconds": settings.email_code_resend_seconds,
        }

    if user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bu e-posta adresi zaten doğrulanmış. Giriş yapabilirsiniz.",
        )

    wait = email_verification.resend_wait_seconds(db, user)
    if wait > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Yeni kod için lütfen {wait} saniye bekleyin.",
            headers={"Retry-After": str(wait)},
        )

    code = email_verification.issue_code(db, user)
    db.commit()
    email_sender.send_verification_email(email, code)
    logger.info("Doğrulama kodu yeniden gönderildi: kullanıcı=%s", user.id)
    return {
        "message": "Yeni doğrulama kodu e-posta adresinize gönderildi.",
        "resend_after_seconds": settings.email_code_resend_seconds,
    }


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

    if not user.email_verified:
        # Doğrulanmamış hesap: belirteç verilmez. Arayüz başlığı görüp kod
        # ekranını açar (kayıt sonrası aynı ekran).
        raise _not_verified_error(user.email, db, user)

    # Süper yönetici kilidi: her girişte rol kurala göre tazelenir.
    roles.sync_user_role(db, user)
    return _token_response(user, db)


@router.post("/google", response_model=TokenResponse)
def google_login(payload: GoogleLoginRequest, db: DbSession) -> TokenResponse:
    """Google OAuth erişim belirteci ile giriş yapar; hesap yoksa oluşturur.

    ``GOOGLE_CLIENT_ID`` tanımlıysa belirteç Google'ın ``userinfo`` uç noktasına
    sorularak doğrulanır (bkz. ``verify_google_access_token``). Tanımlı değilse
    yalnızca geliştirme ortamında ``demo:<e-posta>[:<ad>]`` biçimindeki belirteç
    kabul edilir.
    """
    try:
        identity = verify_google_access_token(payload.access_token)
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
            # Google adresi Google tarafından doğrulanmıştır: kod sorulmaz.
            email_verified=True,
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
        # Google hesabıyla eşleşen yerel hesap varsa e-posta sahipliği
        # Google tarafından kanıtlanmıştır; doğrulanmamış kalmasın.
        if not user.email_verified:
            user.email_verified = True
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
