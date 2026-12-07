// Kaydedilen ilanlar paneli.
//
// Üyeye özel; ziyaretçiye açık değil. Liste boşsa tek cümle + tek eylem
// gösterilir.

import { useCallback, useEffect, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { savedApi } from '../api/endpoints'
import type { SavedListing } from '../api/types'
import { formatKm, formatPrice, formatSignedPercent, formatYear } from '../lib/format'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

export interface SavedPanelProps {
  open: boolean
  onClose: () => void
  onBrowseDeals: () => void
  refreshKey: number
  onChanged: () => void
}

export function SavedPanel({ open, onClose, onBrowseDeals, refreshKey, onChanged }: SavedPanelProps) {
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
      setItems([])
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Kaydedilen ilanlar yüklenemedi. Yeniden deneyin.',
      )
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [open, load, refreshKey])

  useEffect(() => {
    if (!open) return
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  if (!open) return null

  async function remove(listingId: number) {
    setBusyId(listingId)
    try {
      await savedApi.remove(listingId)
      setItems((current) => (current ? current.filter((item) => item.listing.id !== listingId) : current))
      onChanged()
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Kayıt kaldırılamadı. Yeniden deneyin.',
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div
      className="overlay"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="saved-title">
        <div className="dialog-head">
          <h2 id="saved-title">Kaydettiklerim</h2>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Paneli kapat">
            ✕
          </button>
        </div>

        <div className="dialog-body">
          {error ? (
            <ErrorState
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
                <button type="button" className="btn btn-sm" onClick={onBrowseDeals}>
                  Fırsatlara göz at
                </button>
              }
            >
              Fırsat panosundan “İlanı Kaydet” ile ilanları buraya ekleyebilirsiniz.
            </EmptyState>
          ) : (
            <ul className="compare-rows">
              {items.map((item) => (
                <li key={item.listing.id} className="compare-row">
                  <div className="min-w-0">
                    <p className="board-title">
                      {item.listing.title ?? `${item.listing.brand} ${item.listing.model}`}
                    </p>
                    <p className="board-sub">
                      {formatYear(item.listing.model_year)} · {formatKm(item.listing.km)}
                      {item.listing.city ? ` · ${item.listing.city}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="price">{formatPrice(item.listing.asking_price)}</p>
                    <p className="diff" data-kind={item.listing.is_deal ? 'deal' : 'near'}>
                      {formatSignedPercent(item.listing.diff_pct)}
                    </p>
                    <button
                      type="button"
                      className="link-btn link-btn-sm"
                      onClick={() => void remove(item.listing.id)}
                      disabled={busyId === item.listing.id}
                    >
                      {busyId === item.listing.id ? 'Kaldırılıyor' : 'Kaydı kaldır'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="dialog-foot">
          Kaydettiğiniz ilanlar fiyat değişikliklerinde otomatik güncellenir.
        </div>
      </div>
    </div>
  )
}
