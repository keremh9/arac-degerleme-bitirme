// Üst çubuk: solda logo, sağda kimlik alanı.
//
// "Fırsat Araçları" gibi ayrı bir sekme yok: fırsatlar sayfada kaydırınca
// kendiliğinden görünür. Sağ tarafta ziyaretçi için Giriş Yap / Kaydol, üye
// için kullanıcı adı, kaydedilen ilanlar ve Çıkış bulunur.

import { Logo } from './ui'
import { useSession } from '../state/session'

export interface HeaderProps {
  onOpenAuth: (mode: 'login' | 'register') => void
  onOpenSaved: () => void
  savedCount: number
  onCreateListing: () => void
}

function displayName(user: { full_name: string | null; email: string }): string {
  if (user.full_name && user.full_name.trim()) {
    return user.full_name.trim()
  }
  return user.email.split('@')[0] ?? user.email
}

export function Header({ onOpenAuth, onOpenSaved, savedCount, onCreateListing }: HeaderProps) {
  const { user, signOut, ready } = useSession()

  return (
    <header className="header">
      <div className="shell header-inner">
        <button
          type="button"
          className="brand"
          onClick={() => {
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        >
          <Logo />
          <span className="visually-hidden">Araç Değer — sayfanın başına dön</span>
        </button>

        <nav className="header-nav" aria-label="Hesap">
          {!ready ? (
            <span className="header-user">
              <span className="skeleton-line skeleton-user" data-width="short" />
            </span>
          ) : user ? (
            <>
              <button type="button" className="btn btn-sm" onClick={onCreateListing}>
                İlan Oluştur
              </button>
              <span className="header-user">
                <span className="user-name" title={user.email}>
                  {displayName(user)}
                </span>
              </span>
              <button type="button" className="btn btn-sm" onClick={onOpenSaved}>
                Kaydettiklerim{savedCount > 0 ? <span className="num"> ({savedCount})</span> : null}
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={signOut}>
                Çıkış
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => onOpenAuth('login')}>
                Giriş Yap
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenAuth('register')}>
                Kaydol
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}
