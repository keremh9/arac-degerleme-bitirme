// Tam sayfa ilan detayı (#/ilan/<id>).
//
// Faz 2'de detay bir pencere (modal) içinde açılıyordu; Faz 2.5'te kendi
// sayfasına taşındı. Nedenleri:
//   * Adres paylaşılabilir ve tarayıcı geri tuşu vitrine döner.
//   * Galeri ve gider özeti dar bir pencerede sıkışmaz.
//   * Mobilde tam genişlik kullanılır.
//
// Sayfa: üstte "← İlanlara Dön", solda galeri (fotoğrafa tıklayınca tam ekran
// büyütme), sağda fiyat/model karşılaştırması, satıcı kartı ve 2026 gider
// özeti.
//
// Satıcı gizliliği: e-posta ve tam soyad **hiç** gösterilmez. Sunucu yalnızca
// maskelenmiş adı (`owner_display_name`, örn. "Kerem H.") ve — satıcı izin
// verdiyse — telefon numarasını gönderir. Telefon yoksa "Ara" düğmesi hiç
// çizilmez.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ApiError, listingsApi, priceStatus, savedApi } from '../api/client'
import type { ListingDetail, Role } from '../api/types'
import { formatKm, formatPercent, formatPrice, formatSignedPrice, formatYear } from '../lib/format'
import { Lightbox } from './Lightbox'
import { SellerIdentity } from './SellerIdentity'
import { ErrorState, SkeletonRows } from './ui'

export interface ListingDetailPageProps {
  listingId: number
  /** Giriş yapmış kullanıcının kimliği; ziyaretçide null. */
  userId: number | null
  /** Giriş yapan kullanıcının rolü — admin tüm ilanları yönetebilir. */
  userRole?: Role | null
  onBack: () => void
  onRequireAuth: () => void
  /** Sahip/admin: ilanı düzenle (ilan verme sayfası o ilanla açılır). */
  onEdit?: (listingId: number) => void
  /** Sahip/admin: ilanı sil ve vitrine dön. */
  onDeleted?: (listingId: number) => void
  /** Onaylı galeri adına tıklanınca: vitrin yalnızca o galeriye süzülür. */
  onBrowseDealer?: (dealerName: string) => void
}

/**
 * `0532 123 45 67` → `tel:+905321234567`.
 *
 * Sunucu numarayı okunabilir biçimde gönderir; arama bağlantısı için yalnızca
 * rakam ve ülke kodu gerekir.
 */
function telHref(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('90') && digits.length === 12) return `tel:+${digits}`
  if (digits.startsWith('0') && digits.length === 11) return `tel:+90${digits.slice(1)}`
  return `tel:${digits}`
}

/** iPhone (SF Symbols) tarzı ahize ikonu. */
function PhoneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M6.6 10.8c1.2 2.3 3.1 4.2 5.4 5.4l1.8-1.8c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.5.6.6 0 1 .4 1 1V19c0 .6-.4 1-1 1C10.3 20 4 13.7 4 6c0-.6.4-1 1-1h3.2c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.5.1.4 0 .8-.3 1l-1.9 1.3z"
        fill="currentColor"
      />
    </svg>
  )
}

/** Konum iğnesi ikonu — galeri adresinin solunda, 14px. */
function AddressIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 2.5c-4 0-7.2 3.1-7.2 7 0 5.2 7.2 12 7.2 12s7.2-6.8 7.2-12c0-3.9-3.2-7-7.2-7Zm0 9.6a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4Z"
        fill="currentColor"
      />
    </svg>
  )
}

export function ListingDetailPage({
  listingId,
  userId,
  userRole = null,
  onBack,
  onRequireAuth,
  onEdit,
  onDeleted,
  onBrowseDealer,
}: ListingDetailPageProps) {
  const [detail, setDetail] = useState<ListingDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [activePhoto, setActivePhoto] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [phoneOpen, setPhoneOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setDetail(null)
    setActivePhoto(0)
    setPhoneOpen(false)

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
  const title = detail ? (detail.title ?? `${detail.brand} ${detail.model}`) : 'İlan'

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

  // Düzenle/Sil yalnızca ilan sahibine veya admin'e (bkz. backend
  // `roles.can_manage_listing`). Başkasının ilanında bu butonlar çizilmez.
  const canManage = detail
    ? userRole === 'admin' || (userId !== null && detail.owner_id === userId)
    : false

  const removeListing = useCallback(async () => {
    if (!detail) return
    const confirmed = window.confirm(
      `“${detail.title ?? `${detail.brand} ${detail.model}`}” ilanı kalıcı olarak silinecek. Onaylıyor musunuz?`,
    )
    if (!confirmed) return
    try {
      await listingsApi.remove(detail.id)
      onDeleted?.(detail.id)
    } catch (caught) {
      setSaveError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'İlan silinemedi.',
      )
    }
  }, [detail, onDeleted])

  // Sayfa başlığı ilan adını taşısın (paylaşılabilir bağlantı, sekme başlığı).
  useEffect(() => {
    if (!detail) return
    const previous = document.title
    document.title = `${title} — Araç Değer`
    return () => {
      document.title = previous
    }
  }, [detail, title])

  return (
    <div className="shell detail-page">
      <div className="detail-page-head">
        <button type="button" className="btn btn-sm btn-quiet" onClick={onBack}>
          ← İlanlara Dön
        </button>
      </div>

      {loading ? (
        <div className="card detail-loading">
          <SkeletonRows rows={8} label="İlan detayı yükleniyor" />
        </div>
      ) : error || !detail ? (
        <ErrorState
          title="İlan açılamadı"
          action={
            <button type="button" className="btn btn-primary" onClick={onBack}>
              İlanlara Dön
            </button>
          }
        >
          {error ?? 'İlan bulunamadı veya yayından kaldırılmış.'}
        </ErrorState>
      ) : (
        <>
          <div className="detail-page-title">
            <div className="detail-page-title-main">
              <h1>{title}</h1>
              <p className="detail-page-meta">
                {detail.brand} {detail.model} · {formatYear(detail.model_year)}
                {detail.equipment ? ` · ${detail.equipment}` : ''}
                {detail.city ? ` · ${detail.city}` : ''}
              </p>
            </div>

            {/* Sahip/admin: kompakt Düzenle ve Sil. */}
            {canManage ? (
              <div className="detail-owner-actions">
                {onEdit ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onEdit(detail.id)}
                  >
                    Düzenle
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={removeListing}
                >
                  Sil
                </button>
              </div>
            ) : null}
          </div>

          <div className="detail-layout detail-layout-page">
            {/* --- Galeri --------------------------------------------------- */}
            <div className="detail-gallery">
              <button
                type="button"
                className="detail-photo detail-photo-button"
                onClick={() => {
                  if (photos.length > 0) setLightboxOpen(true)
                }}
                aria-label={photos.length > 0 ? 'Fotoğrafı tam ekran aç' : 'Fotoğraf yok'}
                disabled={photos.length === 0}
              >
                {current ? (
                  <img src={current} alt={title} />
                ) : (
                  <span className="listing-media-empty">Bu ilanda fotoğraf yok</span>
                )}
                {photos.length > 0 ? (
                  <span className="detail-zoom-hint" aria-hidden="true">
                    Büyüt
                  </span>
                ) : null}
              </button>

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
                        <img src={url} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                  <div className="detail-nav">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        setActivePhoto((index) => (index - 1 + photos.length) % photos.length)
                      }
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

              <section className="card detail-description-card">
                <h2 className="detail-subtitle">Araç Bilgileri</h2>
                <dl className="detail-facts detail-facts-wide">
                  <div>
                    <dt>Kilometre</dt>
                    <dd className="num">{formatKm(detail.km)}</dd>
                  </div>
                  <div>
                    <dt>Yakıt</dt>
                    <dd>{detail.fuel_type ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Vites</dt>
                    <dd>{detail.transmission ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Kasa</dt>
                    <dd>{detail.body_type ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Motor</dt>
                    <dd className="num">
                      {detail.engine_cc ? `${Math.round(detail.engine_cc)} cc` : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Ağır hasar</dt>
                    <dd>{detail.damage_record ? 'Var' : 'Yok'}</dd>
                  </div>
                </dl>
              </section>

              {detail.description ? (
                <section className="card detail-description-card">
                  <h2 className="detail-subtitle">Satıcı Açıklaması</h2>
                  <p className="detail-description-text">{detail.description}</p>
                </section>
              ) : null}
            </div>

            {/* --- Yan panel ------------------------------------------------ */}
            <aside className="detail-side">
              <section className="card detail-buy-card">
                <div className="detail-price-block">
                  <div className="detail-price-main">
                    <span className="detail-price-label">Satıcının İstediği Fiyat</span>
                    <span className="detail-price num">{formatPrice(detail.asking_price)}</span>
                  </div>
                  {status ? (
                    <span className="listing-status" data-price-status={status.tone}>
                      {status.label}
                    </span>
                  ) : null}
                </div>

                {/* Sistemin tahmini değeri satıcının fiyatının hemen yanında:
                    fark tutarı ve yüzdesi tek bakışta görünür. */}
                <div
                  className="detail-price-compare"
                  data-tone={status?.tone ?? 'fair'}
                  role="group"
                  aria-label="Sistem tahmini ile karşılaştırma"
                >
                  <span className="detail-price-compare-label">Sistem Tahmini Değer</span>
                  <strong className="num">{formatPrice(detail.predicted_price)}</strong>
                  <span className="detail-price-compare-diff num">
                    {formatSignedPrice(detail.asking_price - detail.predicted_price)} (
                    {formatPercent(Math.abs(detail.diff_pct))}){' '}
                    {detail.diff_pct < 0
                      ? 'piyasa tahmininin altında'
                      : detail.diff_pct > 0
                        ? 'piyasa tahmininin üzerinde'
                        : 'piyasa tahmininde'}
                  </span>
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
                      {formatSignedPrice(detail.asking_price - detail.predicted_price)} (
                      {formatPercent(detail.diff_pct)})
                    </dd>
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
              </section>

              {/* --- Satıcı ------------------------------------------------- */}
              <section className="card detail-seller-card">
                <h2 className="detail-subtitle">Satıcı</h2>
                <div className="seller-row">
                  {/* Onaylı galeride galeri logosu + adı, bireyselde maskelenmiş
                      ad + baş harf avatarı (bkz. SellerIdentity). */}
                  {/* Galeri adı tıklanabilir: o galerinin tüm ilanları vitrinde
                      süzülür (`GET /listings?dealer=<ad>`). */}
                  <SellerIdentity
                    displayName={detail.owner_display_name}
                    role={detail.seller_role}
                    dealerName={detail.dealer_name}
                    dealerLogoUrl={detail.dealer_logo_url}
                    size="md"
                    showBadge={false}
                    onDealerClick={
                      detail.seller_role === 'dealer' && detail.dealer_name && onBrowseDealer
                        ? () => {
                            if (detail.dealer_name) onBrowseDealer(detail.dealer_name)
                          }
                        : undefined
                    }
                  />
                  {detail.seller_role === 'dealer' && detail.dealer_name && onBrowseDealer ? (
                    <button
                      type="button"
                      className="btn btn-sm seller-listings-link"
                      onClick={() => {
                        if (detail.dealer_name) onBrowseDealer(detail.dealer_name)
                      }}
                    >
                      Tüm ilanlarını gör
                    </button>
                  ) : null}
                </div>
                <div className="seller-badge-line">
                  {detail.seller_role === 'dealer' ? (
                    <>
                      <span className="seller-note">Onaylı galeri hesabı</span>
                      {detail.dealer_address ? (
                        <span className="seller-address">
                          <AddressIcon />
                          <span>{detail.dealer_address}</span>
                        </span>
                      ) : null}
                    </>
                  ) : detail.seller_role === 'admin' ? (
                    <span className="seller-note">Platform yöneticisi</span>
                  ) : (
                    <span className="seller-note">
                      {detail.seller_type ?? 'Sahibinden'} · İlan sahibi
                    </span>
                  )}
                </div>

                {/* "Ara": yalnızca satıcı telefonla iletişime izin verdiyse. */}
                {detail.owner_phone ? (
                  phoneOpen ? (
                    <div className="seller-phone-open" aria-live="polite">
                      <a className="seller-phone-number num" href={telHref(detail.owner_phone)}>
                        {detail.owner_phone}
                      </a>
                      <a className="btn btn-primary btn-block btn-call" href={telHref(detail.owner_phone)}>
                        <PhoneIcon />
                        <span>Ara</span>
                      </a>
                      <p className="seller-note">
                        Numara satıcının izniyle gösteriliyor.
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-block btn-call"
                      onClick={() => setPhoneOpen(true)}
                    >
                      <PhoneIcon />
                      <span>Ara</span>
                    </button>
                  )
                ) : (
                  <p className="seller-note">
                    Satıcı telefonla iletişime izin vermedi. İletişim için ilan
                    açıklamasına bakın.
                  </p>
                )}
              </section>

              {/* --- 2026 gider özeti ---------------------------------------- */}
              {detail.gider_ozeti ? (
                <section className="card detail-expenses-card">
                  <h2 className="detail-subtitle">2026 Devir ve MTV Özeti</h2>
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
            </aside>
          </div>
        </>
      )}

      {lightboxOpen && photos.length > 0 ? (
        <Lightbox
          photos={photos}
          index={activePhoto}
          onIndexChange={setActivePhoto}
          onClose={() => setLightboxOpen(false)}
          caption={title}
        />
      ) : null}
    </div>
  )
}
