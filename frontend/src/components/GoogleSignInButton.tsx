// "Google ile Giriş Yap" düğmesi (yalnızca AuthModal içinde kullanılır).
//
// Google Identity Services (`accounts.google.com/gsi/client`) betiği yalnızca
// bu bileşen ekrana geldiğinde yüklenir: ana sayfada veya üst çubukta Google
// betiği hiç çalışmaz. Betik yüklenemezse (çevrimdışı, reklam engelleyici,
// `VITE_GOOGLE_CLIENT_ID` tanımsız) düğme **hiç gösterilmez** — kullanıcı
// çalışmayan bir düğmeyle baş başa bırakılmaz, e-posta/şifre formu açık kalır.
//
// Tasarım × güvenilirlik:
//   Görünen düğme bizim işaretlememizdir: resmî çok renkli Google "G" SVG'si +
//   "Google ile Giriş Yap" metni. Tıklama ise Google'ın **kendi** çizdiği GIS
//   düğmesine gider: o düğme tam boy, görünmez (`opacity: 0`) biçimde üstte
//   durur. Böylece `id_token` gerçek GIS akışından gelir (elle üretilmiş bir
//   kimlik belirteci asla kullanılmaz), görünüm ise ürün tasarımına uyar.
//
// Akış: GIS düğmesi tıklanır → Google bir `id_token` döndürür → belirteç
// `POST /auth/google` uç noktasına gider → oturum başlar.

import { useEffect, useRef, useState } from 'react'

const GIS_SRC = 'https://accounts.google.com/gsi/client'

/** Ortamdan okunan istemci kimliği; tanımsızsa Google girişi kapalıdır. */
export const GOOGLE_CLIENT_ID = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
)?.trim()

// GIS betiğini bir kez yükler; aynı sayfada ikinci kez indirilmez.
let gisPromise: Promise<void> | null = null

function loadGis(): Promise<void> {
  if (gisPromise) return gisPromise

  gisPromise = new Promise<void>((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Tarayıcı ortamı yok.'))
      return
    }
    if (window.google?.accounts?.id) {
      resolve()
      return
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`)
    if (existing) {
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () => reject(new Error('Google betiği yüklenemedi.')))
      return
    }

    const script = document.createElement('script')
    script.src = GIS_SRC
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Google betiği yüklenemedi.'))
    document.head.appendChild(script)
  })

  // Başarısız yükleme önbelleğe alınmaz: kullanıcı yeniden deneyebilmeli.
  gisPromise.catch(() => {
    gisPromise = null
  })

  return gisPromise
}

// --- GIS küresel tipleri (betik yüklendiğinde var olur) --------------------
interface GoogleCredentialResponse {
  credential?: string
}

interface GoogleIdentity {
  initialize: (config: {
    client_id: string
    callback: (response: GoogleCredentialResponse) => void
    ux_mode?: 'popup' | 'redirect'
    auto_select?: boolean
    cancel_on_tap_outside?: boolean
  }) => void
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon'
      theme?: 'outline' | 'filled_blue' | 'filled_black'
      size?: 'large' | 'medium' | 'small'
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
      shape?: 'rectangular' | 'pill' | 'circle' | 'square'
      logo_alignment?: 'left' | 'center'
      width?: number
      locale?: string
    },
  ) => void
  disableAutoSelect: () => void
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleIdentity
      }
    }
  }
}

/**
 * Google'ın resmî çok renkli "G" logosu.
 *
 * Renkler ve yol verisi Google'ın marka varlığıyla birebir aynıdır; yeniden
 * çizilmez, tek renge indirgenmez.
 */
export function GoogleGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"
      />
      <path
        fill="#34A853"
        d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"
      />
      <path
        fill="#FBBC05"
        d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24s.85 6.91 2.34 9.88l7.35-5.7z"
      />
      <path
        fill="#EA4335"
        d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"
      />
    </svg>
  )
}

export interface GoogleSignInButtonProps {
  /** Google'dan dönen `id_token`. Çağıran taraf `/auth/google`'a gönderir. */
  onCredential: (idToken: string) => void
  /** İşlem sürerken (e-posta girişi de gönderiliyorken) tıklama engellenir. */
  disabled?: boolean
}

export function GoogleSignInButton({ onCredential, disabled = false }: GoogleSignInButtonProps) {
  const holder = useRef<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  // Yapılandırma eksikse tanılama bilgisi bırakılır; düğme çizilmez.
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      console.info(
        'Google ile giriş kapalı: frontend/.env içinde VITE_GOOGLE_CLIENT_ID tanımlanmamış.',
      )
    }
  }, [])

  // Geri çağırma her render'da yenilenir; GIS initialize bir kez yapılır ama
  // en güncel işleyiciyi görmelidir.
  const credentialRef = useRef(onCredential)
  credentialRef.current = onCredential

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      setFailed(true)
      return
    }

    let cancelled = false
    loadGis()
      .then(() => {
        if (cancelled) return
        const identity = window.google?.accounts?.id
        const parent = holder.current
        if (!identity || !parent) {
          setFailed(true)
          return
        }

        identity.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (response.credential) credentialRef.current(response.credential)
          },
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
        })

        // Google'ın kendi düğmesi görünmez katman olarak çizilir: Genişlik
        // sabit ve yeterli (200 px alt sınırı), yükseklik `large` = 40 px.
        parent.replaceChildren()
        identity.renderButton(parent, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          locale: 'tr',
          width: 340,
        })
        setReady(true)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        console.info('Google ile giriş kullanılamıyor:', error)
        setFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  // Yapılandırma yoksa veya betik yüklenemezse düğme hiç çizilmez.
  if (failed) return null

  return (
    <div className="google-signin" data-ready={ready ? 'true' : 'false'}>
      {/* Görünen yüz: tasarım dilimize uygun, resmî G logolu düğme. */}
      <span className="google-signin-face" aria-hidden="true">
        <GoogleGlyph />
        <span>Google ile Giriş Yap</span>
      </span>

      {/* Gerçek tıklama katmanı: GIS'in çizdiği düğme, saydam, tam boy. */}
      <div
        className="google-signin-hit"
        ref={holder}
        data-disabled={disabled ? 'true' : 'false'}
        aria-busy={!ready}
      />

      {!ready ? <span className="google-signin-loading">Google yükleniyor…</span> : null}
    </div>
  )
}
