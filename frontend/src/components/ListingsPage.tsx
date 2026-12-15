// İlanlar vitrini (#/ilanlar).
//
// Vitrin herkese açıktır: gerçek kullanıcıların yüklediği ilanlar **4 sütunlu
// kompakt** ızgarada listelenir (bkz. ListingCard). Hiç ilan yoksa sahte veri
// gösterilmez; kurumsal bir boş durum kartı ve "İlk İlanı Oluştur" düğmesi
// çıkar.
//
// Faz 3 değişiklikleri:
//   * Kartlarda "Kaydet" düğmesi **yoktur**; kaydetme yalnızca ilan detayında.
//   * Filtre çubuğunda "Sadece Onaylı Galeriler" seçeneği (`only_dealers`).
//   * Düzenle / Sil ikonları yalnızca ilan sahibine veya admin'e görünür.
//
// Satıcı gizliliği: kartlarda maskelenmiş ad ("Kerem H.") veya onaylı
// galeride ticari ünvan görünür; e-posta ve tam soyad hiçbir yerde yazılmaz
// (sunucu da göndermez).

import { useCallback, useEffect, useState } from 'react'

import { ApiError, listingsApi } from '../api/client'
import type { ListingWithMeta, Role } from '../api/types'
import { EmptyState, ErrorState, SkeletonRows } from './ui'
import { ListingCard } from './ListingCard'

export interface ListingsPageProps {
  /** Giriş yapmış kullanıcının kimliği; ziyaretçide null. */
  userId: number | null
  /** Giriş yapan kullanıcının rolü (Düzenle/Sil görünürlüğü için). */
  userRole?: Role | null
  /** Giriş yoksa işlem için üyelik penceresi açılır. */
  onRequireAuth: () => void
  onCreateListing: () => void
  /** Yalnızca kendi ilanlarını gösterme modu ("İlanlarım"). */
  mineOnly: boolean
  onToggleMine: () => void
  /** Liste yenilenmesini tetiklemek için dış sayaç (ilan yayımlandığında). */
  refreshKey: number
  /** Karta tıklandığında: tam sayfa ilan detayına gider (#/ilan/<id>). */
  onOpenListing: (listingId: number) => void
  /** Düzenle ikonu: ilan verme sayfasına o ilanla gider. */
  onEditListing?: (listingId: number) => void
}

export function ListingsPage({
  userId,
  userRole = null,
  onRequireAuth,
  onCreateListing,
  mineOnly,
  onToggleMine,
  refreshKey,
  onOpenListing,
  onEditListing,
}: ListingsPageProps) {
  const [items, setItems] = useState<ListingWithMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [onlyDealers, setOnlyDealers] = useState(false)

  const isAdmin = userRole === 'admin'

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
      .list(
        { owner_me: mineOnly, only_dealers: onlyDealers },
        controller.signal,
      )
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
  }, [mineOnly, onlyDealers, refreshKey, retry, userId])

  const reload = useCallback(() => setRetry((value) => value + 1), [])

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
              ? 'Yayımladığınız ilanlar. Bir ilanı düzenleyebilir, silebilir veya detayını açabilirsiniz.'
              : 'Satıcıların yayımladığı gerçek araç ilanları. Kartın üzerine tıklayarak fotoğraflara, açıklamaya ve 2026 gider özetine ulaşın.'}
          </p>
        </div>

        <div className="page-head-actions">
          {/* Sadece onaylı galeriler: vitrinde kurumsal satıcıya odaklanma. */}
          {!mineOnly ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setOnlyDealers((value) => !value)}
              aria-pressed={onlyDealers}
            >
              {onlyDealers ? '✓ Sadece Onaylı Galeriler' : 'Sadece Onaylı Galeriler'}
            </button>
          ) : null}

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
          {[0, 1, 2, 3].map((index) => (
            <div className="card" style={{ padding: 'var(--space-4)' }} key={index}>
              <SkeletonRows rows={3} label="İlanlar yükleniyor" />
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
          title={
            mineOnly
              ? 'Henüz ilanınız yok'
              : onlyDealers
                ? 'Onaylı galeri ilanı yok'
                : 'Henüz yayımlanmış ilan yok'
          }
          action={
            onlyDealers ? (
              <button type="button" className="btn btn-primary" onClick={() => setOnlyDealers(false)}>
                Tüm İlanları Göster
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onCreateListing}>
                İlk İlanı Oluştur
              </button>
            )
          }
        >
          {mineOnly
            ? 'İlk ilanınızı oluşturduğunuzda burada listelenecek.'
            : onlyDealers
              ? 'Şu anda onaylı galeri hesabından yayımlanmış ilan bulunmuyor.'
              : 'Vitrin gerçek satıcı ilanlarıyla dolar. İlk ilanı siz oluşturun: aracınızı katalogdan seçin, fiyatınızı yazın ve fotoğraflarınızı ekleyin.'}
        </EmptyState>
      ) : (
        <div className="listing-grid">
          {items?.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              isOwner={userId !== null && listing.owner_id === userId}
              isAdmin={isAdmin}
              busy={busyId === listing.id}
              onOpen={() => onOpenListing(listing.id)}
              onEdit={onEditListing ? () => onEditListing(listing.id) : undefined}
              onRemove={() => remove(listing)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
