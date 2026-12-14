"""2026 gider ve vergi hesaplama servisi.

Bu modülün tek görevi, ``tarifeler_2026.json`` içindeki **resmî 2026
rakamlarını** deterministik biçimde bir aracın kullanımına uygulamaktır.
Hiçbir tutar kod içinde sabit yazılmaz ve hiçbir kalem tahmin edilmez: tüm
oranlar, sabit bedeller ve MTV matrisi JSON dosyasından okunur.

Hesaplanan kalemler:

1. **Noter satış ve devir masrafı** — nispi harç (binde 2, alt sınırı var)
   + noter ücreti (harcın %30'u) + tescil belgesi değerli kağıt bedeli +
   yazı ücreti.
2. **Plaka basım ücreti** — plaka değişikliği istendiğinde eklenen ayrı
   kalem.
3. **2026 yıllık MTV** — aracın vergi yaşı ve motor hacmine göre (I) sayılı
   tarifeden okunur, iki taksit tutarıyla birlikte döner.
4. **Zorunlu trafik sigortası ve kasko** — 4. basamak referans primi ve
   segment bazlı kasko referans bandı; yanında hasarsızlık basamağı notu.

Modül saftır: veritabanına, modele veya ağa erişmez. Aynı girdi her zaman
aynı çıktıyı üretir; bu yüzden birim testleriyle doğrulanabilir.
"""

from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

TARIFE_PATH = Path(__file__).resolve().parent.parent / "data" / "tarifeler_2026.json"

# Motor hacmi boş geldiğinde kullanılan dilim ve kullanıcıya gösterilen not.
BILINMEYEN_MOTOR_NOTU = (
    "Motor hacmi bilgisi pakette bulunamadığı için MTV 1301-1600 cc dilimine "
    "göre hesaplandı; kesin tutar için ruhsattaki motor hacmine bakın."
)

# Sigorta primleri hasarsızlık basamağına ve ile göre değişir; her sigorta
# satırının yanında bu not tekrar edilir.
SIGORTA_NOTU = "Sürücünün hasarsızlık basamağına ve ile göre değişiklik gösterir"


@lru_cache(maxsize=1)
def load_tarifeler() -> dict[str, Any]:
    """Tarife dosyasını süreç ömrü boyunca bir kez okur.

    Dosya yoksa veya bozuksa açık bir hata verilir: gider özeti olmadan
    değerleme yapmak, kullanıcıya eksik bir rapor sunmak olurdu.
    """
    if not TARIFE_PATH.exists():
        raise FileNotFoundError(f"Tarife dosyası bulunamadı: {TARIFE_PATH}")

    with TARIFE_PATH.open(encoding="utf-8") as handle:
        data = json.load(handle)

    logger.info("2026 tarifeleri yüklendi (sürüm %s)", data.get("surum"))
    return data


# ---------------------------------------------------------------------------
# Noter satış ve devir masrafı
# ---------------------------------------------------------------------------
def _round_tl(value: float) -> float:
    """Tutarları kuruş hassasiyetinde, iki ondalığa yuvarlar."""
    return round(float(value) + 1e-9, 2)


def noter_devir_masrafi(tahmini_fiyat: float, tarifeler: dict[str, Any] | None = None) -> dict[str, Any]:
    """Noter satış ve devir masrafını kalem kalem hesaplar (plaka değişimsiz).

    Formül:

    * ``nispi_harc = max(1.000, fiyat * 0,002)``
    * ``noter_ucreti = max(58,82, nispi_harc * 0,30)``
    * ``+ tescil belgesi değerli kağıt bedeli``
    * ``+ yazı ücreti × sayfa sayısı``
    """
    tarife = (tarifeler or load_tarifeler())["noter_devir"]

    fiyat = max(float(tahmini_fiyat), 0.0)
    nispi_harc = max(
        float(tarife["nispi_harc_asgari_tl"]),
        fiyat * float(tarife["nispi_harc_orani"]),
    )
    noter_ucreti = max(
        float(tarife["noter_ucreti_asgari_tl"]),
        nispi_harc * float(tarife["noter_ucreti_harc_orani"]),
    )
    yazi_ucreti = float(tarife["yazi_ucreti_sayfa_tl"]) * int(tarife["varsayilan_sayfa_sayisi"])
    tescil_bedeli = float(tarife["tescil_belgesi_degerli_kagit_tl"])

    toplam = nispi_harc + noter_ucreti + yazi_ucreti + tescil_bedeli

    return {
        "kalem": "Noter satış ve devir masrafı",
        "toplam": _round_tl(toplam),
        "alt_kalemler": [
            {"ad": "Araç satış ve devir harcı", "tutar": _round_tl(nispi_harc), "oran": "binde 2, en az 1.000 TL"},
            {"ad": "Noter ücreti", "tutar": _round_tl(noter_ucreti), "oran": "harcın %30'u, en az 58,82 TL"},
            {"ad": "Motorlu araç tescil belgesi (değerli kağıt)", "tutar": _round_tl(tescil_bedeli), "oran": "sabit bedel"},
            {
                "ad": f"Yazı ücreti ({int(tarife['varsayilan_sayfa_sayisi'])} sayfa)",
                "tutar": _round_tl(yazi_ucreti),
                "oran": "sayfa başına 80,68 TL",
            },
        ],
        "not": str(tarife.get("guvenli_odeme_notu", "")),
    }


def plaka_basim_ucreti(plaka_degisimi: bool, tarifeler: dict[str, Any] | None = None) -> dict[str, Any]:
    """Plaka basım ücretini ayrı kalem olarak döndürür.

    ``plaka_degisimi`` False ise tutar 0'dır ve satır "uygulanmadı" olarak
    işaretlenir; arayüz bu durumda kalemi devre dışı gösterir.
    """
    tarife = (tarifeler or load_tarifeler())["plaka"]
    tutar = float(tarife["basim_ucreti_tl"]) if plaka_degisimi else 0.0

    return {
        "kalem": "Plaka basım ücreti",
        "uygulandi": bool(plaka_degisimi),
        "tutar": _round_tl(tutar),
        "not": str(tarife["aciklama"]),
    }


# ---------------------------------------------------------------------------
# MTV
# ---------------------------------------------------------------------------
def motor_hacmi_dilimi(motor_hacmi: float | None, tarifeler: dict[str, Any] | None = None) -> dict[str, Any]:
    """Motor hacmine karşılık gelen 2026 MTV dilimini bulur."""
    tarife = (tarifeler or load_tarifeler())["mtv_2026"]
    dilimler: list[dict[str, Any]] = tarife["dilimler"]

    if motor_hacmi is None:
        varsayilan = str(tarife["varsayilan_dilim"])
        return next(item for item in dilimler if item["etiket"] == varsayilan)

    cc = float(motor_hacmi)
    for dilim in dilimler:
        if float(dilim["motor_hacmi_min"]) <= cc <= float(dilim["motor_hacmi_max"]):
            return dilim

    # Aralık üstünde kalan (nâdir) değerlerde en üst dilim uygulanır.
    return dilimler[-1]


def _yas_grubu(arac_yasi: int) -> str:
    """MTV tarifesindeki yaş sütununu belirler."""
    if arac_yasi <= 3:
        return "1-3"
    if arac_yasi <= 6:
        return "4-6"
    if arac_yasi <= 11:
        return "7-11"
    if arac_yasi <= 15:
        return "12-15"
    return "16+"


def mtv_hesapla(
    model_yili: float,
    motor_hacmi: float | None,
    tarifeler: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """2026 yıllık MTV tutarını ve iki taksitini hesaplar.

    Vergi yaşı ``2026 - model_yili + 1`` formülüyle bulunur. Motor hacmi
    bilinmiyorsa 1301-1600 cc dilimi kullanılır ve bu durum notta belirtilir.
    """
    tarife = (tarifeler or load_tarifeler())["mtv_2026"]
    referans_yil = int(tarife["referans_yil"])

    arac_yasi = max(referans_yil - int(model_yili) + 1, 1)
    yas_grubu = _yas_grubu(arac_yasi)
    dilim = motor_hacmi_dilimi(motor_hacmi, tarifeler)
    yillik = float(dilim["yillik_tutar_tl"][yas_grubu])

    taksit_sayisi = int(tarife["taksit_sayisi"])
    taksit = _round_tl(yillik / taksit_sayisi)

    notlar = [str(tarife["aciklama"])]
    if motor_hacmi is None:
        notlar.insert(0, BILINMEYEN_MOTOR_NOTU)

    return {
        "kalem": "2026 yıllık MTV",
        "yillik_tutar": _round_tl(yillik),
        "taksit_sayisi": taksit_sayisi,
        "taksit_tutari": taksit,
        "arac_yasi": arac_yasi,
        "yas_grubu": yas_grubu,
        "motor_hacmi_dilimi": str(dilim["etiket"]),
        "varsayilan_dilim_kullanildi": motor_hacmi is None,
        "not": " ".join(notlar),
    }


# ---------------------------------------------------------------------------
# Sigorta
# ---------------------------------------------------------------------------
def _kasko_segmenti(
    fuel_type: str | None,
    body_type: str | None,
    brand: str | None,
    esleme: dict[str, list[str]],
) -> str:
    """Araç için kasko referans bandını seçen segment anahtarını belirler."""
    if fuel_type and fuel_type in esleme["elektrikli_yakit"]:
        return "elektrikli"

    if brand and brand in esleme["luks_marka"]:
        # Lüks SUV ayrı, lüks sedan/hatchback "premium" bandındadır.
        if body_type and body_type in esleme["suv_kasa"]:
            return "luks_suv"
        return "premium"

    if body_type and body_type in esleme["suv_kasa"]:
        return "suv_crossover"
    if body_type and body_type in esleme["kucuk_binek_kasa"]:
        return "kucuk_binek"
    return "c_segment"


def sigorta_ozeti(
    *,
    brand: str | None,
    body_type: str | None,
    fuel_type: str | None,
    tarifeler: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Zorunlu trafik sigortası ve kasko referans aralığını döndürür.

    Trafik sigortası 4. basamak (hasarsız yeni poliçe başlangıcı) azami
    primidir; kasko ise segment bazlı piyasa bandıdır. İkisi de kesin teklif
    değildir ve bu yüzden yanlarında standart not döner.
    """
    tarife = (tarifeler or load_tarifeler())["sigorta"]
    trafik = tarife["trafik"]
    kasko = tarife["kasko"]

    basamak = int(trafik["referans_basamak"])
    trafik_prim = float(trafik["basamak_azami_prim_tl"][str(basamak)])

    segment = _kasko_segmenti(fuel_type, body_type, brand, tarife["segment_esleme"])
    alt, ust = kasko["segment_bant_tl"][segment]

    return {
        "trafik": {
            "kalem": f"Zorunlu trafik sigortası ({basamak}. basamak)",
            "basamak": basamak,
            "il": str(trafik["referans_il"]),
            "tutar": _round_tl(trafik_prim),
            "not": SIGORTA_NOTU,
        },
        "kasko": {
            "kalem": "Kasko (isteğe bağlı)",
            "segment": segment,
            "alt": _round_tl(alt),
            "ust": _round_tl(ust),
            "not": SIGORTA_NOTU,
        },
    }


# ---------------------------------------------------------------------------
# Toplu özet
# ---------------------------------------------------------------------------
def gider_ozeti(
    *,
    tahmini_fiyat: float,
    model_yili: float,
    motor_hacmi: float | None,
    brand: str | None = None,
    body_type: str | None = None,
    fuel_type: str | None = None,
    plaka_degisimi: bool = False,
    tarifeler: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Bir araç için 2026 gider ve vergi özetinin tamamını üretir.

    Tek çağrıda dört kalem hesaplanır ve tekrar eden notlar bir kez toplanır;
    böylece arayüz tek bir JSON nesnesiyle tablo kurabilir.
    """
    tarife = tarifeler or load_tarifeler()

    noter = noter_devir_masrafi(tahmini_fiyat, tarife)
    plaka = plaka_basim_ucreti(plaka_degisimi, tarife)
    mtv = mtv_hesapla(model_yili, motor_hacmi, tarife)
    sigorta = sigorta_ozeti(
        brand=brand,
        body_type=body_type,
        fuel_type=fuel_type,
        tarifeler=tarife,
    )

    return {
        "yil": 2026,
        "surum": str(tarife["surum"]),
        "noter_devir": noter,
        "plaka_basim": plaka,
        # Yıllık toplam: noter + (istenirse) plaka + MTV. Sigorta kalemleri
        # değişken olduğu için toplama dahil edilmez.
        "yillik_toplam": _round_tl(noter["toplam"] + plaka["tutar"] + mtv["yillik_tutar"]),
        "mtv": mtv,
        "sigorta": sigorta,
        "kaynaklar": tarife["kaynaklar"],
    }
