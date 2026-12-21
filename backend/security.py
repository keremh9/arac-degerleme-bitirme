"""Kimlik doğrulama yardımcıları: şifre hashleme, JWT ve Google token doğrulama."""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from backend.config import get_settings

logger = logging.getLogger(__name__)

# Parola hashleme: PBKDF2-HMAC-SHA256.
#
# Neden PBKDF2? ``passlib``/``bcrypt`` bağımlılığı bu projede kurulu değil ve
# ek bir derleme gerektiren paket getirirdi. PBKDF2 Python standart
# kütüphanesindedir, FIPS onaylıdır ve yüksek iterasyon sayısıyla yavaş
# hashleme (brute-force maliyeti) sağlar. Parametreler OWASP önerileriyle
# uyumludur.
_PBKDF2_ITERATIONS = 600_000
_PBKDF2_ALGORITHM = "sha256"
_SALT_BYTES = 16


def hash_password(password: str) -> str:
    """Parolayı rastgele tuzla PBKDF2 ile hashler.

    Depolama biçimi: ``pbkdf2_sha256$<iterasyon>$<tuz_hex>$<hash_hex>``.
    İterasyon sayısı hash ile birlikte saklanır; ileride artırılsa bile eski
    kayıtlar doğrulanmaya devam eder.
    """
    salt = secrets.token_bytes(_SALT_BYTES)
    digest = hashlib.pbkdf2_hmac(
        _PBKDF2_ALGORITHM, password.encode("utf-8"), salt, _PBKDF2_ITERATIONS
    )
    return f"pbkdf2_{_PBKDF2_ALGORITHM}${_PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    """Parolayı saklanan hash ile karşılaştırır (sabit zamanlı)."""
    if not stored:
        return False

    try:
        algorithm, iterations, salt_hex, digest_hex = stored.split("$")
    except ValueError:
        return False

    if not algorithm.startswith("pbkdf2_"):
        return False

    try:
        expected = bytes.fromhex(digest_hex)
        salt = bytes.fromhex(salt_hex)
        rounds = int(iterations)
    except ValueError:
        return False

    computed = hashlib.pbkdf2_hmac(
        algorithm.removeprefix("pbkdf2_"), password.encode("utf-8"), salt, rounds
    )
    # hmac.compare_digest: zamanlama saldırılarına karşı sabit zamanlı karşılaştırma.
    return hmac.compare_digest(computed, expected)


# ---------------------------------------------------------------------------
# JWT
# ---------------------------------------------------------------------------
def create_access_token(subject: str, *, extra: dict[str, Any] | None = None) -> str:
    """Kullanıcı için imzalı bir erişim belirteci üretir."""
    settings = get_settings()
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(subject),
        "iat": now,
        "exp": now + timedelta(minutes=settings.jwt_expires_minutes),
    }
    if extra:
        payload.update(extra)

    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict[str, Any] | None:
    """Belirteci çözer; geçersiz/süresi dolmuşsa ``None`` döner."""
    settings = get_settings()
    try:
        return jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    except jwt.PyJWTError:
        return None


# ---------------------------------------------------------------------------
# Google erişim belirteci (OAuth 2.0 access_token)
# ---------------------------------------------------------------------------
# Ön yüz Google Identity Services'in token modeliyle (`initTokenClient`,
# popup akışı) bir OAuth erişim belirteci alır ve `/auth/google`'a gönderir.
# Erişim belirteci JWT değildir; imzası istemcide doğrulanamaz. Tek doğru
# doğrulama, belirtecin Google'a sorulmasıdır: `userinfo` uç noktası geçerli
# belirteç için hesabın `sub`, `email`, `email_verified` ve `name` alanlarını
# döner, geçersiz/süresi dolmuş belirteçte 401 verir.
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"
GOOGLE_TIMEOUT_SECONDS = 10


class GoogleAuthError(Exception):
    """Google token doğrulaması başarısız olduğunda fırlatılır."""


def verify_google_access_token(token: str) -> dict[str, Any]:
    """Google OAuth erişim belirtecini doğrular ve kullanıcı bilgilerini döndürür.

    ``GOOGLE_CLIENT_ID`` tanımlıysa belirteç Google'ın ``userinfo`` uç noktasına
    ``Authorization: Bearer`` başlığıyla sorulur; dönen kimlik e-posta, ``sub``
    ve ad alanlarına indirgenir.

    Tanımlı değilse yalnızca geliştirme/demo ortamında izin verilen bir akış
    devreye girer: token, ``demo:<email>[:<ad>]`` biçiminde bir metin olarak
    yorumlanır. Bu akış üretimde **kapalıdır** — yapılandırma olmadan
    kimlik doğrulamayı atlamak güvenlik açığı olurdu.
    """
    settings = get_settings()

    if not settings.google_client_id:
        return _demo_google_identity(token)

    try:
        import requests

        response = requests.get(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": f"Bearer {token}"},
            timeout=GOOGLE_TIMEOUT_SECONDS,
        )
    except Exception as error:  # ağ hatası, zaman aşımı, DNS...
        logger.warning("Google userinfo isteği başarısız: %s", error)
        raise GoogleAuthError("Google kimlik belirteci doğrulanamadı.") from error

    if response.status_code == 401:
        raise GoogleAuthError("Google erişim belirteci geçersiz veya süresi dolmuş.")
    if response.status_code != 200:
        logger.warning("Google userinfo beklenmeyen yanıt: %s", response.status_code)
        raise GoogleAuthError("Google kimlik belirteci doğrulanamadı.")

    try:
        claims = response.json()
    except ValueError as error:
        raise GoogleAuthError("Google kimlik belirteci doğrulanamadı.") from error

    if not isinstance(claims, dict):
        raise GoogleAuthError("Google kimlik belirteci doğrulanamadı.")

    if not claims.get("email_verified", False):
        raise GoogleAuthError("Google hesabının e-posta adresi doğrulanmamış.")

    if not claims.get("email"):
        raise GoogleAuthError("Google belirtecinde e-posta bilgisi yok.")

    if not claims.get("sub"):
        raise GoogleAuthError("Google belirtecinde kullanıcı kimliği yok.")

    return {
        "sub": str(claims["sub"]),
        "email": str(claims["email"]),
        "name": claims.get("name"),
    }


def _demo_google_identity(token: str) -> dict[str, Any]:
    """Yerel geliştirme için yapılandırılabilir Google demo akışı."""
    settings = get_settings()

    if settings.environment == "production":
        raise GoogleAuthError(
            "GOOGLE_CLIENT_ID tanımlı değil; Google girişi üretimde kullanılamaz."
        )
    if not settings.allow_google_demo and settings.environment != "development":
        raise GoogleAuthError(
            "Google girişi yapılandırılmamış. GOOGLE_CLIENT_ID ayarlayın."
        )

    if not token.startswith("demo:"):
        raise GoogleAuthError(
            "GOOGLE_CLIENT_ID tanımlı değil. Geliştirme ortamında "
            "`demo:<e-posta>[:<ad>]` biçiminde bir belirteç kullanın."
        )

    _, _, remainder = token.partition(":")
    if not remainder:
        raise GoogleAuthError("Demo belirteci e-posta içermiyor.")

    email, _, name = remainder.partition(":")
    email = email.strip()
    if "@" not in email:
        raise GoogleAuthError("Demo belirtecinde geçerli bir e-posta yok.")

    # Demo kimliği, e-postadan türetilen deterministik bir "sub" kullanır;
    # böylece aynı e-posta ile tekrar giriş aynı hesaba bağlanır.
    derived_sub = "demo-" + hashlib.sha256(email.lower().encode()).hexdigest()[:24]
    return {"sub": derived_sub, "email": email.lower(), "name": name.strip() or None}
