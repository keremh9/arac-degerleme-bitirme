"""İlan fotoğrafları: doğrulama, diske kaydetme ve URL yardımcıları.

Bu modül fotoğraf akışının tek yeridir:

* **Doğrulama** — yalnızca JPEG, PNG ve WebP kabul edilir; tür, dosya
  uzantısına değil dosyanın ilk baytlarındaki imzaya (magic bytes) göre
  belirlenir. Böylece ``.jpg`` uzantılı bir metin dosyası geçemez.
* **Kaydetme** — her dosya çakışmayan bir UUID adıyla diske yazılır;
  kullanıcının gönderdiği dosya adı hiçbir zaman yola girmez (yol geçişi /
  path traversal imkânsız).
* **Temizlik** — bir ilan silindiğinde ona bağlı fotoğraflar da diskten
  kaldırılır.

Klasör yolu ayarlardan (``UPLOADS_DIR``) okunur; testler geçici bir klasöre
yönlendirebilsin diye sabit değildir.
"""

from __future__ import annotations

import json
import logging
import uuid
from pathlib import Path
from typing import Any, Iterable

from backend.config import get_settings

logger = logging.getLogger(__name__)

# Ürün kuralı: bir ilanda en az 1, en fazla 5 fotoğraf; her biri en fazla 5 MB.
MAX_PHOTOS = 5
MAX_PHOTO_BYTES = 5 * 1024 * 1024

# Dosya türü imzaları: (bayt öneki, uzantı). WebP ayrıca ele alınır (aşağıda).
_SIGNATURES: list[tuple[bytes, str]] = [
    (b"\xff\xd8\xff", "jpg"),  # JPEG
    (b"\x89PNG\r\n\x1a\n", "png"),  # PNG
]

# Tarayıcıya dönen URL öneki. Statik sunum ``/uploads`` altına bağlanır.
UPLOAD_URL_PREFIX = "/uploads/listings"

# Demo ilan fotoğrafları: `scripts/seed_demo_listings.py` tarafından
# `backend/uploads/demo/` klasörüne indirilen paylaşılan görseller.
# Birden çok demo ilanı aynı görseli gösterebildiği için **silinmezler**;
# yalnızca okuma/doğrulama listesine kabul edilir (düzenleme formu mevcut
# URL'leri geri gönderebilir).
DEMO_URL_PREFIX = "/uploads/demo"

# Galeri logoları ayrı klasöre yazılır: ilan fotoğraflarıyla karışmaz ve
# ilan silme temizliği logolara dokunmaz.
LOGO_URL_PREFIX = "/uploads/logos"
MAX_LOGO_BYTES = 2 * 1024 * 1024

ALLOWED_LABELS = "JPG, PNG veya WebP"


def uploads_root() -> Path:
    """Yüklenen dosyaların kök klasörünü döndürür ve gerekirse oluşturur."""
    root = Path(get_settings().uploads_dir)
    (root / "listings").mkdir(parents=True, exist_ok=True)
    return root


def listings_dir() -> Path:
    """İlan fotoğraflarının klasörü."""
    return uploads_root() / "listings"


def logos_dir() -> Path:
    """Galeri logolarının klasörü."""
    path = uploads_root() / "logos"
    path.mkdir(parents=True, exist_ok=True)
    return path


def demo_dir() -> Path:
    """Demo ilan fotoğraflarının klasörü."""
    path = uploads_root() / "demo"
    path.mkdir(parents=True, exist_ok=True)
    return path


def is_demo_url(url: str | None) -> bool:
    """URL demo klasöründeki paylaşılan bir görseli mi işaret ediyor?"""
    return isinstance(url, str) and url.startswith(f"{DEMO_URL_PREFIX}/")


def sniff_extension(data: bytes) -> str | None:
    """Dosyanın ilk baytlarından uzantıyı bulur; tanınmıyorsa ``None``.

    Uzantı istemciden gelen dosya adından **değil**, içerikten türetilir.
    """
    for signature, extension in _SIGNATURES:
        if data.startswith(signature):
            return extension
    # WebP: "RIFF" <4 bayt boyut> "WEBP"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def save_photo(data: bytes, extension: str) -> str:
    """Baytları diske yazar ve istemciye dönecek URL'yi üretir."""
    filename = f"{uuid.uuid4().hex}.{extension}"
    path = listings_dir() / filename
    path.write_bytes(data)
    return f"{UPLOAD_URL_PREFIX}/{filename}"


def resolve_local_path(url: str) -> Path | None:
    """``/uploads/listings/<ad>`` veya ``/uploads/demo/<ad>`` URL'sini disk yoluna çevirir.

    Klasör dışına çıkan (``..``, alt klasör) veya bu önekleri taşımayan
    değerler için ``None`` döner; böylece yalnızca kendi ürettiğimiz
    dosyalara dokunulur. Demo öneki okuma/doğrulama içindir; silme işlemi
    (``delete_photos``) ona dokunmaz.
    """
    if not isinstance(url, str):
        return None
    if url.startswith(f"{UPLOAD_URL_PREFIX}/"):
        folder = listings_dir()
        prefix = UPLOAD_URL_PREFIX
    elif url.startswith(f"{DEMO_URL_PREFIX}/"):
        folder = demo_dir()
        prefix = DEMO_URL_PREFIX
    else:
        return None
    name = url[len(prefix) + 1 :]
    if "/" in name or "\\" in name or name in {"", ".", ".."}:
        return None
    return folder / name


def delete_photos(urls: Iterable[str]) -> int:
    """Verilen URL'lere ait fotoğrafları diskten siler; silinen sayısını döndürür.

    Dosya zaten yoksa sessizce atlanır (idempotent). Demo görselleri
    paylaşılan olduğu için atlanır: bir demo ilanı silindiğinde diğer demo
    ilanların fotoğrafları kırılmamalıdır.
    """
    removed = 0
    for url in urls:
        if is_demo_url(url):
            continue
        path = resolve_local_path(url)
        if path is None:
            continue
        try:
            path.unlink(missing_ok=True)
            removed += 1
        except OSError:
            logger.warning("Fotoğraf silinemedi: %s", path)
    return removed


def clean_photo_urls(urls: Iterable[str] | None) -> list[str]:
    """İstemciden gelen fotoğraf URL listesini doğrular ve sadeleştirir.

    Yalnızca bu uygulamanın ürettiği ``/uploads/listings/<ad>`` yolları kabul
    edilir: istemci başka bir adres (dış bağlantı, ``javascript:`` vb.)
    yazamaz. Tekrarlar atılır, sıra korunur ve liste en fazla
    ``MAX_PHOTOS`` elemana indirilir.
    """
    if not urls:
        return []

    cleaned: list[str] = []
    for raw in urls:
        if not isinstance(raw, str):
            raise ValueError("Fotoğraf adresleri metin olmalı.")
        url = raw.strip()
        if not url:
            continue
        if resolve_local_path(url) is None:
            raise ValueError(
                "Geçersiz fotoğraf adresi. Fotoğraflar /listings/upload-photos "
                "uç noktasıyla yüklenmelidir."
            )
        if url not in cleaned:
            cleaned.append(url)

    if len(cleaned) > MAX_PHOTOS:
        raise ValueError(f"En fazla {MAX_PHOTOS} fotoğraf eklenebilir.")
    return cleaned


# ---------------------------------------------------------------------------
# Galeri logosu (Faz 3)
# ---------------------------------------------------------------------------
def save_logo(data: bytes, extension: str) -> str:
    """Logo baytlarını diske yazar ve URL'sini döndürür."""
    filename = f"{uuid.uuid4().hex}.{extension}"
    path = logos_dir() / filename
    path.write_bytes(data)
    return f"{LOGO_URL_PREFIX}/{filename}"


def resolve_logo_path(url: str) -> Path | None:
    """``/uploads/logos/<ad>`` URL'sini disk yoluna çevirir.

    Klasör dışına çıkan değerler için ``None`` döner; yalnızca kendi
    ürettiğimiz dosyalar silinir.
    """
    if not isinstance(url, str) or not url.startswith(f"{LOGO_URL_PREFIX}/"):
        return None
    name = url[len(LOGO_URL_PREFIX) + 1 :]
    if "/" in name or "\\" in name or name in {"", ".", ".."}:
        return None
    return logos_dir() / name


def delete_logo(url: str | None) -> bool:
    """Eski logoyu diskten siler (varsa). Değiştirme sırasında çağrılır."""
    if not url:
        return False
    path = resolve_logo_path(url)
    if path is None:
        return False
    try:
        path.unlink(missing_ok=True)
        return True
    except OSError:
        logger.warning("Logo silinemedi: %s", path)
        return False


def dumps_urls(urls: Iterable[str] | None) -> str | None:
    """URL listesini veritabanında saklanacak JSON metnine çevirir."""
    items = [url for url in (urls or []) if url]
    return json.dumps(items, ensure_ascii=False) if items else None


def loads_urls(value: Any) -> list[str]:
    """Veritabanındaki JSON metnini URL listesine çevirir.

    Bozuk veya boş kayıtlar uygulamayı düşürmez; boş liste döner.
    """
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value if item]
    if not isinstance(value, str) or not value.strip():
        return []
    try:
        parsed = json.loads(value)
    except (ValueError, TypeError):
        logger.warning("Bozuk photo_urls kaydı okunamadı; boş liste kullanıldı.")
        return []
    if not isinstance(parsed, list):
        return []
    return [str(item) for item in parsed if item]
