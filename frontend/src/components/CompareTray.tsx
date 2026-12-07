// Karşılaştırma tepsisi: seçilen ilanlar sayfanın altında birikir.
//
// Üç ilan sınırı: dördüncüyü eklemek yerine düğme devre dışı kalır ve
// neden olduğu yazıyla söylenir.

import type { ListingWithMeta } from '../api/types'
import { formatYear } from '../lib/format'

export const COMPARE_LIMIT = 3

export interface CompareTrayProps {
  selected: ListingWithMeta[]
  onRemove: (listingId: number) => void
  onCompare: () => void
  onClear: () => void
}

export function CompareTray({ selected, onRemove, onCompare, onClear }: CompareTrayProps) {
  if (selected.length === 0) return null

  const enough = selected.length >= 2

  return (
    <div className="tray" role="region" aria-label="Karşılaştırma seçimi">
      <div className="shell tray-inner">
        <div className="tray-items">
          {selected.map((listing) => (
            <span className="tray-chip" key={listing.id}>
              <span>
                {listing.brand} {listing.model} {formatYear(listing.model_year)}
              </span>
              <button
                type="button"
                onClick={() => onRemove(listing.id)}
                aria-label={`${listing.brand} ${listing.model} seçimini kaldır`}
              >
                ✕
              </button>
            </span>
          ))}
          <span className="eyebrow align-self-center">
            {selected.length}/{COMPARE_LIMIT}
          </span>
        </div>

        <div className="tray-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClear}>
            Temizle
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onCompare}
            disabled={!enough}
            title={enough ? undefined : 'En az iki ilan seçin'}
          >
            Karşılaştır
          </button>
        </div>
      </div>
    </div>
  )
}
