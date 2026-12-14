// İlan kartı — vitrin, "İlanlarım" ve "Kaydettiklerim" sayfalarının ortak
// parçası.
//
// Kartta: gerçek kapak fotoğrafı (+ fotoğraf sayısı rozeti), başlık, araç
// künyesi, şehir, satış fiyatı, modele göre durum etiketi, **maskelenmiş
// satıcı adı** ve "Kaydet". İlan sahibi kendi kartında "İlanı Sil" görür.
//
// Gizlilik: satıcı adı sunucudan maskelenmiş gelir ("Kerem H."). Kart hiçbir
// koşulda e-posta veya tam soyad göstermez.

import { priceStatus } from '../api/client'
import type { ListingWithMeta } from '../api/types'
import { formatKm, formatPrice, formatSignedPrice, formatYear } from '../lib/format'

export interface ListingCardProps {
  listing: ListingWithMeta
  isOwner: boolean
  /** İşlem sürerken düğmeler kilitlenir. */
  busy: boolean
  onOpen: () => void
  onToggleSaved: () => void
  onRemove: () => void
  /** Kaydedilenler sayfasında "Kaydet" yerine "Kaydı Kaldır" yazar. */
  savedLabel?: string
}

export function ListingCard({
  listing,
  isOwner,
  busy,
  onOpen,
  onToggleSaved,
  onRemove,
  savedLabel,
}: ListingCardProps) {
  const status = priceStatus(listing)
  const photoCount = listing.photo_urls.length

  return (
    <article className="listing-card card">
      <button type="button" className="listing-media" onClick={onOpen}>
        {listing.photo_url ? (
          <img src={listing.photo_url} alt={listing.title ?? `${listing.brand} ${listing.model}`} loading="lazy" />
        ) : (
          <span className="listing-media-empty">Fotoğraf yok</span>
        )}
        {photoCount > 1 ? (
          <span className="listing-photo-count num">{photoCount} fotoğraf</span>
        ) : null}
        <span className="listing-status" data-price-status={status.tone}>
          {status.label}
        </span>
      </button>

      <div className="listing-body">
        <button type="button" className="listing-title" onClick={onOpen}>
          {listing.title ?? `${listing.brand} ${listing.model}`}
        </button>

        <p className="listing-meta">
          {listing.brand} {listing.model} · {formatYear(listing.model_year)}
          {listing.equipment ? ` · ${listing.equipment}` : ''}
        </p>

        <p className="listing-tags">
          <span className="num">{formatKm(listing.km)}</span>
          {listing.fuel_type ? <span>{listing.fuel_type}</span> : null}
          {listing.transmission ? <span>{listing.transmission}</span> : null}
          {listing.city ? <span>{listing.city}</span> : null}
        </p>

        <div className="listing-price">
          <span className="listing-price-value num">{formatPrice(listing.asking_price)}</span>
          <span className="listing-price-note">
            Model tahmini <span className="num">{formatPrice(listing.predicted_price)}</span> (
            {formatSignedPrice(listing.asking_price - listing.predicted_price)})
          </span>
        </div>

        {/* Satıcı: yalnızca maskelenmiş ad ("Kerem H."); e-posta/tam soyad yok. */}
        <p className="listing-seller">{listing.owner_display_name}</p>

        <div className="listing-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onToggleSaved}
            disabled={busy}
            aria-pressed={listing.is_saved}
          >
            {listing.is_saved ? (savedLabel ?? 'Kaydedildi') : 'Kaydet'}
          </button>

          {isOwner ? (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={onRemove}
              disabled={busy}
            >
              İlanı Sil
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}
