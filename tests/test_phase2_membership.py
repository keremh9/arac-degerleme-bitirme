"""Faz 2 testleri — üyelik, gerçek fotoğraf yükleme ve ilanlar vitrini.

Kapsam:
    * Fotoğraf yükleme: giriş zorunluluğu, tür (JPEG/PNG/WebP) ve boyut
      sınırı, dosya sayısı sınırı, URL biçimi.
    * Çoklu fotoğraflı ilan: ``photo_urls`` kaydı, kapak fotoğrafının
      türetilmesi, serbest başlık ve açıklamanın saklanması.
    * İlan listeleme ve silme: fotoğrafların diskten de temizlenmesi,
      sahiplik denetimi.
    * Vitrinin sahte ilanla dolmadığı (``SEED_LISTINGS == []``).

Testler **geçici bir SQLite dosyası** ve **geçici bir yükleme klasörü**
kullanır; gerçek veritabanına veya ``backend/uploads`` klasörüne dokunmaz.
"""

from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path

import pytest

# --- Ortam: uygulamayı import etmeden ÖNCE ayarlanmalı ----------------------
_TMP_DB = tempfile.mktemp(suffix="_faz2.db")
_UPLOADS = Path(tempfile.mkdtemp(prefix="aracdeger_uploads_"))
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["UPLOADS_DIR"] = str(_UPLOADS)
os.environ["ENVIRONMENT"] = "development"
os.environ["JWT_SECRET_KEY"] = "test-anahtari"

from fastapi.testclient import TestClient  # noqa: E402

from backend.config import get_settings  # noqa: E402
from backend.db import database  # noqa: E402
from backend.main import create_app  # noqa: E402
from backend.services import uploads  # noqa: E402
from ml.config import INTERVAL_CALIBRATOR_PATH, REAL_MODEL_PATH, V2_MODEL_PATH  # noqa: E402

pytestmark = pytest.mark.skipif(
    not (REAL_MODEL_PATH.exists() or V2_MODEL_PATH.exists())
    or not INTERVAL_CALIBRATOR_PATH.exists(),
    reason="Model/kalibratör yok; önce ml.train_real / ml.tune_real / ml.calibrate çalıştırın.",
)


# --- Minimal geçerli görseller ---------------------------------------------
# Gerçek bir kodlayıcıya ihtiyaç yok: doğrulama dosyanın ilk baytlarındaki
# imzaya bakıyor. PNASIZ/JPEG başlığı + dolgu yeterli.
def _jpeg_bytes(size: int = 512) -> bytes:
    return b"\xff\xd8\xff\xe0" + b"\x00" * size


def _png_bytes(size: int = 512) -> bytes:
    return b"\x89PNG\r\n\x1a\n" + b"\x00" * size


def _webp_bytes(size: int = 512) -> bytes:
    return b"RIFF" + (size).to_bytes(4, "little") + b"WEBP" + b"\x00" * size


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
    "color": "Beyaz",
    "city": "İstanbul",
    "seller_type": "Sahibinden",
    "drive_type": "Önden Çekişli",
    "damage_record": 0,
    "damage_unspecified": 0,
}


def _fresh_database() -> None:
    get_settings.cache_clear()
    database.reset_engine()
    database.init_db()


def _clean_tables() -> None:
    from backend.db.models import Base

    engine = database.get_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


def _promote_to_dealer(email: str) -> None:
    """Test kullanıcısını veritabanında ``dealer`` yapar.

    Faz 3'te bireysel üye en fazla **3 aktif ilan** yayınlayabilir; bu dosya
    tek kullanıcıyla çok sayıda ilan üretip fotoğraf/sahiplik mekaniğini
    doğrular. Galeri rolü limiti 30'a taşır. Limit kuralının kendisi
    ``tests/test_phase4_roles.py`` içinde sınanır.
    """
    from sqlalchemy import select

    from backend.db.models import User

    session = database.get_session_factory()()
    try:
        user = session.scalar(select(User).where(User.email == email))
        if user is not None:
            user.role = "dealer"
            user.dealer_name = "Test Galeri"
            session.commit()
    finally:
        session.close()


@pytest.fixture(scope="module")
def client():
    _fresh_database()
    _clean_tables()
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def member(client) -> dict:
    response = client.post(
        "/auth/register",
        json={"email": "satici@example.com", "password": "guclu-parola-123", "full_name": "Satıcı"},
    )
    assert response.status_code == 201, response.text
    _promote_to_dealer("satici@example.com")
    return {"headers": {"Authorization": f"Bearer {response.json()['access_token']}"}}


@pytest.fixture(scope="module")
def other_member(client) -> dict:
    response = client.post(
        "/auth/register",
        json={"email": "baskasi@example.com", "password": "guclu-parola-456"},
    )
    assert response.status_code == 201, response.text
    return {"headers": {"Authorization": f"Bearer {response.json()['access_token']}"}}


def _upload(client, headers: dict | None, files: list[tuple[str, bytes, str]]):
    """``POST /listings/upload-photos`` çağrısı (multipart)."""
    payload = [("files", (name, data, mime)) for name, data, mime in files]
    return client.post("/listings/upload-photos", files=payload, headers=headers or {})


# ---------------------------------------------------------------------------
# Fotoğraf yükleme
# ---------------------------------------------------------------------------
def test_upload_requires_auth(client):
    response = _upload(client, None, [("a.jpg", _jpeg_bytes(), "image/jpeg")])
    assert response.status_code == 401
    assert "giriş" in response.json()["detail"].lower()


def test_upload_accepts_jpeg_png_webp(client, member):
    response = _upload(
        client,
        member["headers"],
        [
            ("on.jpg", _jpeg_bytes(), "image/jpeg"),
            ("yan.png", _png_bytes(), "image/png"),
            ("arka.webp", _webp_bytes(), "image/webp"),
        ],
    )
    assert response.status_code == 201, response.text
    urls = response.json()
    assert len(urls) == 3
    assert all(url.startswith("/uploads/listings/") for url in urls)
    assert urls[0].endswith(".jpg")
    assert urls[1].endswith(".png")
    assert urls[2].endswith(".webp")

    # Dosyalar gerçekten diske yazıldı ve URL'den erişilebiliyor.
    for url in urls:
        path = uploads.resolve_local_path(url)
        assert path is not None and path.exists()
        served = client.get(url)
        assert served.status_code == 200


def test_upload_rejects_non_image(client, member):
    response = _upload(
        client,
        member["headers"],
        [("notlar.jpg", b"bu bir metin dosyasi", "image/jpeg")],
    )
    assert response.status_code == 422
    assert "görsel" in response.json()["detail"].lower()


def test_upload_rejects_oversized_file(client, member):
    big = _jpeg_bytes(uploads.MAX_PHOTO_BYTES + 1024)
    response = _upload(client, member["headers"], [("dev.jpg", big, "image/jpeg")])
    assert response.status_code == 422
    assert "5 mb" in response.json()["detail"].lower()


def test_upload_rejects_too_many_files(client, member):
    files = [(f"{index}.jpg", _jpeg_bytes(), "image/jpeg") for index in range(6)]
    response = _upload(client, member["headers"], files)
    assert response.status_code == 422
    assert "en fazla" in response.json()["detail"].lower()


def test_upload_partial_failure_saves_nothing(client, member):
    """Geçerli + geçersiz karışık dosyada hiçbir dosya diske yazılmaz."""
    before = len(list(uploads.listings_dir().iterdir()))
    response = _upload(
        client,
        member["headers"],
        [("iyi.jpg", _jpeg_bytes(), "image/jpeg"), ("kotu.jpg", b"metin", "image/jpeg")],
    )
    assert response.status_code == 422
    after = len(list(uploads.listings_dir().iterdir()))
    assert after == before


def test_uploaded_files_get_unique_names(client, member):
    first = _upload(client, member["headers"], [("a.jpg", _jpeg_bytes(), "image/jpeg")]).json()
    second = _upload(client, member["headers"], [("a.jpg", _jpeg_bytes(), "image/jpeg")]).json()
    # Aynı dosya adı iki kez yüklenirse birbirinin üzerine yazmamalı.
    assert first[0] != second[0]


# ---------------------------------------------------------------------------
# Çoklu fotoğraflı ilan
# ---------------------------------------------------------------------------
def test_create_listing_with_multiple_photos(client, member):
    urls = _upload(
        client,
        member["headers"],
        [
            ("1.jpg", _jpeg_bytes(), "image/jpeg"),
            ("2.jpg", _jpeg_bytes(), "image/jpeg"),
        ],
    ).json()

    response = client.post(
        "/listings",
        json={
            **VEHICLE,
            "asking_price": 1_250_000,
            "title": "Sahibinden temiz Golf",
            "description": (
                "Bakımları yetkili serviste yapıldı. Sol ön çamurluk boyalı, "
                "başka boya/değişen yok. Muayene 2027 Ekim'e kadar geçerli."
            ),
            "photo_urls": urls,
        },
        headers=member["headers"],
    )
    assert response.status_code == 201, response.text
    body = response.json()

    assert body["photo_urls"] == urls
    # Kapak fotoğrafı açıkça verilmediği için listenin ilki atanır.
    assert body["photo_url"] == urls[0]
    assert body["title"] == "Sahibinden temiz Golf"
    assert "yetkili serviste" in body["description"]


def test_create_listing_rejects_foreign_photo_url(client, member):
    response = client.post(
        "/listings",
        json={
            **VEHICLE,
            "asking_price": 900_000,
            "photo_urls": ["https://baska-site.example/foto.jpg"],
        },
        headers=member["headers"],
    )
    assert response.status_code == 422
    assert "fotoğraf" in response.json()["detail"].lower()


def test_create_listing_rejects_more_than_five_photos(client, member):
    urls = [f"/uploads/listings/{index}.jpg" for index in range(6)]
    response = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 900_000, "photo_urls": urls},
        headers=member["headers"],
    )
    assert response.status_code == 422


def test_listing_without_photos_is_allowed(client, member):
    """Fotoğraf zorunlu değil; ilan fotoğrafsız da yayımlanabilir."""
    response = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_100_000, "title": "Fotoğrafsız ilan"},
        headers=member["headers"],
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["photo_urls"] == []
    assert body["photo_url"] is None


def test_listing_photos_are_listed_in_showcase(client, member):
    urls = _upload(client, member["headers"], [("vitrin.jpg", _jpeg_bytes(), "image/jpeg")]).json()
    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_300_000, "photo_urls": urls},
        headers=member["headers"],
    ).json()

    showcase = client.get("/listings").json()
    found = next(item for item in showcase if item["id"] == created["id"])
    assert found["photo_urls"] == urls
    assert found["photo_url"] == urls[0]


# ---------------------------------------------------------------------------
# Detay, silme ve sahiplik
# ---------------------------------------------------------------------------
def test_listing_detail_includes_expenses(client, member):
    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_200_000},
        headers=member["headers"],
    ).json()

    detail = client.get(f"/listings/{created['id']}")
    assert detail.status_code == 200
    body = detail.json()
    assert body["gider_ozeti"] is not None
    assert "noter_devir" in body["gider_ozeti"]
    assert "mtv" in body["gider_ozeti"]


def test_delete_listing_removes_photo_files(client, member):
    url = _upload(client, member["headers"], [("sil.jpg", _jpeg_bytes(), "image/jpeg")]).json()[0]
    path = uploads.resolve_local_path(url)
    assert path is not None and path.exists()

    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_000_000, "photo_urls": [url]},
        headers=member["headers"],
    ).json()

    response = client.delete(f"/listings/{created['id']}", headers=member["headers"])
    assert response.status_code == 204
    # Kapak ve ek fotoğraflar diskten temizlenir.
    assert not path.exists()


def test_delete_by_non_owner_forbidden(client, member, other_member):
    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_050_000},
        headers=member["headers"],
    ).json()

    response = client.delete(f"/listings/{created['id']}", headers=other_member["headers"])
    assert response.status_code == 403


def test_patch_photos_keeps_cover_consistent(client, member):
    first = _upload(client, member["headers"], [("a.jpg", _jpeg_bytes(), "image/jpeg")]).json()[0]
    second = _upload(client, member["headers"], [("b.jpg", _jpeg_bytes(), "image/jpeg")]).json()[0]

    created = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_150_000, "photo_urls": [first, second]},
        headers=member["headers"],
    ).json()
    assert created["photo_url"] == first

    # İkinci fotoğraf kaldırılınca kapak ilk fotoğrafta kalır.
    patched = client.patch(
        f"/listings/{created['id']}",
        json={"photo_urls": [first]},
        headers=member["headers"],
    )
    assert patched.status_code == 200
    body = patched.json()
    assert body["photo_urls"] == [first]
    assert body["photo_url"] == first

    # Kalan fotoğraf da diskte duruyor; kaldırılan silinmiş olmalı.
    removed_path = uploads.resolve_local_path(second)
    assert removed_path is not None and not removed_path.exists()


# ---------------------------------------------------------------------------
# Vitrin ve seed
# ---------------------------------------------------------------------------
def test_showcase_has_no_seed_listings(client):
    from backend.db.seed import SEED_LISTINGS

    assert SEED_LISTINGS == []
    listings = client.get("/listings").json()
    assert isinstance(listings, list)
    # Vitrindeki tüm ilanlar gerçek kullanıcıların oluşturduğu kayıtlardır.
    for listing in listings:
        assert listing["owner_id"] is not None


def test_upload_helpers_reject_path_traversal():
    assert uploads.resolve_local_path("/uploads/listings/../secret.db") is None
    assert uploads.resolve_local_path("/uploads/listings/alt/uzanti.png") is None
    assert uploads.resolve_local_path("https://ornek.com/a.png") is None
