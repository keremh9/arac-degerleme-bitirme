"""Başlangıç (seed) verisi: demo hemen çalışabilsin diye örnek içerik.

**Idempotent:** uygulama her ayağa kalkışında çağrılır, ancak yalnızca demo
kullanıcısı hiç yoksa veri ekler. Var olan kayıtların üzerine yazmaz, ikinci
bir kopya oluşturmaz.

İlan fiyatları **model tahminine göre** belirlenir: fırsat ilanları tahminin
%85'i, normal ilanlar %105'i. Böylece demo vitrinindeki fırsat araçları,
kurala (%10 ve altı) gerçekten uyan araçlardır — elle yazılmış sahte bir
"fırsat" etiketi yoktur.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import Listing, User
from backend.security import hash_password

logger = logging.getLogger(__name__)

DEMO_PASSWORD = "demo12345"

# Örnek kullanıcılar. Her ikisi de klasik e-posta/şifre ile giriş yapabilir.
# Alan adı olarak ``example.com`` kullanılır: RFC 2606 ile ayrılmış, gerçek bir
# kutuya gitmeyen ve e-posta doğrulayıcılarının kabul ettiği bir alan adıdır.
SEED_USERS: list[dict[str, Any]] = [
    {
        "email": "demo@example.com",
        "full_name": "Demo Galeri",
        "password": DEMO_PASSWORD,
    },
    {
        "email": "ayse@example.com",
        "full_name": "Ayşe Yılmaz",
        "password": DEMO_PASSWORD,
    },
]

# Örnek araçlar. ``price_factor`` ilan fiyatının model tahminine oranıdır:
#   * 0,85 → tahminden %15 ucuz → FIRSAT
#   * 1,05 → tahminin %5 üzerinde → normal
#   * 0,88 → tahminden %12 ucuz → FIRSAT
SEED_LISTINGS: list[dict[str, Any]] = [
    {
        "owner": 0,
        "brand": "Volkswagen",
        "model": "Golf",
        "model_year": 2021,
        "km": 62_000,
        "engine_cc": 1598,
        "engine_power_hp": 115,
        "door_count": 5,
        "equipment": "1.6 TDi Comfortline",
        "fuel_type": "Dizel",
        "transmission": "Otomatik",
        "body_type": "Hatchback",
        "color": "Beyaz",
        "city": "İstanbul",
        "seller_type": "Galeri",
        "drive_type": "Önden Çekişli",
        "damage_record": 0,
        "damage_unspecified": 0,
        "price_factor": 0.85,
        "title": "Volkswagen Golf 1.6 TDi Comfortline",
        "description": "Bakımları yetkili serviste yapılmış, hasar kaydı yok.",
    },
    {
        "owner": 0,
        "brand": "Renault",
        "model": "Clio",
        "model_year": 2019,
        "km": 95_000,
        "engine_cc": 1461,
        "engine_power_hp": 90,
        "door_count": 5,
        "equipment": "1.5 dCi Touch",
        "fuel_type": "Dizel",
        "transmission": "Manuel",
        "body_type": "Hatchback",
        "color": "Gri",
        "city": "Ankara",
        "seller_type": "Galeri",
        "drive_type": "Önden Çekişli",
        "damage_record": 0,
        "damage_unspecified": 0,
        "price_factor": 0.88,
        "title": "Renault Clio 1.5 dCi Touch",
        "description": "Tek elden, düzenli bakımlı.",
    },
    {
        "owner": 1,
        "brand": "Toyota",
        "model": "Corolla",
        "model_year": 2020,
        "km": 78_000,
        "engine_cc": 1598,
        "engine_power_hp": 132,
        "door_count": 4,
        "equipment": "1.6 Dream Multidrive S",
        "fuel_type": "Benzin",
        "transmission": "Otomatik",
        "body_type": "Sedan",
        "color": "Beyaz",
        "city": "İzmir",
        "seller_type": "Sahibinden",
        "drive_type": "Önden Çekişli",
        "damage_record": 0,
        "damage_unspecified": 0,
        "price_factor": 1.05,
        "title": "Toyota Corolla 1.6 Dream",
        "description": "Aile aracı, tüm bakımları zamanında yapıldı.",
    },
    {
        "owner": 1,
        "brand": "Fiat",
        "model": "Egea",
        "model_year": 2018,
        "km": 134_000,
        "engine_cc": 1368,
        "engine_power_hp": 95,
        "door_count": 4,
        "equipment": "1.4 Fire Urban",
        "fuel_type": "Benzin",
        "transmission": "Manuel",
        "body_type": "Sedan",
        "color": "Gri",
        "city": "Bursa",
        "seller_type": "Sahibinden",
        "drive_type": "Önden Çekişli",
        "damage_record": 0,
        "damage_unspecified": 1,
        "price_factor": 1.02,
        "title": "Fiat Egea 1.4 Fire Urban",
        "description": "Şehir içi kullanım, düzenli bakımlı.",
    },
    {
        "owner": 0,
        "brand": "Ford",
        "model": "Focus",
        "model_year": 2017,
        "km": 158_000,
        "engine_cc": 1560,
        "engine_power_hp": 120,
        "door_count": 4,
        "equipment": "1.5 TDCi Titanium",
        "fuel_type": "Dizel",
        "transmission": "Otomatik",
        "body_type": "Sedan",
        "color": "Siyah",
        "city": "Kocaeli",
        "seller_type": "Galeri",
        "drive_type": "Önden Çekişli",
        "damage_record": 1,
        "damage_unspecified": 0,
        "price_factor": 0.86,
        "title": "Ford Focus 1.5 TDCi Titanium",
        "description": "Ağır hasar kaydı mevcut, fiyat buna göre belirlendi.",
    },
    {
        "owner": 1,
        "brand": "Opel",
        "model": "Astra",
        "model_year": 2022,
        "km": 41_000,
        "engine_cc": 1199,
        "engine_power_hp": 130,
        "door_count": 5,
        "equipment": "1.2 Turbo Edition",
        "fuel_type": "Benzin",
        "transmission": "Otomatik",
        "body_type": "Hatchback",
        "color": "Mavi",
        "city": "Antalya",
        "seller_type": "Galeri",
        "drive_type": "Önden Çekişli",
        "damage_record": 0,
        "damage_unspecified": 0,
        "price_factor": 1.04,
        "title": "Opel Astra 1.2 Turbo Edition",
        "description": "Düşük kilometre, hatasız.",
    },
]


def _get_or_create_user(db: Session, spec: dict[str, Any]) -> User:
    """Kullanıcıyı e-postaya göre bulur, yoksa oluşturur."""
    existing = db.scalar(select(User).where(User.email == spec["email"]))
    if existing is not None:
        return existing

    user = User(
        email=spec["email"],
        full_name=spec["full_name"],
        password_hash=hash_password(spec["password"]),
    )
    db.add(user)
    db.flush()  # id almak için; commit çağıran tarafta yapılır
    return user


def seed_database(db: Session, *, force: bool = False) -> dict[str, int]:
    """Demo verisini ekler. Zaten eklenmişse hiçbir şey yapmaz.

    Args:
        db: Aktif oturum.
        force: True ise mevcut demo verisi olsa bile yeniden oluşturur.
            (Testlerde temiz kurulum için kullanılır.)

    Returns:
        Eklenen kullanıcı ve ilan sayısını içeren sözlük.
    """
    from backend.services.valuation import get_valuation_service

    # Idempotency kontrolü: demo kullanıcısı varsa seed daha önce çalışmıştır.
    already_seeded = db.scalar(
        select(User).where(User.email == SEED_USERS[0]["email"])
    )
    if already_seeded is not None and not force:
        logger.info("Seed verisi zaten mevcut; atlanıyor.")
        return {"users": 0, "listings": 0}

    try:
        service = get_valuation_service()
    except RuntimeError as error:
        # Model yoksa seed edilemez; bu uygulamanın çökmesi için sebep değil,
        # yalnızca boş vitrin anlamına gelir.
        logger.warning("Değerleme modeli yüklenemedi, seed atlandı: %s", error)
        return {"users": 0, "listings": 0}

    users = [_get_or_create_user(db, spec) for spec in SEED_USERS]
    created_listings = 0

    for spec in SEED_LISTINGS:
        vehicle = {
            key: spec[key]
            for key in (
                "brand",
                "model",
                "model_year",
                "km",
                "engine_cc",
                "engine_power_hp",
                "door_count",
                "equipment",
                "fuel_type",
                "transmission",
                "body_type",
                "color",
                "city",
                "seller_type",
                "drive_type",
                "damage_record",
                "damage_unspecified",
            )
        }

        # Aynı araç (marka + model + yıl + km) zaten eklenmişse tekrar ekleme.
        duplicate = db.scalar(
            select(Listing).where(
                Listing.brand == vehicle["brand"],
                Listing.model == vehicle["model"],
                Listing.model_year == vehicle["model_year"],
                Listing.km == vehicle["km"],
            )
        )
        if duplicate is not None:
            continue

        result = service.valuate(vehicle)

        # İstenen fiyat, tahmine göre belirlenir; yuvarlanır ki "1.234.567 TL"
        # gibi gerçek dışı bir rakam görünmesin.
        asking_price = round(result.prediction * spec["price_factor"], -3)
        diff_pct, is_deal = service.deal_metrics(asking_price, result.prediction)

        listing = Listing(
            owner_id=users[spec["owner"]].id,
            asking_price=asking_price,
            title=spec["title"],
            description=spec["description"],
            predicted_price=result.prediction,
            lower_bound=result.lower,
            upper_bound=result.upper,
            diff_pct=diff_pct,
            is_deal=is_deal,
            **vehicle,
        )
        db.add(listing)
        created_listings += 1

    db.commit()
    logger.info("Seed tamamlandı: %d kullanıcı, %d ilan", len(users), created_listings)
    return {"users": len(users), "listings": created_listings}
