"""Piyasa verisi servisi: emsal araçlar ve piyasa özetleri.

Temizlenmiş TÜBİTAK veri setini (Faz 2.2 `ml/data_adapter`) süreç içinde bir
kez yükler ve üzerinde emsal/trend sorguları çalıştırır.

Veri seti ~198 bin satır ve diskten okunması ~15 saniye sürer; her istekte
yeniden yüklemek kabul edilemez. Bu yüzden yükleme tembeldir (lazy):
ilk emsal/trend isteğinde yapılır, sonra bellekte kalır.
"""

from __future__ import annotations

import logging
from functools import lru_cache
from typing import Any

import numpy as np
import pandas as pd

from backend.config import get_settings

logger = logging.getLogger(__name__)


class MarketDataService:
    """Temizlenmiş ilan verisi üzerinde emsal ve trend sorguları."""

    def __init__(self, frame: pd.DataFrame) -> None:
        self.frame = frame

    @classmethod
    def load(cls) -> MarketDataService:
        """Temizlenmiş veri setini yükler."""
        from ml.data_adapter import load_real_dataset

        frame, _report = load_real_dataset()
        logger.info("Piyasa verisi yüklendi: %d satır", len(frame))
        return cls(frame)

    # -- Emsal -------------------------------------------------------------
    def find_comparables(
        self,
        *,
        brand: str,
        model: str,
        model_year: float,
        km: float,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        """Aynı marka/model ve yakın yıl/km'deki en benzer araçları döndürür.

        Benzerlik iki kademelidir:
            1. Aynı marka + model + yıl toleransı + km toleransı içindekiler.
            2. Yeterli sonuç yoksa marka + model (yıl/km toleransı gevşetilir).

        Sonuçlar, normalize edilmiş yıl ve km farkının toplamına göre sıralanır
        — "en benzer" olan başta gelir.
        """
        settings = get_settings()
        limit = limit or settings.comparable_limit

        if self.frame.empty:
            return []

        same_model = self.frame[
            (self.frame["brand"].str.casefold() == brand.strip().casefold())
            & (self.frame["model"].str.casefold() == model.strip().casefold())
        ]
        if same_model.empty:
            return []

        candidates = same_model
        year_tolerance = settings.comparable_year_tolerance
        km_tolerance = settings.comparable_km_tolerance

        narrow = same_model[
            (same_model["model_year"] - model_year).abs() <= year_tolerance
        ]
        if not narrow.empty:
            near_km = narrow[(narrow["km"] - km).abs() <= km_tolerance]
            # km toleransı çok dar kalırsa yıl komşuluğu yeterli kabul edilir.
            candidates = near_km if len(near_km) >= 3 else narrow

        # Benzerlik skoru: yıl farkı (yıl) + km farkı (100 bin km birimi).
        distance = (candidates["model_year"] - model_year).abs() + (
            (candidates["km"] - km).abs() / 100_000.0
        )
        ranked = candidates.assign(_distance=distance).sort_values("_distance").head(limit)

        return [
            {
                "brand": row["brand"],
                "model": row["model"],
                "model_year": _num(row["model_year"]),
                "km": _num(row["km"]),
                "price": _num(row["price"]),
                "equipment": None if pd.isna(row["equipment"]) else str(row["equipment"]),
                "fuel_type": None if pd.isna(row["fuel_type"]) else str(row["fuel_type"]),
                "transmission": None if pd.isna(row["transmission"]) else str(row["transmission"]),
                "city": None if pd.isna(row["city"]) else str(row["city"]),
                "distance_score": round(float(row["_distance"]), 3),
            }
            for _, row in ranked.iterrows()
        ]

    def comparable_summary(self, comparables: list[dict[str, Any]]) -> dict[str, Any]:
        """Emsal listesinden özet istatistik üretir."""
        if not comparables:
            return {"count": 0, "median_price": None, "min_price": None, "max_price": None}

        prices = np.array([item["price"] for item in comparables], dtype=float)
        return {
            "count": len(comparables),
            "median_price": round(float(np.median(prices)), 2),
            "min_price": round(float(prices.min()), 2),
            "max_price": round(float(prices.max()), 2),
        }

    # -- Piyasa trendleri --------------------------------------------------
    def market_overview(self, *, top_brands: int = 10) -> dict[str, Any]:
        """Piyasa özet istatistikleri.

        Fiyat aralığı, medyan, marka dağılımı ve yakıt tipi kırılımı döner.
        Trend grafiği için yıl bazında medyan fiyat serisi de eklenir.
        """
        if self.frame.empty:
            return {}

        frame = self.frame
        price = frame["price"]

        brand_stats = (
            frame.groupby("brand")
            .agg(listing_count=("price", "size"), median_price=("price", "median"))
            .sort_values("listing_count", ascending=False)
            .head(top_brands)
        )

        fuel_stats = (
            frame.groupby("fuel_type", dropna=False)
            .agg(listing_count=("price", "size"), median_price=("price", "median"))
            .sort_values("listing_count", ascending=False)
        )

        year_series = (
            frame[frame["model_year"] >= 1990]
            .groupby("model_year")
            .agg(median_price=("price", "median"), listing_count=("price", "size"))
            .reset_index()
            .sort_values("model_year")
        )

        return {
            "total_listings": len(frame),
            # Katalog kapsamı: veri setinde kaç marka ve kaç model var?
            # Arayüzdeki "44 Marka / 544 Model" göstergesi buradan beslenir.
            "brand_count": int(frame["brand"].nunique()),
            "model_count": int(frame["model"].nunique()),
            "price": {
                "min": _num(price.min()),
                "median": _num(price.median()),
                "mean": _num(round(float(price.mean()), 2)),
                "max": _num(price.max()),
            },
            "top_brands": [
                {
                    "brand": index,
                    "listing_count": int(row["listing_count"]),
                    "median_price": _num(round(float(row["median_price"]), 2)),
                }
                for index, row in brand_stats.iterrows()
            ],
            "fuel_types": [
                {
                    "fuel_type": "Belirtilmemiş" if pd.isna(index) else str(index),
                    "listing_count": int(row["listing_count"]),
                    "median_price": _num(round(float(row["median_price"]), 2)),
                }
                for index, row in fuel_stats.iterrows()
            ],
            "by_year": [
                {
                    "model_year": int(row["model_year"]),
                    "median_price": _num(round(float(row["median_price"]), 2)),
                    "listing_count": int(row["listing_count"]),
                }
                for _, row in year_series.iterrows()
            ],
        }


def _num(value: Any) -> float | None:
    """NaN'i None'a çevirir; JSON'da ``null`` olarak görünür."""
    if value is None:
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return None if np.isnan(result) else result


@lru_cache(maxsize=1)
def get_market_service() -> MarketDataService:
    """Piyasa servisini süreç ömrü boyunca tek örnek olarak tutar."""
    return MarketDataService.load()
