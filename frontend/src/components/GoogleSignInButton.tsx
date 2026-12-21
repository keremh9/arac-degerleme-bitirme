// "Google ile Giriş Yap" düğmesi (yalnızca AuthModal içinde kullanılır).
//
// Google Identity Services (`accounts.google.com/gsi/client`) betiği yalnızca
// bu bileşen ekrana geldiğinde yüklenir: ana sayfada veya üst çubukta Google
// betiği hiç çalışmaz. Betik yüklenemezse (çevrimdışı, reklam engelleyici,
// `VITE_GOOGLE_CLIENT_ID` tanımsız) düğme **hiç gösterilmez** — kullanıcı
// çalışmayan bir düğmeyle baş başa bırakılmaz, e-posta/şifre formu açık kalır.
//
// Akış (OAuth 2.0 token modeli, popup):
//   1. Kullanıcı bizim kendi `<button>`'umuza tıklar (GoogleGlyph + metin).
//   2. Tıklama işleyicisi `google.accounts.oauth2.initTokenClient` ile oluştu-
//      rulmuş istemcinin `requestAccessToken()` metodunu çağırır; Google bir
//      popup açar.
//   3. Google kullanıcı izni sonrası bir `access_token` döndürür.
//   4. Belirteç `POST /auth/google` uç noktasına gider; arka uç onu
//      `https://www.googleapis.com/oauth2/v3/userinfo` üzerinden doğrular ve
//      oturum başlar.
//
// Bilinçli olarak **görünmez `opacity: 0` iframe katmanı kullanılmaz**: üst üste
// bindirilmiş GIS düğmesi masaüstü tarayıcıların clickjacking korumasına
// takılıyor ve köşelerde ölü tıklama alanı bırakıyordu. Tıklama doğrudan
// bizim düğmemizin `onClick` işleyicisinde başlar.

import { useCallback, useEffect, useRef, useState } from 'react'

const GIS_SRC = 'https://accounts.google.com/gsi/client'

/** İstenen kapsamlar: kimlik (sub) + doğrulanmış e-posta + ad. */
const GOOGLE_SCOPE = 'openid email profile'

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
    if (window.google?.accounts?.oauth2) {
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
interface GoogleTokenResponse {
  access_token?: string
  error?: string
  error_description?: string
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void
}

interface GoogleTokenClientConfig {
  client_id: string
  scope: string
  callback: (response: GoogleTokenResponse) => void
  error_callback?: (error: { type?: string; message?: string }) => void
  ux_mode?: 'popup' | 'redirect'
  prompt?: string
  login_uri?: string
}

interface GoogleOAuth2 {
  initTokenClient: (config: GoogleTokenClientConfig) => GoogleTokenClient
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2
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
  /** Google'dan dönen OAuth `access_token`. Çağıran taraf `/auth/google`'a gönderir. */
  onCredential: (accessToken: string) => void
  /** Popup iptal/engellenme gibi durumlarda kullanıcıya gösterilecek mesaj. */
  onError?: (message: string) => void
  /** İşlem sürerken (e-posta girişi de gönderiliyorken) tıklama engellenir. */
  disabled?: boolean
}

export function GoogleSignInButton({
  onCredential,
  onError,
  disabled = false,
}: GoogleSignInButtonProps) {
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const tokenClientRef = useRef<GoogleTokenClient | null>(null)
  const [requesting, setRequesting] = useState(false)

  // Geri çağırmalar her render'da yenilenir; token istemcisi bir kez kurulur
  // ama en güncel işleyicileri görmelidir.
  const credentialRef = useRef(onCredential)
  credentialRef.current = onCredential
  const errorRef = useRef(onError)
  errorRef.current = onError

  // Yapılandırma eksikse tanılama bilgisi bırakılır; düğme çizilmez.
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      console.info(
        'Google ile giriş kapalı: frontend/.env içinde VITE_GOOGLE_CLIENT_ID tanımlanmamış.',
      )
    }
  }, [])

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      setFailed(true)
      return
    }

    let cancelled = false
    loadGis()
      .then(() => {
        if (cancelled) return
        const oauth2 = window.google?.accounts?.oauth2
        if (!oauth2) {
          setFailed(true)
          return
        }

        tokenClientRef.current = oauth2.initTokenClient({
          client_id: GOOGLE_CLIENT_ID as string,
          scope: GOOGLE_SCOPE,
          ux_mode: 'popup',
          callback: (response) => {
            setRequesting(false)
            if (response.access_token) {
              credentialRef.current(response.access_token)
              return
            }
            errorRef.current?.(
              response.error_description ||
                'Google girişi tamamlanamadı. Lütfen yeniden deneyin.',
            )
          },
          error_callback: (error) => {
            setRequesting(false)
            // Kullanıcı popup'ı kendisi kapattıysa hata şeridi göstermeye gerek yok.
            if (error?.type === 'popup_closed') return
            if (error?.type === 'popup_failed_to_open') {
              errorRef.current?.(
                'Google giriş penceresi açılamadı. Tarayıcınızın açılır pencere izinini kontrol edin.',
              )
              return
            }
            errorRef.current?.('Google ile giriş yapılamadı. Lütfen yeniden deneyin.')
          },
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

  const handleClick = useCallback(() => {
    const client = tokenClientRef.current
    if (!client || disabled || requesting) return
    setRequesting(true)
    // `select_account`: her girişte hesap seçimi gösterilir; kullanıcı
    // yanlışlıkla başka bir oturumla giriş yapmaz.
    client.requestAccessToken({ prompt: 'select_account' })
  }, [disabled, requesting])

  // Yapılandırma yoksa veya betik yüklenemezse düğme hiç çizilmez.
  if (failed) return null

  return (
    <button
      type="button"
      className="google-signin"
      onClick={handleClick}
      disabled={disabled || !ready || requesting}
      aria-busy={!ready || requesting}
    >
      <GoogleGlyph />
      <span>
        {!ready
          ? 'Google yükleniyor…'
          : requesting
            ? 'Google bekleniyor…'
            : 'Google ile Giriş Yap'}
      </span>
    </button>
  )
}
