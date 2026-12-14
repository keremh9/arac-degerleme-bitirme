// İlanlar vitrini (#/ilanlar) ve ilan detay penceresi.
//
// Vitrin herkese açıktır: gerçek kullanıcıların yüklediği ilanlar 3 sütunlu
// grid'de listelenir. Hiç ilan yoksa sahte veri gösterilmez; kurumsal bir boş
// durum kartı ve "İlk İlanı Oluştur" düğmesi çıkar.
//
// Kart üzerinde: gerçek kapak fotoğrafı (+ fotoğraf sayısı rozeti), başlık ve
// araç künyesi, şehir, satış fiyatı, modele göre durum etiketi ve üyeler için
// "Kaydet". İlan sahibi kendi kartında "İlanı Sil" görür.
//
// Detay penceresi: tüm fotoğraflar arasında gezinilen galeri, teknik künye,
// satıcının tam açıklaması, model tahmini karşılaştırması ve 2026 devir/MTV
// gider özeti.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ApiError, listingsApi, priceStatus, savedApi } from '../api/client'
import type { ListingDetail, ListingWithMeta } from '../api/types'
import { formatKm, formatPrice, formatSignedPrice, formatYear } from '../lib/format'
import { Modal } from './Modal'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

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
}

export function ListingsPage({
  userId,
  onRequireAuth,
  onCreateListing,
  mineOnly,
  onToggleMine,
  refreshKey,
}: ListingsPageProps) {
  const [items, setItems] = useState<ListingWithMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [detailId, setDetailId] = useState<number | null>(null)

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
        if (detailId === listing.id) setDetailId(null)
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
    [detailId],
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
              onOpen={() => setDetailId(listing.id)}
              onToggleSaved={() => toggleSaved(listing)}
              onRemove={() => remove(listing)}
            />
          ))}
        </div>
      )}

      {detailId !== null ? (
        <ListingDetailModal
          listingId={detailId}
          userId={userId}
          onClose={() => setDetailId(null)}
          onRequireAuth={onRequireAuth}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Kart
// ---------------------------------------------------------------------------
function ListingCard({
  listing,
  isOwner,
  busy,
  onOpen,
  onToggleSaved,
  onRemove,
}: {
  listing: ListingWithMeta
  isOwner: boolean
  busy: boolean
  onOpen: () => void
  onToggleSaved: () => void
  onRemove: () => void
}) {
  const status = priceStatus(listing)
  const photoCount = listing.photo_urls.length

  return (
    <article className="listing-card card">
      <button type="button" className="listing-media" onClick={onOpen}>
        {listing.photo_url ? (
          <img src={listing.photo_url} alt={listing.title ?? `${listing.brand} ${listing.model}`} loading="lazy" />
        ) : (
          <span className="listing-media-empty">Fotoğraf yok</span>
        )}
        {photoCount > 1 ? (
          <span className="listing-photo-count num">{photoCount} fotoğraf</span>
        ) : null}
        <span className="listing-status" data-price-status={status.tone}>
          {status.label}
        </span>
      </button>

      <div className="listing-body">
        <button type="button" className="listing-title" onClick={onOpen}>
          {listing.title ?? `${listing.brand} ${listing.model}`}
        </button>

        <p className="listing-meta">
          {listing.brand} {listing.model} · {formatYear(listing.model_year)}
          {listing.equipment ? ` · ${listing.equipment}` : ''}
        </p>

        <p className="listing-tags">
          <span className="num">{formatKm(listing.km)}</span>
          {listing.fuel_type ? <span>{listing.fuel_type}</span> : null}
          {listing.transmission ? <span>{listing.transmission}</span> : null}
          {listing.city ? <span>{listing.city}</span> : null}
        </p>

        <div className="listing-price">
          <span className="listing-price-value num">{formatPrice(listing.asking_price)}</span>
          <span className="listing-price-note">
            Model tahmini <span className="num">{formatPrice(listing.predicted_price)}</span> (
            {formatSignedPrice(listing.asking_price - listing.predicted_price)})
          </span>
        </div>

        <div className="listing-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onToggleSaved}
            disabled={busy}
            aria-pressed={listing.is_saved}
          >
            {listing.is_saved ? 'Kaydedildi' : 'Kaydet'}
          </button>

          {isOwner ? (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={onRemove}
              disabled={busy}
            >
              İlanı Sil
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}

// ---------------------------------------------------------------------------
// Detay penceresi
// ---------------------------------------------------------------------------
function ListingDetailModal({
  listingId,
  userId,
  onClose,
  onRequireAuth,
}: {
  listingId: number
  userId: number | null
  onClose: () => void
  onRequireAuth: () => void
}) {
  const [detail, setDetail] = useState<ListingDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [activePhoto, setActivePhoto] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)

    listingsApi
      .detail(listingId, controller.signal)
      .then((data) => {
        setDetail(data)
        setLoading(false)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        setError(caught instanceof Error ? caught.message : 'İlan detayı yüklenemedi.')
        setLoading(false)
      })

    return () => controller.abort()
  }, [listingId])

  const photos = useMemo(() => {
    if (!detail) return []
    if (detail.photo_urls.length > 0) return detail.photo_urls
    return detail.photo_url ? [detail.photo_url] : []
  }, [detail])

  const current = photos[activePhoto] ?? photos[0] ?? null

  const toggleSaved = useCallback(async () => {
    if (!detail) return
    if (userId === null) {
      onRequireAuth()
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      if (detail.is_saved) await savedApi.remove(detail.id)
      else await savedApi.save(detail.id)
      setDetail({ ...detail, is_saved: !detail.is_saved })
    } catch (caught) {
      setSaveError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'İşlem tamamlanamadı.',
      )
    } finally {
      setSaving(false)
    }
  }, [detail, onRequireAuth, userId])

  const status = detail ? priceStatus(detail) : null

  return (
    <Modal
      title={detail?.title ?? 'İlan Detayı'}
      note={
        detail
          ? `${detail.brand} ${detail.model} · ${formatYear(detail.model_year)}${
              detail.equipment ? ` · ${detail.equipment}` : ''
            }`
          : undefined
      }
      onClose={onClose}
      className="modal-detail"
    >
      {loading ? (
        <SkeletonRows rows={6} label="İlan detayı yükleniyor" />
      ) : error || !detail ? (
        <ErrorState title="İlan açılamadı">{error ?? 'İlan bulunamadı.'}</ErrorState>
      ) : (
        <div className="detail-layout">
          {/* Galeri */}
          <div className="detail-gallery">
            <div className="detail-photo">
              {current ? (
                <img src={current} alt={detail.title ?? `${detail.brand} ${detail.model}`} />
              ) : (
                <span className="listing-media-empty">Bu ilanda fotoğraf yok</span>
              )}
            </div>

            {photos.length > 1 ? (
              <>
                <div className="detail-thumbs">
                  {photos.map((url, index) => (
                    <button
                      key={url}
                      type="button"
                      className="detail-thumb"
                      aria-pressed={index === activePhoto}
                      onClick={() => setActivePhoto(index)}
                      aria-label={`${index + 1}. fotoğraf`}
                    >
                      <img src={url} alt="" />
                    </button>
                  ))}
                </div>
                <div className="detail-nav">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setActivePhoto((index) => (index - 1 + photos.length) % photos.length)}
                  >
                    ← Önceki
                  </button>
                  <span className="num detail-nav-count">
                    {activePhoto + 1} / {photos.length}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setActivePhoto((index) => (index + 1) % photos.length)}
                  >
                    Sonraki →
                  </button>
                </div>
              </>
            ) : null}

            {detail.description ? (
              <section className="detail-description">
                <h3 className="detail-subtitle">Satıcı Açıklaması</h3>
                <p>{detail.description}</p>
              </section>
            ) : null}
          </div>

          {/* Yan panel */}
          <div className="detail-side">
            <div className="detail-price-block">
              <span className="detail-price num">{formatPrice(detail.asking_price)}</span>
              {status ? (
                <span className="listing-status" data-price-status={status.tone}>
                  {status.label}
                </span>
              ) : null}
            </div>

            <dl className="detail-facts">
              <div>
                <dt>Model Tahmini</dt>
                <dd className="num">{formatPrice(detail.predicted_price)}</dd>
              </div>
              <div>
                <dt>Güven Aralığı</dt>
                <dd className="num">
                  {formatPrice(detail.lower_bound)} – {formatPrice(detail.upper_bound)}
                </dd>
              </div>
              <div>
                <dt>Modele Göre Fark</dt>
                <dd className="num">
                  {detail.diff_pct >= 0 ? '+' : '−'}
                  {Math.abs(detail.diff_pct).toFixed(1).replace('.', ',')}%
                </dd>
              </div>
              <div>
                <dt>Kilometre</dt>
                <dd className="num">{formatKm(detail.km)}</dd>
              </div>
              <div>
                <dt>Yakıt / Vites</dt>
                <dd>
                  {[detail.fuel_type, detail.transmission].filter(Boolean).join(' · ') || '—'}
                </dd>
              </div>
              <div>
                <dt>Kasa / Motor</dt>
                <dd>
                  {[detail.body_type, detail.engine_cc ? `${Math.round(detail.engine_cc)} cc` : null]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </dd>
              </div>
              <div>
                <dt>Şehir</dt>
                <dd>{detail.city ?? '—'}</dd>
              </div>
              <div>
                <dt>Ağır Hasar</dt>
                <dd>{detail.damage_record ? 'Var' : 'Yok'}</dd>
              </div>
            </dl>

            <div className="detail-actions">
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={toggleSaved}
                disabled={saving}
              >
                {detail.is_saved ? 'Kaydedildi' : 'İlanı Kaydet'}
              </button>
              {saveError ? (
                <p className="form-error" role="alert">
                  {saveError}
                </p>
              ) : null}
            </div>

            {/* 2026 devir/MTV gider özeti */}
            {detail.gider_ozeti ? (
              <section className="detail-expenses">
                <h3 className="detail-subtitle">2026 Devir ve MTV Özeti</h3>
                <dl className="detail-facts">
                  <div>
                    <dt>{detail.gider_ozeti.noter_devir.kalem}</dt>
                    <dd className="num">{formatPrice(detail.gider_ozeti.noter_devir.toplam)}</dd>
                  </div>
                  <div>
                    <dt>{detail.gider_ozeti.mtv.kalem}</dt>
                    <dd className="num">{formatPrice(detail.gider_ozeti.mtv.yillik_tutar)}</dd>
                  </div>
                  <div>
                    <dt>Yıllık toplam (sigorta hariç)</dt>
                    <dd className="num">{formatPrice(detail.gider_ozeti.yillik_toplam)}</dd>
                  </div>
                </dl>
                <p className="expense-note">
                  Tutarlar resmî 2026 tarifelerinden hesaplanır; tablo bir referanstır.
                </p>
              </section>
            ) : null}
          </div>
        </div>
      )}
    </Modal>
  )
}
