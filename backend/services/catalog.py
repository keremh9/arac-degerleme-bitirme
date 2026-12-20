"""Hiyerarşik araç kataloğu: gerçek veri setinden Marka → Model → Yıl → Paket.

Katalog iki kaynaktan beslenir:

* **Gerçek veri seti** (197.873 kayıt) — marka, model, yıl ve paket düğümleri
  veri setindeki **gerçek kombinasyonlardan** ve gerçek kayıt sayılarından
  üretilir. Modelin gördüğü her araç buradadır.
* **Tamamlayıcı katalog** (``ek_katalog.json``) — veri setinde hiç kaydı
  olmayan, ancak Türkiye pazarında yaygın modeller (örn. Nissan Qashqai).
  Bunlar kullanıcının aracını listede bulabilmesi için eklenir; **kayıt
  sayısı 0 olduğu için** ``dusuk_veri: true`` ve ``veri_setinde_yok: true``
  ile işaretlenir, arayüzde yıldızlı ve gri gösterilir. Paket künyeleri
  üretici verisidir; model tahmini bu araçlarda imputer ortalamasına dayanır.

Veri setindeki model adları ile pazarda yaygın adlar bazen farklıdır
(Mercedes-Benz'te ``C`` ↔ ``C Serisi``). ``takma_adlar`` eşlemesi bu
durumları gerçek veriye bağlar; böylece kullanıcı tanıdık adı görür ama
tahmin gerçek kayıtlara dayanır.

Her düğüm veri setindeki **gerçek kayıt sayısını** taşır. Kayıt sayısı
``LOW_DATA_THRESHOLD`` altında (veya 0) olan seçenekler ``dusuk_veri``
olarak işaretlenir.
"""

from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

# Bu sayının altındaki paketler "düşük veri" sayılır. Eşik iş kuralıdır:
# 5'ten az örnekle eğitilen hedef kodlama güvenilir değildir ve model bu
# paketlerde sapabilir.
LOW_DATA_THRESHOLD = 5

EK_KATALOG_PATH = Path(__file__).resolve().parent.parent / "data" / "ek_katalog.json"

# Teknik künye alanlarının paketten dönen baskın değerleri.
TEKNIK_ALANLAR = {
    "fuel_type": "Yakıt",
    "transmission": "Vites",
    "body_type": "Kasa",
    "engine_cc": "Motor hacmi",
    "drive_type": "Çekiş",
    "engine_power_hp": "Motor gücü",
    "door_count": "Kapı sayısı",
}


def _text(value: Any) -> str | None:
    """Değeri temiz metne çevirir; boş/NaN değerler ``None`` olur."""
    if value is None:
        return None
    if isinstance(value, float) and np.isnan(value):
        return None
    text = str(value).strip()
    return text or None


def _number(value: Any) -> float | None:
    """Değeri sayıya çevirir; NaN ``None`` olur."""
    if value is None:
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return None if np.isnan(result) else result


def _dominant(series: pd.Series) -> Any:
    """Bir gruptaki en sık değeri döndürür (eşitlikte ilk görülen)."""
    clean = series.dropna()
    if clean.empty:
        return None
    modes = clean.mode(dropna=True)
    return modes.iloc[0] if not modes.empty else clean.iloc[0]


def _vites_secenekleri(selection: pd.DataFrame) -> list[str]:
    """Bir paketin veri setinde satıldığı vites tiplerini, yaygınlık sırasıyla.

    Aynı donanım paketi hem manuel hem otomatik satılmış olabilir (örn. bir
    paket iki şanzımanla sunulmuşsa). Arayüz bu listeden seçim düğmeleri
    üretir ve kullanıcı seçimini tahmine yollar. Liste boşsa (sütun yok ya da
    tüm değerler eksik) vites alanı arayüzde salt okunur kalır.
    """
    if "transmission" not in selection.columns:
        return []
    counts = selection["transmission"].dropna().astype(str).str.strip()
    counts = counts[counts != ""]
    if counts.empty:
        return []
    # value_counts zaten azalan sırada döner; eşitlikte alfabetik sıra
    # uygulanır ki sonuç deterministik kalsın.
    frequencies = counts.value_counts()
    ordered = sorted(frequencies.items(), key=lambda item: (-item[1], item[0]))
    return [name for name, _count in ordered]


def load_ek_katalog() -> dict[str, Any]:
    """Tamamlayıcı katalog dosyasını okur. Dosya yoksa boş yapı döner."""
    if not EK_KATALOG_PATH.exists():
        logger.warning("Tamamlayıcı katalog bulunamadı: %s", EK_KATALOG_PATH)
        return {"takma_adlar": {}, "modeller": []}
    with EK_KATALOG_PATH.open(encoding="utf-8") as handle:
        return json.load(handle)


class CatalogService:
    """Veri seti + tamamlayıcı katalog üzerinde hiyerarşik katalog sorguları."""

    def __init__(self, frame: pd.DataFrame, ek: dict[str, Any] | None = None) -> None:
        self.frame = frame
        self._ek = ek if ek is not None else load_ek_katalog()
        self._paket_etiketi = "Standart"

        # --- Takma ad eşlemeleri -----------------------------------------
        # Gösterilen ad → veri setindeki ad. Ters eşleme de tutulur.
        self._takma_adlar: dict[tuple[str, str], str] = {}
        self._ters_adlar: dict[tuple[str, str], str] = {}
        for marka, models in self._ek.get("takma_adlar", {}).items():
            for gorunen, gercek in models.items():
                self._takma_adlar[(marka, gorunen)] = gercek
                self._ters_adlar[(marka, gercek)] = gorunen

        # Belirli markalarda tek harfli sınıf adları (C, E, A…) pazarda
        # "C Serisi" olarak anılır. Yalnızca listede sayılan kısa adlara
        # son ek uygulanır; CLA, CLS, C4 gibi modeller bozulmaz.
        self._son_ek: dict[str, list[str]] = self._ek.get("takma_ad_son_eki", {})

        working = frame[["brand", "model", "model_year", "equipment"]].copy()
        working["equipment"] = working["equipment"].astype(object)
        working["paket"] = [
            _text(value) or self._paket_etiketi for value in working["equipment"]
        ]

        # Düğüm kayıt sayıları tek geçişte önceden hesaplanır.
        self._brand_counts: dict[Any, int] = working.groupby("brand").size().to_dict()
        self._model_counts: dict[Any, int] = working.groupby(["brand", "model"]).size().to_dict()
        self._year_counts: dict[Any, int] = (
            working.groupby(["brand", "model", "model_year"]).size().to_dict()
        )
        self._package_counts: dict[Any, int] = (
            working.groupby(["brand", "model", "model_year", "paket"]).size().to_dict()
        )
        self._years: dict[Any, list[int]] = (
            working.groupby(["brand", "model"])["model_year"]
            .apply(lambda values: sorted({int(year) for year in values.dropna()}))
            .to_dict()
        )

        logger.info(
            "Katalog hazır: %d marka, %d marka-model, %d paket, %d ek model",
            len(self._brand_counts),
            len(self._model_counts),
            len(self._package_counts),
            len(self._ek.get("modeller", [])),
        )

    # -- Yükleme -----------------------------------------------------------
    @classmethod
    def load(cls) -> CatalogService:
        """Kataloğu modelle aynı temizlenmiş veri üzerinden kurar."""
        from ml.data_adapter import load_real_dataset

        frame, _report = load_real_dataset()
        return cls(frame)

    # -- Ad çevirisi -------------------------------------------------------
    def _gosterim_adi(self, brand: str, model: str) -> str:
        """Veri seti adını kullanıcıya tanıdık adla değiştirir (varsa)."""
        mapped = self._ters_adlar.get((brand, model))
        if mapped is not None:
            return mapped
        if model in self._son_ek.get(brand, []):
            return f"{model} Serisi"
        return model

    def _veri_adi(self, brand: str, model: str) -> str:
        """Gösterilen adı veri setindeki karşılığına çevirir (varsa)."""
        mapped = self._takma_adlar.get((brand, model))
        if mapped is not None:
            return mapped

        # "C Serisi" gibi son ekli adları kısa veri adına indirger; ancak
        # yalnızca o markanın kısa ad listesinde varsa.
        if model.endswith(" Serisi"):
            kisa = model[: -len(" Serisi")]
            if kisa in self._son_ek.get(brand, []):
                return kisa
        return model

    # -- Seviye 1: marka ---------------------------------------------------
    def brands(self) -> list[dict[str, Any]]:
        """Kayıt sayısına göre azalan sırada markalar."""
        items = [
            {
                "ad": str(brand),
                "kayit_sayisi": int(count),
                "dusuk_veri": int(count) < LOW_DATA_THRESHOLD,
            }
            for brand, count in self._brand_counts.items()
            if brand is not None
        ]
        return sorted(items, key=lambda item: (-item["kayit_sayisi"], item["ad"]))

    # -- Seviye 2: model ---------------------------------------------------
    def models(self, brand: str) -> list[dict[str, Any]]:
        """Bir markanın modelleri: gerçek modeller + tamamlayıcı katalog.

        Veri setindeki bir model adı pazarda başka bir adla anılıyorsa (örn.
        ``C`` → ``C Serisi``) kullanıcıya görünen ad gösterilir; kayıt sayısı
        gerçek veriden gelir. Tamamlayıcı katalogdaki bir model veri setinde
        zaten varsa iki kez listelenmez.
        """
        items: list[dict[str, Any]] = []
        gorunen_adlar: set[str] = set()

        for (candidate_brand, model), count in self._model_counts.items():
            if candidate_brand != brand or model is None:
                continue
            ad = self._gosterim_adi(str(brand), str(model))
            gorunen_adlar.add(ad)
            items.append(
                {
                    "ad": ad,
                    "kayit_sayisi": int(count),
                    "dusuk_veri": int(count) < LOW_DATA_THRESHOLD,
                    "veri_setinde_var": True,
                }
            )

        for model_spec in self._ek.get("modeller", []):
            if model_spec.get("marka") != brand:
                continue
            ad = str(model_spec["model"])
            if ad in gorunen_adlar:
                continue
            gorunen_adlar.add(ad)
            items.append(
                {
                    "ad": ad,
                    "kayit_sayisi": 0,
                    "dusuk_veri": True,
                    "veri_setinde_var": False,
                }
            )

        # Sıralama: veri setindeki kayıt sayısı (azalan), sonra ad. Veri
        # setinde hiç kaydı olmayan tamamlayıcı modeller 0 kayıtla sona düşer;
        # eşitlikte alfabetik sıra uygulanır ki liste deterministik kalsın.
        return sorted(
            items,
            key=lambda item: (
                -item["kayit_sayisi"],
                not item["veri_setinde_var"],
                item["ad"],
            ),
        )

    # -- Seviye 3: yıl -----------------------------------------------------
    def years(self, brand: str, model: str) -> list[dict[str, Any]]:
        """Bir marka-model çiftinin veri setindeki gerçek model yılları.

        Model veri setinde yoksa (tamamlayıcı katalog) üretici yıl aralığı
        kullanılır ve tüm yıllar ``dusuk_veri: true`` işaretlenir.
        """
        veri_model = self._veri_adi(brand, model)
        raw_years = self._years.get((brand, veri_model))

        if raw_years is not None:
            items = [
                {
                    "ad": str(year),
                    "yil": int(year),
                    "kayit_sayisi": int(self._year_counts.get((brand, veri_model, year), 0)),
                }
                for year in raw_years
            ]
            items.sort(key=lambda item: item["yil"], reverse=True)
            for item in items:
                item["dusuk_veri"] = item["kayit_sayisi"] < LOW_DATA_THRESHOLD
            return items

        spec = self._ek_model(brand, model)
        if spec is None:
            return []

        ilk = int(spec.get("ilk_yil", 2010))
        son = int(spec.get("son_yil", 2026))
        return [
            {"ad": str(year), "yil": year, "kayit_sayisi": 0, "dusuk_veri": True}
            for year in range(son, ilk - 1, -1)
        ]

    # -- Seviye 4: paket ---------------------------------------------------
    def packages(self, brand: str, model: str, year: int) -> list[dict[str, Any]]:
        """Bir marka-model-yıl üçlüsünün donanım paketleri."""
        veri_model = self._veri_adi(brand, model)

        items = [
            {
                "ad": str(paket),
                "kayit_sayisi": int(count),
                "dusuk_veri": int(count) < LOW_DATA_THRESHOLD,
                "veri_setinde_var": True,
            }
            for (candidate_brand, candidate_model, candidate_year, paket), count
            in self._package_counts.items()
            if candidate_brand == brand
            and candidate_model == veri_model
            and int(candidate_year) == int(year)
        ]

        if items:
            return sorted(items, key=lambda item: (-item["kayit_sayisi"], item["ad"]))

        # Veri setinde bu yıl için kayıt yok: tamamlayıcı katalog paketleri.
        # Yalnızca o paket üretimde kaldığı yıl aralığındaysa listelenir;
        # 2012 model bir Qashqai'ye 2021'de çıkan motor teklif edilmez.
        spec = self._ek_model(brand, model)
        if spec is None:
            return []

        return sorted(
            [
                {
                    "ad": str(paket["ad"]),
                    "kayit_sayisi": 0,
                    "dusuk_veri": True,
                    "veri_setinde_var": False,
                }
                for paket in spec.get("paketler", [])
                if self._paket_yila_uygun(paket, year)
            ],
            key=lambda item: item["ad"],
        )

    def all_packages(self, brand: str, model: str) -> list[dict[str, Any]]:
        """Bir marka-modelin **tüm yıllardaki** paketleri (yıl aralığından bağımsız).

        İlan filtresindeki bağımlı Marka → Model → Paket seçimi yıl sormaz;
        bir ilanın paketi hangi model yılında satıldığından bağımsız olarak
        bu listeden seçilebilmelidir. Aynı paket adı birden çok yılda
        geçiyorsa **tek satırda** birleştirilir; kayıt sayıları toplanır,
        ``dusuk_veri`` toplam sayıya göre yeniden hesaplanır.
        """
        veri_model = self._veri_adi(brand, model)
        toplam: dict[str, int] = {}
        for (candidate_brand, candidate_model, _year, paket), count in self._package_counts.items():
            if candidate_brand == brand and candidate_model == veri_model:
                ad = str(paket)
                toplam[ad] = toplam.get(ad, 0) + int(count)

        if toplam:
            items = [
                {
                    "ad": ad,
                    "kayit_sayisi": count,
                    "dusuk_veri": count < LOW_DATA_THRESHOLD,
                    "veri_setinde_var": True,
                }
                for ad, count in toplam.items()
            ]
            return sorted(items, key=lambda item: (-item["kayit_sayisi"], item["ad"]))

        # Veri setinde hiç kayıt yok: tamamlayıcı katalog paketleri.
        spec = self._ek_model(brand, model)
        if spec is None:
            return []
        return sorted(
            [
                {
                    "ad": str(paket["ad"]),
                    "kayit_sayisi": 0,
                    "dusuk_veri": True,
                    "veri_setinde_var": False,
                }
                for paket in spec.get("paketler", [])
            ],
            key=lambda item: item["ad"],
        )

    @staticmethod
    def _paket_yila_uygun(paket: dict[str, Any], year: int) -> bool:
        """Tamamlayıcı katalog paketi verilen model yılında geçerli mi?"""
        ilk = int(paket.get("ilk_yil", 1900))
        son = int(paket.get("son_yil", 2100))
        return ilk <= int(year) <= son

    # -- Paket künyesi -----------------------------------------------------
    def package_specs(self, brand: str, model: str, year: int, paket: str) -> dict[str, Any]:
        """Seçilen paketin teknik künyesini döndürür.

        Gerçek kayıt varsa her alan için **en sık görülen** değer alınır (aynı
        paket farklı motor seçenekleriyle satılmış olabilir). Kayıt yoksa
        tamamlayıcı katalogdaki üretici künyesi kullanılır ve
        ``veri_setinde_var: false`` döner.
        """
        veri_model = self._veri_adi(brand, model)

        selection = self.frame[
            (self.frame["brand"] == brand)
            & (self.frame["model"] == veri_model)
            & (self.frame["model_year"].astype(float) == float(year))
        ]
        selection = selection[
            [
                (_text(value) or self._paket_etiketi) == paket
                for value in selection["equipment"]
            ]
        ]

        if not selection.empty:
            teknik: dict[str, Any] = {}
            for column, label in TEKNIK_ALANLAR.items():
                if column not in selection.columns:
                    continue
                value = _dominant(selection[column])
                teknik[column] = self._teknik_kaydi(column, label, value)
            return {
                "bulundu": True,
                "veri_setinde_var": True,
                "kayit_sayisi": int(len(selection)),
                "dusuk_veri": int(len(selection)) < LOW_DATA_THRESHOLD,
                "teknik": teknik,
                "vites_secenekleri": _vites_secenekleri(selection),
            }

        spec = self._ek_model(brand, model)
        if spec is not None:
            for paket_spec in spec.get("paketler", []):
                if str(paket_spec.get("ad")) != paket:
                    continue
                teknik = {
                    column: self._teknik_kaydi(column, label, paket_spec.get(column))
                    for column, label in TEKNIK_ALANLAR.items()
                }
                tek_vites = _text(paket_spec.get("transmission"))
                return {
                    "bulundu": True,
                    "veri_setinde_var": False,
                    "kayit_sayisi": 0,
                    "dusuk_veri": True,
                    "teknik": teknik,
                    "vites_secenekleri": [tek_vites] if tek_vites else [],
                }

        return {
            "bulundu": False,
            "veri_setinde_var": False,
            "kayit_sayisi": 0,
            "dusuk_veri": True,
            "teknik": {},
            "vites_secenekleri": [],
        }

    @staticmethod
    def _teknik_kaydi(column: str, label: str, value: Any) -> dict[str, Any]:
        """Bir teknik alanı arayüzün beklediği biçime getirir."""
        numeric = column in ("engine_cc", "engine_power_hp", "door_count")
        return {
            "etiket": label,
            "deger": _number(value) if numeric else _text(value),
            "metin": CatalogService._format_teknik(column, value),
        }

    @staticmethod
    def _format_teknik(column: str, value: Any) -> str | None:
        """Teknik değeri arayüzde gösterilecek okunur metne çevirir."""
        if column == "engine_cc":
            number = _number(value)
            return None if number is None else f"{int(round(number))} cc"
        if column == "engine_power_hp":
            number = _number(value)
            return None if number is None else f"{int(round(number))} hp"
        if column == "door_count":
            number = _number(value)
            return None if number is None else f"{int(round(number))} kapı"
        return _text(value)

    # -- Yardımcılar -------------------------------------------------------
    def _ek_model(self, brand: str, model: str) -> dict[str, Any] | None:
        """Tamamlayıcı katalogda marka-model kaydını bulur."""
        for spec in self._ek.get("modeller", []):
            if spec.get("marka") == brand and str(spec.get("model")) == model:
                return spec
        return None

    # -- Doğrulama ---------------------------------------------------------
    def resolve(self, brand: str, model: str, year: float) -> dict[str, Any] | None:
        """Marka-model-yıl üçlüsü katalogda mı? Varsa kaydını döndürür.

        ``/predict`` uç noktası bilinmeyen bir araç geldiğinde bunu kullanarak
        422 doğrulama hatası üretir; böylece model sessizce başka bir araca
        yuvarlanmaz. Tamamlayıcı katalogdaki modeller de geçerli sayılır,
        ancak kayıt sayısı 0 döner.
        """
        brand_text = _text(brand)
        model_text = _text(model)
        if brand_text is None or model_text is None:
            return None

        brand_text = self._canonical_brand(brand_text)
        if brand_text is None:
            return None

        veri_model = self._veri_adi(brand_text, model_text)
        canonical_model = self._canonical_model(brand_text, veri_model)
        if canonical_model is not None:
            count = self._year_counts.get((brand_text, canonical_model, float(year)), 0)
            return {
                "brand": brand_text,
                "model": model_text,
                "model_year": float(year),
                "kayit_sayisi": int(count),
                "dusuk_veri": int(count) < LOW_DATA_THRESHOLD,
                "veri_setinde_var": int(count) > 0,
            }

        # Tamamlayıcı katalogda var mı?
        ek_model = self._ek_model(brand_text, model_text)
        if ek_model is not None:
            ilk = int(ek_model.get("ilk_yil", 2010))
            son = int(ek_model.get("son_yil", 2026))
            if ilk <= int(year) <= son:
                return {
                    "brand": brand_text,
                    "model": model_text,
                    "model_year": float(year),
                    "kayit_sayisi": 0,
                    "dusuk_veri": True,
                    "veri_setinde_var": False,
                }

        return None

    def _canonical_brand(self, brand: str) -> str | None:
        """Marka adını veri setindeki yazıma çevirir (büyük/küçük harf duyarsız)."""
        if brand in self._brand_counts:
            return brand
        folded = brand.casefold()
        for candidate in self._brand_counts:
            if candidate is not None and str(candidate).casefold() == folded:
                return str(candidate)
        return None

    def _canonical_model(self, brand: str, model: str) -> str | None:
        """Model adını veri setindeki yazıma çevirir."""
        if (brand, model) in self._model_counts:
            return model
        folded = model.casefold()
        for (candidate_brand, candidate_model) in self._model_counts:
            if candidate_brand != brand or candidate_model is None:
                continue
            if str(candidate_model).casefold() == folded:
                return str(candidate_model)
        return None


@lru_cache(maxsize=1)
def get_catalog_service() -> CatalogService:
    """Kataloğu süreç ömrü boyunca tek örnek olarak tutar."""
    return CatalogService.load()


# ---------------------------------------------------------------------------
# Yanıt önbelleği (bellek içi)
# ---------------------------------------------------------------------------
# Katalog verisi istekler arasında değişmez. Aynı seviye/seçim için üretilen
# yanıt listesi bellekte tutulur; böylece tekrarlanan sorgular (örn. marka
# listesi, popüler model/yıl seçimleri) DB/veri setine hiç dokunmadan döner.
#
# Anahtar: (seviye, marka, model, yil). Değer: (secenekler, dusuk_veri_esigi).
CatalogKey = tuple[str, str | None, str | None, int | None]

_catalog_response_cache: dict[CatalogKey, tuple[list[dict[str, Any]], int]] = {}


def _compute_catalog_options(
    service: CatalogService,
    seviye: str,
    marka: str | None,
    model: str | None,
    yil: int | None,
) -> list[dict[str, Any]]:
    """Bir katalog seviyesinin seçeneklerini servis üzerinden üretir."""
    if seviye == "marka":
        return service.brands()
    if seviye == "model":
        return service.models(str(marka))
    if seviye == "yil":
        return service.years(str(marka), str(model))
    if yil is None:
        return service.all_packages(str(marka), str(model))
    return service.packages(str(marka), str(model), int(yil))


def get_catalog_options(
    seviye: str,
    marka: str | None = None,
    model: str | None = None,
    yil: int | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Katalog seçeneklerini bellek içi önbellekten (yoksa servisten) döndürür.

    Dönen değer ``(secenekler, dusuk_veri_esigi)`` çiftidir. Önbellekteki
    liste paylaşılan bir nesnedir; çağıranlar onu değiştirmemelidir.
    """
    key: CatalogKey = (seviye, marka, model, yil)
    cached = _catalog_response_cache.get(key)
    if cached is not None:
        return cached

    service = get_catalog_service()
    options = _compute_catalog_options(service, seviye, marka, model, yil)
    entry = (options, LOW_DATA_THRESHOLD)
    _catalog_response_cache[key] = entry
    return entry


def clear_catalog_cache() -> None:
    """Yanıt önbelleğini boşaltır (yalnızca testler/yeniden yükleme için)."""
    _catalog_response_cache.clear()


def warm_catalog_cache() -> None:
    """Uygulama açılışında sık kullanılan katalog yanıtlarını önden ısıtır.

    En azından marka listesi (ana sayfa/ilan filtresi/araç seçimi ilk çağrısı)
    ve her markanın model listesi hazırlanır. Hata fırlatırsa (veri seti yok)
    çağıran bunu yutmalıdır; servis ilk istekte tekrar dener.
    """
    get_catalog_options("marka")
    service = get_catalog_service()
    for item in service.brands():
        brand = str(item["ad"])
        get_catalog_options("model", brand)
    logger.info("Katalog yanıt önbelleği ısıtıldı: %d kayıt", len(_catalog_response_cache))
