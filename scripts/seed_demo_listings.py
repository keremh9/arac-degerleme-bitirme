"""180 adet gerçekçi demo ilan tohumlama script'i.

Ne yapar
--------
1. `backend/uploads/demo/` klasörüne Wikimedia Commons'tan (CC0 / CC BY /
   CC BY-SA / kamu malı) temiz araç fotoğrafları indirir; indirilen görseller
   960 px genişliğe getirilip JPEG olarak kaydedilir. İndirme başarısız olursa
   o dosya için **yerel yedek görsel** (Pillow ile üretilen markalı kart)
   kullanılır; kırık URL bırakılmaz. Lisans/yazar bilgisi
   `backend/uploads/demo/CREDITS.md` dosyasına yazılır. İndirilenler önbellek
   gibi kalır: sonraki çalıştırmalar yeniden indirmez.
2. Demo hesapları açar: 10 bireysel satıcı ve 4 onaylı demo galeri. Tüm
   demo hesapların e-postaları `@demo.aracdeger.local` ile biter; parola
   `demo12345`'tir ve e-postaları doğrulanmış sayılır.
3. Popüler Türk piyasası modellerinden (Clio, Megane, Egea, Passat, Golf,
   Polo, Corolla, Focus, BMW 320i, Mercedes C200, Peugeot 3008/208, Qashqai,
   Civic, i20, Tucson, Octavia, Astra, Corsa) 180 ilan üretir. Araç künyesi
   mevcut katalogdan (gerçek paket ve teknik değerler) gelir, fiyat mevcut
   LightGBM modelinden geçirilir ve %3–%8 piyasa altı/üstü varyasyonla istenen
   fiyat yazılır.
4. `GET /listings` üzerinden toplam sayıyı ve her fotoğraf URL'sinin
   `200 OK` döndüğünü doğrular.

Kullanım
--------
    python scripts/seed_demo_listings.py               # 180 ilanı yükler + doğrular
    python scripts/seed_demo_listings.py --clean       # yalnızca demo verileri siler
    python scripts/seed_demo_listings.py --no-verify   # doğrulama adımını atlar
    python scripts/seed_demo_listings.py --count 50    # daha az ilan

Notlar
------
* Script doğrudan veritabanına yazar. Rol başına aktif ilan limiti (bireysel
  3 / galeri 30) API kuralıdır; demo dağılımı 4 galeri × 30 + 10 bireysel × 6
  = 180'dir. Diğer kullanıcı ve ilanlara dokunulmaz.
* Tekrar çalıştırmak idempotenttir: önce yalnızca `@demo.aracdeger.local`
  hesapları ve ilanları silinir, sonra yeniden oluşturulur.
* Wikimedia Commons dakikada istek sayısını sınırlar (HTTP 429). Bu yüzden
  bazı fotoğraflar ilk çalıştırmada indirilemeyip yerel yedek görsele düşebilir;
  script'i biraz bekleyip tekrar çalıştırmak yalnızca eksikleri yeniden dener
  (önbellekteki görseller yeniden indirilmez).
"""

from __future__ import annotations

import argparse
import html
import io
import json
import logging
import os
import random
import re
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import httpx  # noqa: E402
from sqlalchemy import select  # noqa: E402

from backend.db import database  # noqa: E402
from backend.db.models import Listing, User  # noqa: E402
from backend.security import hash_password  # noqa: E402
from backend.services import uploads  # noqa: E402
from backend.services.catalog import get_catalog_service  # noqa: E402
from backend.services.valuation import get_valuation_service  # noqa: E402

logger = logging.getLogger("seed_demo")

# ---------------------------------------------------------------------------
# Sabitler
# ---------------------------------------------------------------------------
DEMO_EMAIL_DOMAIN = "demo.aracdeger.local"
DEMO_PASSWORD = "demo12345"
TOTAL_LISTINGS = 180
RNG_SEED = 20261221
REFERENCE_YEAR = 2026

# Bireysel satıcı adları (görevde birebir istenen liste) ve bulundukları il.
INDIVIDUALS: list[dict[str, str]] = [
    {"slug": "omer.aksoy", "full_name": "Ömer Aksoy", "city": "İstanbul"},
    {"slug": "serkan.bagca", "full_name": "Serkan Bağca", "city": "İzmir"},
    {"slug": "burak.kesici", "full_name": "Burak Kesici", "city": "Ankara"},
    {"slug": "ilayda.kas", "full_name": "İlayda Kas", "city": "İstanbul"},
    {"slug": "mehmet.hakan", "full_name": "Mehmet Hakan", "city": "Gaziantep"},
    {"slug": "emine.hakan", "full_name": "Emine Hakan", "city": "Gaziantep"},
    {"slug": "bugra.tandiricoglu", "full_name": "Buğra Tandırıcoğlu", "city": "Bursa"},
    {"slug": "mustafa.ozdikici", "full_name": "Mustafa Özdikici", "city": "Antalya"},
    {"slug": "kemal.hakan", "full_name": "Kemal Hakan", "city": "İstanbul"},
    {"slug": "beyza.ece.hakan", "full_name": "Beyza Ece Hakan", "city": "İzmir"},
]

# Onaylı demo galeriler. Kilis il listesinde bulunmadığı için Hakan Galeri'nin
# ilanları Gaziantep ilinde listelenir; adresinde Kilis yolu geçer.
GALLERIES: list[dict] = [
    {
        "slug": "akkan.auto",
        "dealer_name": "Akkan Auto",
        "owner_name": "Mehmet Akkan",
        "city": "İstanbul",
        "address": "Bağlar Cad. No: 118, Bağcılar / İstanbul",
        "initials": "AA",
        "colors": ("#0B1220", "#D97706"),
    },
    {
        "slug": "kesici.motors",
        "dealer_name": "Kesici Motors",
        "owner_name": "Hasan Kesici",
        "city": "Ankara",
        "address": "Ostim OSB 7. Cad. No: 42, Yenimahalle / Ankara",
        "initials": "KM",
        "colors": ("#1E3A8A", "#FBBF24"),
    },
    {
        "slug": "bagca.auto",
        "dealer_name": "Bağca Auto",
        "owner_name": "Selin Bağca",
        "city": "İzmir",
        "address": "Bornova Sanayi Cad. No: 25, Bornova / İzmir",
        "initials": "BA",
        "colors": ("#14532D", "#FDE68A"),
    },
    {
        "slug": "hakan.galeri",
        "dealer_name": "Hakan Galeri",
        "owner_name": "Kemal Hakan",
        "city": "Gaziantep",
        "address": "Kilis Yolu Üzeri No: 64, Şehitkamil / Gaziantep",
        "initials": "HG",
        "colors": ("#7C2D12", "#FED7AA"),
    },
]

GALLERY_CAPACITY = 30
INDIVIDUAL_CAPACITY = 6

# ---------------------------------------------------------------------------
# Model planı: popüler Türk piyasası modelleri, hedef ilan sayıları (toplam 180)
# ---------------------------------------------------------------------------
# `package_prefix`: BMW 320i ve Mercedes C200 paketleri için ön ek filtresi.
# `supplementary`: veri setinde kaydı olmayan tamamlayıcı katalog modelleri.
MODEL_PLAN: list[dict] = [
    {"key": "clio", "brand": "Renault", "model": "Clio", "count": 14, "min_year": 2015, "max_year": 2025},
    {"key": "megane", "brand": "Renault", "model": "Megane", "count": 12, "min_year": 2016, "max_year": 2025},
    {"key": "egea", "brand": "Fiat", "model": "Egea", "count": 14, "min_year": 2018, "max_year": 2025},
    {"key": "passat", "brand": "Volkswagen", "model": "Passat", "count": 10, "min_year": 2015, "max_year": 2025},
    {"key": "golf", "brand": "Volkswagen", "model": "Golf", "count": 14, "min_year": 2015, "max_year": 2025},
    {"key": "polo", "brand": "Volkswagen", "model": "Polo", "count": 10, "min_year": 2015, "max_year": 2025},
    {"key": "corolla", "brand": "Toyota", "model": "Corolla", "count": 12, "min_year": 2016, "max_year": 2025},
    {"key": "focus", "brand": "Ford", "model": "Focus", "count": 10, "min_year": 2016, "max_year": 2025},
    {
        "key": "bmw3",
        "brand": "BMW",
        "model": "3 Serisi",
        "count": 8,
        "min_year": 2016,
        "max_year": 2025,
        "package_prefix": "320i",
    },
    {
        "key": "cclass",
        "brand": "Mercedes-Benz",
        "model": "C Serisi",
        "count": 8,
        "min_year": 2016,
        "max_year": 2025,
        "package_prefix": "C 200",
    },
    {"key": "3008", "brand": "Peugeot", "model": "3008", "count": 8, "min_year": 2018, "max_year": 2025, "supplementary": True},
    {"key": "208", "brand": "Peugeot", "model": "208", "count": 10, "min_year": 2016, "max_year": 2025},
    {"key": "qashqai", "brand": "Nissan", "model": "Qashqai", "count": 8, "min_year": 2018, "max_year": 2025, "supplementary": True},
    {"key": "civic", "brand": "Honda", "model": "Civic", "count": 10, "min_year": 2016, "max_year": 2025},
    {"key": "i20", "brand": "Hyundai", "model": "i20", "count": 8, "min_year": 2016, "max_year": 2025},
    {"key": "tucson", "brand": "Hyundai", "model": "Tucson", "count": 6, "min_year": 2018, "max_year": 2025, "supplementary": True},
    {"key": "octavia", "brand": "Skoda", "model": "Octavia", "count": 6, "min_year": 2016, "max_year": 2025},
    {"key": "astra", "brand": "Opel", "model": "Astra", "count": 6, "min_year": 2016, "max_year": 2025},
    {"key": "corsa", "brand": "Opel", "model": "Corsa", "count": 6, "min_year": 2016, "max_year": 2025},
]

# ---------------------------------------------------------------------------
# Fotoğraf havuzu: model anahtarı → [(dosya adı gövdesi, Commons başlığı)]
# Tüm dosyalar Wikimedia Commons'ta doğrulanmış, özgür lisanslı görsellerdir.
# ---------------------------------------------------------------------------
PHOTO_POOL: dict[str, list[tuple[str, str]]] = {
    "clio": [
        ("clio-01", "File:2019 Renault Clio Iconic Front.jpg"),
        ("clio-02", "File:2019 Renault Clio Iconic Rear.jpg"),
        ("clio-03", "File:Renault Clio V (2023) 1X7A1577.jpg"),
        ("clio-04", "File:Renault Clio V 1X7A0392.jpg"),
    ],
    "megane": [
        ("megane-01", "File:2016 Renault Megane IV fl.jpg"),
        ("megane-02", "File:Renault Megane IV Sedan 1X7A0225.jpg"),
        ("megane-03", "File:Renault Megane IV Grandtour E-Tech IMG 3333.jpg"),
    ],
    "egea": [
        ("egea-01", "File:Fiat Tipo Saloon.jpg"),
        ("egea-02", "File:Fiat Tipo Sedan Facelift Leonberg 2022 1X7A0412.jpg"),
        ("egea-03", "File:Fiat Tipo Cross 1X7A0340.jpg"),
    ],
    "passat": [
        ("passat-01", "File:2020 Volkswagen Passat Business 140TSI front.jpg"),
        ("passat-02", "File:2020 Volkswagen Passat Business 140TSI rear.jpg"),
        ("passat-03", "File:2020 Volkswagen Passat GTE facelift 1.4 Front.jpg"),
        ("passat-04", "File:2020 Volkswagen Passat GTE facelift 1.4 Rear.jpg"),
        ("passat-05", "File:2020 Volkswagen Passat GTE facelift 1.4 Side.jpg"),
    ],
    "golf": [
        ("golf-01", "File:2020 Volkswagen Golf Style 1.5 Front.jpg"),
        ("golf-02", "File:Volkswagen Golf Alltrack (2020) 1X7A0289.jpg"),
        ("golf-03", "File:Volkswagen Golf Alltrack (2020) DSC 7316.jpg"),
    ],
    "polo": [
        ("polo-01", "File:Volkswagen Polo VI (2021) IMG 5322.jpg"),
        ("polo-02", "File:Volkswagen Polo VI GTI (2021) 1X7A0343.jpg"),
    ],
    "corolla": [
        ("corolla-01", "File:2021 Toyota Corolla Ascent Sport Hybrid front.jpg"),
        ("corolla-02", "File:2021 Toyota Corolla LE, front right, 07-13-2024.jpg"),
        ("corolla-03", "File:2021 Toyota Corolla SE Hatchback.jpg"),
        ("corolla-04", "File:2020 Toyota Corolla LE 12-13-2019.jpg"),
    ],
    "focus": [
        ("focus-01", "File:2020 Ford Focus Active X Estate.jpg"),
        ("focus-02", "File:Ford Focus (2020) (53988635721).jpg"),
        ("focus-03", "File:12-14 Ford Focus SE.png"),
    ],
    "bmw3": [
        ("bmw3-01", "File:19 BMW G20 1.jpg"),
        ("bmw3-02", "File:BMW G20 (2022) IMG 7316.jpg"),
        ("bmw3-03", "File:BMW G20 JM 0026.jpg"),
    ],
    "cclass": [
        ("cclass-01", "File:Mercedes-Benz W206 IMG 5796.jpg"),
        ("cclass-02", "File:Mercedes-Benz W206 IMG 6380.jpg"),
        ("cclass-03", "File:MERCEDES-BENZ C-CLASS LWB (W206) China (16).jpg"),
    ],
    "3008": [
        ("3008-01", "File:2021 Peugeot 3008 B 1X7A0344.jpg"),
        ("3008-02", "File:2021 Peugeot 3008 B 1X7A6965.jpg"),
        ("3008-03", "File:2021 Peugeot 3008 B Hybrid4 1X7A0141.jpg"),
        ("3008-04", "File:2021 Peugeot 3008 B Hybrid4 1X7A5797.jpg"),
    ],
    "208": [
        ("208-01", "File:Peugeot 208 II.jpg"),
        ("208-02", "File:Peugeot 208 GT Line P21 Nera Black.jpg"),
        ("208-03", "File:Peugeot 208 II GT Line rouge (avant).jpg"),
        ("208-04", "File:Peugeot 208 PureTech 130 EAT8 Allure GT-Line (II) – f 17102021.jpg"),
    ],
    "qashqai": [
        ("qashqai-01", "File:Nissan Qashqai (J12) Automesse Ludwigsburg 2022 1X7A5875.jpg"),
        ("qashqai-02", "File:Nissan Qashqai e-Power Automesse Ludwigsburg 2022 1X7A5884.jpg"),
        ("qashqai-03", "File:Nissan Qashqai J10 Sanming 01 2022-07-28.jpg"),
        ("qashqai-04", "File:Nissan Qashqai J11 Facelift Shishi 02 2022-02-23.jpg"),
    ],
    "civic": [
        ("civic-01", "File:2020-2021 Honda Civic Hatchback.jpg"),
        ("civic-02", "File:2020 Honda Civic sedan au SIAM 2020.jpg"),
        ("civic-03", "File:Honda Civic Lurline Drive Jefferson Parish LA 2020.jpg"),
        ("civic-04", "File:2020 Honda Civic Type R (2).jpg"),
    ],
    "i20": [
        ("i20-01", "File:Hyundai i20 2.jpg"),
        ("i20-02", "File:2022 Hyundai i20 N.jpg"),
        ("i20-03", "File:2022 Hyundai i20 N T-GDi 10.jpg"),
    ],
    "tucson": [
        ("tucson-01", "File:Hyundai Tucson (NX4) 1X7A0424.jpg"),
        ("tucson-02", "File:Hyundai Tucson (NX4) PHEV IMG 4375.jpg"),
        ("tucson-03", "File:Hyundai Tucson (NX4, SWB) IMG 9135.jpg"),
    ],
    "octavia": [
        ("octavia-01", "File:Skoda Octavia IV 1X7A6024.jpg"),
        ("octavia-02", "File:2022 Skoda Octavia SE TSi.jpg"),
        ("octavia-03", "File:Skoda Octavia IV Combi RS 1X7A0352.jpg"),
    ],
    "astra": [
        ("astra-01", "File:Opel Astra L 1X7A0336.jpg"),
        ("astra-02", "File:Opel Astra L 1X7A1907.jpg"),
        ("astra-03", "File:Opel Astra L 1X7A1909.jpg"),
        ("astra-04", "File:Opel Astra L 1X7A6333.jpg"),
        ("astra-05", "File:Opel Astra L 1X7A6738.jpg"),
    ],
    "corsa": [
        ("corsa-01", "File:2023 Opel Corsa F IMG 9924.jpg"),
        ("corsa-02", "File:2023 Opel Corsa F IMG 9928.jpg"),
        ("corsa-03", "File:Opel Corsa 071426021.jpg"),
    ],
}

# Wikimedia robot politikası, User-Agent alanında iletişim bilgisi (URL veya
# e-posta) ister. Varsayılan ad tanıtıcıdır; kendi iletişim adresinizi vermek
# için `ARAC_DEGER_COMMONS_UA` ortam değişkenini kullanabilirsiniz.
USER_AGENT = os.environ.get(
    "ARAC_DEGER_COMMONS_UA",
    "AracDegerDemoSeeder/1.0 (graduation project demo seeder; https://github.com/)",
)
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
PHOTO_WIDTH = 960
PHOTO_QUALITY = 82
PHOTO_HTTP_TIMEOUT = 30.0
MIN_PHOTO_BYTES = 1024
META_CACHE_NAME = "_commons_meta.json"

COLORS: list[tuple[str, int]] = [
    ("Beyaz", 30),
    ("Gri", 20),
    ("Siyah", 14),
    ("Mavi", 8),
    ("Kırmızı", 7),
    ("Füme", 6),
    ("Lacivert", 5),
    ("Yeşil", 3),
    ("Bordo", 3),
    ("Kahverengi", 2),
    ("Bej", 1),
    ("Turuncu", 1),
]


# ---------------------------------------------------------------------------
# Görsel yardımcıları (Pillow)
# ---------------------------------------------------------------------------
def _load_font(size: int):
    """TrueType font bulur; yoksa Pillow'un varsayılan fontuna düşer."""
    from PIL import ImageFont

    candidates = [
        Path("C:/Windows/Fonts/segoeuib.ttf"),
        Path("C:/Windows/Fonts/arialbd.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
    ]
    for path in candidates:
        if path.exists():
            try:
                return ImageFont.truetype(str(path), size)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # eski Pillow
        return ImageFont.load_default()


def make_fallback_image(path: Path, label: str) -> None:
    """İndirme başarısız olursa kullanılacak yerel, markalı yedek görsel.

    Boyut 960×600; lacivert zemin üzerinde kehribar şerit, "Araç Değer" ve
    araç etiketi yazar. Kırık URL bırakmamak içindir.
    """
    from PIL import Image, ImageDraw

    width, height = PHOTO_WIDTH, 600
    image = Image.new("RGB", (width, height), "#0B1220")
    draw = ImageDraw.Draw(image)
    # Üstten alta hafif aydınlanan lacivert ton geçişi.
    for y in range(height):
        ratio = y / height
        color = (
            int(11 + (30 - 11) * ratio),
            int(18 + (41 - 18) * ratio),
            int(32 + (59 - 32) * ratio),
        )
        draw.line([(0, y), (width, y)], fill=color)

    draw.rectangle([48, 120, 60, height - 120], fill="#D97706")
    draw.text((92, 150), "Araç Değer", font=_load_font(60), fill="#FFFFFF")
    draw.text((92, 255), label, font=_load_font(52), fill="#F59E0B")
    draw.text((92, 370), "Demo ilan · yerel yedek görsel", font=_load_font(24), fill="#94A3B8")
    draw.text((92, height - 90), "İkinci el araç değerleme platformu", font=_load_font(24), fill="#CBD5E1")
    image.save(path, "JPEG", quality=86)


def _write_fallback(path: Path, label: str) -> None:
    """Yedek görseli yazar; Pillow çökerse en küçük geçerli JPEG'e düşer."""
    try:
        make_fallback_image(path, label)
    except Exception as error:  # noqa: BLE001 - her durumda geçerli dosya kalsın
        logger.warning("Yedek görsel Pillow ile üretilemedi (%s); gömülü JPEG yazılıyor.", error)
        path.write_bytes(bytes.fromhex(FALLBACK_JPEG_HEX))


# Pillow hiç çalışmazsa son çare: 10×10 gri geçerli JPEG.
FALLBACK_JPEG_HEX = (
    "ffd8ffe000104a46494600010101004800480000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912"
    "130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b08000a"
    "000a01011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b510000201"
    "0303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433"
    "627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a"
    "737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5"
    "c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda0008010100003f00fbd2"
    "8a2803ffd9"
)


def normalize_photo(data: bytes) -> bytes | None:
    """İndirilen görseli 960 px genişliğe küçültüp JPEG baytlarına çevirir.

    PNG/WebP kaynaklar (ör. Commons PNG küçük resimleri) böylece tutarlı bir
    ``image/jpeg`` dosyasına dönüşür; bozuk veri ``None`` döner.
    """
    from PIL import Image

    try:
        with Image.open(io.BytesIO(data)) as opened:
            image = opened.convert("RGB")
            if image.width > PHOTO_WIDTH:
                height = round(image.height * PHOTO_WIDTH / image.width)
                image = image.resize((PHOTO_WIDTH, height), Image.Resampling.LANCZOS)
            buffer = io.BytesIO()
            image.save(buffer, "JPEG", quality=PHOTO_QUALITY, optimize=True)
            return buffer.getvalue()
    except Exception as error:  # noqa: BLE001 - bozuk görsel yedek görsele düşsün
        logger.warning("Görsel dönüştürülemedi: %s", error)
        return None


# ---------------------------------------------------------------------------
# Commons meta verisi + indirme
# ---------------------------------------------------------------------------
def _strip_html(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", text))).strip()


def fetch_commons_metadata(titles: list[str]) -> dict[str, dict[str, str]]:
    """Commons başlıklarının küçük resim URL'si ve lisans bilgisini toplar.

    API en fazla 50 başlık kabul eder; 20'lik gruplar ve kısa aralıklarla
    sorgulanır. Erişilemeyen başlıklar sözlükte yer almaz (yedek görsele düşer).
    """
    metadata: dict[str, dict[str, str]] = {}
    with httpx.Client(timeout=PHOTO_HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        for start in range(0, len(titles), 20):
            chunk = titles[start : start + 20]
            for attempt in range(3):
                try:
                    response = client.get(
                        COMMONS_API,
                        params={
                            "action": "query",
                            "format": "json",
                            "titles": "|".join(chunk),
                            "prop": "imageinfo",
                            "iiprop": "url|mime|size|extmetadata",
                            "iiurlwidth": PHOTO_WIDTH,
                        },
                    )
                    if response.status_code != 200:
                        time.sleep(4 * (attempt + 1))
                        continue
                    payload = response.json()
                    normalized = {
                        item["to"]: item["from"]
                        for item in payload.get("query", {}).get("normalized", [])
                    }
                    for page in payload.get("query", {}).get("pages", {}).values():
                        if "missing" in page:
                            continue
                        info = (page.get("imageinfo") or [None])[0]
                        if not info:
                            continue
                        key = normalized.get(page["title"], page["title"])
                        extmeta = info.get("extmetadata", {})
                        metadata[key] = {
                            "title": page["title"],
                            "thumb": str(info.get("thumburl") or info.get("url") or ""),
                            "license": _strip_html(
                                str(extmeta.get("LicenseShortName", {}).get("value") or "")
                            ),
                            "artist": _strip_html(
                                str(extmeta.get("Artist", {}).get("value") or "")
                            ),
                            "page": str(info.get("descriptionurl") or ""),
                        }
                    break
                except Exception as error:  # noqa: BLE001
                    logger.warning("Commons sorgusu denendi (%s): %s", attempt + 1, error)
                    time.sleep(3)
            time.sleep(1.0)
    return metadata


def _load_meta_cache(demo_dir: Path) -> dict[str, dict]:
    path = demo_dir / META_CACHE_NAME
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (ValueError, OSError):
        return {}


def prepare_photos() -> tuple[dict[str, list[str]], dict[str, int]]:
    """Tüm demo fotoğraflarını hazırlar ve model → URL sözlüğünü döndürür.

    Dönen ikinci değer sayımlardır: ``downloaded`` (yeni indirilen),
    ``cached`` (önceden indirilmiş), ``fallback`` (yerel yedek görsel).
    """
    demo_dir = uploads.demo_dir()
    title_to_file: dict[str, Path] = {}
    ordered_titles: list[str] = []
    for plan in MODEL_PLAN:
        for stem, title in PHOTO_POOL.get(plan["key"], []):
            title_to_file[title] = demo_dir / f"{stem}.jpg"
            ordered_titles.append(title)

    label_by_title = {
        title: f"{plan['brand']} {plan['model']}"
        for plan in MODEL_PLAN
        for _stem, title in PHOTO_POOL.get(plan["key"], [])
    }

    meta_cache = _load_meta_cache(demo_dir)
    missing_meta = [
        title
        for title in ordered_titles
        if title not in meta_cache or not meta_cache[title].get("thumb")
    ]
    if missing_meta:
        logger.info("Commons'tan %d fotoğrafın bilgisi isteniyor...", len(missing_meta))
        meta_cache.update(fetch_commons_metadata(missing_meta))
        (demo_dir / META_CACHE_NAME).write_text(
            json.dumps(meta_cache, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    counts = {"downloaded": 0, "cached": 0, "fallback": 0}
    pending_download: list[str] = []
    for title in ordered_titles:
        path = title_to_file[title]
        meta = meta_cache.get(title) or {}
        # Önbellekteki gerçek indirmeler yeniden istenmez; daha önce yedek
        # görsele düşenler sonraki çalıştırmada yeniden denenir.
        if meta.get("downloaded") and path.exists() and path.stat().st_size > MIN_PHOTO_BYTES:
            counts["cached"] += 1
        else:
            pending_download.append(title)

    with httpx.Client(
        timeout=PHOTO_HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}, follow_redirects=True
    ) as client:
        for title in pending_download:
            path = title_to_file[title]
            meta = meta_cache.get(title) or {}
            downloaded_bytes: bytes | None = None
            if meta.get("thumb"):
                for attempt in range(3):
                    try:
                        response = client.get(meta["thumb"])
                        if (
                            response.status_code == 200
                            and len(response.content) > MIN_PHOTO_BYTES
                        ):
                            downloaded_bytes = response.content
                            break
                        time.sleep(2 * (attempt + 1))
                    except Exception as error:  # noqa: BLE001
                        logger.warning("İndirme hatası (%s): %s", path.name, error)
                        time.sleep(2 * (attempt + 1))
                time.sleep(0.35)
            normalized = normalize_photo(downloaded_bytes) if downloaded_bytes else None
            meta["downloaded"] = normalized is not None
            meta_cache[title] = meta
            if normalized is not None:
                path.write_bytes(normalized)
                counts["downloaded"] += 1
            else:
                # İndirilemedi/bozuk: yerel yedek görsel (kırık URL yok).
                _write_fallback(path, label_by_title.get(title, "Araç"))
                counts["fallback"] += 1
                logger.warning("Yedek görsel kullanıldı: %s (%s)", path.name, title)

    credits: list[str] = []
    for title in ordered_titles:
        path = title_to_file[title]
        meta = meta_cache.get(title) or {}
        if meta.get("downloaded"):
            credits.append(
                f"- `{path.name}` — [{meta.get('title', title)}]({meta.get('page', '')}) · "
                f"{meta.get('license') or 'lisans bilinmiyor'} · "
                f"{meta.get('artist') or 'yazar bilinmiyor'}"
            )
        else:
            credits.append(f"- `{path.name}` — yerel yedek görsel (kaynak indirilemedi: {title})")

    (demo_dir / META_CACHE_NAME).write_text(
        json.dumps(meta_cache, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (demo_dir / "CREDITS.md").write_text(
        "# Demo Fotoğraf Kaynakları\n\n"
        "Bu klasördeki görseller Wikimedia Commons'tan indirilmiştir (CC0 / CC BY /\n"
        "CC BY-SA / kamu malı). İndirilemeyen kaynakların yerine script tarafından\n"
        "üretilen yerel yedek görseller yazılmıştır.\n\n"
        + "\n".join(credits)
        + "\n",
        encoding="utf-8",
    )

    urls: dict[str, list[str]] = {}
    for plan in MODEL_PLAN:
        key = plan["key"]
        stems = [stem for stem, _title in PHOTO_POOL.get(key, [])]
        urls[key] = [f"{uploads.DEMO_URL_PREFIX}/{stem}.jpg" for stem in stems]
        if not urls[key]:
            fallback = demo_dir / f"{key}-fallback.jpg"
            _write_fallback(fallback, f"{plan['brand']} {plan['model']}")
            urls[key] = [f"{uploads.DEMO_URL_PREFIX}/{fallback.name}"]

    logger.info(
        "Fotoğraf hazır: %d yeni indirildi, %d önbellekten, %d yedek görsel.",
        counts["downloaded"],
        counts["cached"],
        counts["fallback"],
    )
    return urls, counts


# ---------------------------------------------------------------------------
# Galeri logoları (128×128 baş harf monogramı)
# ---------------------------------------------------------------------------
def write_gallery_logo(slug: str, initials: str, colors: tuple[str, str]) -> str:
    """Galeri için basit monogram logo üretir ve URL'sini döndürür."""
    path = uploads.logos_dir() / f"demo-{slug}.png"
    background, foreground = colors
    try:
        from PIL import Image, ImageDraw

        size = 128
        image = Image.new("RGBA", (size, size), background)
        draw = ImageDraw.Draw(image)
        font = _load_font(54)
        box = draw.textbbox((0, 0), initials, font=font)
        width, height = box[2] - box[0], box[3] - box[1]
        draw.text(
            ((size - width) / 2 - box[0], (size - height) / 2 - box[1]),
            initials,
            font=font,
            fill=foreground,
        )
        image.save(path, "PNG")
    except Exception as error:  # noqa: BLE001 - logo olmadan da ilan yayımlanır
        logger.warning("Galeri logosu üretilemedi (%s): %s", slug, error)
        return ""
    return f"{uploads.LOGO_URL_PREFIX}/{path.name}"


# ---------------------------------------------------------------------------
# Demo verisi temizliği
# ---------------------------------------------------------------------------
def clean_demo_data(session, *, remove_files: bool) -> dict[str, int]:
    """Yalnızca ``@demo.aracdeger.local`` hesaplarını ve bağlı kayıtlarını siler.

    Kullanıcı silinince ilanlar, favoriler, başvurular ve doğrulama kodları
    ORM cascade ile birlikte silinir. ``remove_files`` açıksa demo fotoğrafları
    ve ``demo-*.png`` logoları diskten de kaldırılır.
    """
    users = list(
        session.scalars(select(User).where(User.email.like(f"%@{DEMO_EMAIL_DOMAIN}"))).all()
    )
    listing_count = sum(len(user.listings) for user in users)
    for user in users:
        session.delete(user)
    session.commit()

    removed_files = 0
    if remove_files:
        for path in uploads.demo_dir().glob("*"):
            if path.is_file():
                try:
                    path.unlink()
                    removed_files += 1
                except OSError:
                    logger.warning("Silinemedi: %s", path)
        for path in uploads.logos_dir().glob("demo-*.png"):
            try:
                path.unlink()
                removed_files += 1
            except OSError:
                logger.warning("Silinemedi: %s", path)

    return {"users": len(users), "listings": listing_count, "files": removed_files}


# ---------------------------------------------------------------------------
# Demo hesapları
# ---------------------------------------------------------------------------
def _demo_email(slug: str) -> str:
    return f"{slug}@{DEMO_EMAIL_DOMAIN}"


def create_demo_users(session) -> tuple[list[dict], list[dict]]:
    """10 bireysel satıcı + 4 onaylı galeri hesabı açar.

    Dönüş: (bireyseller, galeriler). Her eleman ``user`` (ORM nesnesi),
    ``city`` ve galeriler için ``dealer_name`` taşır.
    """
    individuals: list[dict] = []
    for index, person in enumerate(INDIVIDUALS, start=1):
        user = User(
            email=_demo_email(person["slug"]),
            full_name=person["full_name"],
            password_hash=hash_password(DEMO_PASSWORD),
            # Görünüm amaçlı demo numaralar (0532 000 00 XX); iletişim izni
            # hesapların yarısında açık.
            phone=f"0532000{index:04d}",
            allow_phone_contact=index % 2 == 1,
            role="user",
            email_verified=True,
            is_active=True,
        )
        session.add(user)
        session.flush()
        individuals.append(
            {"user": user, "city": person["city"], "full_name": person["full_name"]}
        )

    galleries: list[dict] = []
    for index, gallery in enumerate(GALLERIES, start=1):
        logo_url = write_gallery_logo(gallery["slug"], gallery["initials"], gallery["colors"])
        user = User(
            email=_demo_email(gallery["slug"]),
            full_name=gallery["owner_name"],
            password_hash=hash_password(DEMO_PASSWORD),
            role="dealer",
            dealer_name=gallery["dealer_name"],
            dealer_address=gallery["address"],
            dealer_logo_url=logo_url or None,
            phone=f"0212000{index:04d}",
            allow_phone_contact=True,
            email_verified=True,
            is_active=True,
        )
        session.add(user)
        session.flush()
        galleries.append(
            {"user": user, "city": gallery["city"], "dealer_name": gallery["dealer_name"]}
        )

    session.commit()
    return individuals, galleries


# ---------------------------------------------------------------------------
# İlan üretimi
# ---------------------------------------------------------------------------
def _weighted_choice(rng: random.Random, pairs: list[tuple[str, int]]) -> str:
    return rng.choices([value for value, _ in pairs], weights=[w for _, w in pairs], k=1)[0]


def _format_tl(value: float) -> str:
    """Tutarı Türkçe binlik ayraçla (145.000) biçimler."""
    return f"{value:,.0f}".replace(",", ".")


def _candidate_packages(catalog, plan: dict, year: int) -> list[dict]:
    packages = catalog.packages(plan["brand"], plan["model"], year)
    if not plan.get("supplementary"):
        packages = [p for p in packages if int(p["kayit_sayisi"]) >= 5]
    prefix = plan.get("package_prefix")
    if prefix:
        filtered = [p for p in packages if str(p["ad"]).startswith(prefix)]
        if filtered:
            packages = filtered
    return packages


def _pick_vehicle(rng: random.Random, catalog, plan: dict) -> dict | None:
    """Model planından geçerli (yıl, paket, teknik künye) bir araç seçer."""
    brand, model = plan["brand"], plan["model"]
    years = sorted(
        {
            int(item["yil"])
            for item in catalog.years(brand, model)
            if plan["min_year"] <= int(item["yil"]) <= plan["max_year"]
        }
    )
    if not years:
        return None

    # Yıllar yeniye yakın ağırlıklı rastgele seçilir; o yılda uygun paket
    # yoksa yeni yıldan eskiye doğru ilk uygun yıla düşülür.
    year = rng.choices(years, weights=[(i + 1) ** 1.3 for i in range(len(years))], k=1)[0]
    packages = _candidate_packages(catalog, plan, year)
    if not packages:
        for probe in sorted(years, reverse=True):
            packages = _candidate_packages(catalog, plan, probe)
            if packages:
                year = probe
                break
    if not packages:
        return None

    popular = sorted(packages, key=lambda p: -int(p["kayit_sayisi"]))[:6]
    package = rng.choices(
        [str(p["ad"]) for p in popular],
        weights=[int(p["kayit_sayisi"]) + 1 for p in popular],
        k=1,
    )[0]

    specs = catalog.package_specs(brand, model, year, package)
    teknik = {key: alan.get("deger") for key, alan in specs.get("teknik", {}).items()}
    options = [v for v in (specs.get("vites_secenekleri") or []) if v]
    transmission = rng.choice(options) if options else teknik.get("transmission")

    return {
        "brand": brand,
        "model": model,
        "model_year": float(year),
        "equipment": package,
        "engine_cc": teknik.get("engine_cc"),
        "engine_power_hp": teknik.get("engine_power_hp"),
        "door_count": teknik.get("door_count"),
        "fuel_type": teknik.get("fuel_type"),
        "body_type": teknik.get("body_type"),
        "drive_type": teknik.get("drive_type"),
        "transmission": transmission,
    }


def _pick_km(rng: random.Random, year: int) -> int:
    """Yıla göre gerçekçi kilometre; yeni modelde arada yüksek km (filo çıkması)."""
    if year >= 2024 and rng.random() < 0.12:
        return rng.choice([82_000, 95_000, 110_000, 124_000])
    age = max(REFERENCE_YEAR - year + 1, 1)
    roll = rng.random()
    if roll < 0.15:
        annual = rng.uniform(5_000, 9_000)
    elif roll < 0.85:
        annual = rng.uniform(10_000, 22_000)
    else:
        annual = rng.uniform(22_000, 34_000)
    km = round(annual * age / 1000) * 1000 + rng.choice([0, 500, 1000, 2000])
    return int(min(max(km, 1000), 390_000))


def _title_and_description(
    rng: random.Random, vehicle: dict, km: int, seller_label: str | None, is_dealer: bool
) -> tuple[str, str]:
    brand, model = vehicle["brand"], vehicle["model"]
    year = int(vehicle["model_year"])
    package = vehicle["equipment"]

    if is_dealer and seller_label:
        title = rng.choice(
            [
                f"{seller_label} — {brand} {model} {year} {package}",
                f"{brand} {model} {package} · {seller_label}",
                f"{seller_label}'dan {brand} {model} {package}",
            ]
        )
    else:
        title = rng.choice(
            [
                f"Sahibinden {brand} {model} {package}",
                f"{brand} {model} {year} {package} — bakımlı",
                f"Takasa uygun {brand} {model} {package}",
                f"{brand} {model} {package}",
            ]
        )

    sentences = [f"{year} model {brand} {model} {package}."]
    if vehicle["damage_record"]:
        sentences.append("Araçta ağır hasar kaydı bulunmaktadır; fiyat buna göre belirlenmiştir.")
    else:
        sentences.append("Aracımızda ağır hasar kaydı bulunmamaktadır.")
    sentences.append(
        f"{vehicle.get('fuel_type') or '—'} yakıt, {vehicle.get('transmission') or '—'} şanzıman."
    )
    sentences.append(f"Güncel kilometre {_format_tl(km)} km.")
    extras = [
        "Düzenli bakımları zamanında yapılmıştır.",
        "Muayene ve sigorta işlemleri günceldir.",
        "Lastikler ve fren balataları yeni değiştirilmiştir.",
        "Kaza, boya veya değişen işlemi kayıtlarda yoktur."
        if not vehicle["damage_record"]
        else "Onarım sonrası ekspertiz raporu mevcuttur.",
        "Kredi veya takas değerlendirilebilir."
        if is_dealer
        else "Pazarlık payı sınırlıdır, ciddi alıcılar görüşebilir.",
        "Anahtar teslim, noter işlemleri tarafımızca yapılır."
        if is_dealer
        else "Ruhsat sahibi olarak satış yapılacaktır.",
    ]
    rng.shuffle(extras)
    sentences.extend(extras[: rng.randint(1, 2)])
    return title[:200], " ".join(sentences)[:4000]


def build_listings(
    session,
    rng: random.Random,
    individuals: list[dict],
    galleries: list[dict],
    photo_urls: dict[str, list[str]],
    total: int,
) -> list[Listing]:
    """Plan doğrultusunda ilanları üretir, fiyatlar ve veritabanına yazar."""
    catalog = get_catalog_service()
    service = get_valuation_service()

    # Model havuzu: plan sayıları `total`'e ölçeklenir; yuvarlama farkı
    # en kalabalık modelden düzeltilir.
    base_sum = sum(plan["count"] for plan in MODEL_PLAN)
    model_slots: list[dict] = []
    for plan in MODEL_PLAN:
        count = max(1, round(plan["count"] * total / base_sum)) if total >= len(MODEL_PLAN) else 0
        model_slots.extend([plan] * count)
    largest = max(MODEL_PLAN, key=lambda p: p["count"])
    if total >= len(MODEL_PLAN):
        while len(model_slots) > total:
            for index in range(len(model_slots) - 1, -1, -1):
                if model_slots[index] is largest:
                    model_slots.pop(index)
                    break
        while len(model_slots) < total:
            model_slots.append(largest)
    rng.shuffle(model_slots)

    # Satıcı havuzu: her galeri 30, her bireysel 6 ilan (varsayılan 180).
    dealer_slots: list[dict] = []
    individual_slots: list[dict] = []
    for gallery in galleries:
        dealer_slots.extend([{**gallery, "is_dealer": True}] * GALLERY_CAPACITY)
    for person in individuals:
        individual_slots.extend([{**person, "is_dealer": False}] * INDIVIDUAL_CAPACITY)
    rng.shuffle(dealer_slots)
    rng.shuffle(individual_slots)
    seller_slots = (dealer_slots + individual_slots)[:total]
    while len(seller_slots) < total:
        seller_slots.append({**galleries[len(seller_slots) % len(galleries)], "is_dealer": True})
    rng.shuffle(seller_slots)

    now = datetime.now(UTC)
    created: list[Listing] = []

    for index in range(total):
        plan = model_slots[index]
        seller = seller_slots[index]
        vehicle = _pick_vehicle(rng, catalog, plan)
        if vehicle is None:
            logger.warning("Uygun araç bulunamadı: %s %s", plan["brand"], plan["model"])
            continue

        year = int(vehicle["model_year"])
        km = _pick_km(rng, year)
        vehicle["km"] = float(km)
        vehicle["color"] = _weighted_choice(rng, COLORS)
        vehicle["city"] = seller["city"]
        vehicle["seller_type"] = "Galeri" if seller["is_dealer"] else "Sahibinden"
        vehicle["damage_record"] = 1 if rng.random() < 0.12 else 0
        vehicle["damage_unspecified"] = 1 if rng.random() < 0.35 else 0

        result = service.valuate(vehicle)
        prediction = float(result.prediction)
        # %3–%8 piyasa altı/üstü varyasyon; yarısı yukarı, yarısı aşağı.
        magnitude = rng.uniform(0.03, 0.08)
        direction = 1 if rng.random() < 0.5 else -1
        asking = float(max(round(prediction * (1 + direction * magnitude) / 5000) * 5000, 50_000))
        diff_pct, is_deal = service.deal_metrics(asking, prediction)

        title, description = _title_and_description(
            rng, vehicle, km, seller.get("dealer_name"), seller["is_dealer"]
        )

        # Fotoğraflar: 1–3 adet; ilki kapak. Havuzda tek görsel varsa 1.
        pool = photo_urls.get(plan["key"]) or []
        count = min(len(pool), rng.choice([1, 2, 2, 3]))
        photos = rng.sample(pool, k=count) if pool else []

        created_at = now - timedelta(hours=rng.randint(1, 24 * 55))
        listing = Listing(
            owner_id=seller["user"].id,
            asking_price=asking,
            title=title,
            description=description,
            photo_url=photos[0] if photos else None,
            photo_urls=uploads.dumps_urls(photos),
            predicted_price=round(prediction, 2),
            lower_bound=round(float(result.lower), 2),
            upper_bound=round(float(result.upper), 2),
            diff_pct=diff_pct,
            is_deal=is_deal,
            is_active=True,
            created_at=created_at,
            updated_at=created_at,
            **vehicle,
        )
        session.add(listing)
        created.append(listing)
        if len(created) % 30 == 0:
            logger.info("  %d/%d ilan hazırlandı...", len(created), total)

    session.commit()
    for listing in created:
        session.refresh(listing)
    return created


# ---------------------------------------------------------------------------
# Doğrulama: GET /listings + fotoğraf 200 OK
# ---------------------------------------------------------------------------
def verify_seed(expected_demo: int) -> bool:
    """Uygulamayı test istemcisiyle ayağa kaldırır; sayıyı ve tüm fotoğrafları doğrular."""
    from fastapi.testclient import TestClient

    from backend.main import create_app

    demo_emails = {_demo_email(p["slug"]) for p in INDIVIDUALS} | {
        _demo_email(g["slug"]) for g in GALLERIES
    }
    ok = True
    with TestClient(create_app()) as client:
        response = client.get("/listings", params={"limit": 200, "sort": "newest"})
        if response.status_code != 200:
            print(f"  ✗ GET /listings → HTTP {response.status_code}")
            return False
        rows = response.json()

        session = database.get_session_factory()()
        try:
            demo_ids = set(
                session.scalars(select(User.id).where(User.email.in_(demo_emails))).all()
            )
        finally:
            session.close()

        demo_rows = [row for row in rows if row["owner_id"] in demo_ids]
        print(
            f"  GET /listings → {len(rows)} ilan döndü (limit 200); "
            f"bunların {len(demo_rows)} tanesi demo."
        )
        if len(demo_rows) != expected_demo:
            print(f"  ✗ Beklenen demo ilan sayısı {expected_demo}, bulunan {len(demo_rows)}.")
            ok = False

        photo_urls: set[str] = set()
        for row in demo_rows:
            if row.get("photo_url"):
                photo_urls.add(row["photo_url"])
            for url in row.get("photo_urls") or []:
                photo_urls.add(url)
        broken: list[str] = []
        for url in sorted(photo_urls):
            image = client.get(url)
            content_type = image.headers.get("content-type", "")
            if (
                image.status_code != 200
                or not content_type.startswith("image/")
                or len(image.content) < 512
            ):
                broken.append(
                    f"{url} (HTTP {image.status_code}, {content_type}, {len(image.content)} bayt)"
                )
        print(
            f"  Fotoğraf kontrolü → {len(photo_urls)} benzersiz görsel, {len(broken)} kırık."
        )
        if broken:
            ok = False
            for item in broken[:10]:
                print(f"  ✗ Kırık görsel: {item}")
        if ok:
            print("  ✓ Tüm demo ilanları ve fotoğrafları doğrulandı.")
    return ok


# ---------------------------------------------------------------------------
# Ana akış
# ---------------------------------------------------------------------------
def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%H:%M:%S",
    )
    parser = argparse.ArgumentParser(description="Araç Değer demo ilan tohumlama")
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Yalnızca @demo.aracdeger.local hesaplarını, ilanlarını ve demo görsellerini "
        "siler; yeni veri eklemez.",
    )
    parser.add_argument(
        "--count",
        type=int,
        default=TOTAL_LISTINGS,
        help=f"Üretilecek ilan sayısı (varsayılan {TOTAL_LISTINGS}).",
    )
    parser.add_argument(
        "--no-verify",
        action="store_true",
        help="Tohumlama sonrası GET /listings + fotoğraf 200 OK doğrulamasını atlar.",
    )
    args = parser.parse_args()
    if args.count < 1:
        parser.error("--count en az 1 olmalı.")

    database.init_db()
    session = database.get_session_factory()()
    listings: list[Listing] = []
    try:
        if args.clean:
            removed = clean_demo_data(session, remove_files=True)
            print(
                f"Demo verileri silindi: {removed['users']} hesap, "
                f"{removed['listings']} ilan, {removed['files']} dosya."
            )
            return 0

        # Her çalıştırma temiz başlar: önce yalnızca eski demo hesapları/ilanları
        # silinir (fotoğraf önbelleği korunur).
        removed = clean_demo_data(session, remove_files=False)
        if removed["users"] or removed["listings"]:
            logger.info(
                "Önceki demo verileri temizlendi: %d hesap, %d ilan.",
                removed["users"],
                removed["listings"],
            )

        logger.info("Fotoğraflar hazırlanıyor (backend/uploads/demo)...")
        photo_urls, photo_counts = prepare_photos()

        logger.info("Demo hesapları açılıyor...")
        individuals, galleries = create_demo_users(session)

        logger.info(
            "İlanlar üretiliyor ve LightGBM modelinden geçiriliyor (%d adet)...", args.count
        )
        listings = build_listings(
            session,
            random.Random(RNG_SEED),
            individuals,
            galleries,
            photo_urls,
            args.count,
        )
        prices = sorted(listing.asking_price for listing in listings)
        deals = sum(1 for listing in listings if listing.is_deal)
        print(
            f"Demo tohumlama tamamlandı: {len(individuals)} bireysel + {len(galleries)} galeri "
            f"hesabı, {len(listings)} ilan ({deals} fırsat).\n"
            f"  Fiyat aralığı: {_format_tl(prices[0])} – {_format_tl(prices[-1])} TL "
            f"(ortanca {_format_tl(prices[len(prices) // 2])} TL).\n"
            f"  Fotoğraflar: {photo_counts['downloaded']} yeni indirildi, "
            f"{photo_counts['cached']} önbellekten, {photo_counts['fallback']} yedek görsel.\n"
            f"  Demo hesap parolası: {DEMO_PASSWORD} · e-posta sonu: @{DEMO_EMAIL_DOMAIN}\n"
            f"  Bireysel satıcılar: {', '.join(p['full_name'] for p in INDIVIDUALS)}\n"
            f"  Galeriler: {', '.join(g['dealer_name'] for g in GALLERIES)}"
        )
    finally:
        session.close()

    if args.no_verify:
        return 0

    print("Doğrulama: uygulama ayağa kaldırılıyor (katalog önbelleği ısınıyor)...")
    return 0 if verify_seed(len(listings)) else 1


if __name__ == "__main__":
    raise SystemExit(main())
