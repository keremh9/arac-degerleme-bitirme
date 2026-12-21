"""Faz 3/4 testleri — rol tabanlı yetkilendirme, galeri başvurusu ve yönetim.

Kapsam:
    * Göç: ``users`` tablosuna ``role``/``dealer_name``/``dealer_logo_url``
      sütunlarının eklenmesi, mevcut satırların silinmemesi ve hepsinin
      ``user`` rolüyle başlaması.
    * Kurucu süper yönetici kilidi: kayıt/giriş/Google akışında otomatik
      ``admin`` ataması; hiçbir API isteğinin rolü düşürememesi.
    * Rol başına aktif ilan limiti (3 / 30 / sınırsız).
    * Düzenleme ve silmede sahiplik **veya** admin kuralı.
    * Yönetici uç noktalarının yetki denetimi, arama ve rol ataması.
    * Galeri logosu yükleme (rol, tür ve boyut kuralları).
    * Galeri başvurusu: yinelenen bekleyen başvurunun engellenmesi, onay
      sonrası rol ve galeri adının yazılması.
    * ``GET /listings?only_dealers=true`` filtresi ve satıcı rolü alanları.

Testler **geçici bir SQLite dosyası** ve geçici bir yükleme klasörü kullanır.
"""

from __future__ import annotations

import os
import sqlite3
import tempfile
from pathlib import Path

import pytest

from tests import helpers

# --- Ortam: uygulamayı import etmeden ÖNCE ayarlanmalı ----------------------
_TMP_DB = tempfile.mktemp(suffix="_roller.db")
_UPLOADS = Path(tempfile.mkdtemp(prefix="aracdeger_roller_"))
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["UPLOADS_DIR"] = str(_UPLOADS)
os.environ["ENVIRONMENT"] = "development"
os.environ["ALLOW_GOOGLE_DEMO"] = "true"
os.environ["JWT_SECRET_KEY"] = "test-anahtari"
# Kök `.env` içinde gerçek bir GOOGLE_CLIENT_ID olabilir; boşaltılınca
# geliştirme demo akışı (`demo:<e-posta>`) devreye girer ve gerçek Google
# doğrulaması denenmez.
os.environ["GOOGLE_CLIENT_ID"] = ""
# Varsayılan kurucu adresi gerçek bir kişiye ait; testte ayrı bir adres
# kullanılır ki üretim kuralı test verisine karışmasın.
os.environ["SUPER_ADMIN_EMAIL"] = "kurucu@example.com"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from backend.config import get_settings  # noqa: E402
from backend.db import database  # noqa: E402
from backend.db.models import User  # noqa: E402
from backend.main import create_app  # noqa: E402
from backend.services import uploads  # noqa: E402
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
    "drive_type": "Önden Çekişli",
    "damage_record": 0,
    "damage_unspecified": 0,
}

PASSWORD = "guclu-parola-123"


def _png_bytes(size: int = 512) -> bytes:
    return b"\x89PNG\r\n\x1a\n" + b"\x00" * size


# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------
def _fresh_database() -> None:
    get_settings.cache_clear()
    database.reset_engine()
    database.init_db()


def _clean_tables() -> None:
    from backend.db.models import Base

    engine = database.get_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _register(client: TestClient, email: str, full_name: str | None = None) -> dict:
    """Kaydolur, yakalanan doğrulama kodunu girer ve ``TokenResponse`` döndürür.

    Kayıt artık belirteç döndürmez (e-posta doğrulaması); testlerde kod
    ``tests/conftest.py`` tarafından yakalanır ve burada girilir. Rol testleri
    kullanıcıyı giriş yapmış (doğrulanmış) asker olarak bekler.
    """
    return helpers.register_and_verify(client, email, PASSWORD, full_name=full_name)


def _set_role(email: str, role: str, dealer_name: str | None = None) -> None:
    """Rolü doğrudan veritabanında değiştirir (yönetici uç noktası olmadan)."""
    session = database.get_session_factory()()
    try:
        user = session.scalar(select(User).where(User.email == email))
        assert user is not None
        user.role = role
        if dealer_name is not None:
            user.dealer_name = dealer_name
        session.commit()
    finally:
        session.close()


def _role_of(email: str) -> str:
    session = database.get_session_factory()()
    try:
        user = session.scalar(select(User).where(User.email == email))
        assert user is not None
        return user.role
    finally:
        session.close()


def _make_listing(client: TestClient, headers: dict, price: float = 1_200_000):
    return client.post(
        "/listings",
        json={**VEHICLE, "asking_price": price},
        headers=headers,
    )


def _new_user(client: TestClient, email: str, role: str = "user", **kwargs) -> dict:
    """Taze bir hesap açar, istenen role çeker ve başlıklarını döndürür.

    Testler modül kapsamlı paylaşılan hesaplar kullanıyor; bireysel üyenin
    **3 aktif ilan** hakkı olduğu için ilan üreten testler kendi hesabını
    açmalı. Paylaşılan ``member`` hesabı yalnızca tek ilanlık işler için.
    """
    full_name = kwargs.pop("full_name", email.split("@")[0])
    body = _register(client, email, full_name)
    if role != "user":
        _set_role(email, role, **kwargs)
    return {"headers": _headers(body["access_token"]), "user": body["user"]}


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def client():
    _fresh_database()
    _clean_tables()
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def admin(client) -> dict:
    """Kurucu süper yönetici (``SUPER_ADMIN_EMAIL``)."""
    body = _register(client, "kurucu@example.com", "Kurucu Yönetici")
    assert body["user"]["role"] == "admin", "Süper yönetici kayıtta admin olmalı"
    assert body["user"]["is_super_admin"] is True
    return {"headers": _headers(body["access_token"]), "user": body["user"]}


@pytest.fixture(scope="module")
def member(client) -> dict:
    """Bireysel üye (3 aktif ilan hakkı)."""
    body = _register(client, "bireysel@example.com", "Bireysel Üye")
    assert body["user"]["role"] == "user"
    return {"headers": _headers(body["access_token"]), "user": body["user"]}


@pytest.fixture(scope="module")
def dealer(client) -> dict:
    """Onaylı galeri hesabı (galeri adı dolu)."""
    body = _register(client, "galeri@example.com", "Galeri Sahibi")
    _set_role("galeri@example.com", "dealer", dealer_name="Hakan Otomotiv")
    return {"headers": _headers(body["access_token"]), "user": body["user"]}


# ---------------------------------------------------------------------------
# Göç
# ---------------------------------------------------------------------------
def test_migration_adds_role_columns_without_data_loss():
    """``ALTER TABLE`` ile eklenen sütunlar mevcut satırları silmez.

    Gerçek üretim veritabanının şeması taklit edilir: eski (rol sütunu
    olmayan) bir tablo kurulur, göç çalıştırılır ve satırın korunduğu
    doğrulanır.
    """
    legacy_db = tempfile.mktemp(suffix="_legacy.db")
    connection = sqlite3.connect(legacy_db)
    connection.executescript(
        """
        CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            email VARCHAR(320) NOT NULL UNIQUE,
            full_name VARCHAR(200),
            password_hash VARCHAR(255),
            google_sub VARCHAR(255) UNIQUE,
            is_active BOOLEAN NOT NULL DEFAULT 1,
            created_at DATETIME
        );
        INSERT INTO users (id, email, full_name, is_active)
        VALUES (7, 'eski@example.com', 'Eski Üye', 1);
        """
    )
    connection.commit()
    connection.close()

    from sqlalchemy import create_engine

    from backend.db.database import _apply_light_migrations

    engine = create_engine(f"sqlite:///{legacy_db}", future=True)
    try:
        _apply_light_migrations(engine)

        with engine.connect() as conn:
            columns = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(users)")}
            row = conn.exec_driver_sql(
                "SELECT email, full_name, role, dealer_name, dealer_logo_url FROM users"
            ).one()

        assert {"role", "dealer_name", "dealer_logo_url"} <= columns
        # Satır korunur ve yeni sütunlar varsayılan değerini alır.
        assert row == ("eski@example.com", "Eski Üye", "user", None, None)
    finally:
        engine.dispose()


def test_existing_users_default_to_user_role(client, member):
    """Kayıt sonrası rol alanı her yanıtta döner ve varsayılanı ``user``."""
    response = client.get("/auth/me", headers=member["headers"])
    assert response.status_code == 200
    body = response.json()
    assert body["role"] == "user"
    assert body["dealer_name"] is None
    assert body["dealer_logo_url"] is None
    assert body["is_super_admin"] is False


# ---------------------------------------------------------------------------
# Süper yönetici kilidi
# ---------------------------------------------------------------------------
def test_super_admin_promoted_on_login_not_only_register(client, admin):
    """Hesap veritabanında düşürülse bile girişte rol yeniden ``admin`` olur."""
    _set_role("kurucu@example.com", "user")
    assert _role_of("kurucu@example.com") == "user"

    response = client.post(
        "/auth/login",
        json={"email": "kurucu@example.com", "password": PASSWORD},
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["role"] == "admin"
    assert _role_of("kurucu@example.com") == "admin"


def test_super_admin_promoted_on_google_login(client):
    """Google akışıyla giriş de rolü kurucu kuralına göre tazeler."""
    _set_role("kurucu@example.com", "dealer")

    response = client.post(
        "/auth/google",
        json={"access_token": "demo:kurucu@example.com:Kurucu Yönetici"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["role"] == "admin"


def test_super_admin_role_cannot_be_changed(client, admin):
    """Yönetici panelinden kurucunun rolü düşürülemez."""
    response = client.patch(
        f"/admin/users/{admin['user']['id']}/role",
        json={"role": "user"},
        headers=admin["headers"],
    )
    assert response.status_code == 403
    assert "kurucu" in response.json()["detail"].lower()
    assert _role_of("kurucu@example.com") == "admin"


def test_admin_cannot_demote_self(client, admin):
    response = client.patch(
        f"/admin/users/{admin['user']['id']}/role",
        json={"role": "dealer"},
        headers=admin["headers"],
    )
    assert response.status_code == 403


# ---------------------------------------------------------------------------
# İlan limitleri
# ---------------------------------------------------------------------------
def test_individual_member_limited_to_three_active_listings(client):
    body = _register(client, "limitli@example.com", "Limitli Üye")
    headers = _headers(body["access_token"])

    for index in range(3):
        response = _make_listing(client, headers, 900_000 + index * 10_000)
        assert response.status_code == 201, response.text

    fourth = _make_listing(client, headers, 1_000_000)
    assert fourth.status_code == 403
    detail = fourth.json()["detail"]
    assert "3" in detail
    assert "Bireysel hesaplar en fazla 3 aktif ilan" in detail


def test_dealer_limited_to_thirty_active_listings(client):
    """Galeri limiti 30'dur; 3'ten fazlasına izin verir, 31.'yi reddeder."""
    body = _register(client, "buyukgaleri@example.com", "Büyük Galeri")
    _set_role("buyukgaleri@example.com", "dealer")
    headers = _headers(body["access_token"])

    # 30 ilan sırayla oluşturulur (her biri model çalıştırır: yavaş ama kesin).
    for index in range(30):
        response = _make_listing(client, headers, 800_000 + index * 1_000)
        assert response.status_code == 201, response.text

    over = _make_listing(client, headers, 1_500_000)
    assert over.status_code == 403
    assert "30" in over.json()["detail"]


def test_admin_has_no_listing_limit(client, admin):
    body = _register(client, "sinirsiz@example.com", "Sınırsız")
    _set_role("sinirsiz@example.com", "admin")

    # Yönetici için limit yok: 4. ilan da (bireysel limitin üstünde) kabul edilir.
    headers = _headers(body["access_token"])
    for index in range(4):
        response = _make_listing(client, headers, 700_000 + index * 5_000)
        assert response.status_code == 201, response.text


def test_inactive_listings_do_not_count_toward_limit(client):
    """Pasif ilan limite sayılmaz: yayından kaldırılan ilan yer açar."""
    body = _register(client, "pasif@example.com", "Pasif Üye")
    headers = _headers(body["access_token"])

    ids = []
    for index in range(3):
        response = _make_listing(client, headers, 950_000 + index * 1_000)
        assert response.status_code == 201
        ids.append(response.json()["id"])

    assert _make_listing(client, headers, 1_000_000).status_code == 403

    # Bir ilan yayından kaldırılınca limit yeniden açılır.
    deactivated = client.patch(
        f"/listings/{ids[0]}", json={"is_active": False}, headers=headers
    )
    assert deactivated.status_code == 200
    assert _make_listing(client, headers, 1_000_000).status_code == 201


# ---------------------------------------------------------------------------
# Sahiplik ve admin yetkisi
# ---------------------------------------------------------------------------
def test_member_cannot_delete_other_listing(client):
    """Başka bir bireysel üyenin ilanı silinemez."""
    owner = _new_user(client, "sahip.ilan@example.com")
    intruder = _new_user(client, "davetsiz@example.com")
    created = _make_listing(client, owner["headers"], 1_050_000)
    assert created.status_code == 201

    response = client.delete(f"/listings/{created.json()['id']}", headers=intruder["headers"])
    assert response.status_code == 403


def test_admin_can_edit_and_delete_any_listing(client, admin):
    owner = _new_user(client, "admin.silinecek@example.com")
    created = _make_listing(client, owner["headers"], 1_100_000)
    assert created.status_code == 201
    listing_id = created.json()["id"]

    edited = client.patch(
        f"/listings/{listing_id}",
        json={"asking_price": 1_175_000},
        headers=admin["headers"],
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["asking_price"] == 1_175_000

    deleted = client.delete(f"/listings/{listing_id}", headers=admin["headers"])
    assert deleted.status_code == 204


def test_put_route_also_updates_listing(client):
    """Şartnamedeki ``PUT /api/listings/{id}`` de aynı handler'a gider."""
    owner = _new_user(client, "put.sahibi@example.com")
    created = _make_listing(client, owner["headers"], 1_020_000)
    listing_id = created.json()["id"]

    response = client.put(
        f"/listings/{listing_id}",
        json={"title": "PUT ile güncellendi"},
        headers=owner["headers"],
    )
    assert response.status_code == 200, response.text
    assert response.json()["title"] == "PUT ile güncellendi"


def test_listing_response_carries_seller_role(client, dealer):
    dealer_listing = _make_listing(client, dealer["headers"], 1_230_000)
    assert dealer_listing.status_code == 201
    body = dealer_listing.json()
    assert body["seller_role"] == "dealer"
    assert body["dealer_name"] == "Hakan Otomotiv"

    member = _new_user(client, "rol.bireysel@example.com")
    member_listing = _make_listing(client, member["headers"], 1_240_000)
    assert member_listing.status_code == 201
    assert member_listing.json()["seller_role"] == "user"
    # Bireysel üyede galeri kimliği sızmaz.
    assert member_listing.json()["dealer_name"] is None


def test_only_dealers_filter(client, dealer):
    _make_listing(client, dealer["headers"], 1_260_000)
    individual = _new_user(client, "filtre.bireysel@example.com")
    _make_listing(client, individual["headers"], 1_270_000)

    response = client.get("/listings", params={"only_dealers": "true", "limit": 200})
    assert response.status_code == 200
    rows = response.json()
    assert rows, "En az bir galeri ilanı beklenir"
    # Filtre yalnızca galeri ilanlarını döndürür.
    assert all(row["seller_role"] == "dealer" for row in rows)
    # Bu testin galerisinin ilanı galeri adı ve rozetiyle listede.
    mine = next(row for row in rows if row["owner_id"] == dealer["user"]["id"])
    assert mine["dealer_name"] == "Hakan Otomotiv"
    # Bireysel üyenin ilanı filtrede yok.
    assert all(row["owner_id"] != individual["user"]["id"] for row in rows)


# ---------------------------------------------------------------------------
# Galeri logosu
# ---------------------------------------------------------------------------
def test_member_cannot_upload_dealer_logo(client, member):
    """Bireysel üye galeri logosunu doğrudan yükleyemez (yalnızca galeri/admin).

    Başvuru formundaki logo ise ``/users/me/dealer-application/logo`` üzerinden
    yüklenebilir (aşağıdaki test).
    """
    response = client.post(
        "/users/me/dealer-logo",
        files={"file": ("logo.png", _png_bytes(), "image/png")},
        headers=member["headers"],
    )
    assert response.status_code == 403
    assert "galeri" in response.json()["detail"].lower()


def test_member_can_upload_application_logo(client, member):
    """Bireysel üye galeri başvurusu için logo yükleyebilir ve kaldırabilir."""
    response = client.post(
        "/users/me/dealer-application/logo",
        files={"file": ("basvuru.png", _png_bytes(), "image/png")},
        headers=member["headers"],
    )
    assert response.status_code == 201, response.text
    url = response.json()["dealer_logo_url"]
    assert url.startswith("/uploads/logos/")
    path = uploads.resolve_logo_path(url)
    assert path is not None and path.exists()

    removed = client.delete("/users/me/dealer-application/logo", headers=member["headers"])
    assert removed.status_code == 200
    assert removed.json()["dealer_logo_url"] is None
    assert not path.exists()


def test_dealer_upload_logo(client, dealer):
    response = client.post(
        "/users/me/dealer-logo",
        files={"file": ("logo.png", _png_bytes(), "image/png")},
        headers=dealer["headers"],
    )
    assert response.status_code == 201, response.text
    body = response.json()
    url = body["dealer_logo_url"]
    assert url.startswith("/uploads/logos/")
    assert url.endswith(".png")

    path = uploads.resolve_logo_path(url)
    assert path is not None and path.exists()
    # Statik sunumdan erişilebilir.
    assert client.get(url).status_code == 200


def test_dealer_logo_rejects_non_image(client, dealer):
    response = client.post(
        "/users/me/dealer-logo",
        files={"file": ("notlar.png", b"bu bir metin", "image/png")},
        headers=dealer["headers"],
    )
    assert response.status_code == 422
    assert "görsel" in response.json()["detail"].lower()


def test_dealer_logo_rejects_oversized_file(client, dealer):
    big = _png_bytes(uploads.MAX_LOGO_BYTES + 1024)
    response = client.post(
        "/users/me/dealer-logo",
        files={"file": ("buyuk.png", big, "image/png")},
        headers=dealer["headers"],
    )
    assert response.status_code == 422
    assert "2 mb" in response.json()["detail"].lower()


def test_replacing_logo_removes_old_file(client, dealer):
    first = client.post(
        "/users/me/dealer-logo",
        files={"file": ("a.png", _png_bytes(), "image/png")},
        headers=dealer["headers"],
    ).json()["dealer_logo_url"]
    first_path = uploads.resolve_logo_path(first)
    assert first_path is not None and first_path.exists()

    second = client.post(
        "/users/me/dealer-logo",
        files={"file": ("b.png", _png_bytes(), "image/png")},
        headers=dealer["headers"],
    ).json()["dealer_logo_url"]

    assert second != first
    assert not first_path.exists(), "Eski logo diskten silinmeli"


def test_dealer_updates_dealer_name(client, dealer):
    response = client.patch(
        "/auth/me",
        json={"dealer_name": "Hakan Otomotiv"},
        headers=dealer["headers"],
    )
    assert response.status_code == 200, response.text
    assert response.json()["dealer_name"] == "Hakan Otomotiv"


def test_member_cannot_set_dealer_name(client, member):
    response = client.patch(
        "/auth/me",
        json={"dealer_name": "Sahte Galeri"},
        headers=member["headers"],
    )
    assert response.status_code == 403


# ---------------------------------------------------------------------------
# Galeri başvurusu
# ---------------------------------------------------------------------------
def _application_body(**overrides) -> dict:
    """Geçerli, kurumsal galeri başvurusu gövdesi (İETTS / VKN / adres)."""
    body = {
        "dealer_name": "Yıldız Otomotiv Ltd. Şti.",
        "yetki_belgesi_no": "3400123",
        "vergi_dairesi": "Beşiktaş",
        "vergi_no": "1234567890",
        "adres": "Atatürk Cad. No: 42, Şişli / İstanbul",
        "aciklama": "Yetkili galeri başvurusu",
        # KVKK aydınlatma metni onayı zorunludur.
        "kvkk_accepted": True,
    }
    body.update(overrides)
    return body


def test_application_flow_approve(client, admin):
    body = _register(client, "basvuran@example.com", "Başvuran Üye")
    headers = _headers(body["access_token"])

    created = client.post(
        "/users/me/dealer-application",
        json=_application_body(),
        headers=headers,
    )
    assert created.status_code == 201, created.text
    application = created.json()
    assert application["status"] == "pending"
    assert application["dealer_name"] == "Yıldız Otomotiv Ltd. Şti."
    assert application["yetki_belgesi_no"] == "3400123"
    assert application["vergi_dairesi"] == "Beşiktaş"
    assert application["vergi_no"] == "1234567890"
    assert application["adres"] == "Atatürk Cad. No: 42, Şişli / İstanbul"
    assert application["tax_or_note"] == "Yetkili galeri başvurusu"

    # Bekleyen başvuru varken ikincisi açılamaz.
    duplicate = client.post(
        "/users/me/dealer-application",
        json=_application_body(dealer_name="Yıldız Otomotiv 2"),
        headers=headers,
    )
    assert duplicate.status_code == 409
    assert "bekleyen" in duplicate.json()["detail"].lower()

    # Profil, başvurunun beklediğini bildirir (arayüz durumu bununla kurar).
    profile = client.get("/auth/me", headers=headers).json()
    assert profile["dealer_application_status"] == "pending"
    assert profile["role"] == "user"

    # Yönetici başvuruyu bekleyenler listesinde görür.
    listing = client.get("/admin/users", headers=admin["headers"]).json()
    assert any(row["id"] == application["id"] for row in listing["applications"])
    assert listing["pending_application_count"] >= 1

    decided = client.post(
        f"/admin/dealer-applications/{application['id']}/decide",
        json={"action": "approve"},
        headers=admin["headers"],
    )
    assert decided.status_code == 200, decided.text
    assert decided.json()["status"] == "approved"

    # Onay sonrası rol, galeri adı ve (boşsa) işyeri adresi profile yazılır.
    profile = client.get("/auth/me", headers=headers).json()
    assert profile["role"] == "dealer"
    assert profile["dealer_name"] == "Yıldız Otomotiv Ltd. Şti."
    assert profile["dealer_address"] == "Atatürk Cad. No: 42, Şişli / İstanbul"

    # FETCH: yeni rol ile ilan limiti 30'a çıkar (3 değil).
    for index in range(4):
        assert _make_listing(client, headers, 850_000 + index * 1_000).status_code == 201


def test_application_flow_reject_then_reapply(client, admin):
    body = _register(client, "reddedilen@example.com", "Reddedilen Üye")
    headers = _headers(body["access_token"])

    application = client.post(
        "/users/me/dealer-application",
        json=_application_body(dealer_name="Deneme Galeri"),
        headers=headers,
    ).json()
    assert application["status"] == "pending"

    rejected = client.post(
        f"/admin/dealer-applications/{application['id']}/decide",
        json={"action": "reject"},
        headers=admin["headers"],
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"

    # Red sonrası rol değişmez, yeniden başvuru serbesttir.
    assert client.get("/auth/me", headers=headers).json()["role"] == "user"
    again = client.post(
        "/users/me/dealer-application",
        json=_application_body(dealer_name="Deneme Galeri 2"),
        headers=headers,
    )
    assert again.status_code == 201


def test_dealer_cannot_apply(client, dealer):
    response = client.post(
        "/users/me/dealer-application",
        json=_application_body(dealer_name="Zaten Galeri"),
        headers=dealer["headers"],
    )
    assert response.status_code == 409


def test_application_requires_auth(client):
    response = client.post(
        "/users/me/dealer-application",
        json=_application_body(dealer_name="Anonim Galeri"),
    )
    assert response.status_code == 401


def test_application_rejects_empty_required_fields(client):
    """Boş veya yalnızca boşluk içeren zorunlu alanlar 422 ile reddedilir."""
    headers = _new_user(client, "bos.alan@example.com")["headers"]
    blanks = {"dealer_name": "   ", "yetki_belgesi_no": "  ", "vergi_dairesi": " ",
              "vergi_no": "", "adres": "     "}
    for field, value in blanks.items():
        response = client.post(
            "/users/me/dealer-application",
            json=_application_body(**{field: value}),
            headers=headers,
        )
        assert response.status_code == 422, f"{field} boşken 422 beklenir: {response.text}"

    # Eksik alan (gövdede yok) de 422.
    body = _application_body()
    for field in ("dealer_name", "yetki_belgesi_no", "vergi_dairesi", "vergi_no", "adres"):
        partial = {k: v for k, v in body.items() if k != field}
        response = client.post("/users/me/dealer-application", json=partial, headers=headers)
        assert response.status_code == 422, f"{field} eksikken 422 beklenir"

    # Kısa değerler.
    for field, value in {
        "dealer_name": "AB",
        "yetki_belgesi_no": "1234",
        "vergi_dairesi": "AB",
        "adres": "Kısa adr",
    }.items():
        response = client.post(
            "/users/me/dealer-application",
            json=_application_body(**{field: value}),
            headers=headers,
        )
        assert response.status_code == 422, f"{field} kısa değerle 422 beklenir"


def test_application_rejects_invalid_tax_number(client):
    """VKN/TCKN yalnızca rakam ve 10 veya 11 hane olmalı."""
    headers = _new_user(client, "gecersiz.vkn@example.com")["headers"]
    for bad in ("123456789", "123456789012", "12345678ab", "12345 67890", "abcdefghij"):
        response = client.post(
            "/users/me/dealer-application",
            json=_application_body(vergi_no=bad),
            headers=headers,
        )
        assert response.status_code == 422, f"{bad!r} için 422 beklenir"

    # 11 haneli ama Mod-10 sağlaması tutmayan numara TCKN değildir → 422.
    bad_tckn = client.post(
        "/users/me/dealer-application",
        json=_application_body(vergi_no="12345678901"),
        headers=headers,
    )
    assert bad_tckn.status_code == 422, bad_tckn.text

    # Mod-10 sağlaması geçerli TCKN ve kısa/opsiyonel açıklama kabul edilir.
    ok = client.post(
        "/users/me/dealer-application",
        json=_application_body(vergi_no="12345678950", aciklama=None),
        headers=headers,
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["vergi_no"] == "12345678950"
    assert ok.json()["tax_or_note"] is None


# ---------------------------------------------------------------------------
# Yönetici uç noktaları
# ---------------------------------------------------------------------------
def test_admin_endpoints_reject_non_admin(client, member, dealer):
    for headers in (member["headers"], dealer["headers"]):
        assert client.get("/admin/users", headers=headers).status_code == 403
        assert (
            client.patch(
                f"/admin/users/{member['user']['id']}/role",
                json={"role": "admin"},
                headers=headers,
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/admin/dealer-applications/1/decide",
                json={"action": "approve"},
                headers=headers,
            ).status_code
            == 403
        )


def test_admin_endpoints_require_auth(client):
    assert client.get("/admin/users").status_code == 401


def test_admin_lists_users_with_listing_counts(client, admin, dealer):
    rows = client.get("/admin/users", headers=admin["headers"]).json()["users"]
    assert rows
    dealer_row = next(row for row in rows if row["email"] == "galeri@example.com")
    assert dealer_row["role"] == "dealer"
    assert dealer_row["listing_count"] >= 1
    assert set(dealer_row) >= {
        "id",
        "email",
        "full_name",
        "role",
        "dealer_name",
        "dealer_logo_url",
        "listing_count",
        "created_at",
        "is_super_admin",
    }
    # Süper yönetici işaretli gelir (arayüz satır kilidini buna göre çizer).
    super_row = next(row for row in rows if row["email"] == "kurucu@example.com")
    assert super_row["is_super_admin"] is True


def test_admin_search(client, admin, member):
    # Arama alt dizgi eşleşmesidir ("filtre.bireysel@…" de eşleşir); bu yüzden
    # tam e-postalı satırın sonuçta olduğu doğrulanır.
    found = client.get("/admin/users", params={"q": "bireysel@example.com"}, headers=admin["headers"]).json()
    assert member["user"]["id"] in [row["id"] for row in found["users"]]
    assert "bireysel@example.com" in [row["email"] for row in found["users"]]

    # Ad araması: büyük/küçük harf duyarsız ve kısmi eşleşir. "Bireysel Üye"
    # hem paylaşılan ``member`` hesabında hem türetilmiş hesaplarda geçer;
    # paylaşılan hesabın bu kümede olduğu doğrulanır.
    by_name = client.get("/admin/users", params={"q": "biReYsEl üYe"}, headers=admin["headers"]).json()
    assert member["user"]["id"] in [row["id"] for row in by_name["users"]]

    # Galeri adı üzerinden arama da çalışır.
    by_dealer = client.get("/admin/users", params={"q": "hakan otomotiv"}, headers=admin["headers"]).json()
    assert [row["email"] for row in by_dealer["users"]] == ["galeri@example.com"]

    nothing = client.get("/admin/users", params={"q": "yok-boyle-biri"}, headers=admin["headers"]).json()
    assert nothing["users"] == []


def test_admin_assigns_roles(client, admin):
    body = _register(client, "rol.verilen@example.com", "Rol Verilen")
    user_id = body["user"]["id"]

    promoted = client.patch(
        f"/admin/users/{user_id}/role", json={"role": "dealer"}, headers=admin["headers"]
    )
    assert promoted.status_code == 200, promoted.text
    assert promoted.json()["role"] == "dealer"
    assert _role_of("rol.verilen@example.com") == "dealer"

    to_admin = client.patch(
        f"/admin/users/{user_id}/role", json={"role": "admin"}, headers=admin["headers"]
    )
    assert to_admin.status_code == 200
    assert _role_of("rol.verilen@example.com") == "admin"

    # Admin'den galeriye düşürme de serbest (süper yönetici hariç).
    back = client.patch(
        f"/admin/users/{user_id}/role", json={"role": "user"}, headers=admin["headers"]
    )
    assert back.status_code == 200
    assert _role_of("rol.verilen@example.com") == "user"


def test_admin_role_update_validates_role(client, admin, member):
    response = client.patch(
        f"/admin/users/{member['user']['id']}/role",
        json={"role": "superuser"},
        headers=admin["headers"],
    )
    assert response.status_code == 422


def test_admin_role_update_unknown_user(client, admin):
    response = client.patch(
        "/admin/users/999999/role", json={"role": "user"}, headers=admin["headers"]
    )
    assert response.status_code == 404


def test_demoting_dealer_clears_dealer_identity(client, admin):
    body = _register(client, "eski.galeri@example.com", "Eski Galeri")
    user_id = body["user"]["id"]

    client.patch(f"/admin/users/{user_id}/role", json={"role": "dealer"}, headers=admin["headers"])
    client.patch("/auth/me", json={"dealer_name": "Eski Galeri"}, headers=_headers(body["access_token"]))

    client.patch(f"/admin/users/{user_id}/role", json={"role": "user"}, headers=admin["headers"])

    profile = client.get("/auth/me", headers=_headers(body["access_token"])).json()
    assert profile["role"] == "user"
    # Onaysız hesap galeri rozetiyle görünmemeli.
    assert profile["dealer_name"] is None


# ---------------------------------------------------------------------------
# Yönetici: kullanıcı silme
# ---------------------------------------------------------------------------
def _count_rows(model, **filters) -> int:
    from sqlalchemy import func

    session = database.get_session_factory()()
    try:
        statement = select(func.count()).select_from(model)
        for column, value in filters.items():
            statement = statement.where(getattr(model, column) == value)
        return int(session.scalar(statement) or 0)
    finally:
        session.close()


def test_admin_delete_rejects_non_admin(client, member, dealer):
    target_id = member["user"]["id"]
    for headers in (member["headers"], dealer["headers"]):
        response = client.delete(f"/admin/users/{target_id}", headers=headers)
        assert response.status_code == 403
    assert client.delete(f"/admin/users/{target_id}").status_code == 401
    # Hiçbiri gerçekten silmedi.
    assert _count_rows(User, id=target_id) == 1


def test_admin_cannot_delete_self(client, admin):
    response = client.delete(
        f"/admin/users/{admin['user']['id']}", headers=admin["headers"]
    )
    assert response.status_code == 400
    assert _count_rows(User, id=admin["user"]["id"]) == 1


def test_admin_delete_unknown_user(client, admin):
    response = client.delete("/admin/users/999999", headers=admin["headers"])
    assert response.status_code == 404


def test_admin_cannot_delete_super_admin(client, admin):
    """Başka bir yönetici bile kurucu hesabı silemez (403)."""
    other = _new_user(client, "ikinci.yonetici@example.com", role="admin")
    response = client.delete(
        f"/admin/users/{admin['user']['id']}", headers=other["headers"]
    )
    assert response.status_code == 403
    assert _count_rows(User, id=admin["user"]["id"]) == 1
    # Temizlik: ikinci yönetici sonraki testleri etkilemesin.
    assert client.delete(
        f"/admin/users/{other['user']['id']}", headers=admin["headers"]
    ).status_code == 204


def test_admin_can_delete_another_admin_but_not_founder(client, admin):
    """Kurucu dışındaki bir yönetici, başka bir yöneticiyi silebilir.

    "Son kalan yönetici" koruması uç noktada savunma amaçlı durur: API'ye
    yalnızca ``admin`` rolü eriştiği için silme anında en az iki yönetici
    vardır (çağıran + hedef). Sistemin yönetimsiz kalmasını asıl kendi
    hesabını silme engeli (400) ve kurucu koruması (403) sağlar.
    """
    other = _new_user(client, "silinecek.yonetici@example.com", role="admin")
    response = client.delete(
        f"/admin/users/{other['user']['id']}", headers=admin["headers"]
    )
    assert response.status_code == 204, response.text
    assert _count_rows(User, id=other["user"]["id"]) == 0


def test_admin_delete_user_cleans_related_records(client, admin, dealer):
    """Silinen üyenin ilanları, favorileri, başvuruları, OTP kodları ve
    yerel fotoğraf/logo dosyaları temizlenir; başkasının kaydı korunur."""
    from backend.db.models import DealerApplication, EmailVerificationCode, Listing, SavedListing

    email = "silinecek@example.com"
    # Kayıt ol → doğrulama kodları tablosu dolsun (doğrulama başarılı olsa
    # bile satır kalıcı olmasa da doğrudan satır ekleyerek OTP temizliğini
    # deterministik sınarız).
    body = _register(client, email, "Silinecek Üye")
    headers = _headers(body["access_token"])
    user_id = body["user"]["id"]

    # Fotoğraf yükle + o fotoğrafla ilan aç.
    upload = client.post(
        "/listings/upload-photos",
        files=[("files", ("arac.png", _png_bytes(), "image/png"))],
        headers=headers,
    )
    assert upload.status_code == 201, upload.text
    photo_url = upload.json()[0]
    photo_path = uploads.resolve_local_path(photo_url)
    assert photo_path is not None and photo_path.exists()

    listing = _make_listing(client, headers)
    # Fotoğraflı ilan: photo_urls alanını güncelle.
    patched = client.patch(
        f"/listings/{listing.json()['id']}",
        json={"photo_urls": [photo_url]},
        headers=headers,
    )
    assert patched.status_code == 200, patched.text
    listing_id = listing.json()["id"]

    # Galeri logosu yükle (başvuru logosu bireysel üyeye de açık).
    logo = client.post(
        "/users/me/dealer-application/logo",
        files={"file": ("logo.png", _png_bytes(), "image/png")},
        headers=headers,
    )
    assert logo.status_code == 201, logo.text
    logo_url = logo.json()["dealer_logo_url"]
    assert logo_url
    logo_path = uploads.resolve_logo_path(logo_url)
    assert logo_path is not None and logo_path.exists()

    # Galeri başvurusu aç.
    application = client.post(
        "/users/me/dealer-application",
        json=_application_body(dealer_name="Silinecek Galeri"),
        headers=headers,
    )
    assert application.status_code == 201, application.text

    # Favori: silinecek üye başka bir ilanı kaydeder, başkası onun ilanını kaydeder.
    dealer_listing_id = _make_listing(client, dealer["headers"]).json()["id"]
    assert client.post(f"/saved-listings/{dealer_listing_id}", headers=headers).status_code == 201
    assert client.post(f"/saved-listings/{listing_id}", headers=dealer["headers"]).status_code == 201

    # OTP satırı (kullanıcıya bağlı doğrulama kodu) ekle.
    from datetime import UTC, datetime, timedelta

    session = database.get_session_factory()()
    try:
        session.add(
            EmailVerificationCode(
                user_id=user_id,
                code_hash="pbkdf2_sha256$test$tuz$hash",
                expires_at=datetime.now(UTC) + timedelta(minutes=10),
            )
        )
        session.commit()
    finally:
        session.close()

    assert _count_rows(EmailVerificationCode, user_id=user_id) >= 1

    response = client.delete(f"/admin/users/{user_id}", headers=admin["headers"])
    assert response.status_code == 204, response.text

    # Kullanıcı ve ilişkili tüm kayıtlar silindi.
    assert _count_rows(User, id=user_id) == 0
    assert _count_rows(Listing, owner_id=user_id) == 0
    assert _count_rows(DealerApplication, user_id=user_id) == 0
    assert _count_rows(EmailVerificationCode, user_id=user_id) == 0
    assert _count_rows(SavedListing, user_id=user_id) == 0
    # Başkasının onun ilanına kaydettiği favori de temizlendi.
    assert _count_rows(SavedListing, listing_id=listing_id) == 0

    # Yerel dosyalar diskten silindi.
    assert not photo_path.exists()
    assert not logo_path.exists()
    # Başkasının ilanı ve favorisi korunur.
    assert _count_rows(Listing, id=dealer_listing_id) == 1
    assert _count_rows(SavedListing, user_id=dealer["user"]["id"], listing_id=listing_id) == 0

    # Silinen kullanıcının belirteci artık geçersiz (401).
    assert client.get("/auth/me", headers=headers).status_code == 401

    # Yönetici listesinde görünmez.
    rows = client.get("/admin/users", headers=admin["headers"]).json()["users"]
    assert user_id not in [row["id"] for row in rows]
