"""Değerleme, açıklanabilirlik, emsal, what-if ve piyasa uç noktaları.

Bu uç noktaların **tamamı ziyaretçiye açıktır**: kayıt olmadan değerleme
yapmak, emsal görmek ve piyasa trendlerini incelemek mümkündür. Giriş zorunlu
olan işlemler ilan oluşturma ve favori eklemedir (bkz. ``listings`` router'ı).
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Query, status

from backend.db.models import ValuationHistory
from backend.dependencies import DbSession, OptionalUser
from backend.schemas import (
    ExplanationResponse,
    PredictionRequest,
    PredictionResponse,
    VehicleInput,
    WhatIfRequest,
    WhatIfResponse,
)
from backend.services.market import get_market_service
from backend.services.valuation import get_valuation_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["valuation"])


def _valuation_or_503(vehicle: dict[str, Any], *, coverage: float | None = None):
    """Değerleme yapar; model yüklenememişse 503 döner."""
    try:
        service = get_valuation_service()
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)
        ) from error
    return service, service.valuate(vehicle, coverage=coverage)


@router.post("/predict", response_model=PredictionResponse, summary="Fiyat tahmini ve güven aralığı")
def predict(payload: PredictionRequest, db: DbSession, user: OptionalUser) -> PredictionResponse:
    """Araç için nokta tahmini ve alt/üst güven aralığı üretir.

    Eksik teknik alanlar (motor hacmi, güç vb.) gönderilebilir; model bunları
    imputer ile doldurur. Eğitimde görülmemiş marka/model de çökme yaratmaz;
    bu durumda güven aralığı genişler ve ``notes`` alanında belirtilir.
    """
    vehicle = payload.to_model_dict()
    _, result = _valuation_or_503(vehicle, coverage=payload.coverage)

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

    return PredictionResponse(valuation=result.as_dict(), vehicle=vehicle)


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
    ``summary`` alanı aynı bilgiyi sade Türkçe bir cümleyle verir.
    """
    vehicle = payload.to_model_dict()

    try:
        service = get_valuation_service()
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)
        ) from error

    result = service.explain(vehicle)
    result["summary"] = service.summarize_explanation(result)
    return ExplanationResponse(**result)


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
