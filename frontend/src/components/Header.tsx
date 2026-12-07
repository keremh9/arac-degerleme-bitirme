// Üst çubuk: solda logo, ortada arama, sağda kimlik ve "İlan Ver".
//
// Arama yalnızca ana sayfadaki (ilan vitrini) ilanları süzer; bu yüzden
// yalnızca vitrindeyken görünür ve değeri App'te tutulur.

import { useId } from 'react'

import { useSession } from '../state/session'
import { Logo } from './ui'

export type Page = 'vitrin' | 'degerle' | 'ilan-ver' | 'kaydedilenler' | 'karsilastir'

export interface HeaderProps {
  page: Page
  onNavigate: (page: Page) => void
  onOpenAuth: (mode: 'login' | 'register') => void
  savedCount: number
  search: string
  onSearchChange: (value: string) => void
  compareCount: number
}

function displayName(user: { full_name: string | null; email: string }): string {
  if (user.full_name && user.full_name.trim()) {
    return user.full_name.trim()
  }
  return user.email.split('@')[0] ?? user.email
}

export function Header({
  page,
  onNavigate,
  onOpenAuth,
  savedCount,
  search,
  onSearchChange,
  compareCount,
}: HeaderProps) {
  const { user, signOut, ready } = useSession()
  const searchId = useId()

  return (
    <header className="header">
      <div className="shell header-inner">
        <button
          type="button"
          className="brand"
          onClick={() => onNavigate('vitrin')}
          aria-label="Araç Değer — ana sayfa"
        >
          <Logo />
        </button>

        {page === 'vitrin' ? (
          <div className="header-search">
            <label htmlFor={searchId} className="visually-hidden">
              Marka, model veya şehir ara
            </label>
            <input
              id={searchId}
              type="search"
              className="input header-search-input"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Marka, model veya şehir ara…"
              autoComplete="off"
            />
          </div>
        ) : (
          <div className="header-search" aria-hidden="true" />
        )}

        <nav className="header-nav" aria-label="Hesap ve işlemler">
          <button
            type="button"
            className={page === 'degerle' ? 'btn btn-sm btn-active' : 'btn btn-sm btn-quiet'}
            onClick={() => onNavigate('degerle')}
            aria-current={page === 'degerle' ? 'page' : undefined}
          >
            Araç Değerle
          </button>

          {!ready ? (
            <span className="header-user">
              <span className="skeleton-line skeleton-user" data-width="short" />
            </span>
          ) : user ? (
            <>
              <button
                type="button"
                className={page === 'kaydedilenler' ? 'btn btn-sm btn-active' : 'btn btn-sm btn-quiet'}
                onClick={() => onNavigate('kaydedilenler')}
                aria-current={page === 'kaydedilenler' ? 'page' : undefined}
              >
                Kaydettiklerim
                {savedCount > 0 ? <span className="num"> ({savedCount})</span> : null}
              </button>
              <span className="header-user">
                <span className="user-name" title={user.email}>
                  {displayName(user)}
                </span>
              </span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={signOut}>
                Çıkış
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => onOpenAuth('login')}>
                Giriş Yap
              </button>
              <button type="button" className="btn btn-sm" onClick={() => onOpenAuth('register')}>
                Üye Ol
              </button>
            </>
          )}

          {compareCount > 0 ? (
            <span className="header-note num" title="Karşılaştırma seçiminde ilan var">
              {compareCount} seçili
            </span>
          ) : null}

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onNavigate('ilan-ver')}
          >
            İlan Ver
          </button>
        </nav>
      </div>
    </header>
  )
}
