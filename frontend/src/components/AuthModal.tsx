// Giriş Yap / Üye Ol penceresi.
//
// Sayfa değiştirmez: iki sekme (`Giriş Yap`, `Üye Ol`) aynı pencerede durur.
// "İlan Ver" veya "Bu Aracı İlan Olarak Yayınla" üzerinden açıldığında üstte
// belirgin bir uyarı kutusu gösterilir; kullanıcı neden burada olduğunu bilir.
//
// Üye Ol formu (Faz 2.5): Ad Soyad, E-posta, Şifre, **Telefon Numarası** ve
// "İlanlarımda telefon numaram üzerinden bana ulaşılmasına izin veriyorum"
// onay kutusu. Telefon ve izin opsiyoneldir; izin verilmezse numara hiçbir
// ilanda gösterilmez.
//
// Google ile giriş **yalnızca** bu pencerede bulunur: ana sayfada veya üst
// çubukta ayrı bir Google düğmesi yoktur.
//
// Başarılı giriş/kayıt sonrası çağıran taraf ne yapacağını bilir (örneğin
// ilan formuna devam etmek); pencere yalnızca `onSuccess` çağırır.

import { useEffect, useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { useSession } from '../state/session'
import { GoogleSignInButton } from './GoogleSignInButton'
import { Modal } from './Modal'

export type AuthMode = 'login' | 'register'

export interface AuthModalProps {
  initialMode?: AuthMode
  /** İlan verme amacıyla açıldıysa uyarı kutusu gösterilir. */
  forListing?: boolean
  onClose: () => void
  onSuccess: () => void
}

export function AuthModal({
  initialMode = 'login',
  forListing = false,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const { login, register, loginWithGoogle } = useSession()
  const [mode, setMode] = useState<AuthMode>(initialMode)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [allowPhone, setAllowPhone] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const emailRef = useRef<HTMLInputElement | null>(null)

  // Sekme değişince önceki hata mesajı konu dışı kalır.
  useEffect(() => {
    setError(null)
  }, [mode])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting) return

    setSubmitting(true)
    setError(null)
    try {
      if (mode === 'login') {
        await login({ email: email.trim(), password })
      } else {
        await register({
          email: email.trim(),
          password,
          full_name: fullName.trim() || null,
          phone: phone.trim() || null,
          // Numara yoksa izin gönderilmez: numarasız izin anlamsızdır.
          allow_phone_contact: Boolean(phone.trim()) && allowPhone,
        })
      }
      onSuccess()
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'İşlem tamamlanamadı. Lütfen yeniden deneyin.',
      )
      setSubmitting(false)
    }
  }

  /** Google'dan dönen `id_token` ile oturum açar. */
  const handleGoogle = async (idToken: string) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await loginWithGoogle(idToken)
      onSuccess()
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Google ile giriş yapılamadı. Lütfen yeniden deneyin.',
      )
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title={mode === 'login' ? 'Giriş Yap' : 'Üye Ol'}
      note={
        mode === 'login'
          ? 'İlan vermek, ilanlarınızı yönetmek ve beğendiğiniz araçları kaydetmek için giriş yapın.'
          : 'Ücretsiz üyelik oluşturun; ilanlarınızı yayımlayın ve kaydettiklerinizi takip edin.'
      }
      onClose={onClose}
      className="modal-auth"
    >
      {forListing ? (
        <div className="notice notice-ink auth-warning" role="status">
          <span className="notice-icon" aria-hidden="true">
            !
          </span>
          <span>İlan vermek için üye girişi yapmanız gerekmektedir.</span>
        </div>
      ) : null}

      <div className="tabs" role="tablist" aria-label="Üyelik işlemleri">
        <button
          type="button"
          className="tab"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => setMode('login')}
        >
          Giriş Yap
        </button>
        <button
          type="button"
          className="tab"
          role="tab"
          aria-selected={mode === 'register'}
          onClick={() => setMode('register')}
        >
          Üye Ol
        </button>
      </div>

      <form className="auth-form" onSubmit={submit} noValidate>
        {mode === 'register' ? (
          <div className="field">
            <label htmlFor="auth-ad">Ad Soyad</label>
            <input
              id="auth-ad"
              className="input"
              type="text"
              autoComplete="name"
              placeholder="Adınız ve soyadınız"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              maxLength={200}
            />
          </div>
        ) : null}

        <div className="field">
          <label htmlFor="auth-eposta">E-posta</label>
          <input
            id="auth-eposta"
            className="input"
            type="email"
            autoComplete="email"
            placeholder="E-posta adresiniz"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            ref={emailRef}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="auth-sifre">Şifre</label>
          <input
            id="auth-sifre"
            className="input"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            placeholder={mode === 'login' ? 'Şifreniz' : 'En az 8 karakterli şifre'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={mode === 'register' ? 8 : undefined}
            required
          />
        </div>

        {mode === 'register' ? (
          <>
            <div className="field">
              <label htmlFor="auth-telefon">Telefon Numarası (opsiyonel)</label>
              <input
                id="auth-telefon"
                className="input num"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0532 123 45 67"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={30}
              />
              <span className="field-help">
                Alıcıların size ulaşabilmesi için. Bu alanı boş bırakabilirsiniz.
              </span>
            </div>

            <label className="check-row" htmlFor="auth-telefon-izin">
              <input
                id="auth-telefon-izin"
                type="checkbox"
                checked={allowPhone}
                disabled={!phone.trim()}
                onChange={(event) => setAllowPhone(event.target.checked)}
              />
              <span>
                İlanlarımda telefon numaram üzerinden bana ulaşılmasına izin
                veriyorum.
              </span>
            </label>
            {!phone.trim() ? (
              <span className="field-help">
                Telefon numarası girmeden bu izni veremezsiniz.
              </span>
            ) : null}
          </>
        ) : null}

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting
            ? 'İşleniyor…'
            : mode === 'login'
              ? 'Giriş Yap'
              : 'Üye Ol'}
        </button>

        {/* Google ile giriş: yalnızca bu pencerede, iki sekmede de. */}
        <div className="auth-divider" aria-hidden="true">
          <span>veya</span>
        </div>

        <GoogleSignInButton onCredential={handleGoogle} disabled={submitting} />

        <p className="auth-switch">
          {mode === 'login' ? (
            <>
              Henüz hesabınız yok mu?{' '}
              <button type="button" className="link-btn" onClick={() => setMode('register')}>
                Üye olun
              </button>
            </>
          ) : (
            <>
              Zaten hesabınız var mı?{' '}
              <button type="button" className="link-btn" onClick={() => setMode('login')}>
                Giriş yapın
              </button>
            </>
          )}
        </p>
      </form>
    </Modal>
  )
}
