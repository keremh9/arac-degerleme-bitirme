// Kaydettiklerim sayfası: üyeye özel, ayrı görünüm.
//
// Liste boşsa tek cümle + tek eylem. Panellerde gösterim yerine sayfa
// kullanılır; böylece katman açıp kapatma yükü yok.

import { useCallback, useEffect, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { savedApi } from '../api/endpoints'
import type { SavedListing } from '../api/types'
import { formatKm, formatPrice, formatSignedPercent, formatYear } from '../lib/format'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

export interface SavedPageProps {
  refreshKey: number
  onChanged: () => void
  onBrowse: () => void
  onRequireAuth: (afterLogin: () => void, reason: string) => void
}

export function SavedPage({ refreshKey, onChanged, onBrowse, onRequireAuth }: SavedPageProps) {
  const [items, setItems] = useState<SavedListing[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null)
    try {
      const response = await savedApi.list(signal)
      setItems(response)
    } catch (caught) {
      if (isAbortError(caught)) return
      if (caught instanceof ApiError && caught.status === 401) {
        setItems([])
        onRequireAuth(() => undefined, 'Kaydettiklerinizi görmek için giriş yapın.')
        return
      }
      setItems([])
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Kaydedilen ilanlar yüklenemedi. Yeniden deneyin.',
      )
    }
  }, [onRequireAuth])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load, refreshKey])

  const remove = useCallback(
    async (listingId: number) => {
      setBusyId(listingId)
      try {
        await savedApi.remove(listingId)
        setItems((current) =>
          current ? current.filter((item) => item.listing.id !== listingId) : current,
        )
        onChanged()
      } catch (caught) {
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'Kayıt kaldırılamadı. Yeniden deneyin.',
        )
      } finally {
        setBusyId(null)
      }
    },
    [onChanged],
  )

  return (
    <div className="shell narrow">
      <div className="page-head">
        <h1>Kaydettiklerim</h1>
        <p className="page-note">
          Kaydettiğiniz ilanlar fiyat değişikliklerinde güncellenir.
        </p>
      </div>

      {error ? (
        <ErrorState
          title="Kaydedilen ilanlar getirilemedi"
          action={
            <button type="button" className="btn btn-sm" onClick={() => void load()}>
              Yeniden dene
            </button>
          }
        >
          {error}
        </ErrorState>
      ) : items === null ? (
        <SkeletonRows rows={4} label="Kaydedilen ilanlar yükleniyor" />
      ) : items.length === 0 ? (
        <EmptyState
          title="Henüz ilan kaydetmediniz"
          action={
            <button type="button" className="btn btn-sm" onClick={onBrowse}>
              Vitrine göz at
            </button>
          }
        >
          İlan kartlarındaki “Kaydet” ile ilanları buraya ekleyebilirsiniz.
        </EmptyState>
      ) : (
        <ul className="saved-list">
          {items.map((item) => (
            <li className="saved-row" key={item.listing.id}>
              <div className="min-w-0">
                <p className="saved-title">
                  {item.listing.title ?? `${item.listing.brand} ${item.listing.model}`}
                </p>
                <p className="listing-sub">
                  {[formatYear(item.listing.model_year), formatKm(item.listing.km), item.listing.city]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="saved-figures">
                <span className="num saved-price">{formatPrice(item.listing.asking_price)}</span>
                <span
                  className="diff num"
                  data-kind={item.listing.is_deal ? 'deal' : 'near'}
                >
                  {formatSignedPercent(item.listing.diff_pct)}
                </span>
              </div>
              <button
                type="button"
                className="link-btn link-btn-sm"
                onClick={() => void remove(item.listing.id)}
                disabled={busyId === item.listing.id}
              >
                {busyId === item.listing.id ? 'Kaldırılıyor' : 'Kaydı kaldır'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
