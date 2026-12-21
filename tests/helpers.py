"""Testlerin ortak yardımcısı: kayıt sonrası OTP doğrulamasını tamamlar.

Kayıt artık doğrulama kodu ister: ``POST /auth/register`` belirteç döndürmez,
6 haneli kod e-postayla (geliştirmede günlüğe) gider. Testler gerçek e-posta
okumadığı için kod, gönderim anında yakalanır: ``tests/conftest.py`` içindeki
autouse fixture ``email_sender.send_verification_email`` fonksiyonunu sarar ve
gönderilen kodları bu modüldeki listeye ekler. Böylece hiçbir test gerçek ağ
çağrısı yapmaz; ``.env`` içinde SMTP tanımlı olsa bile.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

# Yakalanan gönderimler: (küçük harf alıcı, düz kod). Sıra korunur.
CAPTURED: list[tuple[str, str]] = []


def remember(to_email: str, code: str) -> None:
    """Gönderim anında çağrılır (conftest)."""
    CAPTURED.append((to_email.lower(), code))


def latest_code(email: str) -> str:
    """Bu e-postaya giden **en son** doğrulama kodu."""
    for address, code in reversed(CAPTURED):
        if address == email.lower():
            return code
    raise AssertionError(f"{email} için yakalanmış doğrulama kodu yok.")


def sent_count(email: str) -> int:
    """Bu e-postaya kaç kod gönderildi?"""
    return sum(1 for address, _code in CAPTURED if address == email.lower())


def register_raw(client: TestClient, email: str, password: str, **extra):
    """``POST /auth/register`` yanıtını olduğu gibi döndürür."""
    return client.post("/auth/register", json={"email": email, "password": password, **extra})


def register_and_verify(client: TestClient, email: str, password: str, **extra) -> dict:
    """Kaydolur, yakalanan kodu girer ve doğrulama sonrası ``TokenResponse`` döner."""
    response = register_raw(client, email, password, **extra)
    assert response.status_code == 201, response.text

    code = latest_code(email)
    verified = client.post("/auth/verify-email", json={"email": email, "code": code})
    assert verified.status_code == 200, verified.text
    return verified.json()
