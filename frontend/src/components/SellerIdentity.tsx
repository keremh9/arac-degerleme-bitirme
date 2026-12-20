// Rol rozetleri ve satıcı kimliği (kart, detay ve hesap menüsünde ortak).
//
// Üçlü yetki modeli tek görsel dille anlatılır:
//
//   * Yönetici        → kurumsal lacivert (#1E3A8A) kalkan + "Yönetici"
//   * Onaylı Galeri   → sıcak kehribar (#B45309 / #D97706) onay tikli rozet
//   * Bireysel Üye    → rozet çizilmez (vurgulanacak bir ayrıcalık yok)
//
// Rozetler **dolu zemin + beyaz metin** kullanır ve iki temada da aynı kalır:
// lacivert ve kehribar koyu olduğu için beyaz metin 4,5:1 eşiğini geçer
// (bkz. theme.css'teki --admin-* / --dealer-* belirteçleri).

import type { Role } from '../api/types'

// ---------------------------------------------------------------------------
// Rozetler
// ---------------------------------------------------------------------------
/** Yönetici rozeti: lacivert zeminli, beyaz kalkan/yıldız vektörü. */
export function AdminBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? 'role-badge role-badge-compact' : 'role-badge'} data-role="admin">
      <svg
        className="role-badge-icon"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        {/* Kalkan gövdesi + iç yıldız: tek path, 12px'te de okunur. */}
        <path
          d="M12 1.8 3.6 5.2v6.1c0 5 3.4 9.5 8.4 10.9 5-1.4 8.4-5.9 8.4-10.9V5.2L12 1.8Zm0 4.4 1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5L12 6.2Z"
          fill="currentColor"
        />
      </svg>
      <span>Yönetici</span>
    </span>
  )
}

/** Onaylı galeri rozeti: kehribar zeminli onay tiki. */
export function DealerBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? 'role-badge role-badge-compact' : 'role-badge'} data-role="dealer">
      <svg
        className="role-badge-icon"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M12 1.6a10.4 10.4 0 1 0 0 20.8 10.4 10.4 0 0 0 0-20.8Zm5 7.4-6 6a1.2 1.2 0 0 1-1.7 0l-2.6-2.6 1.7-1.7 1.8 1.8 5.1-5.2Z"
          fill="currentColor"
        />
      </svg>
      <span>Onaylı Galeri</span>
    </span>
  )
}

/**
 * Role göre rozet. Bireysel üyede hiçbir şey çizilmez (`null`).
 *
 * `compact` kart gibi dar alanlarda kullanılır: yalnızca ikon + kısa metin.
 */
export function RoleBadge({ role, compact }: { role: Role; compact?: boolean }) {
  if (role === 'admin') return <AdminBadge compact={compact} />
  if (role === 'dealer') return <DealerBadge compact={compact} />
  return null
}

// ---------------------------------------------------------------------------
// Satıcı kimliği
// ---------------------------------------------------------------------------
export interface SellerIdentityProps {
  /** Maskelenmiş görünen ad ("Kerem H.") — gizlilik gereği sunucudan gelir. */
  displayName: string
  role: Role
  dealerName: string | null
  dealerLogoUrl: string | null
  /** Kartta küçük, detayda orta boy avatar. */
  size?: 'sm' | 'md'
  /** Rozeti avatarın yanında mı yoksa altında mı göstereceğiz. */
  showBadge?: boolean
  /**
   * Onaylı galeri adına tıklanınca çağrılır (o galerinin ilanlarını listele).
   * Verilmezse ad düz metin kalır.
   */
  onDealerClick?: () => void
}

/**
 * Satıcının görsel kimliği.
 *
 * Onaylı galeride ad yerine **galeri adı**, baş harf avatarı yerine
 * **galeri logosu** gösterilir. Logo yüklenmemişse galeri adının baş harfi
 * kehribar çerçeveli yuvarlatılmış kutuda çizilir — böylece rozet ile
 * avatar birbirini tekrar etmez.
 *
 * Bireysel üyede maskelenmiş ad ve nötr baş harf avatarı kalır.
 */
export function SellerIdentity({
  displayName,
  role,
  dealerName,
  dealerLogoUrl,
  size = 'sm',
  showBadge = true,
  onDealerClick,
}: SellerIdentityProps) {
  const isDealer = role === 'dealer'
  const isAdmin = role === 'admin'
  const name = isDealer && dealerName ? dealerName : displayName
  const initial = (name || '?').slice(0, 1).toUpperCase()

  return (
    <span className="seller-identity" data-role={role} data-size={size}>
      <span className="seller-identity-avatar" aria-hidden="true">
        {isDealer && dealerLogoUrl ? (
          <img src={dealerLogoUrl} alt="" loading="lazy" />
        ) : (
          <span className="seller-identity-initial">{initial}</span>
        )}
      </span>

      <span className="seller-identity-text">
        {isDealer && onDealerClick ? (
          <button
            type="button"
            className="seller-identity-name seller-identity-name-link"
            title={`${name} — tüm ilanlarını gör`}
            onClick={(event) => {
              event.stopPropagation()
              onDealerClick()
            }}
          >
            {name}
          </button>
        ) : (
          <span className="seller-identity-name" title={name}>
            {name}
          </span>
        )}
        {showBadge && !isDealer ? (
          isAdmin ? (
            <AdminBadge compact />
          ) : null
        ) : null}
      </span>
    </span>
  )
}

/**
 * Bir satıcının rozet durumunu tek yerden okur.
 *
 * `SellerIdentity` galeri adını zaten gösterdiği için kartın alt satırındaki
 * "✓" işareti `hasVerifiedMark` ile çizilir: galeri adının yanına küçük tik
 * koymak, tam rozeti tekrar etmeden güveni iletir.
 */
export function hasVerifiedMark(role: Role): boolean {
  return role === 'dealer'
}
