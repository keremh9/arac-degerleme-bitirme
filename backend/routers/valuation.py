"""Değerleme, açıklanabilirlik, emsal, what-if ve piyasa uç noktaları.

Bu uç noktaların **tamamı ziyaretçiye açıktır**: kayıt olmadan değerleme
yapmak, emsal görmek ve piyasa trendlerini incelemek mümkündür. Giriş zorunlu
olan işlemler ilan oluşturma ve favori eklemedir (bkz. ``listings`` router'ı).
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response, status

from backend.db.models import ValuationHistory
from backend.dependencies import DbSession, OptionalUser
from backend.schemas import (
    CatalogList,
    CatalogSpecs,
    ExplanationResponse,
    PredictionRequest,
    PredictionResponse,
    VehicleInput,
    WhatIfRequest,
    WhatIfResponse,
)
from backend.services.catalog import LOW_DATA_THRESHOLD, get_catalog_options, get_catalog_service
from backend.services.expenses import gider_ozeti
from backend.services.market import get_market_service
from backend.services.valuation import get_valuation_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["valuation"])


def _catalog_or_503():
    """Katalog servisini döndürür; veri seti yoksa 503."""
    try:
        return get_catalog_service()
    except FileNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Araç kataloğu yüklenemedi: {error}",
        ) from error


def _require_catalog_vehicle(catalog, vehicle: dict[str, Any]) -> dict[str, Any]:
    """Araç katalogda yoksa 422 doğrulama hatası fırlatır.

    Model, eğitimde görmediği bir aracı sessizce imputer ortalamasına
    yuvarlayabilir. Bu, kullanıcıya "gerçek" bir tahmin gibi sunulmamalı;
    arayüz yalnızca katalogdan seçim yaptığı için buraya düşen istek ya
    eski bir istemciden ya da doğrudan API kullanımından gelir.
    """
    match = catalog.resolve(vehicle["brand"], vehicle["model"], float(vehicle["model_year"]))
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"Araç katalogda bulunamadı: {vehicle['brand']} {vehicle['model']} "
                f"{int(vehicle['model_year'])}. Marka, model ve yıl bilgisini "
                "katalogdan seçin (GET /api/catalog)."
            ),
        )
    return match


def _valuation_or_503(vehicle: dict[str, Any], *, coverage: float | None = None):
    """Değerleme yapar; model yüklenememişse 503 döner."""
    try:
        service = get_valuation_service()
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)
        ) from error
    return service, service.valuate(vehicle, coverage=coverage)


@router.post("/predict", response_model=PredictionResponse, summary="Fiyat tahmini, güven aralığı ve 2026 gider özeti")
def predict(payload: PredictionRequest, db: DbSession, user: OptionalUser) -> PredictionResponse:
    """Araç için nokta tahmini, alt/üst güven aralığı ve 2026 gider özeti üretir.

    Marka, model ve yıl **katalogda bulunmak zorundadır**; bulunamazsa 422
    döner. Eksik teknik alanlar (motor hacmi, güç, yakıt…) katalog paketinden
    gelir; yine eksik kalanlar modelde imputer ile doldurulur.

    ``gider_ozeti``; noter satış/devir masrafını, (istenirse) plaka basım
    ücretini, 2026 yıllık MTV'yi ve trafik/kasko referans aralığını
    ``backend/data/tarifeler_2026.json`` içindeki resmî rakamlardan hesaplar.
    """
    vehicle = payload.to_model_dict()
    catalog = _catalog_or_503()
    match = _require_catalog_vehicle(catalog, vehicle)

    _, result = _valuation_or_503(vehicle, coverage=payload.coverage)

    gider = gider_ozeti(
        tahmini_fiyat=result.prediction,
        model_yili=float(vehicle["model_year"]),
        motor_hacmi=vehicle.get("engine_cc"),
        brand=vehicle.get("brand"),
        body_type=vehicle.get("body_type"),
        fuel_type=vehicle.get("fuel_type"),
        plaka_degisimi=payload.plaka_degisimi,
    )

    # Denetim kaydı: kim ziyaretçi, kim üye olduğu fark etmeksizin saklanır.
    db.add(
        ValuationHistory(
            user_id=user.id if user else None,
            brand=vehicle["brand"],
            model=vehicle["model"],
            model_year=float(vehicle["model_year"]),
            km=float(vehicle["km"]),
            predicted_price=result.prediction,
            lower_bound=result.lower,
            upper_bound=result.upper,
        )
    )
    db.commit()

    return PredictionResponse(
        valuation=result.as_dict(),
        vehicle=vehicle,
        gider_ozeti=gider,
        katalog=match,
    )


@router.post("/predict/what-if", response_model=WhatIfResponse, summary="Senaryo karşılaştırması")
def predict_what_if(payload: WhatIfRequest) -> WhatIfResponse:
    """Baz araç ile değiştirilmiş senaryoyu karşılaştırır.

    Tipik kullanım: "Kilometre 60 binden 120 bine çıkarsa fiyat ne olur?"
    veya "Ağır hasar kaydı varsa ne kadar düşer?". Dönen ``delta_tl`` ve
    ``delta_pct`` senaryonun baz duruma göre farkıdır.

    Değiştirilen alan baz araçla **aynı şemadan** geçirilir; yani geçersiz
    bir değer (örn. negatif km) senaryo isteğinde de reddedilir.
    """
    base_vehicle = payload.base.to_model_dict()

    merged = {**base_vehicle, **payload.changes}
    try:
        scenario_vehicle = VehicleInput(**merged).to_model_dict()
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Senaryo değerleri geçersiz: {error}",
        ) from error

    _, base_result = _valuation_or_503(base_vehicle)
    _, scenario_result = _valuation_or_503(scenario_vehicle)

    delta_tl = scenario_result.prediction - base_result.prediction
    delta_pct = (delta_tl / base_result.prediction * 100.0) if base_result.prediction else 0.0

    direction = "artırıyor" if delta_tl > 0 else ("azaltıyor" if delta_tl < 0 else "değiştirmiyor")
    summary = (
        f"Bu senaryo tahmini fiyatı {abs(delta_tl):,.0f} TL ({abs(delta_pct):.1f}%) {direction}."
    ).replace(",", ".")

    return WhatIfResponse(
        base=base_result.as_dict(),
        scenario=scenario_result.as_dict(),
        changed_fields=dict(payload.changes),
        delta_tl=round(delta_tl, 2),
        delta_pct=round(delta_pct, 2),
        summary=summary,
    )


@router.post("/explain", response_model=ExplanationResponse, summary="SHAP açıklaması")
def explain(payload: PredictionRequest) -> ExplanationResponse:
    """Fiyatı yukarı/aşağı çeken faktörleri SHAP katkılarıyla açıklar.

    ``top_positive`` ve ``top_negative`` listeleri TL cinsinden katkı içerir;
    ``summary`` alanı aynı bilgiyi sade Türkçe bir cümleyle verir. Katalogda
    olmayan bir araç için 422 döner (bkz. ``/predict``).
    """
    vehicle = payload.to_model_dict()
    _require_catalog_vehicle(_catalog_or_503(), vehicle)

    try:
        service = get_valuation_service()
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)
        ) from error

    result = service.explain(vehicle)
    result["summary"] = service.summarize_explanation(result)
    return ExplanationResponse(**result)


# ---------------------------------------------------------------------------
# Katalog (Marka → Model → Yıl → Paket)
# ---------------------------------------------------------------------------
@router.get("/catalog", response_model=CatalogList, summary="Katalog seviyesi")
def catalog(
    response: Response,
    seviye: str = Query(
        default="marka",
        pattern="^(marka|model|yil|paket)$",
        description="Sorgulanan katalog seviyesi.",
    ),
    marka: str | None = Query(default=None, max_length=100),
    model: str | None = Query(default=None, max_length=150),
    yil: int | None = Query(default=None, ge=1970, le=2030),
) -> CatalogList:
    """Hiyerarşik katalog: marka → model → yıl → paket.

    Her seviye, veri setindeki **gerçek kayıt sayısını** döndürür. Kayıt
    sayısı ``dusuk_veri_esigi`` (5) altındaki seçenekler ``dusuk_veri: true``
    ile işaretlenir; arayüz bunları gri ve yıldızlı gösterir.

    Örnekler:

    * ``GET /catalog`` → markalar
    * ``GET /catalog?seviye=model&marka=Nissan`` → Nissan modelleri
    * ``GET /catalog?seviye=yil&marka=Nissan&model=Qashqai`` → yıllar
    * ``GET /catalog?seviye=paket&marka=Nissan&model=Qashqai&yil=2012`` → paketler
    """
    # `paket` seviyesinde `yil` de opsiyoneldir: ilan filtresindeki bağımlı
    # Marka → Model → Paket seçimi yıl sormadan paket listesini ister. Yıl
    # verilmezse o marka-modelin **tüm yıllardaki** paketleri birleştirilir.
    if seviye in ("model", "yil") and not marka:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"'{seviye}' seviyesi için 'marka' parametresi zorunludur.",
        )
    if seviye in ("yil", "paket") and not model:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"'{seviye}' seviyesi için 'model' parametresi zorunludur.",
        )
    secim: dict[str, Any] = {}
    if marka:
        secim["marka"] = marka
    if model:
        secim["model"] = model
    if yil is not None:
        secim["yil"] = yil

    # Yanıt, bellek içi önbellekten döner (ilk çağrıda servis üzerinden
    # hesaplanıp önbelleğe yazılır). Veri seti yoksa 503.
    try:
        if seviye == "paket" and yil is not None:
            secenekler, esik = get_catalog_options(
                seviye, str(marka), str(model), int(yil)
            )
        elif seviye == "paket":
            secenekler, esik = get_catalog_options(seviye, str(marka), str(model), None)
        elif seviye == "yil":
            secenekler, esik = get_catalog_options(seviye, str(marka), str(model), None)
        else:
            secenekler, esik = get_catalog_options(seviye, marka, model, None)
    except FileNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Araç kataloğu yüklenemedi: {error}",
        ) from error

    # Katalog içeriği istekler arasında değişmez: tarayıcı da kısa süre
    # önbellekleyebilir.
    response.headers["Cache-Control"] = "public, max-age=3600"

    return CatalogList(
        seviye=seviye,  # type: ignore[arg-type]
        secim=secim,
        secenekler=secenekler,
        dusuk_veri_esigi=esik,
    )


@router.get("/catalog/specs", response_model=CatalogSpecs, summary="Paket teknik künyesi")
def catalog_specs(
    marka: str = Query(min_length=1, max_length=100),
    model: str = Query(min_length=1, max_length=150),
    yil: int = Query(ge=1970, le=2030),
    paket: str = Query(min_length=1, max_length=255),
) -> CatalogSpecs:
    """Seçilen paketin teknik künyesini (yakıt, vites, kasa, motor hacmi…) döndürür.

    Veri setinde o paket varsa her alanın **baskın** değeri kullanılır; yoksa
    tamamlayıcı katalogdaki üretici künyesi döner ve ``veri_setinde_var``
    False olur.
    """
    service = _catalog_or_503()
    return CatalogSpecs(**service.package_specs(marka, model, yil, paket))


@router.post("/expenses", summary="2026 gider ve vergi özeti")
def expenses(payload: PredictionRequest, db: DbSession) -> dict[str, Any]:
    """Aracın 2026 gider ve vergi özetini **tahmin yapmadan** hesaplar.

    ``/predict`` yanıtı aynı özeti zaten içerir; bu uç nokta arayüzün plaka
    değişimi gibi bir seçimi değiştirdiğinde değerlemeyi yeniden çalıştırmadan
    (ve denetim kaydına ikinci bir satır yazmadan) yalnızca giderleri
    güncellemesi için vardır.

    Değerleme tahmini burada **yeniden hesaplanır** (ucuz bir işlemdir) çünkü
    noter harcı tahmini fiyata bağlıdır; ancak sonuç yalnızca gider özetinde
    kullanılır.
    """
    vehicle = payload.to_model_dict()
    _require_catalog_vehicle(_catalog_or_503(), vehicle)
    _, result = _valuation_or_503(vehicle)

    return gider_ozeti(
        tahmini_fiyat=result.prediction,
        model_yili=float(vehicle["model_year"]),
        motor_hacmi=vehicle.get("engine_cc"),
        brand=vehicle.get("brand"),
        body_type=vehicle.get("body_type"),
        fuel_type=vehicle.get("fuel_type"),
        plaka_degisimi=payload.plaka_degisimi,
    )


@router.get("/comparables", summary="Emsal araçlar")
def comparables(
    brand: str = Query(min_length=1, max_length=100),
    model: str = Query(min_length=1, max_length=150),
    model_year: float = Query(ge=1950, le=2030),
    km: float = Query(ge=0, le=2_000_000),
    limit: int = Query(default=10, ge=1, le=50),
) -> dict[str, Any]:
    """Aynı marka/model ve yakın yıl/km'deki en benzer emsal ilanları döndürür."""
    service = get_market_service()
    items = service.find_comparables(
        brand=brand, model=model, model_year=model_year, km=km, limit=limit
    )
    return {
        "query": {"brand": brand, "model": model, "model_year": model_year, "km": km},
        "comparables": items,
        "summary": service.comparable_summary(items),
    }


@router.get("/market-trends", summary="Piyasa özeti ve trendler")
def market_trends() -> dict[str, Any]:
    """Piyasa geneli fiyat istatistikleri, marka/yakıt kırılımı ve yıl trendi."""
    return get_market_service().market_overview()
