"""Faz 5.2 testleri — ilan filtreleri, katalog paket sorgusu ve galeri adresi.

Kapsam:
    * ``GET /listings`` filtre parametreleri: paket (``package``), yıl aralığı,
      kilometre aralığı, ağır hasar durumu (``damage``), tek galeri
      (``dealer``) ve sıralama (``sort``).
    * Sıralama: fiyat artan/azalan, km en düşük, en yeni; açıkça verilen
      ``sort`` fırsat vitrininin varsayılan sıralamasını da geçersiz kılar.
    * Filtrelerin birlikte (VE) uygulanması ve geçersiz değerlerde 422.
    * ``GET /catalog?seviye=paket&marka&model`` (yıl olmadan): tüm yılların
      paketleri tek listede birleşir — ilan filtresindeki bağımlı
      Marka → Model → Paket seçimini besler.
    * Galeri adresi (``dealer_address``): yalnızca onaylı galeri yazabilir,
      ilan yanıtlarına yalnızca ``dealer`` rolünde düşer, rol düşünce temizlenir.
    * ``PATCH /listings/{id}`` ile şehir güncelleme.

Testler **geçici bir SQLite dosyası** kullanır; gerçek veritabanına dokunmaz.
"""

from __future__ import annotations

import os
import sqlite3
import tempfile

import pytest

# --- Ortam: uygulamayı import etmeden ÖNCE ayarlanmalı ----------------------
_TMP_DB = tempfile.mktemp(suffix="_filtreler.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["ENVIRONMENT"] = "development"
os.environ["ALLOW_GOOGLE_DEMO"] = "true"
os.environ["JWT_SECRET_KEY"] = "test-anahtari"
os.environ["GOOGLE_CLIENT_ID"] = ""
os.environ["SUPER_ADMIN_EMAIL"] = "kurucu@example.com"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from backend.config import get_settings  # noqa: E402
from backend.db import database  # noqa: E402
from backend.db.models import User  # noqa: E402
from backend.main import create_app  # noqa: E402
from backend.services.catalog import CatalogService  # noqa: E402
from ml.config import INTERVAL_CALIBRATOR_PATH, REAL_MODEL_PATH, V2_MODEL_PATH  # noqa: E402

pytestmark = pytest.mark.skipif(
    not (REAL_MODEL_PATH.exists() or V2_MODEL_PATH.exists())
    or not INTERVAL_CALIBRATOR_PATH.exists(),
    reason="Model/kalibratör yok; önce ml.train_real / ml.tune_real / ml.calibrate çalıştırın.",
)

PASSWORD = "guclu-parola-123"

GOLF = {
    "brand": "Volkswagen",
    "model": "Golf",
    "model_year": 2021,
    "km": 60_000,
    "equipment": "1.6 TDi Comfortline",
    "fuel_type": "Dizel",
    "transmission": "Otomatik",
    "body_type": "Hatchback",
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


def _register(client: TestClient, email: str, full_name: str | None = None) -> str:
    response = client.post(
        "/auth/register",
        json={"email": email, "password": PASSWORD, "full_name": full_name},
    )
    assert response.status_code == 201, response.text
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _set_role(email: str, role: str, dealer_name: str | None = None) -> None:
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


def _new_user(client: TestClient, email: str, role: str = "user", **kwargs) -> dict[str, str]:
    token = _register(client, email, email.split("@")[0])
    if role != "user":
        _set_role(email, role, **kwargs)
    return _headers(token)


def _make(client: TestClient, headers: dict, price: float, **overrides) -> dict:
    body = {**GOLF, "asking_price": price, **overrides}
    response = client.post("/listings", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def _ids(response) -> list[int]:
    assert response.status_code == 200, response.text
    return [row["id"] for row in response.json()]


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
def dataset(client) -> dict:
    """Dört ilan: iki farklı galeri + bir bireysel üye, farklı fiyat/yıl/km/hasar.

    Değerleme tahmini her ilanda gerçek modelden gelir; kesin fiyat/kırılım
    testleri yalnızca **bizim ilanlarımızın** kimlikleri üzerinden sınırlanır,
    bu yüzden seed'deki olası başka ilanlar sonucu bozmaz.
    """
    galeri_a = _new_user(client, "galeri.a@example.com", "dealer", dealer_name="Aksoy Otomotiv")
    galeri_b = _new_user(client, "galeri.b@example.com", "dealer", dealer_name="Deniz Oto")
    bireysel = _new_user(client, "bireysel.filtre@example.com")

    a1 = _make(client, galeri_a, 900_000, model_year=2019, km=120_000, damage_record=0)
    a2 = _make(
        client,
        galeri_a,
        1_250_000,
        model_year=2022,
        km=25_000,
        damage_record=1,
        equipment="1.6 TDi Highline",
    )
    b1 = _make(client, galeri_b, 1_100_000, model_year=2021, km=70_000, damage_record=0)
    c1 = _make(client, bireysel, 750_000, model_year=2018, km=180_000, damage_record=0)

    return {
        "ids": [a1["id"], a2["id"], b1["id"], c1["id"]],
        "a1": a1["id"],
        "a2": a2["id"],
        "b1": b1["id"],
        "c1": c1["id"],
        "galeri_a": galeri_a,
        "galeri_b": galeri_b,
        "bireysel": bireysel,
        "galeri_a_id": a1["owner_id"],
    }


def _ours(client: TestClient, dataset: dict, **params) -> list[dict]:
    params.setdefault("limit", 200)
    response = client.get("/listings", params=params)
    assert response.status_code == 200, response.text
    ours = set(dataset["ids"])
    return [row for row in response.json() if row["id"] in ours]


# ---------------------------------------------------------------------------
# Paket filtresi (katalogla birebir aynı ad)
# ---------------------------------------------------------------------------
def test_package_filter_exact_match(client, dataset):
    rows = _ours(client, dataset, package="1.6 TDi Comfortline")
    assert {row["id"] for row in rows} == {dataset["a1"], dataset["b1"], dataset["c1"]}
    assert all(row["equipment"] == "1.6 TDi Comfortline" for row in rows)

    # Başka paket yalnızca kendi ilanını getirir.
    highline = _ours(client, dataset, package="1.6 TDi Highline")
    assert [row["id"] for row in highline] == [dataset["a2"]]


def test_package_filter_is_case_insensitive_but_not_partial(client, dataset):
    lower = _ours(client, dataset, package="1.6 tdi comfortline")
    assert {row["id"] for row in lower} == {dataset["a1"], dataset["b1"], dataset["c1"]}

    # Kısmi ad eşleşme sayılmaz: paket seçimi katalogdaki tam addır.
    partial = _ours(client, dataset, package="Comfortline")
    assert partial == []


def test_brand_model_package_together(client, dataset):
    rows = _ours(
        client,
        dataset,
        brand="Volkswagen",
        model="Golf",
        package="1.6 TDi Highline",
    )
    assert [row["id"] for row in rows] == [dataset["a2"]]

    # Yanlış model-paket çifti boş döner.
    assert _ours(client, dataset, brand="Volkswagen", model="Golf", package="1.3 TCe Touch") == []


# ---------------------------------------------------------------------------
# Sayısal aralıklar
# ---------------------------------------------------------------------------
def test_year_range_inclusive(client, dataset):
    rows = _ours(client, dataset, min_year=2019, max_year=2021)
    assert {row["id"] for row in rows} == {dataset["a1"], dataset["b1"]}

    rows = _ours(client, dataset, min_year=2022)
    assert [row["id"] for row in rows] == [dataset["a2"]]


def test_km_range_inclusive(client, dataset):
    rows = _ours(client, dataset, min_km=25_000, max_km=70_000)
    assert {row["id"] for row in rows} == {dataset["a2"], dataset["b1"]}

    rows = _ours(client, dataset, max_km=180_000)
    assert {row["id"] for row in rows} == set(dataset["ids"])


def test_price_range(client, dataset):
    rows = _ours(client, dataset, min_price=800_000, max_price=1_100_000)
    assert {row["id"] for row in rows} == {dataset["a1"], dataset["b1"]}


def test_damage_filter(client, dataset):
    clear = _ours(client, dataset, damage="clear")
    recorded = _ours(client, dataset, damage="recorded")
    assert {row["id"] for row in clear} == {dataset["a1"], dataset["b1"], dataset["c1"]}
    assert [row["id"] for row in recorded] == [dataset["a2"]]


def test_invalid_damage_value_rejected(client):
    assert client.get("/listings", params={"damage": "belki"}).status_code == 422


# ---------------------------------------------------------------------------
# Galeri filtresi
# ---------------------------------------------------------------------------
def test_dealer_filter_lists_only_that_dealer(client, dataset):
    response = client.get("/listings", params={"dealer": "Aksoy Otomotiv", "limit": 200})
    rows = response.json()
    assert {row["id"] for row in rows} == {dataset["a1"], dataset["a2"]}
    assert all(row["dealer_name"] == "Aksoy Otomotiv" for row in rows)

    other = client.get("/listings", params={"dealer": "Deniz Oto"}).json()
    assert [row["id"] for row in other] == [dataset["b1"]]


def test_dealer_filter_case_insensitive_and_unknown_empty(client, dataset):
    rows = client.get("/listings", params={"dealer": "aksoy otomotiv"}).json()
    assert {row["id"] for row in rows} == {dataset["a1"], dataset["a2"]}
    assert client.get("/listings", params={"dealer": "Olmayan Galeri"}).json() == []


def test_dealer_filter_ignores_non_dealer_accounts(client, dataset):
    """Bireysel üyenin galeri adı olsa bile `dealer` filtresi onu getirmez."""
    session = database.get_session_factory()()
    try:
        user = session.scalar(select(User).where(User.email == "bireysel.filtre@example.com"))
        assert user is not None
        user.dealer_name = "Sahte Galeri"
        session.commit()
    finally:
        session.close()

    assert client.get("/listings", params={"dealer": "Sahte Galeri"}).json() == []


# ---------------------------------------------------------------------------
# Sıralama
# ---------------------------------------------------------------------------
def test_sort_price_ascending_and_descending(client, dataset):
    asc = [row["asking_price"] for row in _ours(client, dataset, sort="price_asc")]
    desc = [row["asking_price"] for row in _ours(client, dataset, sort="price_desc")]
    assert asc == sorted(asc)
    assert desc == sorted(desc, reverse=True)
    assert asc[0] == 750_000 and desc[0] == 1_250_000


def test_sort_km_ascending(client, dataset):
    kms = [row["km"] for row in _ours(client, dataset, sort="km_asc")]
    assert kms == sorted(kms)
    assert kms[0] == 25_000


def test_sort_newest_orders_by_creation(client, dataset):
    rows = _ours(client, dataset, sort="newest")
    # Aynı test içinde sırayla oluşturuldu: en son eklenen en üstte.
    assert rows[0]["id"] == dataset["c1"]


def test_explicit_sort_overrides_deals_default(client):
    """`deals_only` varsayılanı fark yüzdesine göre sıralar; açık `sort` kazanır."""
    params = {"deals_only": "true", "limit": 200}
    default = client.get("/listings", params=params).json()
    if len(default) >= 2:
        diffs = [row["diff_pct"] for row in default]
        assert diffs == sorted(diffs)

    by_price = client.get("/listings", params={**params, "sort": "price_desc"}).json()
    prices = [row["asking_price"] for row in by_price]
    assert prices == sorted(prices, reverse=True)


def test_invalid_sort_rejected(client):
    assert client.get("/listings", params={"sort": "rastgele"}).status_code == 422


# ---------------------------------------------------------------------------
# Katalog: yıl olmadan paket listesi
# ---------------------------------------------------------------------------
def test_catalog_all_packages_merges_years():
    service = CatalogService.load()
    packages = service.all_packages("Volkswagen", "Golf")
    assert packages, "Golf için paket beklenir"
    adlar = [item["ad"] for item in packages]
    # Tekilleştirilmiş: aynı paket adı birden fazla satırda gelmez.
    assert len(adlar) == len(set(adlar))
    # Kayıt sayıları azalarak sıralı, düşük veri bayrağı toplam sayıya göre.
    counts = [item["kayit_sayisi"] for item in packages]
    assert counts == sorted(counts, reverse=True)
    assert all(item["veri_setinde_var"] is True for item in packages)


def test_catalog_all_packages_covers_every_year():
    service = CatalogService.load()
    yillar = [item["yil"] for item in service.years("Volkswagen", "Golf")]
    expected: set[str] = set()
    for year in yillar:
        expected.update(item["ad"] for item in service.packages("Volkswagen", "Golf", year))
    actual = {item["ad"] for item in service.all_packages("Volkswagen", "Golf")}
    assert actual == expected


def test_catalog_endpoint_package_without_year():
    with TestClient(create_app()) as client:
        response = client.get(
            "/catalog", params={"seviye": "paket", "marka": "Volkswagen", "model": "Golf"}
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["seviye"] == "paket"
        assert body["secim"] == {"marka": "Volkswagen", "model": "Golf"}
        assert any(item["ad"] == "1.6 TDi Comfortline" for item in body["secenekler"])

        # Tamamlayıcı katalog modeli (veri setinde yok) yıl olmadan da listelenir.
        qashqai = client.get(
            "/catalog", params={"seviye": "paket", "marka": "Nissan", "model": "Qashqai"}
        ).json()
        assert qashqai["secenekler"]
        assert all(item["veri_setinde_var"] is False for item in qashqai["secenekler"])


# ---------------------------------------------------------------------------
# Galeri adresi
# ---------------------------------------------------------------------------
def test_dealer_address_only_for_dealer(client, dataset):
    member = _new_user(client, "adres.uye@example.com")
    denied = client.patch(
        "/auth/me", json={"dealer_address": "Kadıköy, İstanbul"}, headers=member
    )
    assert denied.status_code == 403


def test_dealer_address_saved_and_returned_on_listings(client, dataset):
    galeri = dataset["galeri_b"]
    updated = client.patch(
        "/auth/me",
        json={"dealer_address": "  Bağdat Cad. No: 12, Kadıköy / İstanbul  "},
        headers=galeri,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["dealer_address"] == "Bağdat Cad. No: 12, Kadıköy / İstanbul"

    detail = client.get(f"/listings/{dataset['b1']}").json()
    assert detail["dealer_address"] == "Bağdat Cad. No: 12, Kadıköy / İstanbul"
    assert detail["dealer_name"] == "Deniz Oto"

    # Bireysel üyenin ilanında adres alanı boş kalır.
    individual = client.get(f"/listings/{dataset['c1']}").json()
    assert individual["dealer_address"] is None
    assert individual["dealer_name"] is None


def test_dealer_address_can_be_cleared(client, dataset):
    galeri = dataset["galeri_b"]
    response = client.patch("/auth/me", json={"dealer_address": ""}, headers=galeri)
    assert response.status_code == 200, response.text
    assert response.json()["dealer_address"] is None

    # Adres güncellenirken diğer alanlar korunur (kısmi güncelleme).
    session = database.get_session_factory()()
    try:
        user = session.scalar(select(User).where(User.email == "galeri.b@example.com"))
        assert user is not None and user.dealer_name == "Deniz Oto"
    finally:
        session.close()


def test_admin_demotion_clears_dealer_address(client, dataset):
    admin_headers = _headers(_register(client, "kurucu@example.com", "Kurucu"))
    galeri = dataset["galeri_b"]
    client.patch("/auth/me", json={"dealer_address": "Geçici Adres"}, headers=galeri)

    me = client.get("/auth/me", headers=galeri).json()
    demoted = client.patch(
        f"/admin/users/{me['id']}/role", json={"role": "user"}, headers=admin_headers
    )
    assert demoted.status_code == 200, demoted.text
    assert demoted.json()["dealer_address"] is None
    assert demoted.json()["dealer_name"] is None


# ---------------------------------------------------------------------------
# Düzenleme: şehir
# ---------------------------------------------------------------------------
def test_patch_listing_updates_city(client, dataset):
    response = client.patch(
        f"/listings/{dataset['a1']}",
        json={"city": "İzmir"},
        headers=dataset["galeri_a"],
    )
    assert response.status_code == 200, response.text
    assert response.json()["city"] == "İzmir"


# ---------------------------------------------------------------------------
# Göç: dealer_address sütunu
# ---------------------------------------------------------------------------
def test_migration_adds_dealer_address_without_data_loss():
    legacy_db = tempfile.mktemp(suffix="_legacy_adres.db")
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
            created_at DATETIME,
            dealer_name VARCHAR(200),
            dealer_logo_url VARCHAR(500)
        );
        INSERT INTO users (id, email, full_name, is_active, dealer_name)
        VALUES (3, 'galeri@example.com', 'Galeri', 1, 'Eski Galeri');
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
                "SELECT email, dealer_name, dealer_address FROM users"
            ).one()
        assert "dealer_address" in columns
        assert row == ("galeri@example.com", "Eski Galeri", None)
    finally:
        engine.dispose()
