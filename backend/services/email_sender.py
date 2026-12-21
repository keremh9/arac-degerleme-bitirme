"""Doğrulama e-postasını gönderen tek yer: gerçek SMTP ya da geliştirme günlüğü.

``.env`` içinde ``SMTP_HOST`` ve ``SMTP_USER`` tanımlıysa mesaj gerçek SMTP
sunucusuna (varsayılan 587, STARTTLS) teslim edilir. Tanımlı değilse
geliştirme modunda kod backend günlüğüne yazılır — kullanıcı kodu konsoldan
okuyup akışı tamamlayabilir. Testler de bu yolu kullanır; hiçbir ağ çağrısı
yapılmaz.

Gönderim hatası kullanıcıya 500 olarak dönmez: kayıt tamamlanmıştır, kod
üretilmiştir; ``send_verification_email`` sonucu ``False`` döner ve çağıran
taraf kullanıcıya "tekrar gönder" seçeneği sunar.
"""

from __future__ import annotations

import logging
import smtplib
from email.mime.multipart import MIMEMultipart
from email.utils import parseaddr

from backend.config import get_settings
from backend.services.email_templates import build_verification_email

logger = logging.getLogger(__name__)


def smtp_configured() -> bool:
    """Gerçek SMTP gönderimi yapılandırılmış mı? (host + kullanıcı dolu)"""
    settings = get_settings()
    return bool((settings.smtp_host or "").strip() and (settings.smtp_user or "").strip())


def build_message(to_email: str, code: str) -> MIMEMultipart:
    """Ayarlarla doğrulama mesajını kurar (gönderim yapmaz)."""
    settings = get_settings()
    sender = (settings.smtp_user or "no-reply@aracdeger.local").strip()
    return build_verification_email(
        to_email=to_email,
        code=code,
        sender_address=sender,
        ttl_minutes=settings.email_code_ttl_minutes,
    )


def _envelope_sender(message: MIMEMultipart) -> str:
    """SMTP MAIL FROM için zarftan saf adresi çıkarır."""
    _name, address = parseaddr(str(message.get("From", "")))
    return address


def send_verification_email(to_email: str, code: str) -> bool:
    """Doğrulama e-postasını gönderir. Başarılıysa ``True`` döner.

    SMTP yapılandırılmamışsa kod günlüğe yazılır ve ``True`` dönülür (mesaj
    "gönderildi" sayılır; kullanıcı konsoldan okuyabilir). SMTP hatası
    günlüğe yazılır ve ``False`` dönülür.
    """
    settings = get_settings()
    message = build_message(to_email, code)

    if not smtp_configured():
        logger.info(
            "E-POSTA DOĞRULAMA KODU (geliştirme modu — SMTP tanımlı değil) | alıcı=%s | kod=%s | geçerlilik=%s dk",
            to_email,
            code,
            settings.email_code_ttl_minutes,
        )
        return True

    host = (settings.smtp_host or "").strip()
    try:
        with smtplib.SMTP(host, int(settings.smtp_port), timeout=20) as server:
            server.ehlo()
            if server.has_extn("starttls"):
                server.starttls()
                server.ehlo()
            if settings.smtp_pass:
                server.login(settings.smtp_user or "", settings.smtp_pass)
            server.send_message(message, from_addr=_envelope_sender(message), to_addrs=[to_email])
        logger.info("Doğrulama e-postası gönderildi: alıcı=%s", to_email)
        return True
    except Exception:  # noqa: BLE001 - SMTP hatası kaydı bozmamalı
        logger.exception("Doğrulama e-postası gönderilemedi: alıcı=%s", to_email)
        return False
