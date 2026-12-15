// Kaydettiklerim (#/kaydedilenler).
//
// Üst çubuktaki kullanıcı menüsünden açılır; giriş zorunludur (App bunu
// yönetir). Liste `GET /saved-listings` uç noktasından gelir ve en son
// kaydedilen ilk sırada durur.
//
// Kart burada da ortaktır (`ListingCard`); "Kaydet" düğmesi "Kaydı Kaldır"
// olarak davranır: kaldırılan ilan listeden hemen çıkar.

import { useCallback, useEffect, useState } from 'react'

import { ApiError, savedApi } from '../api/client'
import type { ListingWithMeta } from '../api/types'
import { ListingCard } from './ListingCard'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

export interface SavedListingsPageProps {
  userId: number | null
  /** Kaydedilmiş bir ilanın detayına git (#/ilan/<id>). */
  onOpenListing: (listingId: number) => void
  /** Vitrine dön (boş durumdaki bağlantı). */
  onBrowseListings: () => void
}

export function SavedListingsPage({
  userId,
  onOpenListing,
  onBrowseListings,
}: SavedListingsPageProps) {
  const [items, setItems] = useState<ListingWithMeta[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (userId === null) return

    const controller = new AbortController()
    setLoading(true)
    setError(null)

    savedApi
      .list(controller.signal)
      .then((rows) => {
        // Faz 3: kompakt kart satıcı rolü ve galeri kimliği bekler. Sunucu
        // bu alanları `SavedListingOut` içinde göndermiyor; gizlilik gereği
        // bireysel varsayılanla doldurulur ve rozet çizilmez.
        setItems(
          rows.map((row) => ({
            ...row.listing,
            is_saved: true,
            owner_display_name: '',
            owner_phone: null,
            seller_role: 'user' as const,
            dealer_name: null,
            dealer_logo_url: null,
          })),
        )
        setLoading(false)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        setError(caught instanceof Error ? caught.message : 'Kaydedilenler yüklenemedi.')
        setLoading(false)
      })

    return () => controller.abort()
  }, [userId, retry])

  const remove = useCallback(async (listing: ListingWithMeta) => {
    setBusyId(listing.id)
    setActionError(null)
    try {
      await savedApi.remove(listing.id)
      setItems((current) => (current ? current.filter((item) => item.id !== listing.id) : current))
    } catch (caught) {
      setActionError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Kayıt kaldırılamadı.',
      )
    } finally {
      setBusyId(null)
    }
  }, [])

  return (
    <div className="shell listings-page">
      <div className="page-head">
        <div>
          <h1>Kaydettiklerim</h1>
          <p>Beğendiğiniz ilanlar. Bir ilanı açabilir veya kaydını kaldırabilirsiniz.</p>
        </div>
      </div>

      {actionError ? (
        <div className="notice notice-warn" role="alert">
          <span className="notice-icon" aria-hidden="true">
            !
          </span>
          <span>{actionError}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="listing-grid">
          {[0, 1, 2].map((index) => (
            <div className="card" style={{ padding: 'var(--space-5)' }} key={index}>
              <SkeletonRows rows={4} label="Kaydedilenler yükleniyor" />
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Kaydedilenler yüklenemedi"
          action={
            <button type="button" className="btn btn-primary" onClick={() => setRetry((v) => v + 1)}>
              Yeniden Dene
            </button>
          }
        >
          {error}
        </ErrorState>
      ) : items && items.length === 0 ? (
        <EmptyState
          title="Henüz kaydedilmiş ilan yok"
          action={
            <button type="button" className="btn btn-primary" onClick={onBrowseListings}>
              İlanlara Göz At
            </button>
          }
        >
          Vitrinde bir ilanın altındaki “Kaydet” düğmesine bastığınızda o ilan
          burada listelenir.
        </EmptyState>
      ) : (
        <div className="listing-grid">
          {items?.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              isOwner={false}
              busy={busyId === listing.id}
              onOpen={() => onOpenListing(listing.id)}
              onRemove={() => remove(listing)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
