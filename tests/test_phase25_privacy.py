"""Faz 2.5 testleri — ilan detay/gizlilik, telefon izni ve profil güncelleme.

Kapsam:
    * ``PATCH /auth/me``: ad soyad, telefon ve telefon iletişim izni
      güncellemesi; izin/numara tutarlılığı (422) ve kimlik zorunluluğu.
    * Telefon normalizasyonu: ``+90``, boşluklu, tiresiz biçimler; geçersiz
      girdinin reddedilmesi.
    * Satıcı maskeleme: vitrin ve detayda **e-posta ve tam soyad yok**;
      yalnızca "Ad S." biçiminde ad var.
    * Telefon gizliliği: numara yalnızca izin verildiğinde döner, izin
      kaldırılınca ilan yanıtlarından da kaybolur.

Testler geçici bir SQLite dosyası kullanır; gerçek veritabanına dokunmaz.
"""

from __future__ import annotations

import os
import tempfile

import pytest

# --- Ortam: uygulamayı import etmeden ÖNCE ayarlanmalı ----------------------
_TMP_DB = tempfile.mktemp(suffix="_faz25.db")
_UPLOADS = tempfile.mkdtemp(prefix="aracdeger_uploads25_")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["UPLOADS_DIR"] = _UPLOADS
os.environ["ENVIRONMENT"] = "development"
os.environ["JWT_SECRET_KEY"] = "test-anahtari"
os.environ["GOOGLE_CLIENT_ID"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from backend.config import get_settings  # noqa: E402
from backend.db import database  # noqa: E402
from backend.main import create_app  # noqa: E402
from backend.services.privacy import (  # noqa: E402
    clean_phone,
    mask_name,
    phone_display,
    phone_tel_uri,
)
from ml.config import INTERVAL_CALIBRATOR_PATH, REAL_MODEL_PATH, V2_MODEL_PATH  # noqa: E402

pytestmark = pytest.mark.skipif(
    not (REAL_MODEL_PATH.exists() or V2_MODEL_PATH.exists())
    or not INTERVAL_CALIBRATOR_PATH.exists(),
    reason="Model/kalibratör yok; önce ml.train_real / ml.tune_real / ml.calibrate çalıştırın.",
)

VEHICLE = {
    "brand": "Volkswagen",
    "model": "Golf",
    "model_year": 2021,
    "km": 60_000,
    "engine_cc": 1598,
    "engine_power_hp": 115,
    "door_count": 5,
    "equipment": "1.6 TDi Comfortline",
    "fuel_type": "Dizel",
    "transmission": "Otomatik",
    "body_type": "Hatchback",
    "city": "İstanbul",
    "seller_type": "Sahibinden",
    "damage_record": 0,
    "damage_unspecified": 0,
}


def _fresh_database() -> None:
    get_settings.cache_clear()
    database.reset_engine()
    database.init_db()

    from backend.db.models import Base

    engine = database.get_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


@pytest.fixture(scope="module")
def client():
    _fresh_database()
    with TestClient(create_app()) as test_client:
        yield test_client


def _register(client, email: str, full_name: str, **extra) -> dict:
    response = client.post(
        "/auth/register",
        json={"email": email, "password": "guclu-parola-123", "full_name": full_name, **extra},
    )
    assert response.status_code == 201, response.text
    return {
        "headers": {"Authorization": f"Bearer {response.json()['access_token']}"},
        "user": response.json()["user"],
    }


# ---------------------------------------------------------------------------
# Saf yardımcılar (veritabanı gerekmez)
# ---------------------------------------------------------------------------
def test_mask_name_keeps_first_name_and_surname_initial():
    assert mask_name("Kerem Hakan") == "Kerem H."
    assert mask_name("Ayşe Nur Yılmaz") == "Ayşe Y."
    # Tek kelime (yalnızca ad) olduğu gibi kalır.
    assert mask_name("Kerem") == "Kerem"
    # Ad yoksa e-posta geri düşülen değer DEĞİLDİR.
    assert mask_name(None) == "Satıcı"
    assert mask_name("   ") == "Satıcı"


def test_clean_phone_accepts_common_formats():
    assert clean_phone("0532 123 45 67") == "05321234567"
    assert clean_phone("0532-123-4567") == "05321234567"
    assert clean_phone("(0532) 123 45 67") == "05321234567"
    # Ülke kodlu ve baştaki 0 unutulmuş biçimler aynı numaraya iner.
    assert clean_phone("+90 532 123 45 67") == "05321234567"
    assert clean_phone("532 123 45 67") == "05321234567"
    # Boş metin "numarayı sil" demektir.
    assert clean_phone("") is None
    assert clean_phone(None) is None


def test_clean_phone_rejects_invalid_input():
    with pytest.raises(ValueError):
        clean_phone("12345")
    with pytest.raises(ValueError):
        clean_phone("0123 456 78 90 12")
    # Sabit hat / 5 ile başlamayan numara kabul edilmez.
    with pytest.raises(ValueError):
        clean_phone("0212 123 45 67")


def test_phone_display_and_tel_uri():
    assert phone_display("05321234567") == "0532 123 45 67"
    assert phone_tel_uri("05321234567") == "tel:+905321234567"
    assert phone_display(None) is None
    assert phone_tel_uri(None) is None


# ---------------------------------------------------------------------------
# Kayıt: telefon ve izin
# ---------------------------------------------------------------------------
def test_register_with_phone_and_consent(client):
    member = _register(
        client,
        "izinli@example.com",
        "Kerem Hakan",
        phone="0532 123 45 67",
        allow_phone_contact=True,
    )
    user = member["user"]
    # Sunucu numarayı okunabilir biçimde döndürür, izin açıktır.
    assert user["phone"] == "0532 123 45 67"
    assert user["allow_phone_contact"] is True
    # E-posta/şifre hesabında telefon uyarısı çıkmaz.
    assert user["needs_phone"] is False


def test_register_without_phone_leaves_consent_off(client):
    """Numara verilmezse izin kaydı da açılmaz (tutarlılık)."""
    member = _register(
        client,
        "numarasiz@example.com",
        "Numarasız Üye",
        allow_phone_contact=True,  # numara yok
    )
    user = member["user"]
    assert user["phone"] is None
    assert user["allow_phone_contact"] is False


def test_register_rejects_malformed_phone(client):
    response = client.post(
        "/auth/register",
        json={
            "email": "hatali@example.com",
            "password": "guclu-parola-123",
            "phone": "12345",
        },
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# PATCH /auth/me
# ---------------------------------------------------------------------------
def test_patch_me_requires_auth(client):
    response = client.patch("/auth/me", json={"full_name": "Yeni Ad"})
    assert response.status_code == 401


def test_patch_me_updates_name_phone_and_consent(client):
    member = _register(client, "profil@example.com", "Eski Ad Soyad")

    response = client.patch(
        "/auth/me",
        json={
            "full_name": "Yeni Ad Soyad",
            "phone": "0533 999 88 77",
            "allow_phone_contact": True,
        },
        headers=member["headers"],
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["full_name"] == "Yeni Ad Soyad"
    assert body["phone"] == "0533 999 88 77"
    assert body["allow_phone_contact"] is True

    # Kalıcı mı? Yeniden okunur.
    again = client.get("/auth/me", headers=member["headers"]).json()
    assert again["phone"] == "0533 999 88 77"
    assert again["allow_phone_contact"] is True


def test_patch_me_partial_update_keeps_other_fields(client):
    member = _register(
        client,
        "kismi@example.com",
        "Kısmi Güncelleme",
        phone="0532 111 22 33",
        allow_phone_contact=True,
    )

    # Yalnızca ad değişir; telefon ve izin korunur.
    response = client.patch(
        "/auth/me", json={"full_name": "Sadece Ad"}, headers=member["headers"]
    )
    assert response.status_code == 200
    body = response.json()
    assert body["full_name"] == "Sadece Ad"
    assert body["phone"] == "0532 111 22 33"
    assert body["allow_phone_contact"] is True


def test_patch_me_consent_without_phone_is_rejected(client):
    """Numarası olmayan kullanıcı izin veremez: 422 ve açıklayıcı Türkçe mesaj."""
    member = _register(client, "izinsiz@example.com", "İzinsiz Üye")

    response = client.patch(
        "/auth/me", json={"allow_phone_contact": True}, headers=member["headers"]
    )
    assert response.status_code == 422
    assert "telefon" in response.json()["detail"].lower()


def test_patch_me_clearing_phone_clears_consent(client):
    """Numara silinince izin de kapanır: numarasız izin anlamsızdır."""
    member = _register(
        client,
        "silinen@example.com",
        "Telefon Silen",
        phone="0532 444 55 66",
        allow_phone_contact=True,
    )

    response = client.patch("/auth/me", json={"phone": None}, headers=member["headers"])
    assert response.status_code == 200
    body = response.json()
    assert body["phone"] is None
    assert body["allow_phone_contact"] is False


def test_patch_me_rejects_malformed_phone(client):
    member = _register(client, "bozuktel@example.com", "Bozuk Telefon")
    response = client.patch(
        "/auth/me", json={"phone": "123"}, headers=member["headers"]
    )
    assert response.status_code == 422


def test_patch_me_rejects_unknown_field(client):
    member = _register(client, "bilinmeyen@example.com", "Bilinmeyen Alan")
    response = client.patch(
        "/auth/me", json={"email": "baska@example.com"}, headers=member["headers"]
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# Satıcı gizliliği ve telefon gösterimi
# ---------------------------------------------------------------------------
def test_listing_hides_email_and_full_surname(client):
    seller = _register(
        client,
        "gizli.satici@example.com",
        "Kerem Hakan",
        phone="0532 123 45 67",
        allow_phone_contact=True,
    )

    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_250_000, "title": "Gizlilik testi"},
        headers=seller["headers"],
    )
    assert created.status_code == 201, created.text
    listing_id = created.json()["id"]

    # Vitrin
    showcase = client.get("/listings").json()
    found = next(item for item in showcase if item["id"] == listing_id)
    _assert_privacy(found, "Kerem H.")

    # Detay
    detail = client.get(f"/listings/{listing_id}").json()
    _assert_privacy(detail, "Kerem H.")

    # İzin verildiği için telefon görünür.
    assert found["owner_phone"] == "0532 123 45 67"
    assert detail["owner_phone"] == "0532 123 45 67"


def test_listing_hides_phone_when_consent_is_off(client):
    seller = _register(
        client,
        "izinsiz.satici@example.com",
        "Ayşe Yılmaz",
        phone="0532 987 65 43",
        allow_phone_contact=False,
    )

    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_100_000},
        headers=seller["headers"],
    ).json()

    showcase = client.get("/listings").json()
    found = next(item for item in showcase if item["id"] == created["id"])
    _assert_privacy(found, "Ayşe Y.")
    # İzin yok: numara hiçbir yerde dönmez.
    assert found["owner_phone"] is None
    assert client.get(f"/listings/{created['id']}").json()["owner_phone"] is None


def test_revoking_consent_hides_phone_from_listings(client):
    """İzin geri alındığında daha önce görünen numara ilan yanıtlarından düşer."""
    seller = _register(
        client,
        "geri.alan@example.com",
        "Geri Alan",
        phone="0532 000 11 22",
        allow_phone_contact=True,
    )
    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_000_000},
        headers=seller["headers"],
    ).json()

    before = next(
        item for item in client.get("/listings").json() if item["id"] == created["id"]
    )
    assert before["owner_phone"] == "0532 000 11 22"

    response = client.patch(
        "/auth/me", json={"allow_phone_contact": False}, headers=seller["headers"]
    )
    assert response.status_code == 200

    after = next(
        item for item in client.get("/listings").json() if item["id"] == created["id"]
    )
    assert after["owner_phone"] is None


def test_listing_without_name_uses_placeholder_not_email(client):
    """Adı olmayan satıcıda yer tutucu görünür; e-posta asla geri düşmez."""
    seller = _register(client, "adsiz@example.com", "")
    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 950_000},
        headers=seller["headers"],
    ).json()

    found = next(
        item for item in client.get("/listings").json() if item["id"] == created["id"]
    )
    _assert_privacy(found, "Satıcı")


def test_listing_response_has_no_owner_email_field(client):
    """`owner_email` alanı şemadan tamamen kaldırıldı."""
    seller = _register(client, "alan.yok@example.com", "Alan Yok")
    client.post(
        "/listings", json={**VEHICLE, "asking_price": 900_000}, headers=seller["headers"]
    )

    for item in client.get("/listings").json():
        assert "owner_email" not in item


def _assert_privacy(payload: dict, expected_name: str) -> None:
    """Bir ilan yanıtında e-posta/tam soyad bulunmadığını doğrular."""
    assert payload["owner_display_name"] == expected_name
    assert "owner_email" not in payload

    # Yanıtın hiçbir metin alanında "@" veya tam soyad geçmemeli.
    for key in ("owner_display_name", "owner_phone", "title", "description"):
        value = payload.get(key)
        if isinstance(value, str):
            assert "@" not in value, f"{key} e-posta içeriyor: {value}"
