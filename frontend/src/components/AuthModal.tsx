// Giriş Yap / Üye Ol penceresi.
//
// Sayfa değiştirmez: iki sekme (`Giriş Yap`, `Üye Ol`) aynı pencerede durur.
// "İlan Ver" veya "Bu Aracı İlan Olarak Yayınla" üzerinden açıldığında üstte
// belirgin bir uyarı kutusu gösterilir; kullanıcı neden burada olduğunu bilir.
//
// Üye Ol formu: Ad Soyad, E-posta, Şifre, **Telefon Numarası** (05XX XXX XX XX
// otomatik maskeli) ve "İlanlarımda telefon numaram üzerinden bana
// ulaşılmasına izin veriyorum" onay kutusu. Telefon ve izin opsiyoneldir.
// Kayıt için **Kullanıcı Sözleşmesi ve KVKK Aydınlatma Metni** onay kutusu
// zorunludur; metinler `LegalModal` ile aynı pencerenin üstünde açılır.
//
// E-posta doğrulama (OTP):
//   * Üye Ol başarılı olunca oturum açılmaz; pencere **kod adımına** geçer.
//     E-postaya giden 6 haneli kod girilir, "Tekrar Gönder" 60 sn sayaçlıdır.
//   * Doğrulanmamış hesapla Giriş Yap denenirse sunucu 403 +
//     `X-Auth-Status: email_not_verified` döner; pencere aynı kod adımına
//     geçer (kullanıcı yeniden kod girmek zorunda kalmaz, kodu zaten e-postada).
//   * Google ile giriş yapan kullanıcılara kod sorulmaz.
//   * Kod doğruysa pencere hemen kapanmaz: önce sade, yeşil vurgulu
//     "E-posta Adresiniz Onaylandı" kutusu gösterilir. "Devam Et" ile (veya
//     kısa bir otomatik kapanış sayacıyla) `onSuccess` çağrılır.
//
// Google ile giriş **yalnızca** bu pencerede bulunur: ana sayfada veya üst
// çubukta ayrı bir Google düğmesi yoktur.
//
// Başarılı giriş/kayıt sonrası çağıran taraf ne yapacağını bilir (örneğin
// ilan formuna devam etmek); pencere yalnızca `onSuccess` çağırır.

import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from '../api/client'
import { useSession } from '../state/session'
import { GoogleSignInButton } from './GoogleSignInButton'
import { LegalModal } from './LegalModal'
import { Modal } from './Modal'
import type { LegalDocKey } from '../lib/legal'
import { maskPhoneInput, phoneFeedback } from '../lib/validators'

export type AuthMode = 'login' | 'register'

export interface AuthModalProps {
  initialMode?: AuthMode
  /** İlan verme amacıyla açıldıysa uyarı kutusu gösterilir. */
  forListing?: boolean
  onClose: () => void
  onSuccess: () => void
}

/** Kod adımının durumu: hangi e-posta, ne kadar sonra yeniden gönderilebilir. */
interface CodeStep {
  email: string
  /** "Tekrar Gönder" düğmesinin açılmasına kalan saniye. */
  resendIn: number
  /** Doğrulama yeni kayıttan mı geldi (metin farkı için). */
  fresh: boolean
}

/** Saniyeyi "0:59" biçiminde yazar. */
function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safe / 60)
  const rest = safe % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

export function AuthModal({
  initialMode = 'login',
  forListing = false,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const { login, register, verifyEmail, resendVerification, loginWithGoogle } = useSession()
  const [mode, setMode] = useState<AuthMode>(initialMode)
  // Kod adımı açıksa formun yerini alır; null = form adımı.
  const [codeStep, setCodeStep] = useState<CodeStep | null>(null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [allowPhone, setAllowPhone] = useState(false)
  // Kayıt için zorunlu: sözleşme + KVKK onayı.
  const [acceptedLegal, setAcceptedLegal] = useState(false)
  // Açık yasal belge (kayıt formundaki bağlantılardan).
  const [legalDoc, setLegalDoc] = useState<LegalDocKey | null>(null)

  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendNote, setResendNote] = useState<string | null>(null)
  // Kod doğrulandı mı? Doğrulandıysa kod adımı yerine onay kutusu görünür.
  const [verified, setVerified] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const emailRef = useRef<HTMLInputElement | null>(null)
  const codeRef = useRef<HTMLInputElement | null>(null)

  // Sekme değişince önceki hata mesajı konu dışı kalır.
  useEffect(() => {
    setError(null)
  }, [mode])

  // Kod adımı açılınca kod alanına odaklan.
  useEffect(() => {
    if (codeStep) {
      const timer = window.setTimeout(() => codeRef.current?.focus(), 30)
      return () => window.clearTimeout(timer)
    }
  }, [codeStep])

  // "Tekrar Gönder" geri sayımı: her saniye bir azalır.
  useEffect(() => {
    if (!codeStep || codeStep.resendIn <= 0) return
    const timer = window.setTimeout(() => {
      setCodeStep((current) =>
        current ? { ...current, resendIn: Math.max(current.resendIn - 1, 0) } : current,
      )
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [codeStep])

  useEffect(() => {
    if (!phone.trim() && allowPhone) setAllowPhone(false)
  }, [phone, allowPhone])

  // Onay kutusu: kısa süre sonra kendiliğinden kapanır; kullanıcı dilerse
  // "Devam Et" ile beklemeden devam eder. Oturum zaten açıktır.
  useEffect(() => {
    if (!verified) return
    const timer = window.setTimeout(() => onSuccess(), 2600)
    return () => window.clearTimeout(timer)
  }, [verified, onSuccess])

  const enterCodeStep = useCallback((address: string, waitSeconds: number, fresh: boolean) => {
    setCode('')
    setCodeError(null)
    setResendNote(null)
    setCodeStep({ email: address, resendIn: Math.max(waitSeconds, 0), fresh })
  }, [])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting) return

    setSubmitting(true)
    setError(null)
    try {
      if (mode === 'login') {
        await login({ email: email.trim(), password })
        onSuccess()
        return
      }

      // Üye Ol: sözleşme + KVKK onayı zorunlu.
      if (!acceptedLegal) {
        setError('Devam etmek için Kullanıcı Sözleşmesi ve KVKK Aydınlatma Metni’ni kabul etmelisiniz.')
        setSubmitting(false)
        return
      }

      const phoneText = phone.trim() || null
      const response = await register({
        email: email.trim(),
        password,
        full_name: fullName.trim() || null,
        phone: phoneText,
        // Numara yoksa izin gönderilmez: numarasız izin anlamsızdır.
        allow_phone_contact: Boolean(phoneText) && allowPhone,
      })
      // Belirteç dönmedi: kod adımına geç.
      enterCodeStep(response.email, response.resend_after_seconds, true)
      setSubmitting(false)
    } catch (caught) {
      // Doğrulanmamış hesap: aynı kod ekranına yönlendir.
      if (caught instanceof ApiError && caught.authStatus === 'email_not_verified') {
        enterCodeStep(email.trim().toLowerCase(), caught.retryAfter ?? 60, false)
        setSubmitting(false)
        return
      }
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'İşlem tamamlanamadı. Lütfen yeniden deneyin.',
      )
      setSubmitting(false)
    }
  }

  /** Kod adımı: 6 haneli kodu doğrular. */
  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!codeStep || verifying) return

    const digits = code.replace(/\D/g, '')
    if (digits.length !== 6) {
      setCodeError('Lütfen e-postanıza gelen 6 haneli kodu girin.')
      return
    }

    setVerifying(true)
    setCodeError(null)
    try {
      // Oturum burada açılır; pencere onay kutusu gösterildikten sonra kapanır.
      await verifyEmail(codeStep.email, digits)
      setVerified(true)
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : null
      setCodeError(
        apiError || caught instanceof Error
          ? (caught as Error).message
          : 'Kod doğrulanamadı. Lütfen yeniden deneyin.',
      )
      // Sunucu kalan bekleme süresi bildirdiyse sayacı güncelle.
      if (apiError?.retryAfter) {
        setCodeStep((current) =>
          current ? { ...current, resendIn: Math.max(apiError.retryAfter ?? 0, 0) } : current,
        )
      }
      setVerifying(false)
    }
  }

  /** Kod adımı: yeni kod ister; 60 sn sayaç yeniden başlar. */
  const handleResend = async () => {
    if (!codeStep || resending || codeStep.resendIn > 0) return

    setResending(true)
    setCodeError(null)
    setResendNote(null)
    try {
      const response = await resendVerification(codeStep.email)
      setResendNote(response.message)
      setCodeStep((current) =>
        current ? { ...current, resendIn: response.resend_after_seconds } : current,
      )
      setCode('')
      codeRef.current?.focus()
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : null
      if (apiError?.status === 429) {
        setCodeStep((current) =>
          current ? { ...current, resendIn: apiError.retryAfter ?? 60 } : current,
        )
        setCodeError(apiError.message)
      } else {
        setCodeError(
          apiError || caught instanceof Error
            ? (caught as Error).message
            : 'Kod gönderilemedi. Lütfen yeniden deneyin.',
        )
      }
    } finally {
      setResending(false)
    }
  }

  /** Google'dan dönen OAuth `access_token` ile oturum açar. */
  const handleGoogle = async (accessToken: string) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await loginWithGoogle(accessToken)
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

  const backFromCode = () => {
    setCodeStep(null)
    setCodeError(null)
    setResendNote(null)
    // Yeni kayıttan gelindiyse giriş sekmesine dönmek daha anlamlıdır.
    if (mode === 'register') {
      setMode('login')
      setPassword('')
    }
  }

  // --- Onay kutusu: e-posta doğrulandı -------------------------------------
  if (verified) {
    return (
      <Modal title="E-posta Doğrulama" onClose={onSuccess} className="modal-auth">
        <div className="verify-done" role="status" aria-live="polite">
          <span className="verify-done-icon" aria-hidden="true">
            ✓
          </span>
          <h3 className="verify-done-title">E-posta Adresiniz Onaylandı</h3>
          <p className="verify-done-text">
            Hesabınız doğrulandı, güvenle kullanmaya devam edebilirsiniz.
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={onSuccess}>
            Devam Et
          </button>
        </div>
      </Modal>
    )
  }

  // --- Kod adımı -----------------------------------------------------------
  if (codeStep) {
    return (
      <Modal
        title="E-postanı Doğrula"
        note={`${codeStep.email} adresine 6 haneli bir doğrulama kodu gönderdik.`}
        onClose={onClose}
        className="modal-auth"
      >
        <form className="auth-form" onSubmit={submitCode} noValidate>
          {forListing ? (
            <div className="notice notice-ink auth-warning" role="status">
              <span className="notice-icon" aria-hidden="true">
                !
              </span>
              <span>İlan vermek için üye girişi yapmanız gerekmektedir.</span>
            </div>
          ) : null}

          <div className="notice notice-info" role="status">
            <span className="notice-icon" aria-hidden="true">
              ✉
            </span>
            <span>
              Kod 10 dakika geçerlidir. E-postayı göremiyorsanız spam klasörünüzü
              kontrol edin.
            </span>
          </div>

          <div className="field">
            <label htmlFor="auth-kod">Doğrulama Kodu</label>
            <input
              id="auth-kod"
              ref={codeRef}
              className="input num otp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={code}
              maxLength={6}
              disabled={verifying}
              aria-invalid={codeError ? true : undefined}
              aria-describedby={codeError ? 'auth-kod-hata' : 'auth-kod-yardim'}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                if (codeError) setCodeError(null)
              }}
            />
            <span className="field-help" id="auth-kod-yardim">
              6 haneli kodu girin; kod tek kullanımlıktır.
            </span>
          </div>

          {codeError ? (
            <p className="form-error" id="auth-kod-hata" role="alert">
              {codeError}
            </p>
          ) : null}

          {resendNote ? (
            <div className="notice notice-ok" role="status">
              <span className="notice-icon" aria-hidden="true">
                ✓
              </span>
              <span>{resendNote}</span>
            </div>
          ) : null}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={verifying || code.replace(/\D/g, '').length !== 6}
          >
            {verifying ? 'Doğrulanıyor…' : 'Doğrula ve Giriş Yap'}
          </button>

          <div className="otp-resend-row">
            <span className="field-help">Kod gelmedi mi?</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => void handleResend()}
              disabled={resending || codeStep.resendIn > 0}
            >
              {resending
                ? 'Gönderiliyor…'
                : codeStep.resendIn > 0
                  ? `Tekrar Gönder (${formatCountdown(codeStep.resendIn)})`
                  : 'Tekrar Gönder'}
            </button>
          </div>

          <p className="auth-switch">
            <button type="button" className="link-btn" onClick={backFromCode}>
              ← Farklı e-posta ile devam et
            </button>
          </p>
        </form>
      </Modal>
    )
  }

  // --- Form adımı (giriş / üye ol) -----------------------------------------
  const phoneStatus = mode === 'register' ? phoneFeedback(phone) : null

  return (
    <>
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
                  placeholder="05XX XXX XX XX"
                  value={phone}
                  onChange={(event) => setPhone(maskPhoneInput(event.target.value))}
                  maxLength={13}
                  aria-invalid={phoneStatus && !phoneStatus.ok ? true : undefined}
                  aria-describedby="auth-telefon-geri-bildirim"
                />
                <span
                  className="field-feedback"
                  id="auth-telefon-geri-bildirim"
                  data-tone={phoneStatus ? (phoneStatus.ok ? 'ok' : 'warn') : undefined}
                  aria-live="polite"
                >
                  {phoneStatus
                    ? phoneStatus.text
                    : 'Alıcıların size ulaşabilmesi için. Bu alanı boş bırakabilirsiniz.'}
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

              {/* Zorunlu sözleşme + KVKK onayı: işaretlenmeden kayıt yapılamaz. */}
              <label className="check-row legal-check" htmlFor="auth-kvkk">
                <input
                  id="auth-kvkk"
                  type="checkbox"
                  checked={acceptedLegal}
                  onChange={(event) => {
                    setAcceptedLegal(event.target.checked)
                    if (event.target.checked && error?.includes('KVKK')) setError(null)
                  }}
                />
                <span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      setLegalDoc('kosullar')
                    }}
                  >
                    Kullanıcı Sözleşmesi
                  </button>{' '}
                  ve{' '}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      setLegalDoc('kvkk')
                    }}
                  >
                    KVKK Aydınlatma Metni
                  </button>
                  ’ni okudum, kabul ediyorum.
                </span>
              </label>
            </>
          ) : null}

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={submitting || (mode === 'register' && !acceptedLegal)}
          >
            {submitting
              ? 'İşleniyor…'
              : mode === 'login'
                ? 'Giriş Yap'
                : 'Üye Ol'}
          </button>

          {/* Google ile giriş: yalnızca bu pencerede, iki sekmede de.
              Google hesapları e-postayı zaten doğruladığı için kod sorulmaz. */}
          <div className="auth-divider" aria-hidden="true">
            <span>veya</span>
          </div>

          <GoogleSignInButton
            onCredential={handleGoogle}
            onError={setError}
            disabled={submitting}
          />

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

      {/* Yasal belge: kayıt formunun üstünde açılır; kapanınca forma dönülür. */}
      {legalDoc ? <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} /> : null}
    </>
  )
}
