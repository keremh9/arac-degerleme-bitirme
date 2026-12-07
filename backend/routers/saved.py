"""İlan kaydetme (favoriler). Tüm uç noktalar giriş gerektirir."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.db.models import Listing, SavedListing
from backend.dependencies import CurrentUser, DbSession
from backend.schemas import ListingOut, SavedListingOut

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/saved-listings", tags=["saved-listings"])


@router.get("", response_model=list[SavedListingOut], summary="Kaydettiğim ilanlar")
def list_saved(db: DbSession, user: CurrentUser) -> list[SavedListingOut]:
    """Giriş yapan kullanıcının favori ilanlarını, en son kaydedilen önce olacak biçimde döndürür."""
    rows = db.execute(
        select(SavedListing, Listing)
        .join(Listing, SavedListing.listing_id == Listing.id)
        .where(SavedListing.user_id == user.id)
        .order_by(SavedListing.created_at.desc())
    ).all()

    return [
        SavedListingOut(
            listing=ListingOut.model_validate(listing),
            created_at=saved.created_at,
        )
        for saved, listing in rows
    ]


@router.post(
    "/{listing_id}",
    response_model=SavedListingOut,
    status_code=status.HTTP_201_CREATED,
    summary="İlanı kaydet",
)
def save_listing(listing_id: int, db: DbSession, user: CurrentUser) -> SavedListingOut:
    """İlanı favorilere ekler.

    Aynı ilan ikinci kez kaydedilirse **hata yerine mevcut kayıt** döner
    (idempotent davranış): arayüzde çift tıklama 409 hatası üretmemeli.
    """
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="İlan bulunamadı.")

    existing = db.get(SavedListing, (user.id, listing_id))
    if existing is not None:
        return SavedListingOut(
            listing=ListingOut.model_validate(listing),
            created_at=existing.created_at,
        )

    saved = SavedListing(user_id=user.id, listing_id=listing_id)
    db.add(saved)
    try:
        db.commit()
    except IntegrityError:
        # Yarış koşulu: aynı anda iki istek geldiyse bile sonuç tutarlı olmalı.
        db.rollback()
        saved = db.get(SavedListing, (user.id, listing_id))

    db.refresh(saved)
    logger.info("İlan kaydedildi: kullanıcı=%s ilan=%s", user.id, listing_id)
    return SavedListingOut(
        listing=ListingOut.model_validate(listing),
        created_at=saved.created_at,
    )


@router.delete("/{listing_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Kaydı kaldır")
def unsave_listing(listing_id: int, db: DbSession, user: CurrentUser) -> None:
    """İlanı favorilerden çıkarır. Kayıt yoksa 404 döner."""
    saved = db.get(SavedListing, (user.id, listing_id))
    if saved is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bu ilan kaydedilmiş değil.",
        )

    db.delete(saved)
    db.commit()
