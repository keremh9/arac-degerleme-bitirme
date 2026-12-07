// İlan kartı: gerçek araç fotoğrafı, fiyat, fırsat etiketi ve eylemler.
//
// Fotoğraf marka/modele göre eşleşir; yüklenemezse kasa tipine uygun yedeğe
// düşer. Böylece hiçbir kartta kırık görsel görünmez.

import { useState } from 'react'

import type { ListingWithMeta } from '../api/types'
import { formatKm, formatPrice, formatSignedPercent, formatYear } from '../lib/format'
import { carImage, carImageFallback, defaultCarImage } from '../utils/carImages'

export interface ListingCardProps {
  listing: ListingWithMeta
  inCompare: boolean
  saving: boolean
  onOpenReason: (listing: ListingWithMeta) => void
  onToggleSave: (listing: ListingWithMeta) => void
  onToggleCompare: (listing: ListingWithMeta) => void
}

export function ListingCard({
  listing,
  inCompare,
  saving,
  onOpenReason,
  onToggleSave,
  onToggleCompare,
}: ListingCardProps) {
  const [src, setSrc] = useState(
    listing.photo_url ||
      carImage({ brand: listing.brand, model: listing.model, bodyType: listing.body_type }),
  )
  const [attempt, setAttempt] = useState(0)

  // İki kademeli yedek: kasa tipi görseli, sonra genel görsel.
  function handleError() {
    if (attempt === 0) {
      setSrc(carImageFallback(listing.body_type))
      setAttempt(1)
      return
    }
    if (attempt === 1) {
      setSrc(defaultCarImage())
      setAttempt(2)
    }
  }

  const title = listing.title ?? `${listing.brand} ${listing.model}`

  return (
    <article className="listing-card">
      <button
        type="button"
        className="listing-media"
        onClick={() => onOpenReason(listing)}
        aria-label={`${title} — fırsat gerekçesini aç`}
      >
        <img src={src} alt={`${listing.brand} ${listing.model}`} loading="lazy" onError={handleError} />
        {listing.is_deal ? (
          <span className="deal-badge-overlay">
            {formatSignedPercent(listing.diff_pct)} piyasa altı
          </span>
        ) : null}
      </button>

      <div className="listing-body">
        <h3 className="listing-title">{title}</h3>
        <p className="listing-sub">
          {[formatYear(listing.model_year), formatKm(listing.km), listing.fuel_type, listing.city]
            .filter(Boolean)
            .join(' · ')}
        </p>

        <p className="listing-price num">{formatPrice(listing.asking_price)}</p>
        <p className="listing-estimate num">
          Model tahmini {formatPrice(listing.predicted_price)}
        </p>
      </div>

      <div className="listing-actions">
        <button type="button" className="btn btn-sm" onClick={() => onOpenReason(listing)}>
          {listing.is_deal ? 'Neden ucuz?' : 'Fiyat analizi'}
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => onToggleSave(listing)}
          disabled={saving}
          aria-pressed={listing.is_saved}
        >
          {saving ? 'Kaydediliyor' : listing.is_saved ? 'Kayıtlı' : 'Kaydet'}
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => onToggleCompare(listing)}
          aria-pressed={inCompare}
        >
          {inCompare ? 'Seçimde' : 'Karşılaştır'}
        </button>
      </div>
    </article>
  )
}
