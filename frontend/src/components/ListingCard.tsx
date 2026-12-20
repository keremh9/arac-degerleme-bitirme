// İlan kartı — vitrin, "İlanlarım" ve "Kaydettiklerim" sayfalarının ortak
// parçası.
//
// Faz 3'te kart **kompakt kurumsal vitrin** ölçüsüne indirildi (sahibinden
// vitrin / arabam liste görünümü): kartta yalnızca dört temel bilgi kalır.
//
//   1. Kapak fotoğrafı — sol üstte şeffaf fotoğraf sayısı rozeti; sağ üstte
//      yalnızca **ilan sahibine veya admin'e** görünen küçük Düzenle / Sil
//      ikonları.
//   2. Marka Model Paket — en fazla iki satır (`line-clamp: 2`).
//   3. Tek satır özet — `2017 • 118.000 km • Ağır Hasarsız`.
//   4. Alt satır — solda fiyat, sağda satıcı (onaylı galeride tik + logo).
//
// **Kartta "Kaydet" düğmesi yoktur.** Kaydetme yalnızca ilan detay
// sayfasındadır: liste taranırken her kartta ikinci bir eylem kalabalığı
// yaratmıyordu. Kartın tamamı tıklanabilir (`cursor: pointer`).
//
// Gizlilik: satıcı adı sunucudan maskelenmiş gelir ("Kerem H."); onaylı
// galeride ise ticari ünvan gösterilir. E-posta ve tam soyad hiçbir koşulda
// yazılmaz.

import type { ListingWithMeta } from '../api/types'
import { formatKm, formatPriceNumber, formatYear } from '../lib/format'
import { SellerIdentity } from './SellerIdentity'

export interface ListingCardProps {
  listing: ListingWithMeta
  /** Kart sahibi kendi ilanına bakıyor mu? (Düzenle/Sil görünürlüğü) */
  isOwner: boolean
  /** Giriş yapan kullanıcı admin mi? (Tüm ilanlarda Düzenle/Sil görünür) */
  isAdmin?: boolean
  /** İşlem sürerken ikonlar kilitlenir. */
  busy?: boolean
  onOpen: () => void
  /** Yalnızca sahip/admin görür. */
  onEdit?: () => void
  /** Yalnızca sahip/admin görür. */
  onRemove?: () => void
  /** Onaylı galeri adına tıklanınca: yalnızca o galerinin ilanları listelenir. */
  onBrowseDealer?: (dealerName: string) => void
}

/** Kalem (düzenle) ikonu — 14px, ince çizgi. */
function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 20h4.2L20 8.2 15.8 4 4 15.8V20Zm12.9-14.7 1.8 1.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Çöp kutusu ikonu — 14px. */
function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 7h16M10 7V4.8h4V7M6.4 7l.9 12.2h9.4L17.6 7M10 10.6v5.4M14 10.6v5.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Onaylı galeri tik işareti (satıcı satırında, rozetin küçük hâli). */
function VerifiedTick() {
  return (
    <svg
      className="listing-seller-tick"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      aria-label="Onaylı galeri"
      role="img"
    >
      <path
        d="M12 1.6a10.4 10.4 0 1 0 0 20.8 10.4 10.4 0 0 0 0-20.8Zm5 7.4-6 6a1.2 1.2 0 0 1-1.7 0l-2.6-2.6 1.7-1.7 1.8 1.8 5.1-5.2Z"
        fill="currentColor"
      />
    </svg>
  )
}

export function ListingCard({
  listing,
  isOwner,
  isAdmin = false,
  busy = false,
  onOpen,
  onEdit,
  onRemove,
  onBrowseDealer,
}: ListingCardProps) {
  const photoCount = listing.photo_urls.length
  const title = listing.title ?? `${listing.brand} ${listing.model}`
  // Düzenle/Sil yalnızca sahibine veya yöneticiye. Başkasının ilanında
  // normal üye/galeri bu ikonları **kesinlikle** görmez.
  const canManage = isOwner || isAdmin

  return (
    <article
      className="listing-card card"
      data-manageable={canManage ? 'true' : 'false'}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      role="link"
      tabIndex={0}
      aria-label={`${title} — ilan detayını aç`}
    >
      <div className="listing-media">
        {listing.photo_url ? (
          <img src={listing.photo_url} alt="" loading="lazy" />
        ) : (
          <span className="listing-media-empty">Fotoğraf yok</span>
        )}

        {/* Sol üst: küçük şeffaf fotoğraf sayısı rozeti. */}
        {photoCount > 1 ? (
          <span className="listing-photo-count num" aria-label={`${photoCount} fotoğraf`}>
            {photoCount}
          </span>
        ) : null}

        {/* Sağ üst: yalnızca sahip/admin. Tıklama kartı açmasın diye
            olay baloncuğu durdurulur. */}
        {canManage ? (
          <div className="listing-manage">
            {onEdit ? (
              <button
                type="button"
                className="listing-manage-btn"
                title="İlanı düzenle"
                aria-label="İlanı düzenle"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation()
                  onEdit()
                }}
              >
                <PencilIcon />
              </button>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                className="listing-manage-btn"
                data-tone="danger"
                title="İlanı sil"
                aria-label="İlanı sil"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation()
                  onRemove()
                }}
              >
                <TrashIcon />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="listing-body">
        {/* 2. Başlık & alt paket: en fazla iki satır. */}
        <p className="listing-title" title={title}>
          {title}
        </p>

        {/* 3. Tek satır özet: yıl • km • hasar durumu. */}
        <p className="listing-summary num">
          <span>{formatYear(listing.model_year)}</span>
          <span className="listing-summary-dot" aria-hidden="true">
            •
          </span>
          <span>{formatKm(listing.km)}</span>
          <span className="listing-summary-dot" aria-hidden="true">
            •
          </span>
          {listing.damage_record ? (
            <span className="listing-damage">Ağır Hasar Kayıtlı</span>
          ) : (
            <span>Ağır Hasarsız</span>
          )}
        </p>

        {/* 4. Fiyat & satıcı. */}
        <div className="listing-footer">
          <span className="listing-price num">{formatPriceNumber(listing.asking_price)} ₺</span>

          <span className="listing-seller">
            {listing.seller_role === 'dealer' ? (
              <>
                {listing.dealer_logo_url ? (
                  <img
                    className="listing-seller-logo"
                    src={listing.dealer_logo_url}
                    alt=""
                    loading="lazy"
                  />
                ) : null}
                {onBrowseDealer && listing.dealer_name ? (
                  <button
                    type="button"
                    className="listing-seller-name listing-seller-name-link"
                    title={`${listing.dealer_name} — tüm ilanlarını gör`}
                    onClick={(event) => {
                      event.stopPropagation()
                      onBrowseDealer(listing.dealer_name as string)
                    }}
                  >
                    {listing.dealer_name}
                  </button>
                ) : (
                  <span
                    className="listing-seller-name"
                    title={listing.dealer_name ?? undefined}
                  >
                    {listing.dealer_name ?? listing.owner_display_name}
                  </span>
                )}
                <VerifiedTick />
              </>
            ) : (
              <span className="listing-seller-name" title={listing.owner_display_name}>
                {listing.owner_display_name}
              </span>
            )}
          </span>
        </div>
      </div>
    </article>
  )
}

// ---------------------------------------------------------------------------
// Yedek: ayrıntılı satıcı gösterimi (kaydedilenler sayfası vb.)
// ---------------------------------------------------------------------------
/**
 * Aynı satıcı bilgisini avatar + rozetle gösteren geniş biçim.
 *
 * Kompakt kartta yer yok; ilan detayı ve kaydedilenler gibi ferah alanlarda
 * kullanılır. Tek kaynak `SellerIdentity`'dir — burada yalnızca kart
 * bağlamındaki sarmalayıcı verilir.
 */
export function ListingCardSeller({ listing }: { listing: ListingWithMeta }) {
  return (
    <SellerIdentity
      displayName={listing.owner_display_name}
      role={listing.seller_role}
      dealerName={listing.dealer_name}
      dealerLogoUrl={listing.dealer_logo_url}
      size="sm"
    />
  )
}
