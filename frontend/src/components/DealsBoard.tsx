// "Günün Fırsat Araçları" — ince çizgi ve başlık şeridiyle ayrılan pano.
//
// Yoğun liste düzeni: fotoğraf yok, plaka benzeri rozet var. Satıra tıklayınca
// "Neden ucuz?" şeridi açılır: istenen fiyat ile model tahmini farkı, TL ve
// yüzde avantajı, öne çıkan araç ve SHAP faktörleri.
//
// Üyeler ilanı kaydedebilir; ziyaretçiye giriş paneli açılır.

import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { listingsApi, savedApi } from '../api/endpoints'
import type { ListingDetail, ListingWithMeta } from '../api/types'
import { formatKm, formatPrice, formatSignedPercent, formatSignedPrice, formatYear } from '../lib/format'
import { useSession } from '../state/session'
import { EmptyState, ErrorState, SectionHead, SkeletonRows } from './ui'

export interface DealsBoardProps {
  onRequireAuth: (afterLogin: () => void, reason: string) => void
  onRequestCompare: (listing: ListingWithMeta) => void
  isInCompare: (listingId: number) => boolean
  refreshKey: number
  /** Kaydetme durumu değiştiğinde üst çubuktaki sayacı günceller. */
  onSavedChange: (delta: number) => void
}

/** Plaka benzeri rozet: marka kısaltması + yıl. Fotoğraf olmadığında kimlik. */
function plateText(listing: ListingWithMeta): string {
  const brand = listing.brand.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü]/g, '').slice(0, 2).toUpperCase()
  const digits = String(Math.round(listing.km)).padStart(6, '0').slice(-3)
  return `${brand} ${Math.round(listing.model_year)} · ${digits}`
}

export function DealsBoard({
  onRequireAuth,
  onRequestCompare,
  isInCompare,
  refreshKey,
  onSavedChange,
}: DealsBoardProps) {
  const { user } = useSession()
  const [listings, setListings] = useState<ListingWithMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [details, setDetails] = useState<Record<number, ListingDetail>>({})
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [savingId, setSavingId] = useState<number | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null)
    try {
      const response = await listingsApi.list({ deals_only: true, limit: 12 }, signal)
      setListings(response)
    } catch (caught) {
      if (isAbortError(caught)) return
      setListings([])
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Fırsat ilanları yüklenemedi. Bağlantıyı kontrol edip yeniden deneyin.',
      )
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load, refreshKey, user?.id])

  // Açılan fırsatın detayı: SHAP faktörleri ve fiyat kıyası buradan gelir.
  // Bağımlılık listesinde `details` yok: detay yüklendiğinde efekt yeniden
  // çalışıp isteği iptal etmemeli. Zaten yüklenmiş ilan için istek atlanır.
  const detailsRef = useRef(details)
  detailsRef.current = details

  useEffect(() => {
    if (openId === null || detailsRef.current[openId]) return

    const controller = new AbortController()
    setDetailLoading(true)
    setDetailError(null)
    listingsApi
      .detail(openId, controller.signal)
      .then((detail) => {
        setDetails((current) => ({ ...current, [openId]: detail }))
        setDetailLoading(false)
      })
      .catch((caught) => {
        if (isAbortError(caught)) return
        setDetailError(
          caught instanceof ApiError
            ? caught.message
            : 'İlan ayrıntısı yüklenemedi. Yeniden deneyin.',
        )
        setDetailLoading(false)
      })

    return () => controller.abort()
  }, [openId])

  const toggleSave = useCallback(
    (listing: ListingWithMeta) => {
      const perform = async () => {
        setSavingId(listing.id)
        try {
          if (listing.is_saved) {
            await savedApi.remove(listing.id)
          } else {
            await savedApi.save(listing.id)
          }
          setListings((current) =>
            current
              ? current.map((item) =>
                  item.id === listing.id ? { ...item, is_saved: !item.is_saved } : item,
                )
              : current,
          )
          onSavedChange(listing.is_saved ? -1 : 1)
        } catch (caught) {
          setError(
            caught instanceof ApiError
              ? caught.message
              : 'Kaydetme işlemi tamamlanamadı. Yeniden deneyin.',
          )
        } finally {
          setSavingId(null)
        }
      }

      if (!user) {
        onRequireAuth(perform, 'İlanı kaydetmek için giriş yapın. Liste yerinde kalır.')
        return
      }
      void perform()
    },
    [user, onRequireAuth, onSavedChange],
  )

  return (
    <section className="section" aria-labelledby="deals-title">
      <SectionHead
        id="deals-title"
        title="Günün Fırsat Araçları"
        note="İstenen fiyatı model tahmininin en az %10 altında olan ilanlar. En avantajlı ilan üstte."
        actions={
          listings && listings.length > 0 ? (
            <span className="eyebrow">{listings.length} ilan</span>
          ) : null
        }
      />

      {error ? (
        <ErrorState
          title="Fırsat listesi getirilemedi"
          action={
            <button type="button" className="btn btn-sm" onClick={() => void load()}>
              Yeniden dene
            </button>
          }
        >
          {error}
        </ErrorState>
      ) : listings === null ? (
        <SkeletonRows rows={5} label="Fırsat ilanları yükleniyor" />
      ) : listings.length === 0 ? (
        <EmptyState title="Şu anda fırsat ilanı yok">
          Yeni ilan eklendiğinde fırsat kuralına uyanlar burada listelenir.
        </EmptyState>
      ) : (
        <div className="board">
          {listings.map((listing) => {
            const open = openId === listing.id
            const detail = details[listing.id]
            const inCompare = isInCompare(listing.id)

            return (
              <div key={listing.id} className="board-row">
                <span className="board-badge" aria-hidden="true">
                  {plateText(listing)}
                </span>

                <div className="board-vehicle">
                  <p className="board-title">
                    {listing.title ?? `${listing.brand} ${listing.model}`}
                  </p>
                  <p className="board-sub">
                    {formatYear(listing.model_year)} · {formatKm(listing.km)} ·{' '}
                    {listing.fuel_type ?? 'Yakıt belirtilmemiş'}
                    {listing.city ? ` · ${listing.city}` : ''}
                  </p>
                </div>

                <div className="board-cell">
                  <span className="board-cell-label">İstenen</span>
                  <span className="price block-price">
                    {formatPrice(listing.asking_price)}
                  </span>
                </div>

                <div className="board-cell">
                  <span className="board-cell-label">Model tahmini</span>
                  <span className="price block-price">
                    {formatPrice(listing.predicted_price)}
                  </span>
                </div>

                <div className="board-cell">
                  <span className="board-cell-label">Fark</span>
                  <span className="diff block-price" data-kind="deal">
                    {formatSignedPercent(listing.diff_pct)}
                  </span>
                </div>

                <div className="board-actions">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    aria-expanded={open}
                    aria-controls={`reason-${listing.id}`}
                    onClick={() => setOpenId(open ? null : listing.id)}
                  >
                    {open ? 'Kapat' : 'Neden ucuz?'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => toggleSave(listing)}
                    disabled={savingId === listing.id}
                    aria-pressed={listing.is_saved}
                  >
                    {savingId === listing.id
                      ? 'Kaydediliyor'
                      : listing.is_saved
                        ? 'Kayıtlı'
                        : 'İlanı Kaydet'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => onRequestCompare(listing)}
                    disabled={inCompare}
                  >
                    {inCompare ? 'Listede' : 'Karşılaştır'}
                  </button>
                </div>

                {open ? (
                  <div className="board-reason" id={`reason-${listing.id}`}>
                    {detailLoading && !detail ? (
                      <SkeletonRows rows={3} label="Fırsat gerekçesi yükleniyor" />
                    ) : detailError && !detail ? (
                      <p className="form-error" role="alert">
                        {detailError}
                      </p>
                    ) : detail ? (
                      <>
                        <dl className="reason-grid">
                          <div className="reason-item">
                            <dt>Piyasa farkı</dt>
                            <dd className="money">
                              {formatSignedPrice(listing.asking_price - listing.predicted_price)}
                            </dd>
                          </div>
                          <div className="reason-item">
                            <dt>Tahmine göre</dt>
                            <dd className="money">{formatSignedPercent(listing.diff_pct)}</dd>
                          </div>
                          <div className="reason-item">
                            <dt>Emsal ortancası</dt>
                            <dd className="money">
                              {formatPrice(detail.comparison.comparable_summary.median_price)}
                            </dd>
                          </div>
                          <div className="reason-item">
                            <dt>Emsal sayısı</dt>
                            <dd>
                              {detail.comparison.comparable_summary.count} ilan
                            </dd>
                          </div>
                        </dl>
                        <p className="reason-summary">
                          {detail.reason_summary.replace(/\*\*/g, '')}
                        </p>
                        {detail.explanation.top_negative.length > 0 ? (
                          <p className="band-caption">
                            Fiyatı aşağı çeken başlıca etkenler:{' '}
                            {detail.explanation.top_negative
                              .slice(0, 3)
                              .map((factor) => factor.label)
                              .join(', ')}
                            .
                          </p>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
