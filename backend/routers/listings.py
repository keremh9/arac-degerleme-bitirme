"""İlan yönetimi, fırsat vitrini, ilan kıyaslama ve fiyat önizleme uç noktaları.

Erişim kuralı (Faz 3 — rol tabanlı):
    * Okuma (listeleme, detay, fırsatlar, kıyaslama) — ziyaretçiye açık.
    * Yazma (oluşturma, güncelleme, silme, fotoğraf yükleme) — giriş zorunlu.
      Güncelleme/silme yalnızca **ilanın sahibi** veya **admin** tarafından
      yapılabilir (bkz. ``services/roles.can_manage_listing``).
    * Oluşturma, rolün aktif ilan limitine tabidir: bireysel üye 3, onaylı
      galeri 30, yönetici sınırsız (``services/roles.listing_limit``).

Fotoğraflar iki adımda yüklenir: önce ``POST /listings/upload-photos``
dosyaları diske yazıp URL listesi döndürür, sonra bu URL'ler ``POST /listings``
gövdesindeki ``photo_urls`` alanıyla ilana bağlanır. Böylece form henüz
gönderilmeden yüklenen görseller ilan oluşmadan önizlenebilir.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select

from backend.db.models import Listing, SavedListing, User
from backend.dependencies import CurrentUser, DbSession, OptionalUser
from backend.schemas import (
    ExplanationResponse,
    ListingCompareOut,
    ListingCompareRequest,
    ListingCreate,
    ListingDetailOut,
    ListingOut,
    ListingUpdate,
    ListingWithMeta,
    PricePreviewOut,
    PricePreviewRequest,
)
from backend.services import roles, uploads
from backend.services.expenses import gider_ozeti
from backend.services.privacy import mask_name, phone_display
from backend.services.market import get_market_service
from backend.services.valuation import get_valuation_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["listings"])

# İlan gövdesinden araca kopyalanan alanlar.
_VEHICLE_FIELDS = [
    "brand",
    "model",
    "model_year",
    "km",
    "engine_cc",
    "engine_power_hp",
    "door_count",
    "equipment",
    "fuel_type",
    "transmission",
    "body_type",
    "color",
    "city",
    "seller_type",
    "drive_type",
    "damage_record",
    "damage_unspecified",
]


def _valuation_service_or_503():
    """Değerleme servisini döndürür; yüklenemezse 503."""
    try:
        return get_valuation_service()
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)
        ) from error


def _vehicle_dict(listing: Listing) -> dict[str, Any]:
    """ORM ilanını modele verilecek araç sözlüğüne çevirir."""
    return {field: getattr(listing, field) for field in _VEHICLE_FIELDS}


def _apply_valuation(listing: Listing) -> Listing:
    """İlanın model tahminini, aralığını, farkını ve fırsat bayrağını **yeniden** hesaplar.

    Fiyat veya araç özellikleri değiştiğinde çağrılır; snapshot'ın tutarlı
    kalmasını sağlar.
    """
    service = _valuation_service_or_503()
    result = service.valuate(_vehicle_dict(listing))
    diff_pct, is_deal = service.deal_metrics(listing.asking_price, result.prediction)

    listing.predicted_price = result.prediction
    listing.lower_bound = result.lower
    listing.upper_bound = result.upper
    listing.diff_pct = diff_pct
    listing.is_deal = is_deal
    return listing


def _saved_ids(db, user: User | None, listing_ids: list[int]) -> set[int]:
    """Kullanıcının kaydettiği ilan kimliklerini döndürür (ziyaretçide boş)."""
    if user is None or not listing_ids:
        return set()

    rows = db.scalars(
        select(SavedListing.listing_id).where(
            SavedListing.user_id == user.id,
            SavedListing.listing_id.in_(listing_ids),
        )
    ).all()
    return set(rows)


# Satıcı bilgisi paketi: (maskelenmiş ad, telefon, rol, galeri adı, logo).
OwnerMeta = tuple[str, str | None, str, str | None, str | None]


def _to_meta(listing: Listing, saved: set[int], owners: dict[int, OwnerMeta]) -> ListingWithMeta:
    """ORM ilanını kullanıcıya özel meta ile şemaya çevirir."""
    meta = ListingWithMeta.model_validate(listing)
    meta.is_saved = listing.id in saved

    # Satıcı bilgisi: maskeleme burada, tek yerde uygulanır. ``owners``
    # sözlüğü zaten gizlilik kurallarından geçmiş (maskelenmiş ad + yalnızca
    # izin verilmişse telefon) değerleri taşır.
    name, phone, role, dealer_name, dealer_logo_url = owners.get(
        listing.owner_id, ("Satıcı", None, "user", None, None)
    )
    meta.owner_display_name = name
    meta.owner_phone = phone
    meta.seller_role = role  # type: ignore[assignment]
    meta.dealer_name = dealer_name
    meta.dealer_logo_url = dealer_logo_url
    return meta


def _owner_meta(db, listings: list[Listing]) -> dict[int, OwnerMeta]:
    """İlan sahiplerinin görünür bilgilerini tek sorguda toplar.

    Dönen sözlük gizlilik sözleşmesini taşır: ad **maskelenmiş**, telefon ise
    yalnızca ``allow_phone_contact`` açıksa ve numara kayıtlıysa doludur.
    Galeri adı ve logosu yalnızca ``dealer`` rolündeki satıcılar için dolar;
    e-posta hiçbir koşulda taşınmaz.
    """
    owner_ids = {listing.owner_id for listing in listings}
    if not owner_ids:
        return {}

    rows = db.execute(
        select(
            User.id,
            User.full_name,
            User.phone,
            User.allow_phone_contact,
            User.role,
            User.dealer_name,
            User.dealer_logo_url,
        ).where(User.id.in_(owner_ids))
    ).all()

    owners: dict[int, OwnerMeta] = {}
    for user_id, full_name, phone, allow_phone, role, dealer_name, dealer_logo in rows:
        is_dealer = role == "dealer"
        owners[user_id] = (
            mask_name(full_name),
            phone_display(phone) if allow_phone and phone else None,
            role,
            dealer_name if is_dealer else None,
            dealer_logo if is_dealer else None,
        )
    return owners


# ---------------------------------------------------------------------------
# Fiyat önizleme (kaydetmeden analiz)
# ---------------------------------------------------------------------------
@router.post("/listings/preview-price", response_model=PricePreviewOut, summary="Canlı fiyat koçu")
def preview_price(payload: PricePreviewRequest) -> PricePreviewOut:
    """İlanı kaydetmeden değerleme ve fiyat karşılaştırması döndürür.

    Ziyaretçiye açıktır; form doldurulurken satıcının fiyatını anında
    görebilmesi için tasarlanmıştır.
    """
    service = _valuation_service_or_503()
    vehicle = payload.to_model_dict()
    result = service.valuate(vehicle)

    diff_pct: float | None = None
    is_deal: bool | None = None
    if payload.asking_price is not None:
        diff_pct, is_deal = service.deal_metrics(payload.asking_price, result.prediction)

    if diff_pct is None:
        summary = "İstenen fiyat girilmedi; yalnızca piyasa tahmini hesaplandı."
    elif is_deal:
        summary = f"İstenen fiyat piyasa tahmininden %{abs(diff_pct):.1f} ucuz — fırsat."
    elif diff_pct > 0:
        summary = f"İstenen fiyat piyasa tahmininin %{diff_pct:.1f} üzerinde."
    else:
        summary = f"İstenen fiyat piyasa tahminine yakın (%{diff_pct:.1f})."

    return PricePreviewOut(
        valuation=result.as_dict(),
        diff_pct=diff_pct,
        is_deal=is_deal,
        deal_threshold_pct=service.deal_threshold_pct,
        summary=summary,
    )


# ---------------------------------------------------------------------------
# Listeleme
# ---------------------------------------------------------------------------
@router.get("/listings", response_model=list[ListingWithMeta], summary="İlanları listele")
def list_listings(
    db: DbSession,
    user: OptionalUser,
    deals_only: bool = Query(default=False, description="Yalnızca fırsat ilanları"),
    brand: str | None = Query(default=None, max_length=100),
    model: str | None = Query(default=None, max_length=150),
    min_price: float | None = Query(default=None, ge=0),
    max_price: float | None = Query(default=None, ge=0),
    owner_me: bool = Query(default=False, description="Yalnızca kendi ilanlarım"),
    only_dealers: bool = Query(
        default=False,
        description="Yalnızca onaylı galeri (dealer) hesaplarının ilanları",
    ),
    include_inactive: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[ListingWithMeta]:
    """İlanları listeler; fırsat vitrini ``deals_only=true`` ile beslenir.

    ``deals_only=true`` olduğunda sonuçlar fırsat derecesine göre sıralanır:
    fark yüzdesi en negatif (en ucuz) ilan en üstte.

    ``only_dealers=true`` yalnızca onaylı galeri hesaplarının ilanlarını
    döndürür (vitrindeki "Sadece Onaylı Galeriler" filtresi).
    """
    statement = select(Listing)

    if not include_inactive:
        statement = statement.where(Listing.is_active.is_(True))
    if deals_only:
        statement = statement.where(Listing.is_deal.is_(True))
    if only_dealers:
        statement = statement.where(
            Listing.owner_id.in_(select(User.id).where(User.role == "dealer"))
        )
    if brand:
        statement = statement.where(Listing.brand.ilike(brand))
    if model:
        statement = statement.where(Listing.model.ilike(model))
    if min_price is not None:
        statement = statement.where(Listing.asking_price >= min_price)
    if max_price is not None:
        statement = statement.where(Listing.asking_price <= max_price)
    if owner_me:
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Kendi ilanlarınızı listelemek için giriş yapın.",
            )
        statement = statement.where(Listing.owner_id == user.id)

    # Fırsat vitrininde en ucuz önce; genel listede en yeni önce.
    if deals_only:
        statement = statement.order_by(Listing.diff_pct.asc(), Listing.created_at.desc())
    else:
        statement = statement.order_by(Listing.created_at.desc())

    statement = statement.limit(limit).offset(offset)

    listings = list(db.scalars(statement).all())
    saved = _saved_ids(db, user, [listing.id for listing in listings])
    owners = _owner_meta(db, listings)
    return [_to_meta(listing, saved, owners) for listing in listings]


@router.get("/listings/{listing_id}", response_model=ListingDetailOut, summary="İlan detayı")
def get_listing(listing_id: int, db: DbSession, user: OptionalUser) -> ListingDetailOut:
    """İlan detayını, model kıyaslamasını, emsalleri ve SHAP özetini döndürür."""
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="İlan bulunamadı.")

    service = _valuation_service_or_503()
    vehicle = _vehicle_dict(listing)

    explanation = service.explain(vehicle)
    reason_summary = service.summarize_explanation(explanation)

    market = get_market_service()
    comps = market.find_comparables(
        brand=listing.brand,
        model=listing.model,
        model_year=listing.model_year,
        km=listing.km,
    )

    comparison = {
        "asking_price": listing.asking_price,
        "predicted_price": listing.predicted_price,
        "lower_bound": listing.lower_bound,
        "upper_bound": listing.upper_bound,
        "diff_pct": listing.diff_pct,
        "is_deal": listing.is_deal,
        "deal_threshold_pct": service.deal_threshold_pct,
        "comparable_summary": market.comparable_summary(comps),
    }

    saved = _saved_ids(db, user, [listing.id])
    owners = _owner_meta(db, [listing])

    # 2026 devir/MTV gider özeti: vitrin detayında alıcıya toplam maliyeti
    # gösterir. Hesaplanamazsa detay yine açılır; alan boş kalır.
    try:
        expenses = gider_ozeti(
            tahmini_fiyat=listing.predicted_price,
            model_yili=float(listing.model_year),
            motor_hacmi=listing.engine_cc,
            brand=listing.brand,
            body_type=listing.body_type,
            fuel_type=listing.fuel_type,
        )
    except Exception:  # noqa: BLE001 - gider özeti detayı engellememeli
        logger.exception("İlan detayında gider özeti hesaplanamadı: id=%s", listing.id)
        expenses = None

    base = _to_meta(listing, saved, owners)
    return ListingDetailOut(
        **base.model_dump(),
        comparison=comparison,
        comparables=comps,
        explanation=ExplanationResponse(**{**explanation, "summary": reason_summary}),
        reason_summary=reason_summary,
        gider_ozeti=expenses,
    )


# ---------------------------------------------------------------------------
# Fotoğraf yükleme (giriş zorunlu)
# ---------------------------------------------------------------------------
@router.post(
    "/listings/upload-photos",
    response_model=list[str],
    status_code=status.HTTP_201_CREATED,
    summary="İlan fotoğraflarını yükle",
)
async def upload_photos(
    user: CurrentUser,
    files: list[UploadFile] = File(..., description="1–5 adet JPG/PNG/WebP"),
) -> list[str]:
    """Yüklenen fotoğrafları diske yazar ve erişilebilir URL'lerini döndürür.

    Kurallar:
        * 1–5 dosya.
        * Tür dosya içeriğinden doğrulanır: JPEG, PNG veya WebP.
        * Dosya başına en fazla 5 MB.

    Her ihlal, hangi dosyanın neden reddedildiğini söyleyen **422** ve Türkçe
    bir mesajla döner. Hiçbir dosya kısmen kaydedilmez: önce tüm dosyalar
    doğrulanır, sonra yazılır.
    """
    if not files:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="En az 1 fotoğraf yüklemelisiniz.",
        )

    if len(files) > uploads.MAX_PHOTOS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"En fazla {uploads.MAX_PHOTOS} fotoğraf yükleyebilirsiniz.",
        )

    # --- Doğrulama (yazmadan önce) ---------------------------------------
    checked: list[tuple[bytes, str]] = []
    for index, file in enumerate(files, start=1):
        data = await file.read()
        label = file.filename or f"{index}. dosya"

        if not data:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"“{label}” boş bir dosya.",
            )
        if len(data) > uploads.MAX_PHOTO_BYTES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"“{label}” 5 MB sınırını aşıyor. Her fotoğraf en fazla "
                    "5 MB olabilir."
                ),
            )

        extension = uploads.sniff_extension(data)
        if extension is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"“{label}” desteklenen bir görsel değil. Yalnızca "
                    f"{uploads.ALLOWED_LABELS} yükleyebilirsiniz."
                ),
            )
        checked.append((data, extension))

    # --- Kaydetme ---------------------------------------------------------
    urls = [uploads.save_photo(data, extension) for data, extension in checked]
    logger.info("Fotoğraf yüklendi: kullanıcı=%s adet=%s", user.id, len(urls))
    return urls


# ---------------------------------------------------------------------------
# Oluşturma / güncelleme / silme (giriş zorunlu)
# ---------------------------------------------------------------------------
@router.post(
    "/listings",
    response_model=ListingWithMeta,
    status_code=status.HTTP_201_CREATED,
    summary="İlan oluştur",
)
def create_listing(
    payload: ListingCreate, db: DbSession, user: CurrentUser
) -> ListingWithMeta:
    """Yeni ilan oluşturur; modeli anında çalıştırıp fırsat durumunu hesaplar.

    Rol limiti: bireysel üye en fazla 3, onaylı galeri en fazla 30 **aktif**
    ilan yayınlayabilir; yöneticide sınır yoktur. Limit dolduysa 403 ve
    kullanıcıya gösterilecek Türkçe mesaj döner.
    """
    service = _valuation_service_or_503()

    # --- Rol limiti -------------------------------------------------------
    limit = roles.listing_limit(user.role)
    if limit is not None:
        active_count = int(
            db.scalar(
                select(func.count(Listing.id)).where(
                    Listing.owner_id == user.id,
                    Listing.is_active.is_(True),
                )
            )
            or 0
        )
        if active_count >= limit:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=roles.listing_limit_message(user.role, limit),
            )

    data = payload.model_dump()
    asking_price = data.pop("asking_price")
    title = data.pop("title", None)
    description = data.pop("description", None)
    photo_url = data.pop("photo_url", None)
    raw_photo_urls = data.pop("photo_urls", None)
    vehicle = {field: data.get(field) for field in _VEHICLE_FIELDS}

    # Fotoğraf adresleri yalnızca bu uygulamanın ürettiği yollar olabilir.
    try:
        photo_urls = uploads.clean_photo_urls(raw_photo_urls)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)
        ) from error

    # Kapak fotoğrafı: açıkça verilmediyse listenin ilki.
    cover = (photo_url or "").strip() or (photo_urls[0] if photo_urls else None)

    result = service.valuate(vehicle)
    diff_pct, is_deal = service.deal_metrics(asking_price, result.prediction)

    listing = Listing(
        owner_id=user.id,
        asking_price=asking_price,
        title=title or f"{vehicle['brand']} {vehicle['model']} {int(vehicle['model_year'])}",
        description=description,
        photo_url=cover,
        photo_urls=uploads.dumps_urls(photo_urls),
        predicted_price=result.prediction,
        lower_bound=result.lower,
        upper_bound=result.upper,
        diff_pct=diff_pct,
        is_deal=is_deal,
        **vehicle,
    )

    db.add(listing)
    db.commit()
    db.refresh(listing)

    logger.info("İlan oluşturuldu: id=%s sahip=%s fırsat=%s", listing.id, user.id, is_deal)
    return _to_meta(listing, set(), _owner_meta(db, [listing]))


@router.patch("/listings/{listing_id}", response_model=ListingWithMeta, summary="İlanı güncelle")
@router.put("/listings/{listing_id}", response_model=ListingWithMeta, include_in_schema=False)
def update_listing(
    listing_id: int, payload: ListingUpdate, db: DbSession, user: CurrentUser
) -> ListingWithMeta:
    """İlanı kısmi olarak günceller; sahibi **veya** admin yapabilir.

    Fiyat veya araç özellikleri değiştiğinde tahmin, aralık ve fırsat bayrağı
    **yeniden hesaplanır**; aksi hâlde ilan, artık doğru olmayan bir fırsat
    etiketiyle görünmeye devam ederdi.
    """
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="İlan bulunamadı.")

    if not roles.can_manage_listing(user, listing.owner_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Yalnızca kendi ilanınızı güncelleyebilirsiniz.",
        )

    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Güncellenecek alan belirtilmedi.",
        )

    # Fotoğraf listesi ve kapak ayrı ele alınır: ikisi birlikte tutarlı
    # kalmalı (kapak her zaman listenin ilk elemanı).
    photo_urls_given = "photo_urls" in changes
    cover_given = "photo_url" in changes
    new_photo_urls = changes.pop("photo_urls", None)
    new_cover = changes.pop("photo_url", None)

    removed_photos: list[str] = []
    if photo_urls_given:
        try:
            cleaned = uploads.clean_photo_urls(new_photo_urls)
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)
            ) from error

        old_photos = uploads.loads_urls(listing.photo_urls)
        removed_photos = [url for url in old_photos if url not in cleaned]
        listing.photo_urls = uploads.dumps_urls(cleaned)
        # Kapak açıkça verilmediyse listenin ilki olur; liste boşsa kapak da boş.
        if not cover_given:
            listing.photo_url = cleaned[0] if cleaned else None

    if cover_given:
        cover = (new_cover or "").strip() or None
        listing.photo_url = cover

    # Değerlemeyi etkileyen alanlar mı değişti?
    affects_valuation = any(
        field in changes for field in ("asking_price", "km", "model_year",
                                       "damage_record", "damage_unspecified")
    )

    for field, value in changes.items():
        setattr(listing, field, value)

    if affects_valuation:
        _apply_valuation(listing)

    db.commit()
    db.refresh(listing)

    # Diskten kaldırılan fotoğraflar, veritabanı işlemi başarılı olduktan
    # sonra silinir: bir hata olursa dosyalar kaybolmuş olmaz.
    if removed_photos:
        uploads.delete_photos(removed_photos)

    saved = _saved_ids(db, user, [listing.id])
    return _to_meta(listing, saved, _owner_meta(db, [listing]))


@router.delete("/listings/{listing_id}", status_code=status.HTTP_204_NO_CONTENT, summary="İlanı sil")
def delete_listing(listing_id: int, db: DbSession, user: CurrentUser) -> None:
    """İlanı siler; sahibi **veya** admin yapabilir.

    İlan silindiğinde ona bağlı favori kayıtları da silinir (CASCADE).
    """
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="İlan bulunamadı.")

    if not roles.can_manage_listing(user, listing.owner_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Yalnızca kendi ilanınızı silebilirsiniz.",
        )

    # İlanla birlikte yüklenmiş fotoğraflar da diskten kaldırılır; aksi hâlde
    # sahipsiz dosyalar birikir.
    photos = uploads.loads_urls(listing.photo_urls)
    if listing.photo_url and listing.photo_url not in photos:
        photos.append(listing.photo_url)

    db.delete(listing)
    db.commit()
    uploads.delete_photos(photos)
    logger.info("İlan silindi: id=%s sahip=%s", listing_id, user.id)


# ---------------------------------------------------------------------------
# Kıyaslama (ziyaretçiye açık)
# ---------------------------------------------------------------------------
@router.post("/listings/compare", response_model=ListingCompareOut, summary="İlanları kıyasla")
def compare_listings(payload: ListingCompareRequest, db: DbSession) -> ListingCompareOut:
    """2 veya 3 ilanı teknik özellik, fiyat ve SHAP farklarıyla karşılaştırır."""
    unique_ids = list(dict.fromkeys(payload.listing_ids))
    if len(unique_ids) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kıyaslama için en az 2 farklı ilan gerekir.",
        )

    listings = list(db.scalars(select(Listing).where(Listing.id.in_(unique_ids))).all())
    if len(listings) != len(unique_ids):
        found = {listing.id for listing in listings}
        missing = sorted(set(unique_ids) - found)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Bulunamayan ilan(lar): {missing}",
        )

    # İstek sırasını koru.
    by_id = {listing.id: listing for listing in listings}
    ordered = [by_id[listing_id] for listing_id in unique_ids]

    service = _valuation_service_or_503()
    items: list[dict[str, Any]] = []

    for listing in ordered:
        explanation = service.explain(_vehicle_dict(listing))
        items.append(
            {
                "listing": ListingOut.model_validate(listing).model_dump(),
                "top_positive": explanation["top_positive"][:3],
                "top_negative": explanation["top_negative"][:3],
                "reason_summary": service.summarize_explanation(explanation),
            }
        )

    cheapest = min(ordered, key=lambda item: item.asking_price)
    # En iyi fırsat: model tahminine göre en ucuz olan.
    best_deal = min(ordered, key=lambda item: item.diff_pct)

    summary = (
        f"En düşük istenen fiyat ilan #{cheapest.id}; modele göre en avantajlı ilan "
        f"#{best_deal.id} (%{best_deal.diff_pct:.1f} piyasa farkı)."
    )

    return ListingCompareOut(
        items=items,
        cheapest_listing_id=cheapest.id,
        best_deal_listing_id=best_deal.id,
        summary=summary,
    )
