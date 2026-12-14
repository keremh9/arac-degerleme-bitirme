"""Satıcı gizliliği yardımcıları: ad maskeleme ve telefon normalizasyonu.

Neden ayrı bir modül? Aynı kurallar hem şemalarda (kayıt/güncelleme
doğrulaması) hem de ilan yanıtlarında (vitrin ve detay) geçerli olmalı.
Kurallar tek yerde durmazsa iki uç nokta zamanla farklı davranır ve
gizlilik sözü sessizce bozulur.

**Değişmez kural:** İlan yanıtlarında hiçbir zaman satıcının e-posta adresi
veya tam soyadı yer almaz. Vitrin ve detay yalnızca maskelenmiş adı
(``Kerem H.``) taşır; telefon numarası ise yalnızca satıcı açıkça izin
verdiyse eklenir.
"""

from __future__ import annotations

# Telefon alanına yazılabilecek ayırıcılar (boşluk, tire, nokta, parantez).
_PHONE_SEPARATORS = " \t-()./"

# Görünen maskelenmiş ad: ad + soyadın yalnızca ilk harfi.
_MASK_PLACEHOLDER = "Satıcı"


def clean_phone(value: str | None) -> str | None:
    """Telefonu ``0XXXXXXXXXX`` biçimine getirir; boş/geçersizse hata verir.

    Kabul edilen girdiler: ``0532 123 45 67``, ``0532-123-4567``,
    ``+90 532 123 45 67``, ``(0532) 123 45 67``. Sonuç her zaman 11 haneli
    ve ``0`` ile başlar. Boş metin ``None`` (numarayı sil) sayılır.

    Geçersiz girdi **sessizce** kırpılmaz: kullanıcı eksik numarayla
    yayımladığını sanmasın diye açık hata verilir.
    """
    if value is None:
        return None

    text = value.strip()
    if not text:
        return None

    digits = "".join(char for char in text if char.isdigit())

    # "+90 532 ..." → "90532..."; ülke kodu atılır. Ardından baştaki 0
    # kuralı ayrıca uygulanır (iki dönüşüm sırayla gerekebilir).
    if len(digits) == 12 and digits.startswith("90"):
        digits = digits[2:]

    # "532 123 45 67" (baştaki 0 unutulmuş) → "0532 123 45 67"
    if len(digits) == 10 and digits.startswith("5"):
        digits = "0" + digits

    if len(digits) != 11 or not digits.startswith("0"):
        raise ValueError(
            "Telefon numarası 11 haneli olmalı ve 0 ile başlamalı "
            "(örn. 0532 123 45 67)."
        )

    if not digits[1] == "5":
        raise ValueError("Telefon numarası 5 ile başlayan bir cep telefonu olmalı.")

    return digits


def phone_display(phone: str | None) -> str | None:
    """``05321234567`` → ``0532 123 45 67``. Boşsa ``None``."""
    digits = (phone or "").strip()
    if len(digits) != 11 or not digits.isdigit():
        return phone or None
    return f"{digits[:4]} {digits[4:7]} {digits[7:9]} {digits[9:]}"


def phone_tel_uri(phone: str | None) -> str | None:
    """``05321234567`` → ``tel:+905321234567`` (uluslararası biçim)."""
    digits = (phone or "").strip()
    if len(digits) != 11 or not digits.isdigit():
        return None
    return f"tel:+90{digits[1:]}"


def mask_name(full_name: str | None) -> str:
    """``Kerem Hakan`` → ``Kerem H.``

    Ad tam, soyad yalnızca ilk harf. Tek kelime verilmişse (yalnızca ad)
    olduğu gibi döner; hiç ad yoksa yer tutucu metin kullanılır — e-posta
    adresi asla geri düşülen değer **değildir**.
    """
    text = (full_name or "").strip()
    if not text:
        return _MASK_PLACEHOLDER

    parts = text.split()
    if len(parts) == 1:
        return parts[0]

    first = parts[0]
    surname_initial = parts[-1][0].upper()
    return f"{first} {surname_initial}."
