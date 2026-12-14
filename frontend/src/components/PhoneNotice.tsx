// Telefon eksikse gösterilen yönlendirici uyarı şeridi.
//
// İki durumda çıkar:
//   1. Google ile giriş yapıldı ve profilde telefon yok (`user.needs_phone`).
//   2. Kullanıcı e-postayla üye oldu ama hiç numara girmedi — ilan verirken
//      alıcıların kendisine ulaşamayacağını bilmeli.
//
// Şerit kapatılabilir; kapatma oturum boyunca hatırlanır (localStorage),
// böylece her sayfa geçişinde yeniden belirmez. Kalıcı olarak tekrar açmak
// için "Bilgilerimi Düzenle" penceresi her zaman erişilebilir.

import { useCallback, useState } from 'react'

import type { User } from '../api/types'
import { ProfileModal } from './ProfileModal'

const DISMISS_KEY = 'aracdeger.phoneBannerDismissed'

function isDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

function rememberDismissed(): void {
  try {
    window.sessionStorage.setItem(DISMISS_KEY, '1')
  } catch {
    /* depolama kapalıysa şerit yalnızca bu görünümde kapanır */
  }
}

export interface PhoneNoticeProps {
  user: User | null
}

export function PhoneNotice({ user }: PhoneNoticeProps) {
  const [dismissed, setDismissed] = useState(() => isDismissed())
  const [profileOpen, setProfileOpen] = useState(false)

  const dismiss = useCallback(() => {
    rememberDismissed()
    setDismissed(true)
  }, [])

  // Yalnızca üyeler için ve yalnızca numara yoksa.
  if (!user || user.phone || dismissed) return null

  return (
    <>
      <div className="phone-notice" role="status">
        <span className="phone-notice-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" focusable="false">
            <path
              d="M6.6 10.8c1.2 2.3 3.1 4.2 5.4 5.4l1.8-1.8c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.5.6.6 0 1 .4 1 1V19c0 .6-.4 1-1 1C10.3 20 4 13.7 4 6c0-.6.4-1 1-1h3.2c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.5.1.4 0 .8-.3 1l-1.9 1.3z"
              fill="currentColor"
            />
          </svg>
        </span>

        <p className="phone-notice-text">
          İlanlarınızda alıcıların size ulaşabilmesi için telefon numaranızı
          profilinizden ekleyebilirsiniz.
        </p>

        <div className="phone-notice-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setProfileOpen(true)}
          >
            Numara Ekle
          </button>
          <button
            type="button"
            className="phone-notice-close"
            onClick={dismiss}
            aria-label="Uyarıyı kapat"
          >
            ×
          </button>
        </div>
      </div>

      {profileOpen ? (
        <ProfileModal onClose={() => setProfileOpen(false)} onSaved={() => setProfileOpen(false)} />
      ) : null}
    </>
  )
}
