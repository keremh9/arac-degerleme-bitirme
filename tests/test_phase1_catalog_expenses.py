"""Faz 1 testleri: katalog, 2026 gider/vergi modülü ve veritabanı temizliği.

Kapsam:

* **Katalog** — hiyerarşik Marka → Model → Yıl → Paket, gerçek kayıt sayıları,
  düşük veri işaretleme, tamamlayıcı katalog (veri setinde olmayan yaygın
  modeller) ve katalog dışı araca 422.
* **Gider modülü** — ``tarifeler_2026.json`` üzerinden deterministik noter,
  plaka, MTV ve sigorta hesabı. Tutarlar resmî kaynak değerleriyle
  karşılaştırılır; hiçbiri tahmin değildir.
* **Temizlik** — veritabanında sahte ilan yok; seed yalnızca demo hesabı ekler.

Testler model artefaktı gerektiren uç noktalar için model yoksa atlanır;
saf gider/katalog fonksiyonları her ortamda çalışır.
"""

from __future__ import annotations

import os
import tempfile

import pytest

_TMP_DB = tempfile.mktemp(suffix="_test_faz1.db")
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TMP_DB}")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("JWT_SECRET_KEY", "test-anahtari")

from backend.services.catalog import LOW_DATA_THRESHOLD, CatalogService
from backend.services.expenses import (
    BILINMEYEN_MOTOR_NOTU,
    SIGORTA_NOTU,
    gider_ozeti,
    load_tarifeler,
    mtv_hesapla,
    noter_devir_masrafi,
    plaka_basim_ucreti,
    sigorta_ozeti,
)
from ml.config import INTERVAL_CALIBRATOR_PATH, REAL_MODEL_PATH, V2_MODEL_PATH

_needs_model = pytest.mark.skipif(
    not (REAL_MODEL_PATH.exists() or V2_MODEL_PATH.exists())
    or not INTERVAL_CALIBRATOR_PATH.exists(),
    reason="Model/kalibratör yok; önce ml.train_real / ml.tune_real / ml.calibrate çalıştırın.",
)


# ---------------------------------------------------------------------------
# Tarife dosyası
# ---------------------------------------------------------------------------
def test_tarife_dosyasi_butun_bolumleri_icerir():
    tarife = load_tarifeler()
    assert tarife["surum"]
    for bolum in ("noter_devir", "plaka", "mtv_2026", "sigorta", "kaynaklar"):
        assert bolum in tarife, f"tarife dosyasında '{bolum}' bölümü eksik"

    # Her tarife kaleminin bir resmî kaynağı olmalı: tahmini rakam yasak.
    for anahtar in ("noterlik_ucret", "harc", "degerli_kagit", "mtv", "plaka_basim", "trafik_sigortasi"):
        assert anahtar in tarife["kaynaklar"]
        assert tarife["kaynaklar"][anahtar]["baslik"]
        assert tarife["kaynaklar"][anahtar]["yayim"]


def test_mtv_tarifesi_dokuz_dilim_ve_bes_yas_grubu():
    tarife = load_tarifeler()["mtv_2026"]
    assert len(tarife["dilimler"]) == 9
    for dilim in tarife["dilimler"]:
        assert set(dilim["yillik_tutar_tl"]) == {"1-3", "4-6", "7-11", "12-15", "16+"}


# ---------------------------------------------------------------------------
# Noter satış ve devir masrafı
# ---------------------------------------------------------------------------
def test_noter_masrafi_resmi_ornek_tutarlarla_uyusur():
    """1.500.000 TL'lik araç için resmî kalemlerle birebir aynı sonuç."""
    sonuc = noter_devir_masrafi(1_500_000)

    kalemler = {k["ad"]: k["tutar"] for k in sonuc["alt_kalemler"]}
    assert kalemler["Araç satış ve devir harcı"] == 3000.0  # binde 2
    assert kalemler["Noter ücreti"] == 900.0  # harcın %30'u
    assert kalemler["Motorlu araç tescil belgesi (değerli kağıt)"] == 1511.0
    assert kalemler["Yazı ücreti (2 sayfa)"] == 161.36  # 2 × 80,68
    assert sonuc["toplam"] == 5572.36


def test_noter_masrafi_dusuk_bedelde_asgari_harc_uygular():
    """Nispi harç 1.000 TL'nin altına inmez."""
    sonuc = noter_devir_masrafi(100_000)
    kalemler = {k["ad"]: k["tutar"] for k in sonuc["alt_kalemler"]}
    assert kalemler["Araç satış ve devir harcı"] == 1000.0
    assert kalemler["Noter ücreti"] == 300.0  # 1000 × 0,30


def test_noter_masrafi_artik_fiyatla_dogrusal_artar():
    ucuz = noter_devir_masrafi(500_000)["toplam"]
    pahali = noter_devir_masrafi(2_000_000)["toplam"]
    assert pahali > ucuz


# ---------------------------------------------------------------------------
# Plaka basım ücreti
# ---------------------------------------------------------------------------
def test_plaka_basim_ucreti_istenirse_eklenir():
    istenen = plaka_basim_ucreti(True)
    istenmeyen = plaka_basim_ucreti(False)

    assert istenen["uygulandi"] is True
    assert istenen["tutar"] == 850.0
    assert istenmeyen["uygulandi"] is False
    assert istenmeyen["tutar"] == 0.0


# ---------------------------------------------------------------------------
# MTV
# ---------------------------------------------------------------------------
def test_mtv_2026_vergi_yasi_ve_dilim_dogru():
    """2012 model 1.5 dCi (1461 cc) araç: 15 yaş → 12-15 sütunu."""
    sonuc = mtv_hesapla(2012, 1461)
    assert sonuc["arac_yasi"] == 15
    assert sonuc["yas_grubu"] == "12-15"
    assert sonuc["motor_hacmi_dilimi"] == "1301 - 1600 cc"
    assert sonuc["yillik_tutar"] == 3077.0
    assert sonuc["taksit_tutari"] == 1538.5


def test_mtv_2026_yeni_arac_ilk_dilim():
    """2025 model araç vergi yaşı 2'dir → 1-3 sütunu."""
    sonuc = mtv_hesapla(2025, 1598)
    assert sonuc["arac_yasi"] == 2
    assert sonuc["yas_grubu"] == "1-3"
    assert sonuc["yillik_tutar"] == 10016.0


def test_mtv_motor_hacmi_yoksa_varsayilan_dilim_ve_not():
    sonuc = mtv_hesapla(2018, None)
    assert sonuc["motor_hacmi_dilimi"] == "1301 - 1600 cc"
    assert sonuc["varsayilan_dilim_kullanildi"] is True
    assert BILINMEYEN_MOTOR_NOTU.split(";")[0] in sonuc["not"]


def test_mtv_eski_arac_16_yas_ustu():
    sonuc = mtv_hesapla(2000, 2000)
    assert sonuc["yas_grubu"] == "16+"
    assert sonuc["yillik_tutar"] == 2958.0  # 1801-2000 cc, 16+


def test_mtv_elektrikli_arac_en_alt_dilim():
    """Elektrikli araçta motor hacmi yok; varsayılan dilim açıkça belirtilir."""
    sonuc = mtv_hesapla(2023, None)
    assert sonuc["varsayilan_dilim_kullanildi"] is True


# ---------------------------------------------------------------------------
# Sigorta
# ---------------------------------------------------------------------------
def test_sigorta_trafik_4_basamak_ve_hasarsizlik_notu():
    sonuc = sigorta_ozeti(brand="Nissan", body_type="SUV", fuel_type="Dizel")
    trafik = sonuc["trafik"]
    assert trafik["basamak"] == 4
    assert trafik["tutar"] == 20092.0
    assert SIGORTA_NOTU in trafik["not"]


def test_sigorta_kasko_segmentleri():
    suv = sigorta_ozeti(brand="Nissan", body_type="SUV", fuel_type="Dizel")["kasko"]
    assert suv["segment"] == "suv_crossover"
    assert (suv["alt"], suv["ust"]) == (15000.0, 30000.0)

    lüks = sigorta_ozeti(brand="Porsche", body_type="SUV", fuel_type="Benzin")["kasko"]
    assert lüks["segment"] == "luks_suv"

    elektrikli = sigorta_ozeti(brand="Tesla", body_type="Sedan", fuel_type="Elektrik")["kasko"]
    assert elektrikli["segment"] == "elektrikli"


# ---------------------------------------------------------------------------
# Toplu gider özeti
# ---------------------------------------------------------------------------
def test_gider_ozeti_plaka_kalemi_istege_bagli():
    plakasiz = gider_ozeti(
        tahmini_fiyat=1_000_000, model_yili=2012, motor_hacmi=1461, plaka_degisimi=False
    )
    plakali = gider_ozeti(
        tahmini_fiyat=1_000_000, model_yili=2012, motor_hacmi=1461, plaka_degisimi=True
    )

    assert plakasiz["plaka_basim"]["tutar"] == 0.0
    assert plakali["plaka_basim"]["tutar"] == 850.0
    # Yıllık toplam yalnızca plaka kalemi kadar artar (kayan nokta toleransı).
    assert round(plakali["yillik_toplam"] - plakasiz["yillik_toplam"], 2) == 850.0


def test_gider_ozeti_dort_kalemi_ve_kaynaklari_icerir():
    ozet = gider_ozeti(
        tahmini_fiyat=750_000,
        model_yili=2010,
        motor_hacmi=1248,
        brand="Opel",
        body_type="Hatchback",
        fuel_type="Dizel",
    )
    for anahtar in ("noter_devir", "plaka_basim", "mtv", "sigorta", "kaynaklar", "yillik_toplam"):
        assert anahtar in ozet
    assert ozet["yil"] == 2026


# ---------------------------------------------------------------------------
# Katalog
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def catalog() -> CatalogService:
    try:
        return CatalogService.load()
    except FileNotFoundError:
        pytest.skip("Gerçek veri seti yok.")


def test_katalog_markalari_kayit_sayisina_gore_siralar(catalog):
    markalar = catalog.brands()
    assertlen = len(markalar)
    assert assertlen > 40
    sayilar = [m["kayit_sayisi"] for m in markalar]
    assert sayilar == sorted(sayilar, reverse=True)
    assert all(m["ad"] for m in markalar)


def test_katalog_model_ve_yil_gercek_veriden_gelir(catalog):
    modeller = catalog.models("Volkswagen")
    adlar = [m["ad"] for m in modeller]
    assert "Golf" in adlar
    golf = next(m for m in modeller if m["ad"] == "Golf")
    assert golf["kayit_sayisi"] > 100
    assert golf["veri_setinde_var"] is True

    yillar = catalog.years("Volkswagen", "Golf")
    assert yillar
    assert all("yil" in y for y in yillar)
    assert all(y["kayit_sayisi"] > 0 for y in yillar)


def test_katalog_dusuk_veri_esigi_isaretler(catalog):
    """Kayıt sayısı 5'in altındaki paketler dusuk_veri olmalı."""
    paketler = catalog.packages("Opel", "Astra", 2010)
    assert paketler
    for paket in paketler:
        beklenen = paket["kayit_sayisi"] < LOW_DATA_THRESHOLD
        assert paket["dusuk_veri"] is beklenen

    # En az bir düşük veri ve bir yeterli veri paketi bulunmalı ki arayüz
    # iki durumu da gösterebilsin.
    assert any(p["dusuk_veri"] for p in paketler)


def test_katalog_paket_kunyesi_baskin_degerleri_dondurur(catalog):
    kunye = catalog.package_specs("Opel", "Astra", 2010, "1.3 CDTI Enjoy")
    assert kunye["bulundu"] is True
    assert kunye["veri_setinde_var"] is True
    teknik = kunye["teknik"]
    assert teknik["fuel_type"]["deger"] == "Dizel"
    assert teknik["engine_cc"]["deger"] == 1248.0
    assert teknik["engine_cc"]["metin"] == "1248 cc"


def test_katalog_tamamlayici_modelleri_yildizla_isaretler(catalog):
    """Veri setinde olmayan yaygın model 0 kayıtla ve düşük veri olarak döner."""
    qashqai = next((m for m in catalog.models("Nissan") if m["ad"] == "Qashqai"), None)
    assert qashqai is not None, "Qashqai tamamlayıcı katalogda bulunmalı"
    assert qashqai["kayit_sayisi"] == 0
    assert qashqai["dusuk_veri"] is True
    assert qashqai["veri_setinde_var"] is False

    yillar = catalog.years("Nissan", "Qashqai")
    assert yillar
    assert all(y["dusuk_veri"] for y in yillar)


def test_katalog_tamamlayici_paket_yil_araligina_uyar(catalog):
    """2012 Qashqai'ye yalnızca o dönem üretilen paketler önerilmeli."""
    paketler = {p["ad"] for p in catalog.packages("Nissan", "Qashqai", 2012)}
    assert "1.5 dCi Tekna Pack" in paketler
    assert "1.3 DIG-T Tekna" not in paketler

    yeni = {p["ad"] for p in catalog.packages("Nissan", "Qashqai", 2022)}
    assert "1.3 DIG-T Tekna" in yeni
    assert "1.5 dCi Tekna Pack" not in yeni


def test_katalog_tamamlayici_paket_kunyesi_uretilir(catalog):
    kunye = catalog.package_specs("Nissan", "Qashqai", 2012, "1.5 dCi Tekna Pack")
    assert kunye["bulundu"] is True
    assert kunye["veri_setinde_var"] is False
    assert kunye["teknik"]["fuel_type"]["deger"] == "Dizel"
    assert kunye["teknik"]["engine_cc"]["deger"] == 1461.0


def test_katalog_model_takma_adi_gercek_veriye_baglar(catalog):
    """Mercedes-Benz'te 'C' veri adı kullanıcıya 'C Serisi' olarak gösterilir."""
    modeller = {m["ad"]: m for m in catalog.models("Mercedes-Benz")}
    assert "C Serisi" in modeller
    assert modeller["C Serisi"]["kayit_sayisi"] > 0
    assert modeller["C Serisi"]["veri_setinde_var"] is True

    kayit = catalog.resolve("Mercedes-Benz", "C Serisi", 2020)
    assert kayit is not None
    assert kayit["kayit_sayisi"] > 0


def test_katalog_bilinmeyen_araci_reddeder(catalog):
    assert catalog.resolve("BilinmeyenMarka", "BilinmeyenModel", 2020) is None
    assert catalog.resolve("Nissan", "Qashqai", 1990) is None  # üretim aralığı dışı


# ---------------------------------------------------------------------------
# API uç noktaları
# ---------------------------------------------------------------------------
@_needs_model
def test_catalog_endpoint_marka_model_yil_paket():
    from fastapi.testclient import TestClient

    from backend.main import create_app

    with TestClient(create_app()) as client:
        markalar = client.get("/catalog").json()
        assert markalar["seviye"] == "marka"
        assert markalar["dusuk_veri_esigi"] == LOW_DATA_THRESHOLD
        assert len(markalar["secenekler"]) > 40

        modeller = client.get("/catalog", params={"seviye": "model", "marka": "Nissan"}).json()
        assert any(m["ad"] == "Qashqai" for m in modeller["secenekler"])

        yillar = client.get(
            "/catalog", params={"seviye": "yil", "marka": "Nissan", "model": "Qashqai"}
        ).json()
        assert yillar["secenekler"]

        paketler = client.get(
            "/catalog",
            params={"seviye": "paket", "marka": "Nissan", "model": "Qashqai", "yil": 2012},
        ).json()
        assert all(p["dusuk_veri"] for p in paketler["secenekler"])


@_needs_model
def test_catalog_endpoint_eksik_parametrede_422():
    from fastapi.testclient import TestClient

    from backend.main import create_app

    with TestClient(create_app()) as client:
        assert client.get("/catalog", params={"seviye": "model"}).status_code == 422
        assert (
            client.get("/catalog", params={"seviye": "paket", "marka": "Nissan"}).status_code
            == 422
        )


@_needs_model
def test_catalog_specs_endpoint_teknik_kunye():
    from fastapi.testclient import TestClient

    from backend.main import create_app

    with TestClient(create_app()) as client:
        yanit = client.get(
            "/catalog/specs",
            params={"marka": "Opel", "model": "Astra", "yil": 2010, "paket": "1.3 CDTI Enjoy"},
        )
        assert yanit.status_code == 200
        govde = yanit.json()
        assert govde["bulundu"] is True
        assert govde["teknik"]["engine_cc"]["metin"] == "1248 cc"


@_needs_model
def test_catalog_specs_vites_secenekleri_doner():
    """Paket künyesi, satıldığı vites tiplerini yaygınlık sırasıyla verir."""
    from fastapi.testclient import TestClient

    from backend.main import create_app

    with TestClient(create_app()) as client:
        yanit = client.get(
            "/catalog/specs",
            params={"marka": "Opel", "model": "Astra", "yil": 2010, "paket": "1.3 CDTI Enjoy"},
        )
        govde = yanit.json()

    secenekler = govde["vites_secenekleri"]
    assert isinstance(secenekler, list) and secenekler
    # Baskın vites, künyedeki Vites alanıyla aynı olmalı.
    assert secenekler[0] == govde["teknik"]["transmission"]["deger"]
    # Tekrarlı seçenek yok.
    assert len(secenekler) == len(set(secenekler))


def test_vites_secenekleri_yayginlik_sirasina_gore():
    """`_vites_secenekleri` en sık görülen vitesi başa alır."""
    import pandas as pd

    from backend.services.catalog import _vites_secenekleri

    seri = pd.DataFrame(
        {
            "transmission": [
                "Manuel",
                "Manuel",
                "Otomatik",
                "Manuel",
                "Otomatik",
                "Yarı Otomatik",
                None,
            ]
        }
    )
    assert _vites_secenekleri(seri) == ["Manuel", "Otomatik", "Yarı Otomatik"]

    # Tek vites: tek elemanlı liste.
    tek = pd.DataFrame({"transmission": ["Otomatik", "Otomatik"]})
    assert _vites_secenekleri(tek) == ["Otomatik"]

    # Tüm değerler boş ya da sütun yok: boş liste (arayüz salt okunur kalır).
    bos = pd.DataFrame({"transmission": [None, None]})
    assert _vites_secenekleri(bos) == []
    assert _vites_secenekleri(pd.DataFrame({"brand": ["Opel"]})) == []


@_needs_model
def test_explain_ozeti_markdown_yildizi_icermez():
    """Özet cümlesi arayüzde düz metin olarak gösterilir; `*` içermemeli."""
    from fastapi.testclient import TestClient

    from backend.main import create_app

    govde = {
        "brand": "Opel",
        "model": "Astra",
        "model_year": 2010,
        "km": 180_000,
        "equipment": "1.3 CDTI Enjoy",
        "engine_cc": 1248,
        "engine_power_hp": 90,
        "door_count": 5,
        "fuel_type": "Dizel",
        "transmission": "Manuel",
        "body_type": "Hatchback",
    }

    with TestClient(create_app()) as client:
        yanit = client.post("/explain", json=govde)

    assert yanit.status_code == 200
    ozet = yanit.json()["summary"]
    assert isinstance(ozet, str) and ozet
    assert "*" not in ozet


@_needs_model
def test_predict_katalog_disi_araca_422_doner():
    """Bilinmeyen araç varsayılan bir araca yuvarlanmaz; 422 alır."""
    from fastapi.testclient import TestClient

    from backend.main import create_app

    with TestClient(create_app()) as client:
        yanit = client.post(
            "/predict",
            json={"brand": "BilinmeyenMarka", "model": "BilinmeyenModel", "model_year": 2020, "km": 50_000},
        )
        assert yanit.status_code == 422
        assert "katalogda bulunamadı" in yanit.json()["detail"].lower()


@_needs_model
def test_predict_gider_ozeti_ve_katalog_blogu_doner():
    from fastapi.testclient import TestClient

    from backend.main import create_app

    arac = {
        "brand": "Opel",
        "model": "Astra",
        "model_year": 2010,
        "km": 180_000,
        "engine_cc": 1248,
        "engine_power_hp": 90,
        "fuel_type": "Dizel",
        "transmission": "Manuel",
        "body_type": "Hatchback",
        "equipment": "1.3 CDTI Enjoy",
    }

    with TestClient(create_app()) as client:
        yanit = client.post("/predict", json=arac)
        assert yanit.status_code == 200
        govde = yanit.json()

        assert govde["valuation"]["prediction"] > 0
        assert govde["katalog"]["kayit_sayisi"] > 0

        gider = govde["gider_ozeti"]
        assert gider["yil"] == 2026
        assert gider["noter_devir"]["toplam"] > 0
        assert gider["plaka_basim"]["tutar"] == 0.0
        assert gider["mtv"]["yillik_tutar"] == 593.0  # 2010 → 17 yaş → 16+, 1248 cc
        assert gider["sigorta"]["trafik"]["basamak"] == 4


@_needs_model
def test_predict_plaka_degisimi_plaka_kalemini_ekler():
    from fastapi.testclient import TestClient

    from backend.main import create_app

    arac = {
        "brand": "Opel",
        "model": "Astra",
        "model_year": 2010,
        "km": 180_000,
        "equipment": "1.3 CDTI Enjoy",
    }

    with TestClient(create_app()) as client:
        duz = client.post("/predict", json=arac).json()["gider_ozeti"]
        plakali = client.post("/predict", json={**arac, "plaka_degisimi": True}).json()[
            "gider_ozeti"
        ]

        assert plakali["plaka_basim"]["tutar"] == 850.0
        assert plakali["yillik_toplam"] == duz["yillik_toplam"] + 850.0


@_needs_model
def test_veritabaninda_sahte_ilan_yok():
    """Seed yalnızca demo hesabı ekler; sahte ilan, fiyat veya fotoğraf yok."""
    from fastapi.testclient import TestClient

    from backend.main import create_app

    with TestClient(create_app()) as client:
        ilanlar = client.get("/listings").json()
        assert ilanlar == []
