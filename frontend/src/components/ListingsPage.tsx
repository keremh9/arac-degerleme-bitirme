// İlanlar vitrini (#/ilanlar).
//
// Vitrin herkese açıktır: gerçek kullanıcıların yüklediği ilanlar 3 sütunlu
// grid'de listelenir. Hiç ilan yoksa sahte veri gösterilmez; kurumsal bir boş
// durum kartı ve "İlk İlanı Oluştur" düğmesi çıkar.
//
// Kart üzerinde: gerçek kapak fotoğrafı (+ fotoğraf sayısı rozeti), başlık ve
// araç künyesi, şehir, satış fiyatı, modele göre durum etiketi ve üyeler için
// "Kaydet". İlan sahibi kendi kartında "İlanı Sil" görür.
//
// Faz 2.5: kart tıklaması artık pencere açmaz; tam sayfa ilan detayına
// (`#/ilan/<id>`) gider. Detayın kendi sayfası `ListingDetailPage.tsx`'tedir.
//
// Satıcı gizliliği: kartlarda yalnızca maskelenmiş ad ("Kerem H.") görünür;
// e-posta ve tam soyad hiçbir yerde yazılmaz (sunucu da göndermez).

import { useCallback, useEffect, useState } from 'react'

import { ApiError, listingsApi, savedApi } from '../api/client'
import type { ListingWithMeta } from '../api/types'
import { EmptyState, ErrorState, SkeletonRows } from './ui'
import { ListingCard } from './ListingCard'

export interface ListingsPageProps {
  /** Giriş yapmış kullanıcının kimliği; ziyaretçide null. */
  userId: number | null
  /** Giriş yoksa kaydetme/silme için üyelik penceresi açılır. */
  onRequireAuth: () => void
  onCreateListing: () => void
  /** Yalnızca kendi ilanlarını gösterme modu ("İlanlarım"). */
  mineOnly: boolean
  onToggleMine: () => void
  /** Liste yenilenmesini tetiklemek için dış sayaç (ilan yayımlandığında). */
  refreshKey: number
  /** Karta tıklandığında: tam sayfa ilan detayına gider (#/ilan/<id>). */
  onOpenListing: (listingId: number) => void
}

export function ListingsPage({
  userId,
  onRequireAuth,
  onCreateListing,
  mineOnly,
  onToggleMine,
  refreshKey,
  onOpenListing,
}: ListingsPageProps) {
  const [items, setItems] = useState<ListingWithMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // --- Liste --------------------------------------------------------------
  useEffect(() => {
    // "İlanlarım" yalnızca giriş yapmış kullanıcı için anlamlıdır.
    if (mineOnly && userId === null) {
      onRequireAuth()
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError(null)

    listingsApi
      .list({ owner_me: mineOnly }, controller.signal)
      .then((data) => {
        setItems(data)
        setLoading(false)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        setError(caught instanceof Error ? caught.message : 'İlanlar yüklenemedi.')
        setLoading(false)
      })

    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mineOnly, refreshKey, retry, userId])

  const reload = useCallback(() => setRetry((value) => value + 1), [])

  // --- Kaydet / kaydı kaldır ---------------------------------------------
  const toggleSaved = useCallback(
    async (listing: ListingWithMeta) => {
      if (userId === null) {
        onRequireAuth()
        return
      }
      setBusyId(listing.id)
      setActionError(null)
      try {
        if (listing.is_saved) await savedApi.remove(listing.id)
        else await savedApi.save(listing.id)

        setItems((current) =>
          current
            ? current.map((item) =>
                item.id === listing.id ? { ...item, is_saved: !listing.is_saved } : item,
              )
            : current,
        )
      } catch (caught) {
        setActionError(
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : 'İşlem tamamlanamadı.',
        )
      } finally {
        setBusyId(null)
      }
    },
    [onRequireAuth, userId],
  )

  // --- Sil ----------------------------------------------------------------
  const remove = useCallback(
    async (listing: ListingWithMeta) => {
      const confirmed = window.confirm(
        `“${listing.title ?? `${listing.brand} ${listing.model}`}” ilanı kalıcı olarak silinecek. Onaylıyor musunuz?`,
      )
      if (!confirmed) return

      setBusyId(listing.id)
      setActionError(null)
      try {
        await listingsApi.remove(listing.id)
        setItems((current) => (current ? current.filter((item) => item.id !== listing.id) : current))
      } catch (caught) {
        setActionError(
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : 'İlan silinemedi.',
        )
      } finally {
        setBusyId(null)
      }
    },
    [],
  )

  // --- Görünüm ------------------------------------------------------------
  return (
    <div className="shell listings-page">
      <div className="page-head">
        <div>
          <h1>{mineOnly ? 'İlanlarım' : 'İlanlar'}</h1>
          <p>
            {mineOnly
              ? 'Yayımladığınız ilanlar. Bir ilanı silebilir, detayını açabilirsiniz.'
              : 'Satıcıların yayımladığı gerçek araç ilanları. Kartın üzerine tıklayarak fotoğraflara, açıklamaya ve 2026 gider özetine ulaşın.'}
          </p>
        </div>

        <div className="page-head-actions">
          {userId !== null ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onToggleMine}
              aria-pressed={mineOnly}
            >
              {mineOnly ? 'Tüm İlanlar' : 'İlanlarım'}
            </button>
          ) : null}
          <button type="button" className="btn btn-primary btn-sm" onClick={onCreateListing}>
            İlan Ver
          </button>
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
              <SkeletonRows rows={4} label="İlanlar yükleniyor" />
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="İlanlar yüklenemedi"
          action={
            <button type="button" className="btn btn-primary" onClick={reload}>
              Yeniden Dene
            </button>
          }
        >
          {error}
        </ErrorState>
      ) : items && items.length === 0 ? (
        <EmptyState
          title={mineOnly ? 'Henüz ilanınız yok' : 'Henüz yayımlanmış ilan yok'}
          action={
            <button type="button" className="btn btn-primary" onClick={onCreateListing}>
              İlk İlanı Oluştur
            </button>
          }
        >
          {mineOnly
            ? 'İlk ilanınızı oluşturduğunuzda burada listelenecek.'
            : 'Vitrin gerçek satıcı ilanlarıyla dolar. İlk ilanı siz oluşturun: aracınızı katalogdan seçin, fiyatınızı yazın ve fotoğraflarınızı ekleyin.'}
        </EmptyState>
      ) : (
        <div className="listing-grid">
          {items?.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              isOwner={userId !== null && listing.owner_id === userId}
              busy={busyId === listing.id}
              onOpen={() => onOpenListing(listing.id)}
              onToggleSaved={() => toggleSaved(listing)}
              onRemove={() => remove(listing)}
            />
          ))}
        </div>
      )}

    </div>
  )
}
