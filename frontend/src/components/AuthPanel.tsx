// Giriş / kayıt paneli ve Google girişi.
//
// Panel sayfa değiştirmez: ilan oluşturma veya kaydetme sırasında açılır,
// giriş bitince kapanır ve işlem kaldığı yerden sürer. E-posta/telefon
// doğrulama adımı yoktur.

import { useEffect, useId, useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { authApi } from '../api/endpoints'
import type { TokenResponse } from '../api/types'
import { useSession } from '../state/session'

type Mode = 'login' | 'register'

const DEMO_EMAIL = 'demo@example.com'
const DEMO_PASSWORD = 'demo12345'

export interface AuthPanelProps {
  open: boolean
  onClose: () => void
  onSignedIn?: () => void
  initialMode?: Mode
  /** Neden giriş istendiğini açıklayan tek cümle. */
  reason?: string
}

export function AuthPanel({
  open,
  onClose,
  onSignedIn,
  initialMode = 'login',
  reason,
}: AuthPanelProps) {
  const { signIn } = useSession()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const ids = useId()

  // Panel açıldığında odağı içine al ve arka planı kaydırmadan kilitle.
  useEffect(() => {
    if (!open) return

    const previous = document.activeElement as HTMLElement | null
    emailRef.current?.focus()

    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [open])

  // Escape ile kapat; Tab odağı panel içinde tut.
  useEffect(() => {
    if (!open) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab') return

      const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
      if (!focusables || focusables.length === 0) return

      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (!first || !last) return

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  function handleSuccess(response: TokenResponse) {
    signIn(response)
    setPassword('')
    setError(null)
    onSignedIn?.()
    onClose()
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const response =
        mode === 'login'
          ? await authApi.login({ email: email.trim(), password })
          : await authApi.register({
              email: email.trim(),
              password,
              full_name: fullName.trim() || null,
            })
      handleSuccess(response)
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Giriş tamamlanamadı. Bağlantıyı kontrol edip yeniden deneyin.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function demoLogin() {
    setError(null)
    setBusy(true)
    try {
      const response = await authApi.login({ email: DEMO_EMAIL, password: DEMO_PASSWORD })
      handleSuccess(response)
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Demo hesabına giriş yapılamadı. Arka ucun çalıştığını kontrol edin.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function googleLogin() {
    setError(null)
    setBusy(true)
    try {
      // GOOGLE_CLIENT_ID tanımlıysa gerçek Google Identity akışı kullanılır;
      // tanımlı değilse geliştirme belirteci kabul edilir.
      const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
      let idToken: string

      if (clientId) {
        idToken = await requestGoogleIdToken(clientId)
      } else {
        idToken = `demo:google-demo@example.com:Google Demo`
      }

      const response = await authApi.google(idToken)
      handleSuccess(response)
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Google ile giriş tamamlanamadı. Yeniden deneyin.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        ref={dialogRef}
      >
        <div className="dialog-head">
          <div>
            <h2 id={`${ids}-title`}>{mode === 'login' ? 'Giriş yap' : 'Hesap oluştur'}</h2>
            {reason ? <p className="section-note">{reason}</p> : null}
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Paneli kapat">
            ✕
          </button>
        </div>

        <div className="dialog-tabs" role="tablist" aria-label="Giriş veya kayıt">
          <button
            type="button"
            role="tab"
            className="dialog-tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login')
              setError(null)
            }}
          >
            Giriş yap
          </button>
          <button
            type="button"
            role="tab"
            className="dialog-tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register')
              setError(null)
            }}
          >
            Kaydol
          </button>
        </div>

        <form className="dialog-body" onSubmit={submit} noValidate>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="field">
            <label htmlFor={`${ids}-email`}>E-posta</label>
            <input
              id={`${ids}-email`}
              ref={emailRef}
              className="input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          {mode === 'register' ? (
            <div className="field">
              <label htmlFor={`${ids}-name`}>Ad soyad (isteğe bağlı)</label>
              <input
                id={`${ids}-name`}
                className="input"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
              />
            </div>
          ) : null}

          <div className="field">
            <label htmlFor={`${ids}-password`}>Şifre</label>
            <input
              id={`${ids}-password`}
              className="input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'register' ? 8 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <span className="field-hint">
              {mode === 'register' ? 'En az 8 karakter.' : 'Şifrenizi kimseyle paylaşmayın.'}
            </span>
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? <span className="btn-busy">Gönderiliyor</span> : mode === 'login' ? 'Giriş Yap' : 'Hesabı Oluştur'}
          </button>

          <div className="divider">veya</div>

          <button type="button" className="btn btn-google" onClick={googleLogin} disabled={busy}>
            Google ile devam et
          </button>

          <button type="button" className="btn btn-quiet btn-block" onClick={demoLogin} disabled={busy}>
            Demo hesabıyla gir
          </button>
        </form>

        <div className="dialog-foot">
          Demo hesabı: <span className="num">{DEMO_EMAIL}</span> — şifre{' '}
          <span className="num">{DEMO_PASSWORD}</span>
        </div>
      </div>
    </div>
  )
}

// Google Identity Services: gerçek istemci kimliği tanımlıysa kullanılır.
// Betik yalnızca ihtiyaç duyulduğunda yüklenir.
interface GoogleCredentialResponse {
  credential: string
}

interface GoogleAccounts {
  accounts: {
    id: {
      initialize: (config: { client_id: string; callback: (response: GoogleCredentialResponse) => void }) => void
      prompt: () => void
    }
  }
}

function requestGoogleIdToken(clientId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const existing = (window as unknown as { google?: GoogleAccounts }).google
    if (existing) {
      start(existing)
      return
    }

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => {
      const google = (window as unknown as { google?: GoogleAccounts }).google
      if (google) start(google)
      else reject(new Error('Google girişi yüklenemedi. Sayfayı yenileyip yeniden deneyin.'))
    }
    script.onerror = () => reject(new Error('Google girişi yüklenemedi. Ağ bağlantısını kontrol edin.'))
    document.head.appendChild(script)

    function start(google: GoogleAccounts) {
      google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => resolve(response.credential),
      })
      google.accounts.id.prompt()
    }
  })
}
