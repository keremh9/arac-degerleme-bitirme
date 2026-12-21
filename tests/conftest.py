"""pytest ortak yapılandırması.

Tek işi var: doğrulama kodu gönderimini yakalamak. Testler gerçek SMTP'ye
bağlanmaz ve gerçek e-posta okuyamaz; ``email_sender.send_verification_email``
oturum boyunca burada sarılır, gönderilen kod ``tests/helpers.CAPTURED``
listesine yazılır. Testler kodu ``helpers.latest_code(email)`` ile okur.

Sarmalayıcı **oturum kapsamlıdır**: modül kapsamlı fixture'lar (paylaşılan
``member`` hesabı gibi) fonksiyon kapsamlı fixture'lardan önce kurulur; bu
yüzden yakalama onlardan da önce etkin olmalıdır.
"""

from __future__ import annotations

import pytest

from tests import helpers


@pytest.fixture(scope="session", autouse=True)
def _capture_verification_emails():
    """Oturum boyunca doğrulama e-postası gönderimini yakalar (ağ çağrısı yok)."""
    from backend.services import email_sender

    original = email_sender.send_verification_email

    def _capture(to_email: str, code: str) -> bool:
        helpers.remember(to_email, code)
        return True

    email_sender.send_verification_email = _capture
    try:
        yield helpers.CAPTURED
    finally:
        email_sender.send_verification_email = original
