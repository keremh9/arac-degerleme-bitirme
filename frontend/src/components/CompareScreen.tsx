// Kıyaslama: seçilen 2–3 ilanı yan yana gösterir.
//
// Seçim alt şeritte (tepsi) birikir; "Karşılaştır" ile /listings/compare
// çağrılır. Görünüm üç eşit kart değil: en avantajlı ilan üst çizgiyle
// işaretlenir ve sayılar hizalı kolonlarda durur.

import { useCallback, useEffect, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { listingsApi } from '../api/endpoints'
import type { CompareResponse, ListingWithMeta } from '../api/types'
import { formatKm, formatPrice, formatSignedPercent, formatYear } from '../lib/format'
import { ErrorState, SkeletonRows } from './ui'

export interface CompareScreenProps {
  selected: ListingWithMeta[]
  onRemove: (listingId: number) => void
  onClear: () => void
  onNeedMore: () => void
}

export function CompareScreen({ selected, onRemove, onClear, onNeedMore }: CompareScreenProps) {
  const [result, setResult] = useState<CompareResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const run = useCallback(async (signal?: AbortSignal) => {
    if (selected.length < 2) {
      setResult(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const response = await listingsApi.compare(
        selected.map((item) => item.id),
        signal,
      )
      setResult(response)
    } catch (caught) {
      if (isAbortError(caught)) return
      setResult(null)
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Karşılaştırma yapılamadı. İlanları kontrol edip yeniden deneyin.',
      )
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [selected])

  useEffect(() => {
    const controller = new AbortController()
    void run(controller.signal)
    return () => controller.abort()
  }, [run])

  return (
    <div className="shell">
      <div className="page-head page-head--row">
        <div>
          <h1 id="compare-title">İlan karşılaştırması</h1>
          <p className="page-note">
            En fazla üç ilan. Fiyat, model tahmini ve fiyatı çeken faktörler yan yana.
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={onClear}>
          Seçimi temizle
        </button>
      </div>

      {selected.length < 2 ? (
        <div className="state">
          <p className="state-title">Karşılaştırma için en az iki ilan seçin</p>
          <p className="state-text">
            Vitrindeki ilan kartlarında “Karşılaştır” düğmesiyle ilan ekleyin; seçimler
            sayfanın altındaki şeritte birikir.
          </p>
          <div className="state-action">
            <button type="button" className="btn btn-sm" onClick={onNeedMore}>
              Vitrine dön
            </button>
          </div>
        </div>
      ) : error ? (
        <ErrorState
          action={
            <button type="button" className="btn btn-sm" onClick={() => void run()}>
              Yeniden dene
            </button>
          }
        >
          {error}
        </ErrorState>
      ) : loading && !result ? (
        <SkeletonRows rows={6} label="Karşılaştırma hesaplanıyor" />
      ) : result ? (
        <>
          <p className="panel-lead">{result.summary.replace(/\*\*/g, '')}</p>
          <div className="compare-grid stack-5">
            {result.items.map((item) => {
              const isBest = item.listing.id === result.best_deal_listing_id
              const isCheapest = item.listing.id === result.cheapest_listing_id
              return (
                <article className="compare-card" key={item.listing.id} data-best={isBest}>
                  <div className="compare-head">
                    <p className="report-vehicle">
                      {item.listing.title ??
                        `${item.listing.brand} ${item.listing.model} ${formatYear(item.listing.model_year)}`}
                    </p>
                    <p className="report-meta">
                      {formatYear(item.listing.model_year)} · {formatKm(item.listing.km)}
                      {item.listing.city ? ` · ${item.listing.city}` : ''}
                    </p>
                    <div className="row-tags">
                      {isBest ? <span className="tag tag-deal">En avantajlı</span> : null}
                      {isCheapest && !isBest ? <span className="tag">En düşük fiyat</span> : null}
                    </div>
                  </div>

                  <div className="compare-body">
                    <dl className="compare-rows">
                      <div className="compare-row">
                        <dt>İstenen fiyat</dt>
                        <dd className="price">{formatPrice(item.listing.asking_price)}</dd>
                      </div>
                      <div className="compare-row">
                        <dt>Model tahmini</dt>
                        <dd className="price">{formatPrice(item.listing.predicted_price)}</dd>
                      </div>
                      <div className="compare-row">
                        <dt>Piyasa farkı</dt>
                        <dd
                          className="diff"
                          data-kind={item.listing.is_deal ? 'deal' : item.listing.diff_pct > 0 ? 'over' : 'near'}
                        >
                          {formatSignedPercent(item.listing.diff_pct)}
                        </dd>
                      </div>
                      <div className="compare-row">
                        <dt>Güven aralığı</dt>
                        <dd className="price">
                          {formatPrice(item.listing.lower_bound)} –{' '}
                          {formatPrice(item.listing.upper_bound)}
                        </dd>
                      </div>
                      <div className="compare-row">
                        <dt>Yakıt / vites</dt>
                        <dd>
                          {item.listing.fuel_type ?? '—'} · {item.listing.transmission ?? '—'}
                        </dd>
                      </div>
                      <div className="compare-row">
                        <dt>Hasar kaydı</dt>
                        <dd>{item.listing.damage_record ? 'Var' : 'Yok'}</dd>
                      </div>
                    </dl>

                    <p className="band-caption stack-3">
                      {item.reason_summary.replace(/\*\*/g, '')}
                    </p>

                    <button
                      type="button"
                      className="link-btn link-btn-sm stack-3"
                      onClick={() => onRemove(item.listing.id)}
                    >
                      Seçimden çıkar
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      ) : null}
    </div>
  )
}
