// "Neden ucuz?" çekmecesi: ilanın model tahmini, TL/% avantajı ve SHAP
// gerekçeleri. Kart içinde açılmak yerine sağdan çekmece olarak gelir;
// liste yerinde kalır.

import { useEffect } from 'react'

import type { ListingDetail, ListingWithMeta } from '../api/types'
import { formatPrice, formatSignedPercent, formatSignedPrice } from '../lib/format'
import { SkeletonRows } from './ui'

export interface ReasonDrawerProps {
  listing: ListingWithMeta | null
  detail: ListingDetail | null
  loading: boolean
  error: string | null
  onClose: () => void
}

export function ReasonDrawer({ listing, detail, loading, error, onClose }: ReasonDrawerProps) {
  // Escape ile kapanır.
  useEffect(() => {
    if (!listing) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [listing, onClose])

  if (!listing) return null

  const title = listing.title ?? `${listing.brand} ${listing.model}`
  // diff_pct negatifse istenen fiyat tahminin altındadır (alıcı için avantaj).
  const isCheaper = listing.diff_pct < 0

  return (
    <div className="drawer-layer" role="presentation" onClick={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reason-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-head">
          <div>
            <p className="eyebrow">Fırsat gerekçesi</p>
            <h2 id="reason-title" className="stack-2">
              {title}
            </h2>
            <p className="drawer-sub">
              İstenen fiyatın model tahminine göre nerede durduğu ve fiyatı çeken etkenler.
            </p>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="drawer-body">
          {loading && !detail ? (
            <SkeletonRows rows={6} label="Fırsat gerekçesi yükleniyor" />
          ) : error && !detail ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : detail ? (
            <>
              <dl className="reason-stats">
                <div>
                  <dt>İstenen fiyat</dt>
                  <dd className="num">{formatPrice(listing.asking_price)}</dd>
                </div>
                <div>
                  <dt>Model tahmini</dt>
                  <dd className="num">{formatPrice(listing.predicted_price)}</dd>
                </div>
                <div>
                  {/* Fark negatifse satıcı piyasanın altında: alıcı için avantaj. */}
                  <dt>{isCheaper ? 'Piyasa altı fark' : 'Piyasa üstü fark'}</dt>
                  <dd className="num" data-kind={isCheaper ? 'deal' : 'over'}>
                    {formatSignedPrice(listing.asking_price - listing.predicted_price)}
                  </dd>
                </div>
                <div>
                  <dt>Tahmine göre</dt>
                  <dd className="num" data-kind={isCheaper ? 'deal' : 'over'}>
                    {formatSignedPercent(listing.diff_pct)}
                  </dd>
                </div>
              </dl>

              <section className="drawer-section">
                <h3>Fiyatı ne değiştiriyor?</h3>
                <ul className="reason-factors">
                  {[...detail.explanation.top_positive, ...detail.explanation.top_negative]
                    .slice(0, 6)
                    .map((factor) => (
                      <li key={`${factor.feature}-${factor.contribution}`}>
                        <span className="reason-factor-name">{factor.label}</span>
                        <span
                          className="num reason-factor-amount"
                          data-direction={factor.contribution > 0 ? 'up' : 'down'}
                        >
                          {formatSignedPrice(factor.contribution)}
                        </span>
                      </li>
                    ))}
                </ul>
              </section>

              <section className="drawer-section">
                <h3>Emsal ilanlar</h3>
                <p className="drawer-text num">
                  Bu araca en yakın {detail.comparison.comparable_summary.count} ilanın ortancası{' '}
                  {formatPrice(detail.comparison.comparable_summary.median_price)}.
                </p>
              </section>

              <p className="drawer-summary">{detail.reason_summary.replace(/\*\*/g, '')}</p>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
