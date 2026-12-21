"""E-posta doğrulama kodları (OTP): üretme, hash'leme, doğrulama, sınırlar.

Kurallar tek yerde:
    * Kod 6 hanedir ve ``secrets`` ile üretilir (kriptografik rastgele).
    * Veritabanına **düz metin yazılmaz**; ``security.hash_password`` ile
      tuzlanıp hash'lenir (PBKDF2). Doğrulamada sabit zamanlı karşılaştırılır.
    * Varsayılan geçerlilik 10 dakikadır (``EMAIL_CODE_TTL_MINUTES``).
    * Tek kullanımlıktır: başarılı doğrulamada kullanıcının tüm kodları
      silinir; yeni kod istenince eski kodlar geçersiz olur.
    * Yanlış deneme sayısı ``attempts`` alanında tutulur; sınır aşılınca kod
      yakılır ve yeni kod istenmesi gerekir.
    * Yeniden gönderme 60 saniye ile sınırlıdır (``EMAIL_CODE_RESEND_SECONDS``).

Tarih/saat karşılaştırmaları bilinçli olarak UTC'ye normalize edilir: SQLite
zaman damgalarını saat dilimi bilgisi olmadan geri okur ve naive/aware
karşılaştırması ``TypeError`` üretirdi.
"""

from __future__ import annotations

import logging
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.db.models import EmailVerificationCode, User
from backend.security import hash_password, verify_password

logger = logging.getLogger(__name__)

CODE_LENGTH = 6


def utcnow() -> datetime:
    """Saat dilimi bilinçli şimdiki zaman (UTC)."""
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Veritabanından gelen zaman damgasını UTC bilinçli hâle getirir.

    SQLite ``DateTime(timezone=True)`` sütununu saat dilimsiz metin olarak
    saklar; değer yazılırken UTC olduğu için okunurken UTC etiketi eklenir.
    """
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def generate_code() -> str:
    """6 haneli, baştaki sıfırları koruyan rastgele kod."""
    return f"{secrets.randbelow(10**CODE_LENGTH):0{CODE_LENGTH}d}"


def _clear_codes(db: Session, user_id: int) -> None:
    """Kullanıcının tüm doğrulama kodlarını siler (commit etmez)."""
    db.execute(delete(EmailVerificationCode).where(EmailVerificationCode.user_id == user_id))


def issue_code(db: Session, user: User) -> str:
    """Yeni kod üretir, hash'leyip kaydeder ve **düz metnini** döndürür.

    Kullanıcının önceki kodları silinir: aynı anda yalnızca en son kod
    geçerlidir. Commit çağıran taraftadır (kayıt işlemiyle aynı işlemde).
    """
    settings = get_settings()
    code = generate_code()
    now = utcnow()

    _clear_codes(db, user.id)
    db.add(
        EmailVerificationCode(
            user_id=user.id,
            code_hash=hash_password(code),
            expires_at=now + timedelta(minutes=settings.email_code_ttl_minutes),
            attempts=0,
            created_at=now,
        )
    )
    return code


def resend_wait_seconds(db: Session, user: User) -> int:
    """Yeniden gönderme için kalan bekleme süresi (saniye; 0 = serbest).

    Son kodun üretildiği andan ``EMAIL_CODE_RESEND_SECONDS`` geçmediyse
    kalan süre döner. Kod hiç yoksa bekleme yoktur.
    """
    settings = get_settings()
    latest = latest_code(db, user.id)
    if latest is None:
        return 0
    elapsed = (utcnow() - as_utc(latest.created_at)).total_seconds()
    remaining = int(settings.email_code_resend_seconds - elapsed)
    return max(remaining, 0)


def latest_code(db: Session, user_id: int) -> EmailVerificationCode | None:
    """Kullanıcının en son üretilen doğrulama kodu."""
    return db.scalars(
        select(EmailVerificationCode)
        .where(EmailVerificationCode.user_id == user_id)
        .order_by(EmailVerificationCode.created_at.desc(), EmailVerificationCode.id.desc())
        .limit(1)
    ).first()


class VerificationResult:
    """``verify_code`` sonucu: başarılı mı, değilse neden?"""

    def __init__(self, ok: bool, reason: str | None = None, message: str | None = None) -> None:
        self.ok = ok
        self.reason = reason
        self.message = message


def verify_code(db: Session, user: User, code: str) -> VerificationResult:
    """Girilen kodu kullanıcının en son koduna karşı doğrular.

    Başarılıysa kullanıcı doğrulanır (``email_verified = True``), tüm kodları
    silinir ve commit edilir. Başarısızsa deneme sayacı artırılır.

    Nedenler: ``missing`` (kod yok), ``expired`` (süre doldu), ``locked``
    (deneme sınırı aşıldı), ``invalid`` (kod yanlış).
    """
    settings = get_settings()
    record = latest_code(db, user.id)
    if record is None:
        return VerificationResult(
            False, "missing", "Doğrulama kodu bulunamadı. Yeni kod isteyin."
        )

    if record.attempts >= settings.email_code_max_attempts:
        return VerificationResult(
            False, "locked", "Çok fazla yanlış deneme yapıldı. Yeni kod isteyin."
        )

    if as_utc(record.expires_at) < utcnow():
        return VerificationResult(
            False, "expired", "Doğrulama kodunun süresi doldu. Yeni kod isteyin."
        )

    if not verify_password(code, record.code_hash):
        record.attempts = int(record.attempts) + 1
        db.commit()
        remaining = max(settings.email_code_max_attempts - int(record.attempts), 0)
        if remaining == 0:
            return VerificationResult(
                False, "locked", "Çok fazla yanlış deneme yapıldı. Yeni kod isteyin."
            )
        return VerificationResult(False, "invalid", "Doğrulama kodu hatalı.")

    user.email_verified = True
    _clear_codes(db, user.id)
    db.commit()
    db.refresh(user)
    logger.info("E-posta doğrulandı: kullanıcı=%s", user.id)
    return VerificationResult(True)
