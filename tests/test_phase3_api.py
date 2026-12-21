"""Faz 3 API testleri.

Kapsam: kimlik doğrulama (kayıt/giriş/Google), ziyaretçi–üye yetki kuralları,
değerleme ve açıklama uç noktaları, ilan oluşturma/güncelleme/silme, fırsat
filtresi, favori işlemleri, kıyaslama ve SQLite katmanı.

Testler **geçici bir SQLite dosyası** kullanır; gerçek veritabanına dokunmaz.
Model ve kalibratör artefaktları yoksa testler atlanır.
"""

from __future__ import annotations

import os
import tempfile

import pytest

from tests import helpers

# --- Ortam: uygulamayı import etmeden ÖNCE ayarlanmalı ----------------------
_TMP_DB = tempfile.mktemp(suffix="_test.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["ENVIRONMENT"] = "development"
os.environ["ALLOW_GOOGLE_DEMO"] = "true"
os.environ["JWT_SECRET_KEY"] = "test-anahtari"
# Kök `.env` içindeki gerçek GOOGLE_CLIENT_ID testlere sızmasın: boşaltılınca
# demo Google akışı (`demo:<e-posta>`) devreye girer, ağ çağrısı yapılmaz.
# (Diğer modüller de aynı satırı taşır; modül tek başına da çalışabilsin diye.)
os.environ["GOOGLE_CLIENT_ID"] = ""

from fastapi.testclient import TestClient

from backend.config import get_settings
from backend.db import database
from backend.main import create_app
from ml.config import INTERVAL_CALIBRATOR_PATH, REAL_MODEL_PATH, V2_MODEL_PATH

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
    "color": "Beyaz",
    "city": "İstanbul",
    "seller_type": "Sahibinden",
    "drive_type": "Önden Çekişli",
    "damage_record": 0,
    "damage_unspecified": 0,
}


def _fresh_database() -> None:
    """Her test modülü çalışmadan önce veritabanını sıfırlar."""
    get_settings.cache_clear()
    database.reset_engine()
    database.init_db()


def _clean_tables() -> None:
    """Tabloları boşaltır (seed yeniden eklensin diye)."""
    from backend.db.models import Base

    engine = database.get_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


def _promote_to_dealer(email: str) -> None:
    """Test kullanıcısını doğrudan veritabanında ``dealer`` yapar.

    Faz 3'te bireysel üyeler en fazla **3 aktif ilan** yayınlayabilir. Bu
    dosyadaki testler ilan mekaniğini (fotoğraf, fırsat, kıyaslama) doğrular
    ve tek bir kullanıcıyla 3'ten fazla ilan üretir. Rolü galeriye çekmek
    limiti 30'a taşır; limitin kendisi kendi dosyasında
    (``tests/test_phase4_roles.py``) sınanır.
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
    """Uygulamayı temiz bir veritabanıyla ayağa kaldırır."""
    _fresh_database()
    _clean_tables()
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def member(client) -> dict:
    """Kayıtlı bir üye kullanıcı ve yetkilendirme başlığı (e-posta doğrulanmış)."""
    body = helpers.register_and_verify(
        client, "uye@example.com", "guclu-parola-123", full_name="Üye"
    )
    token = body["access_token"]
    _promote_to_dealer("uye@example.com")
    return {"headers": {"Authorization": f"Bearer {token}"}, "json": body}


@pytest.fixture(scope="module")
def second_member(client) -> dict:
    """İkinci bir üye (sahiplik/yetki testleri için)."""
    body = helpers.register_and_verify(client, "ikinci@example.com", "guclu-parola-456")
    return {"headers": {"Authorization": f"Bearer {body['access_token']}"}}


@pytest.fixture(scope="module")
def sample_listing(client, member) -> dict:
    """Üye tarafından oluşturulmuş bir ilan."""
    response = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_400_000, "title": "Test ilanı"},
        headers=member["headers"],
    )
    assert response.status_code == 201, response.text
    return response.json()


# ---------------------------------------------------------------------------
# Sağlık ve kök
# ---------------------------------------------------------------------------
def test_health_reports_ok(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database_ok"] is True
    assert body["model_loaded"] is True
    # Faz 1: sahte/demo ilan yok. Vitrin yalnızca gerçek içerikten beslenir;
    # ilan yayınlama akışı Faz 2'de üyelikle birlikte gelecek.
    assert body["listing_count"] == 0


def test_root_endpoint(client):
    assert client.get("/").status_code == 200


# ---------------------------------------------------------------------------
# Kimlik doğrulama
# ---------------------------------------------------------------------------
def test_register_requires_email_verification(client):
    """Kayıt belirteç döndürmez; 6 haneli doğrulama kodu gönderilir."""
    response = client.post(
        "/auth/register",
        json={"email": "yeni@example.com", "password": "parola-123456", "full_name": "Yeni"},
    )
    assert response.status_code == 201
    body = response.json()
    # Belirteç yok: kullanıcı önce e-postasını doğrulamalı.
    assert "access_token" not in body
    assert body["email"] == "yeni@example.com"
    assert body["verification_required"] is True
    assert body["resend_after_seconds"] == 60

    # Kod yakalandı ve 6 hane.
    code = helpers.latest_code("yeni@example.com")
    assert len(code) == 6 and code.isdigit()

    # Doğrulanmamış hesapla giriş reddedilir ve arayüz başlığı taşınır.
    blocked = client.post(
        "/auth/login", json={"email": "yeni@example.com", "password": "parola-123456"}
    )
    assert blocked.status_code == 403
    assert blocked.headers.get("x-auth-status") == "email_not_verified"

    # Kodla hesap doğrulanır ve oturum açılır.
    verified = client.post("/auth/verify-email", json={"email": "yeni@example.com", "code": code})
    assert verified.status_code == 200, verified.text
    token_body = verified.json()
    assert token_body["token_type"] == "bearer"
    assert token_body["access_token"]
    assert token_body["user"]["email"] == "yeni@example.com"
    assert token_body["user"]["email_verified"] is True

    # Doğrulandıktan sonra giriş serbest.
    ok = client.post(
        "/auth/login", json={"email": "yeni@example.com", "password": "parola-123456"}
    )
    assert ok.status_code == 200


def test_unverified_login_with_turkish_email_returns_403_not_500(client):
    """Türkçe karakterli e-postada doğrulanmamış giriş 403 dönmeli (500 değil).

    HTTP başlıkları yalnızca latin-1 kodlanabilir; e-posta adresi yanıt
    başlığına yazılırsa ``ğ``/``ş``/``ı`` gibi karakterler Starlette'te
    ``UnicodeEncodeError`` (HTTP 500) fırlatıyordu.
    """
    email = "sağlık@sağlık.gov.tr"
    password = "guclu-parola-123"
    registered = helpers.register_raw(client, email, password, full_name="Sağlık")
    assert registered.status_code == 201, registered.text

    blocked = client.post("/auth/login", json={"email": email, "password": password})
    assert blocked.status_code == 403, blocked.text
    assert blocked.headers.get("x-auth-status") == "email_not_verified"
    # Başlık artık e-posta taşımıyor: istemci adresi formdan bilir.
    assert blocked.headers.get("x-auth-email") is None

    # Kod hâlâ gönderilmiş ve doğrulama akışı çalışıyor olmalı.
    code = helpers.latest_code(email)
    verified = client.post("/auth/verify-email", json={"email": email, "code": code})
    assert verified.status_code == 200, verified.text
    assert verified.json()["user"]["email"] == email


def test_register_duplicate_email_conflict(client, member):
    response = client.post(
        "/auth/register",
        json={"email": member["json"]["user"]["email"], "password": "baska-parola-1"},
    )
    assert response.status_code == 409


def test_register_rejects_short_password(client):
    response = client.post(
        "/auth/register", json={"email": "kisa@example.com", "password": "kisa"}
    )
    assert response.status_code == 422


def test_login_success_and_failure(client):
    ok = client.post(
        "/auth/login", json={"email": "uye@example.com", "password": "guclu-parola-123"}
    )
    assert ok.status_code == 200

    bad = client.post(
        "/auth/login", json={"email": "uye@example.com", "password": "yanlis-parola"}
    )
    assert bad.status_code == 401


def test_login_unknown_user_same_error_as_wrong_password(client):
    """Kullanıcı numaralandırmasını önlemek için mesajlar aynı olmalı."""
    unknown = client.post(
        "/auth/login", json={"email": "yok@example.com", "password": "herhangi-bir-1"}
    )
    wrong = client.post(
        "/auth/login", json={"email": "uye@example.com", "password": "yanlis-parola"}
    )
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json()["detail"] == wrong.json()["detail"]


def test_me_requires_auth(client, member):
    assert client.get("/auth/me").status_code == 401
    response = client.get("/auth/me", headers=member["headers"])
    assert response.status_code == 200
    assert response.json()["email"] == "uye@example.com"


def test_me_with_invalid_token_treated_as_guest(client):
    response = client.get("/auth/me", headers={"Authorization": "Bearer gecersiz.token.x"})
    assert response.status_code == 401


def test_password_is_hashed_not_stored_plain(client, member):
    """Veritabanında düz metin parola bulunmamalı."""
    from sqlalchemy import select

    from backend.db.models import User

    session = database.get_session_factory()()
    try:
        user = session.scalar(select(User).where(User.email == "uye@example.com"))
        assert user is not None
        assert user.password_hash is not None
        assert "guclu-parola-123" not in user.password_hash
        assert user.password_hash.startswith("pbkdf2_sha256$")
    finally:
        session.close()


def test_google_demo_login_creates_account(client):
    response = client.post(
        "/auth/google", json={"access_token": "demo:google@example.com:Google Kullanıcı"}
    )
    assert response.status_code == 200
    assert response.json()["user"]["email"] == "google@example.com"
    # Google hesabı kod sormadan doğrulanmış sayılır.
    assert response.json()["user"]["email_verified"] is True


def test_google_demo_login_is_idempotent(client):
    first = client.post("/auth/google", json={"access_token": "demo:ayni@example.com"})
    second = client.post("/auth/google", json={"access_token": "demo:ayni@example.com"})
    assert first.status_code == second.status_code == 200
    assert first.json()["user"]["id"] == second.json()["user"]["id"]


def test_google_rejects_malformed_demo_token(client):
    assert client.post("/auth/google", json={"access_token": "bozuk-belirtec"}).status_code == 401


def test_google_requires_access_token_field(client):
    """Gövdede `access_token` yoksa (ya da eski `id_token` gönderilirse) 422."""
    assert client.post("/auth/google", json={}).status_code == 422
    assert client.post("/auth/google", json={"id_token": "x"}).status_code == 422


class _FakeGoogleResponse:
    def __init__(self, status_code: int, payload=None):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        if self._payload is None:
            raise ValueError("geçersiz JSON")
        return self._payload


def _configure_real_google(monkeypatch, fake_get):
    """`GOOGLE_CLIENT_ID` tanımlıymış gibi gerçek doğrulama yolunu açar ve
    Google'a giden `requests.get` çağrısını sahte yanıtla değiştirir."""
    from backend import security

    real_settings = get_settings()
    fake_settings = real_settings.model_copy(update={"google_client_id": "test-client-id"})
    monkeypatch.setattr(security, "get_settings", lambda: fake_settings)
    monkeypatch.setattr("requests.get", fake_get)


def test_google_access_token_verified_via_userinfo(client, monkeypatch):
    """Erişim belirteci Google userinfo'da doğrulanır ve hesap açılır/giriş yapar."""
    calls: list[tuple[str, dict]] = []

    def fake_get(url, headers=None, timeout=None):
        calls.append((url, headers or {}))
        return _FakeGoogleResponse(
            200,
            {
                "sub": "google-sub-42",
                "email": "gercek.google@example.com",
                "email_verified": True,
                "name": "Gerçek Google",
            },
        )

    _configure_real_google(monkeypatch, fake_get)

    response = client.post("/auth/google", json={"access_token": "ya29.gercek-belirtec"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user"]["email"] == "gercek.google@example.com"
    assert body["user"]["full_name"] == "Gerçek Google"
    assert body["user"]["email_verified"] is True

    # İstek doğru adrese, Bearer başlığıyla gitti.
    assert calls == [
        (
            "https://www.googleapis.com/oauth2/v3/userinfo",
            {"Authorization": "Bearer ya29.gercek-belirtec"},
        )
    ]

    # Aynı `sub` ile ikinci giriş aynı hesaba bağlanır (yeni kayıt açılmaz).
    assert client.post(
        "/auth/google", json={"access_token": "ya29.yeni-belirtec"}
    ).json()["user"]["id"] == body["user"]["id"]


def test_google_userinfo_401_returns_401(client, monkeypatch):
    """Google belirteci reddederse (401) bizim uç noktamız da 401 döner."""
    _configure_real_google(
        monkeypatch, lambda *args, **kwargs: _FakeGoogleResponse(401, {"error": "invalid_token"})
    )
    response = client.post("/auth/google", json={"access_token": "ya29.suresi-dolmus"})
    assert response.status_code == 401


def test_google_userinfo_unverified_email_rejected(client, monkeypatch):
    _configure_real_google(
        monkeypatch,
        lambda *args, **kwargs: _FakeGoogleResponse(
            200, {"sub": "sub-x", "email": "dogrulanmamis@example.com", "email_verified": False}
        ),
    )
    response = client.post("/auth/google", json={"access_token": "ya29.t"})
    assert response.status_code == 401


def test_google_userinfo_network_error_returns_401(client, monkeypatch):
    def failing_get(*args, **kwargs):
        raise ConnectionError("ağ yok")

    _configure_real_google(monkeypatch, failing_get)
    response = client.post("/auth/google", json={"access_token": "ya29.t"})
    assert response.status_code == 401


# ---------------------------------------------------------------------------
# Değerleme (ziyaretçiye açık)
# ---------------------------------------------------------------------------
def test_predict_is_public(client):
    response = client.post("/predict", json=VEHICLE)
    assert response.status_code == 200
    valuation = response.json()["valuation"]
    assert valuation["prediction"] > 0
    assert valuation["lower"] <= valuation["prediction"] <= valuation["upper"]


def test_predict_survives_missing_technical_fields(client):
    """Eksik teknik alanlar gönderildiğinde çökmemeli."""
    minimal = {"brand": "Fiat", "model": "Egea", "model_year": 2018, "km": 130_000}
    response = client.post("/predict", json=minimal)
    assert response.status_code == 200
    assert response.json()["valuation"]["prediction"] > 0


def test_predict_rejects_unseen_brand(client):
    """Faz 1 kuralı: katalog dışı araç sessizce yuvarlanmaz, 422 alır."""
    unseen = {**VEHICLE, "brand": "BilinmeyenMarka", "model": "BilinmeyenModel"}
    response = client.post("/predict", json=unseen)
    assert response.status_code == 422
    assert "katalogda bulunamadı" in response.json()["detail"].lower()


def test_predict_rejects_invalid_km(client):
    assert client.post("/predict", json={**VEHICLE, "km": -5}).status_code == 422


def test_predict_records_valuation_history(client):
    """Her değerleme isteği denetim kaydına yazılmalı."""
    from sqlalchemy import func, select

    from backend.db.models import ValuationHistory

    session = database.get_session_factory()()
    try:
        before = session.scalar(select(func.count(ValuationHistory.id)))
    finally:
        session.close()

    client.post("/predict", json=VEHICLE)

    session = database.get_session_factory()()
    try:
        after = session.scalar(select(func.count(ValuationHistory.id)))
    finally:
        session.close()

    assert after == before + 1


def test_explain_returns_shap_factors_and_summary(client):
    response = client.post("/explain", json=VEHICLE)
    assert response.status_code == 200
    body = response.json()
    assert body["top_positive"]
    assert body["top_negative"]
    assert body["additivity_error"] < 1.0
    assert isinstance(body["summary"], str) and body["summary"]


def test_what_if_compares_scenarios(client):
    response = client.post(
        "/predict/what-if", json={"base": VEHICLE, "changes": {"km": 160_000}}
    )
    assert response.status_code == 200
    body = response.json()
    # Daha yüksek kilometre fiyatı düşürmeli.
    assert body["delta_tl"] < 0
    assert body["delta_pct"] < 0
    assert body["changed_fields"] == {"km": 160_000}


def test_what_if_rejects_unknown_field(client):
    response = client.post(
        "/predict/what-if", json={"base": VEHICLE, "changes": {"bilinmeyen_alan": 5}}
    )
    assert response.status_code == 422


def test_comparables_returns_similar_vehicles(client):
    response = client.get(
        "/comparables",
        params={"brand": "Volkswagen", "model": "Golf", "model_year": 2021, "km": 60_000},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["summary"]["count"] > 0
    assert body["comparables"][0]["brand"] == "Volkswagen"


def test_comparables_unknown_model_returns_empty(client):
    response = client.get(
        "/comparables",
        params={"brand": "Yok", "model": "Yok", "model_year": 2020, "km": 10_000},
    )
    assert response.status_code == 200
    assert response.json()["summary"]["count"] == 0


def test_market_trends_returns_aggregates(client):
    response = client.get("/market-trends")
    assert response.status_code == 200
    body = response.json()
    assert body["total_listings"] > 0
    assert body["price"]["median"] > 0
    assert body["top_brands"]


# ---------------------------------------------------------------------------
# İlan yetki kuralları
# ---------------------------------------------------------------------------
def test_listing_creation_requires_auth(client):
    response = client.post("/listings", json={**VEHICLE, "asking_price": 1_500_000})
    assert response.status_code == 401


def test_listing_creation_computes_deal_metrics(client, member):
    response = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_300_000},
        headers=member["headers"],
    )
    assert response.status_code == 201
    body = response.json()
    assert body["predicted_price"] > 0
    assert body["diff_pct"] != 0
    assert isinstance(body["is_deal"], bool)
    assert body["owner_id"] == member["json"]["user"]["id"]


def test_listing_creation_flags_real_deal(client, member):
    """Tahminin %15 altındaki fiyat fırsat olarak işaretlenmeli."""
    probe = client.post("/predict", json=VEHICLE).json()["valuation"]["prediction"]
    response = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": round(probe * 0.80)},
        headers=member["headers"],
    )
    assert response.status_code == 201
    body = response.json()
    assert body["is_deal"] is True
    assert body["diff_pct"] <= -10


def test_listing_creation_overprice_not_deal(client, member):
    """Tahminin üzerindeki fiyat fırsat sayılmamalı."""
    probe = client.post("/predict", json=VEHICLE).json()["valuation"]["prediction"]
    response = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": round(probe * 1.2)},
        headers=member["headers"],
    )
    assert response.status_code == 201
    assert response.json()["is_deal"] is False


def test_listings_are_public(client):
    assert client.get("/listings").status_code == 200


def test_deals_only_filter(client):
    response = client.get("/listings", params={"deals_only": "true"})
    assert response.status_code == 200
    deals = response.json()
    assert deals, "Seed verisinde en az bir fırsat ilanı olmalı"
    assert all(item["is_deal"] for item in deals)
    # En avantajlı (en negatif fark) başta olmalı.
    diffs = [item["diff_pct"] for item in deals]
    assert diffs == sorted(diffs)


def test_listing_brand_filter(client):
    response = client.get("/listings", params={"brand": "Volkswagen"})
    assert response.status_code == 200
    assert all(item["brand"] == "Volkswagen" for item in response.json())


# ---------------------------------------------------------------------------
# Güncelleme / silme
# ---------------------------------------------------------------------------
def test_patch_recomputes_deal_flag(client, member, sample_listing):
    """Fiyat düşürülünce fırsat bayrağı yeniden hesaplanmalı."""
    listing_id = sample_listing["id"]
    predicted = sample_listing["predicted_price"]

    response = client.patch(
        f"/listings/{listing_id}",
        json={"asking_price": round(predicted * 0.75)},
        headers=member["headers"],
    )
    assert response.status_code == 200
    body = response.json()
    assert body["diff_pct"] <= -10
    assert body["is_deal"] is True


def test_patch_by_non_owner_forbidden(client, second_member, sample_listing):
    response = client.patch(
        f"/listings/{sample_listing['id']}",
        json={"asking_price": 1_000_000},
        headers=second_member["headers"],
    )
    assert response.status_code == 403


def test_patch_requires_auth(client, sample_listing):
    response = client.patch(f"/listings/{sample_listing['id']}", json={"asking_price": 1})
    assert response.status_code == 401


def test_patch_empty_body_rejected(client, member, sample_listing):
    response = client.patch(
        f"/listings/{sample_listing['id']}", json={}, headers=member["headers"]
    )
    assert response.status_code == 400


def test_delete_by_non_owner_forbidden(client, second_member):
    """İkinci üye başkasının ilanını silememeli (kendi ilanı açıp deniyoruz)."""
    create = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_350_000, "km": 55_000},
        headers=second_member["headers"],
    )
    assert create.status_code == 201
    listing_id = create.json()["id"]

    # İkinci üye kendi ilanını silebilir.
    assert client.delete(f"/listings/{listing_id}", headers=second_member["headers"]).status_code == 204
    # Silinen ilan artık yok.
    assert client.delete(f"/listings/{listing_id}", headers=second_member["headers"]).status_code == 404


def test_delete_listing_removes_saved_entries(client, member):
    """İlan silinince favori kayıtları da silinmeli (CASCADE)."""
    from sqlalchemy import func, select

    from backend.db.models import SavedListing

    create = client.post(
        "/listings",
        json={**VEHICLE, "asking_price": 1_250_000, "km": 70_000},
        headers=member["headers"],
    )
    listing_id = create.json()["id"]
    client.post(f"/saved-listings/{listing_id}", headers=member["headers"])

    client.delete(f"/listings/{listing_id}", headers=member["headers"])

    session = database.get_session_factory()()
    try:
        remaining = session.scalar(
            select(func.count(SavedListing.listing_id)).where(
                SavedListing.listing_id == listing_id
            )
        )
    finally:
        session.close()
    assert remaining == 0


# ---------------------------------------------------------------------------
# Favoriler
# ---------------------------------------------------------------------------
def test_saved_listings_require_auth(client, sample_listing):
    assert client.get("/saved-listings").status_code == 401
    assert client.post(f"/saved-listings/{sample_listing['id']}").status_code == 401


def test_save_and_list_and_remove(client, member, sample_listing):
    listing_id = sample_listing["id"]

    created = client.post(f"/saved-listings/{listing_id}", headers=member["headers"])
    assert created.status_code in (201, 200)

    listed = client.get("/saved-listings", headers=member["headers"]).json()
    assert any(item["listing"]["id"] == listing_id for item in listed)

    removed = client.delete(f"/saved-listings/{listing_id}", headers=member["headers"])
    assert removed.status_code == 204


def test_save_is_idempotent(client, member, sample_listing):
    listing_id = sample_listing["id"]
    first = client.post(f"/saved-listings/{listing_id}", headers=member["headers"])
    second = client.post(f"/saved-listings/{listing_id}", headers=member["headers"])
    assert first.status_code in (200, 201)
    assert second.status_code in (200, 201)
    client.delete(f"/saved-listings/{listing_id}", headers=member["headers"])


def test_unsave_missing_returns_404(client, member):
    assert client.delete("/saved-listings/999999", headers=member["headers"]).status_code == 404


def test_save_nonexistent_listing_404(client, member):
    assert client.post("/saved-listings/999999", headers=member["headers"]).status_code == 404


# ---------------------------------------------------------------------------
# Detay ve kıyaslama
# ---------------------------------------------------------------------------
def test_listing_detail_includes_comparison_and_explanation(client, sample_listing):
    response = client.get(f"/listings/{sample_listing['id']}")
    assert response.status_code == 200
    body = response.json()
    assert body["comparison"]["predicted_price"] > 0
    assert body["explanation"]["top_positive"]
    assert body["reason_summary"]


def test_listing_detail_404(client):
    assert client.get("/listings/999999").status_code == 404


def test_compare_two_listings(client):
    listings = client.get("/listings").json()
    ids = [item["id"] for item in listings[:2]]
    response = client.post("/listings/compare", json={"listing_ids": ids})
    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 2
    assert body["cheapest_listing_id"] in ids
    assert body["summary"]


def test_compare_three_listings(client):
    ids = [item["id"] for item in client.get("/listings").json()[:3]]
    response = client.post("/listings/compare", json={"listing_ids": ids})
    assert response.status_code == 200
    assert len(response.json()["items"]) == 3


def test_compare_rejects_single_listing(client):
    listing_id = client.get("/listings").json()[0]["id"]
    response = client.post("/listings/compare", json={"listing_ids": [listing_id]})
    assert response.status_code == 422


def test_compare_missing_listing_404(client):
    response = client.post("/listings/compare", json={"listing_ids": [1, 999999]})
    assert response.status_code in (404, 422)


# ---------------------------------------------------------------------------
# Fiyat önizleme
# ---------------------------------------------------------------------------
def test_price_preview_is_public(client):
    response = client.post(
        "/listings/preview-price", json={**VEHICLE, "asking_price": 1_400_000}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["valuation"]["prediction"] > 0
    assert body["diff_pct"] is not None


def test_price_preview_without_asking_price(client):
    response = client.post("/listings/preview-price", json=VEHICLE)
    assert response.status_code == 200
    assert response.json()["diff_pct"] is None


# ---------------------------------------------------------------------------
# Seed
# ---------------------------------------------------------------------------
def test_seed_only_creates_demo_account(client):
    """Faz 1: seed yalnızca demo hesabı ekler; sahte ilan üretmez."""
    from sqlalchemy import func, select

    from backend.db.models import Listing, User
    from backend.db.seed import SEED_LISTINGS, SEED_USERS, seed_database

    # Seed tanımı sahte ilan içermez.
    assert SEED_LISTINGS == []
    assert [user["email"] for user in SEED_USERS] == ["demo@example.com"]

    session = database.get_session_factory()()
    try:
        listings_before = session.scalar(select(func.count(Listing.id)))
        result = seed_database(session)
        listings_after = session.scalar(select(func.count(Listing.id)))
        user_count = session.scalar(select(func.count(User.id)))
    finally:
        session.close()

    # Idempotent: ikinci çağrı hiçbir şey eklemez, ilan sayısı değişmez.
    assert result == {"users": 0, "listings": 0}
    assert listings_after == listings_before
    assert user_count >= 1


def test_showcase_has_no_seed_listings(client):
    """Faz 1: vitrin sahte ilanla doldurulmaz; yalnızca testlerin kendi
    oluşturduğu ilanlar görünür. Seed tanımı boş olduğu doğrulanır."""
    from backend.db.seed import SEED_LISTINGS

    assert SEED_LISTINGS == []
    # Varsa ilanlar yalnızca testlerin kendi oluşturduğu, üyeli ilanlardır.
    ilanlar = client.get("/listings").json()
    assert isinstance(ilanlar, list)
