// Hesabım (#/hesabim) — Bilgilerimi Düzenle tam sayfası.
//
// Eski `ProfileModal` penceresinin yerini alır. Üst çubuktaki kullanıcı
// menüsündeki "Bilgilerimi Düzenle" ve telefon uyarısındaki "Numara Ekle"
// buraya yönlendirir.
//
// Sayfa üç karttan oluşur:
//
//   1. Hesap kartı      — rol rozeti ve ilan hakkı (her rolde görünür)
//   2. Profil Bilgileri — Ad Soyad (maskeli görünüm notu), Telefon, telefon
//                         iletişim izni ve Kaydet (her rolde görünür)
//   3. Galeri kartı     — role göre değişir:
//        dealer / admin → Galeri Adı, Galeri Adresi, Galeri Logosu alanları
//                         doğrudan açık; Kaydet ile birlikte kaydedilir.
//        user (bireysel) → sade bilgi kartı + tek "Onaylı Galeriye Başvur"
//                         butonu. Form ilk açılışta **kapalıdır**; butona
//                         basınca açılır. Reddedilmiş başvuruda uyarı ve
//                         "Yeniden Başvur" görünür. Bekleyen başvuruda
//                         "Başvurunuz yönetici incelemesinde." yazar.
//
// Başvuru formundaki logo (önizleme + kaldırma) backend'e hemen yüklenir
// (`POST /users/me/dealer-application/logo`) ve yönetim panelindeki başvuru
// kartında görünür.

import { useEffect, useRef, useState } from 'react'

import { ApiError, dealerApi } from '../api/client'
import type { Role, User } from '../api/types'
import type { ReactNode } from 'react'
import { useSession } from '../state/session'
import type { SessionValue } from '../state/session'
import { plateCityFromBelge } from '../lib/plateCodes'
import { maskPhoneInput, phoneFeedback, taxNumberFeedback } from '../lib/validators'
import { LegalModal } from './LegalModal'
import type { LegalDocKey } from '../lib/legal'

export interface ProfilePageProps {
  onChange?: () => void
}

// Rol → hesap bilgi kartında görünen ilan hakkı ve kısa açıklama.
const ROLE_INFO: Record<Role, { label: string; quota: string; note: string }> = {
  user: {
    label: 'Bireysel Üye',
    quota: '3 ilan hakkı',
    note: 'Bireysel hesabınızla aynı anda en fazla 3 aktif ilan yayınlayabilirsiniz.',
  },
  dealer: {
    label: 'Onaylı Galeri',
    quota: '30 ilan hakkı',
    note: 'Onaylı galeri hesabınızla aynı anda en fazla 30 aktif ilan yayınlayabilir, galeri logonuzla görünebilirsiniz.',
  },
  admin: {
    label: 'Yönetici',
    quota: 'Sınırsız',
    note: 'Yönetici hesabında ilan sınırı yoktur; üye ve galeri yönetimine erişebilirsiniz.',
  },
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024

/** Galeri başvurusunda alan altı hata gösterilebilen zorunlu alanlar. */
type ApplicationField = 'dealer_name' | 'yetki_belgesi_no' | 'vergi_dairesi' | 'vergi_no' | 'adres'

export function ProfilePage({ onChange }: ProfilePageProps) {
  const { user, updateProfile, refreshUser, resendVerification } = useSession()

  // Oturum henüz yüklenmediyse veya çıkış yapıldıysa sayfa içeriği çizilmez.
  if (!user) {
    return (
      <div className="shell profile-page">
        <div className="page-head">
          <div>
            <h1>Hesabım</h1>
            <p>Bilgilerinizi düzenlemek için üye girişi yapmanız gerekmektedir.</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <ProfileContent
      key={user.id}
      user={user}
      updateProfile={updateProfile}
      refreshUser={refreshUser}
      resendVerification={resendVerification}
      onChange={onChange}
    />
  )
}

function ProfileContent({
  user,
  updateProfile,
  refreshUser,
  resendVerification,
  onChange,
}: {
  user: User
  updateProfile: SessionValue['updateProfile']
  refreshUser: SessionValue['refreshUser']
  resendVerification: SessionValue['resendVerification']
  onChange?: () => void
}) {
  // --- Profil bilgileri -----------------------------------------------------
  const [fullName, setFullName] = useState(user.full_name ?? '')
  const [phone, setPhone] = useState(user.phone ?? '')
  const [allowPhone, setAllowPhone] = useState(Boolean(user.allow_phone_contact))

  // --- E-posta doğrulama (yalnızca doğrulanmamış hesapta görünür) ----------
  const [resendingCode, setResendingCode] = useState(false)
  const [resendMessage, setResendMessage] = useState<string | null>(null)

  const handleResendCode = async () => {
    if (resendingCode) return
    setResendingCode(true)
    setResendMessage(null)
    try {
      const response = await resendVerification(user.email)
      setResendMessage(response.message)
    } catch (caught) {
      setResendMessage(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Kod gönderilemedi. Lütfen yeniden deneyin.',
      )
    } finally {
      setResendingCode(false)
    }
  }

  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  // --- Galeri bilgileri (dealer / admin) -----------------------------------
  const canHaveGallery = user.role === 'dealer' || user.role === 'admin'
  const [dealerName, setDealerName] = useState(user.dealer_name ?? '')
  const [dealerAddress, setDealerAddress] = useState(user.dealer_address ?? '')
  const [galleryError, setGalleryError] = useState<string | null>(null)
  const [gallerySaved, setGallerySaved] = useState(false)
  const [gallerySaving, setGallerySaving] = useState(false)

  // --- Başvuru formu (bireysel üye) ----------------------------------------
  const [formOpen, setFormOpen] = useState(false)
  const [applicationName, setApplicationName] = useState(user.dealer_name ?? '')
  const [applicationYetki, setApplicationYetki] = useState('')
  const [applicationVergiDairesi, setApplicationVergiDairesi] = useState('')
  // VKN/TCKN: yalnızca rakam; yapıştırılan metindeki ayırıcılar da atılır.
  const [applicationVergiNo, setApplicationVergiNo] = useState('')
  const updateVergiNo = (raw: string) => {
    setApplicationVergiNo(raw.replace(/\D/g, '').slice(0, 11))
    clearFieldError('vergi_no')
  }
  // Adres, onaylı galeri hesabında zaten doluysa hazır gelir.
  const [applicationAdres, setApplicationAdres] = useState(user.dealer_address ?? '')
  const [applicationNote, setApplicationNote] = useState('')
  const [applicationError, setApplicationError] = useState<string | null>(null)
  // Alan altı hata mesajları (alan adı → mesaj).
  const [applicationFieldErrors, setApplicationFieldErrors] = useState<
    Partial<Record<ApplicationField, string>>
  >({})
  const [applicationBusy, setApplicationBusy] = useState(false)
  const [applicationSent, setApplicationSent] = useState(false)
  // Zorunlu KVKK onayı: işaretlenmeden başvuru gönderilemez.
  const [applicationKvkk, setApplicationKvkk] = useState(false)
  const [applicationKvkkError, setApplicationKvkkError] = useState<string | null>(null)
  // Başvuru formundan açılan yasal belge (KVKK Aydınlatma Metni).
  const [legalDoc, setLegalDoc] = useState<LegalDocKey | null>(null)

  // Logo durumu her iki biçimde de ortak: `user.dealer_logo_url` sunucudaki
  // güncel adresi taşır.
  const [logoUrl, setLogoUrl] = useState<string | null>(user.dealer_logo_url ?? null)
  const [logoError, setLogoError] = useState<string | null>(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const logoInputRef = useRef<HTMLInputElement | null>(null)
  // Seçilen dosyanın anlık önizlemesi (yükleme sürerken veya başarısız olursa).
  const [localPreview, setLocalPreview] = useState<string | null>(null)
  const localPreviewRef = useRef<string | null>(null)

  // Blob URL'si açık kalmasın.
  useEffect(() => {
    return () => {
      if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current)
    }
  }, [])

  const setPreview = (url: string | null) => {
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current)
    localPreviewRef.current = url
    setLocalPreview(url)
  }

  // Sunucudan tazelenen logo adresi (başka sekmede değişmiş olabilir).
  useEffect(() => {
    setLogoUrl(user.dealer_logo_url ?? null)
    if (user.dealer_logo_url) setPreview(null)
  }, [user.dealer_logo_url])

  // Başvuru durumu: sunucudan gelen en son durum + bu sayfada gönderilen.
  const applicationStatus = applicationSent
    ? 'pending'
    : (user.dealer_application_status ?? null)

  // Numara boşaltıldığında izin de kapanır: arayüz, sunucunun kuralını
  // önceden uygular ki kullanıcı 422 hatasıyla karşılaşmasın.
  useEffect(() => {
    if (!phone.trim() && allowPhone) setAllowPhone(false)
  }, [phone, allowPhone])

  // --- Anlık doğrulama geri bildirimleri (tek satırlık) --------------------
  const phoneStatus = phoneFeedback(phone)
  const taxStatus = taxNumberFeedback(applicationVergiNo)
  const plateStatus = plateCityFromBelge(applicationYetki)

  const submitProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return

    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      await updateProfile({
        full_name: fullName.trim() || null,
        phone: phone.trim() || null,
        allow_phone_contact: Boolean(phone.trim()) && allowPhone,
      })
      setSaved(true)
      onChange?.()
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Bilgiler kaydedilemedi. Lütfen yeniden deneyin.',
      )
    } finally {
      setSaving(false)
    }
  }

  // Galeri bilgileri (ad + adres) profil kaydından ayrı gönderilir; sunucu
  // bu alanları yalnızca galeri/yönetici rolünde kabul eder.
  const submitGallery = async (event: React.FormEvent) => {
    event.preventDefault()
    if (gallerySaving) return

    setGallerySaving(true)
    setGalleryError(null)
    setGallerySaved(false)
    try {
      await updateProfile({
        dealer_name: dealerName.trim() || null,
        dealer_address: dealerAddress.trim() || null,
      })
      setGallerySaved(true)
      onChange?.()
    } catch (caught) {
      setGalleryError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Galeri bilgileri kaydedilemedi. Lütfen yeniden deneyin.',
      )
    } finally {
      setGallerySaving(false)
    }
  }

  // --- Logo yükleme --------------------------------------------------------
  // Hem başvuru formu hem galeri kartı aynı işleyiciyi kullanır: bireysel
  // üye başvuru uç noktasını, galeri/yönetici doğrudan galeri uç noktasını.
  // Boyut denetimi `file.size` yerine önizleme (blob URL) üretilebilen ve
  // sunucunun kabul ettiği türlerle yapılır: tarayıcıların `file.type`
  // değeri platforma göre boş gelebilir; gerçek doğrulama sunucudadır.
  const uploadLogo = async (file: File) => {
    setLogoError(null)
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo 2 MB sınırını aşıyor. Daha küçük bir görsel seçin.')
      return
    }

    // Anlık önizleme: dosya seçildiği anda gösterilir.
    setPreview(URL.createObjectURL(file))
    setLogoBusy(true)
    try {
      const updated = canHaveGallery
        ? await dealerApi.uploadLogo(file)
        : await dealerApi.uploadApplicationLogo(file)
      setLogoUrl(updated.dealer_logo_url ?? null)
      setPreview(null)
      await refreshUser()
      onChange?.()
    } catch (caught) {
      setPreview(null)
      setLogoError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Logo yüklenemedi.',
      )
    } finally {
      setLogoBusy(false)
    }
  }

  const removeLogo = async () => {
    setLogoError(null)
    setLogoBusy(true)
    try {
      const updated = await dealerApi.removeLogo()
      setLogoUrl(updated.dealer_logo_url ?? null)
      setPreview(null)
      await refreshUser()
      onChange?.()
    } catch (caught) {
      setLogoError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Logo kaldırılamadı.',
      )
    } finally {
      setLogoBusy(false)
    }
  }

  // --- Galeri başvurusu ----------------------------------------------------
  const openApplicationForm = () => {
    setApplicationError(null)
    setApplicationFieldErrors({})
    setFormOpen(true)
  }

  const cancelApplication = () => {
    setApplicationError(null)
    setApplicationFieldErrors({})
    setFormOpen(false)
  }

  const openApplicationFormReset = () => {
    setApplicationKvkk(false)
    setApplicationKvkkError(null)
    openApplicationForm()
  }

  const clearFieldError = (field: ApplicationField) => {
    setApplicationFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const submitApplication = async (event: React.FormEvent) => {
    event.preventDefault()
    if (applicationBusy) return

    // Zorunlu alan doğrulaması — sunucunun kurallarının aynısı; hatalar
    // ilgili alanın altında gösterilir, form gönderilmez.
    const errors: Partial<Record<ApplicationField, string>> = {}
    if (applicationName.trim().length < 3) {
      errors.dealer_name = 'Galeri / ticari unvan en az 3 karakter olmalı.'
    }
    if (applicationYetki.trim().length < 5) {
      errors.yetki_belgesi_no = 'Yetki belgesi no en az 5 karakter olmalı.'
    }
    if (applicationVergiDairesi.trim().length < 3) {
      errors.vergi_dairesi = 'Vergi dairesi en az 3 karakter olmalı.'
    }
    const vergiNo = applicationVergiNo.trim()
    if (!vergiNo) {
      errors.vergi_no = 'Vergi kimlik no (VKN/TCKN) zorunludur.'
    } else if (!/^\d{10,11}$/.test(vergiNo)) {
      errors.vergi_no = 'Vergi kimlik no yalnızca rakamlardan oluşmalı ve 10 veya 11 hane olmalı.'
    }
    if (applicationAdres.trim().length < 10) {
      errors.adres = 'İşyeri / galeri adresi en az 10 karakter olmalı.'
    }
    if (vergiNo.length === 11 && taxStatus && !taxStatus.ok) {
      errors.vergi_no = 'Geçersiz TCKN. Lütfen numarayı kontrol edin.'
    }
    setApplicationFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      setApplicationError('Lütfen zorunlu alanları eksiksiz doldurun.')
      return
    }
    if (!applicationKvkk) {
      setApplicationKvkkError('Başvuruyu göndermek için KVKK aydınlatma metnini onaylamalısınız.')
      return
    }
    setApplicationKvkkError(null)

    setApplicationBusy(true)
    setApplicationError(null)
    try {
      await dealerApi.apply({
        dealer_name: applicationName.trim(),
        yetki_belgesi_no: applicationYetki.trim(),
        vergi_dairesi: applicationVergiDairesi.trim(),
        vergi_no: vergiNo,
        adres: applicationAdres.trim(),
        aciklama: applicationNote.trim() || null,
        kvkk_accepted: applicationKvkk,
      })
      setApplicationSent(true)
      setFormOpen(false)
      await refreshUser()
      onChange?.()
    } catch (caught) {
      setApplicationError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Başvuru gönderilemedi.',
      )
    } finally {
      setApplicationBusy(false)
    }
  }

  const roleInfo = ROLE_INFO[user.role]
  const logoInitial = (dealerName || applicationName || fullName || 'G')
    .trim()
    .slice(0, 1)
    .toUpperCase()

  return (
    <div className="shell profile-page">
      <div className="page-head">
        <div>
          <h1>Hesabım</h1>
          <p>
            İletişim bilgileriniz yalnızca izin verdiğinizde ilanlarınızda
            görünür. Değişiklikler kaydettiğinizde hemen geçerli olur.
          </p>
        </div>
      </div>

      <div className="profile-layout">
        {/* --- 1. Hesap kartı: rol ve ilan hakkı --------------------------- */}
        <section className="card profile-card" aria-labelledby="hesap-bilgi-baslik">
          <div className="profile-card-head">
            <h2 className="profile-card-title" id="hesap-bilgi-baslik">
              Hesap Bilgileri
            </h2>
            <span className="profile-card-email-row">
              <span className="profile-card-email">{user.email}</span>
              {user.email_verified ? (
                <span
                  className="email-badge email-badge-ok"
                  title="E-posta adresiniz doğrulandı"
                >
                  ✓ Doğrulandı
                </span>
              ) : (
                <span className="profile-email-unverified">
                  <span className="email-badge email-badge-warn">Doğrulanmadı</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void handleResendCode()}
                    disabled={resendingCode}
                  >
                    {resendingCode ? 'Gönderiliyor…' : 'Kodu tekrar iste'}
                  </button>
                </span>
              )}
            </span>
          </div>
          {!user.email_verified && resendMessage ? (
            <p className="profile-email-note" role="status">
              {resendMessage}
            </p>
          ) : null}
          <div className="profile-card-body">
            <div className="account-role-card" data-role={user.role}>
              <div className="account-role-card-head">
                <span className="account-role-card-label">{roleInfo.label}</span>
                <span className="account-role-card-quota">{roleInfo.quota}</span>
              </div>
              <p className="account-role-card-note">{roleInfo.note}</p>
            </div>
          </div>
        </section>

        {/* --- 2. Profil bilgileri: ad, telefon, izin ---------------------- */}
        <section className="card profile-card" aria-labelledby="profil-bilgi-baslik">
          <div className="profile-card-head">
            <h2 className="profile-card-title" id="profil-bilgi-baslik">
              Profil Bilgileri
            </h2>
          </div>
          <form className="profile-card-body auth-form profile-form" onSubmit={submitProfile} noValidate>
            <div className="field">
              <label htmlFor="profil-ad">Ad Soyad</label>
              <input
                id="profil-ad"
                className="input"
                type="text"
                autoComplete="name"
                placeholder="Adınız ve soyadınız"
                value={fullName}
                maxLength={200}
                disabled={saving}
                onChange={(event) => setFullName(event.target.value)}
              />
              <span className="field-help">
                İlanlarınızda yalnızca adınız ve soyadınızın ilk harfi görünür
                (örn. “Kerem H.”).
              </span>
            </div>

            <div className="field">
              <label htmlFor="profil-telefon">Telefon Numarası</label>
              <input
                id="profil-telefon"
                className="input num"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="05XX XXX XX XX"
                value={phone}
                maxLength={13}
                disabled={saving}
                aria-invalid={phoneStatus && !phoneStatus.ok ? true : undefined}
                aria-describedby="profil-telefon-geri-bildirim"
                onChange={(event) => setPhone(maskPhoneInput(event.target.value))}
              />
              <span
                className="field-feedback"
                id="profil-telefon-geri-bildirim"
                data-tone={phoneStatus ? (phoneStatus.ok ? 'ok' : 'warn') : undefined}
                aria-live="polite"
              >
                {phoneStatus ? phoneStatus.text : '05XX XXX XX XX biçiminde cep numarası.'}
              </span>
            </div>

            <label className="check-row" htmlFor="profil-telefon-izin">
              <input
                id="profil-telefon-izin"
                type="checkbox"
                checked={allowPhone}
                disabled={saving || !phone.trim()}
                onChange={(event) => setAllowPhone(event.target.checked)}
              />
              <span>
                İlanlarımda telefon numaram üzerinden bana ulaşılmasına izin
                veriyorum.
              </span>
            </label>

            {saved ? (
              <div className="notice notice-ok" role="status">
                <span className="notice-icon" aria-hidden="true">
                  ✓
                </span>
                <span>Bilgileriniz kaydedildi.</span>
              </div>
            ) : null}

            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="profile-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Kaydediliyor…' : 'Kaydet'}
              </button>
            </div>
          </form>
        </section>

        {/* --- 3. Galeri kartı --------------------------------------------- */}
        {canHaveGallery ? (
          <section className="card profile-card profile-card-wide" aria-labelledby="galeri-bilgi-baslik">
            <div className="profile-card-head">
              <h2 className="profile-card-title" id="galeri-bilgi-baslik">
                Galeri Bilgileri
              </h2>
              <span className="profile-card-hint">
                İlanlarınızda ve vitrin kartlarında görünür
              </span>
            </div>
            <form className="profile-card-body auth-form profile-form" onSubmit={submitGallery} noValidate>
              <div className="profile-grid-2">
                <div className="field">
                  <label htmlFor="profil-galeri-ad">Galeri Adı</label>
                  <input
                    id="profil-galeri-ad"
                    className="input"
                    type="text"
                    placeholder="Örn. Hakan Otomotiv"
                    value={dealerName}
                    maxLength={200}
                    disabled={gallerySaving}
                    onChange={(event) => setDealerName(event.target.value)}
                  />
                  <span className="field-help">
                    İlanlarınızda ve vitrin kartlarında görünen ticari ünvan.
                  </span>
                </div>

                <div className="field">
                  <label htmlFor="profil-galeri-adres">Galeri Adresi</label>
                  <input
                    id="profil-galeri-adres"
                    className="input"
                    type="text"
                    placeholder="Örn. Atatürk Cad. No: 42, Şişli / İstanbul"
                    value={dealerAddress}
                    maxLength={300}
                    disabled={gallerySaving}
                    onChange={(event) => setDealerAddress(event.target.value)}
                  />
                  <span className="field-help">
                    Opsiyonel. İlan detayındaki satıcı kartında galeri adınızın
                    altında görünür; boş bırakırsanız adres satırı çizilmez.
                  </span>
                </div>
              </div>

              <div className="field">
                <span className="field-label">Galeri Logosu</span>
                <div className="logo-uploader">
                  <LogoPreview url={localPreview ?? logoUrl} initial={logoInitial} />
                  <div className="logo-uploader-body">
                    <div className="logo-uploader-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={logoBusy}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        {logoBusy ? 'Yükleniyor…' : logoUrl ? 'Logoyu Değiştir' : 'Logo Yükle'}
                      </button>
                      {logoUrl ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-quiet"
                          disabled={logoBusy}
                          onClick={() => void removeLogo()}
                        >
                          Kaldır
                        </button>
                      ) : null}
                    </div>
                    <span className="field-help">PNG, JPG veya WebP · en fazla 2 MB.</span>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="visually-hidden"
                      aria-label="Galeri logosu seç"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (file) void uploadLogo(file)
                        event.target.value = ''
                      }}
                    />
                  </div>
                </div>
                {logoError ? (
                  <p className="form-error" role="alert">
                    {logoError}
                  </p>
                ) : null}
              </div>

              {gallerySaved ? (
                <div className="notice notice-ok" role="status">
                  <span className="notice-icon" aria-hidden="true">
                    ✓
                  </span>
                  <span>Galeri bilgileriniz kaydedildi.</span>
                </div>
              ) : null}

              {galleryError ? (
                <p className="form-error" role="alert">
                  {galleryError}
                </p>
              ) : null}

              <div className="profile-actions">
                <button type="submit" className="btn btn-primary" disabled={gallerySaving}>
                  {gallerySaving ? 'Kaydediliyor…' : 'Kaydet'}
                </button>
              </div>
            </form>
          </section>
        ) : (
          <section className="card profile-card profile-card-wide" aria-labelledby="galeri-gecis-baslik">
            <div className="profile-card-head">
              <h2 className="profile-card-title" id="galeri-gecis-baslik">
                Onaylı Galeri
              </h2>
            </div>
            <div className="profile-card-body profile-gallery-cta">
              {applicationStatus === 'pending' ? (
                <div className="notice notice-info" role="status">
                  <span className="notice-icon" aria-hidden="true">
                    ⏳
                  </span>
                  <span>
                    {applicationSent
                      ? 'Başvurunuz alındı. Yönetici incelemesi tamamlandığında hesabınız galeri hesabına yükseltilecektir.'
                      : 'Başvurunuz yönetici incelemesinde.'}
                  </span>
                </div>
              ) : (
                <>
                  <p className="profile-gallery-lead">
                    <strong>Bireysel Hesap</strong> — Onaylı galeriye geçerek ilan
                    limitinizi 30’a çıkarabilir, ilanlarınızda galeri adınız ve
                    logonuzla görünebilirsiniz.
                  </p>

                  {applicationStatus === 'rejected' ? (
                    <p className="form-error" role="alert">
                      Önceki başvurunuz reddedildi.
                    </p>
                  ) : null}

                  {!formOpen ? (
                    <div className="profile-gallery-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={openApplicationFormReset}
                      >
                        {applicationStatus === 'rejected'
                          ? 'Yeniden Başvur'
                          : 'Onaylı Galeriye Başvur'}
                      </button>
                    </div>
                  ) : (
                    <form
                      className="auth-form profile-form"
                      onSubmit={submitApplication}
                      noValidate
                    >
                      <div className="profile-grid-2">
                        <div className="field">
                          <label htmlFor="basvuru-galeri-ad">Galeri / Ticari Unvan*</label>
                          <input
                            id="basvuru-galeri-ad"
                            className="input"
                            type="text"
                            placeholder="Örn. Hakan Otomotiv Ltd. Şti."
                            value={applicationName}
                            maxLength={200}
                            disabled={applicationBusy}
                            aria-required="true"
                            aria-invalid={applicationFieldErrors.dealer_name ? true : undefined}
                            aria-describedby={
                              applicationFieldErrors.dealer_name ? 'basvuru-galeri-ad-hata' : undefined
                            }
                            onChange={(event) => {
                              setApplicationName(event.target.value)
                              clearFieldError('dealer_name')
                            }}
                          />
                          {applicationFieldErrors.dealer_name ? (
                            <span className="field-error" id="basvuru-galeri-ad-hata" role="alert">
                              {applicationFieldErrors.dealer_name}
                            </span>
                          ) : null}
                        </div>

                        <div className="field">
                          <label htmlFor="basvuru-yetki">Yetki Belgesi No (İETTS)*</label>
                          <input
                            id="basvuru-yetki"
                            className="input num"
                            type="text"
                            inputMode="numeric"
                            placeholder="Örn. 3400123"
                            value={applicationYetki}
                            maxLength={50}
                            disabled={applicationBusy}
                            aria-required="true"
                            aria-invalid={applicationFieldErrors.yetki_belgesi_no ? true : undefined}
                            aria-describedby={
                              applicationFieldErrors.yetki_belgesi_no
                                ? 'basvuru-yetki-hata'
                                : 'basvuru-yetki-yardim'
                            }
                            onChange={(event) => {
                              setApplicationYetki(event.target.value)
                              clearFieldError('yetki_belgesi_no')
                            }}
                          />
                          <span className="field-help" id="basvuru-yetki-yardim">
                            Ticaret İl Müdürlüğü&apos;nden alınan ikinci el motorlu kara taşıtı
                            ticareti yetki belgesi no
                          </span>
                          {plateStatus ? (
                            <span
                              className="field-feedback"
                              data-tone={plateStatus.ok ? 'ok' : 'warn'}
                              aria-live="polite"
                            >
                              {plateStatus.ok
                                ? `✓ ${plateStatus.city} (İl kodu ${plateStatus.code})`
                                : `Geçersiz il kodu (${plateStatus.code}) — 01–81 arası olmalı.`}
                            </span>
                          ) : null}
                          {applicationFieldErrors.yetki_belgesi_no ? (
                            <span className="field-error" id="basvuru-yetki-hata" role="alert">
                              {applicationFieldErrors.yetki_belgesi_no}
                            </span>
                          ) : null}
                        </div>

                        <div className="field">
                          <label htmlFor="basvuru-vergi-dairesi">Vergi Dairesi*</label>
                          <input
                            id="basvuru-vergi-dairesi"
                            className="input"
                            type="text"
                            placeholder="Örn. Beşiktaş"
                            value={applicationVergiDairesi}
                            maxLength={150}
                            disabled={applicationBusy}
                            aria-required="true"
                            aria-invalid={applicationFieldErrors.vergi_dairesi ? true : undefined}
                            aria-describedby={
                              applicationFieldErrors.vergi_dairesi
                                ? 'basvuru-vergi-dairesi-hata'
                                : undefined
                            }
                            onChange={(event) => {
                              setApplicationVergiDairesi(event.target.value)
                              clearFieldError('vergi_dairesi')
                            }}
                          />
                          {applicationFieldErrors.vergi_dairesi ? (
                            <span className="field-error" id="basvuru-vergi-dairesi-hata" role="alert">
                              {applicationFieldErrors.vergi_dairesi}
                            </span>
                          ) : null}
                        </div>

                        <div className="field">
                          <label htmlFor="basvuru-vergi-no">Vergi Kimlik No (VKN) / TCKN*</label>
                          <input
                            id="basvuru-vergi-no"
                            className="input num"
                            type="text"
                            inputMode="numeric"
                            placeholder="10 veya 11 hane"
                            value={applicationVergiNo}
                            maxLength={11}
                            disabled={applicationBusy}
                            aria-required="true"
                            aria-invalid={applicationFieldErrors.vergi_no ? true : undefined}
                            aria-describedby={
                              applicationFieldErrors.vergi_no ? 'basvuru-vergi-no-hata' : undefined
                            }
                            onChange={(event) => updateVergiNo(event.target.value)}
                          />
                          {taxStatus ? (
                            <span
                              className="field-feedback"
                              data-tone={taxStatus.ok ? 'ok' : 'warn'}
                              aria-live="polite"
                            >
                              {taxStatus.text}
                            </span>
                          ) : null}
                          {applicationFieldErrors.vergi_no ? (
                            <span className="field-error" id="basvuru-vergi-no-hata" role="alert">
                              {applicationFieldErrors.vergi_no}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="field">
                        <label htmlFor="basvuru-adres">İşyeri / Galeri Adresi*</label>
                        <input
                          id="basvuru-adres"
                          className="input"
                          type="text"
                          autoComplete="street-address"
                          placeholder="Ticarethane / ofis adresi · Örn. Atatürk Cad. No: 42, Şişli / İstanbul"
                          value={applicationAdres}
                          maxLength={500}
                          disabled={applicationBusy}
                          aria-required="true"
                          aria-invalid={applicationFieldErrors.adres ? true : undefined}
                          aria-describedby={
                            applicationFieldErrors.adres ? 'basvuru-adres-hata' : 'basvuru-adres-yardim'
                          }
                          onChange={(event) => {
                            setApplicationAdres(event.target.value)
                            clearFieldError('adres')
                          }}
                        />
                        <span className="field-help" id="basvuru-adres-yardim">
                          Ticarethane / ofis adresi. Başvurunuz onaylandığında galeri adresiniz
                          olarak profilinize yazılır.
                        </span>
                        {applicationFieldErrors.adres ? (
                          <span className="field-error" id="basvuru-adres-hata" role="alert">
                            {applicationFieldErrors.adres}
                          </span>
                        ) : null}
                      </div>

                      <div className="field">
                        <span className="field-label">Galeri Logosu / Fotoğraf</span>
                        <div className="logo-uploader">
                          <LogoPreview url={localPreview ?? logoUrl} initial={logoInitial} />
                          <div className="logo-uploader-body">
                            <div className="logo-uploader-actions">
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={logoBusy}
                                onClick={() => logoInputRef.current?.click()}
                              >
                                {logoBusy
                                  ? 'Yükleniyor…'
                                  : logoUrl
                                    ? 'Logoyu Değiştir'
                                    : 'Logo Yükle'}
                              </button>
                              {logoUrl ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-quiet"
                                  disabled={logoBusy}
                                  onClick={() => void removeLogo()}
                                >
                                  Kaldır
                                </button>
                              ) : null}
                            </div>
                            <span className="field-help">
                              Opsiyonel. PNG, JPG veya WebP · en fazla 2 MB. Seçtiğiniz
                              logo yönetici incelemesinde başvurunuzla birlikte görünür.
                            </span>
                            <input
                              ref={logoInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="visually-hidden"
                              aria-label="Galeri logosu seç"
                              onChange={(event) => {
                                const file = event.target.files?.[0]
                                if (file) void uploadLogo(file)
                                event.target.value = ''
                              }}
                            />
                          </div>
                        </div>
                        {logoError ? (
                          <p className="form-error" role="alert">
                            {logoError}
                          </p>
                        ) : null}
                      </div>

                      <div className="field">
                        <label htmlFor="basvuru-not">Ek Not / Açıklama (opsiyonel)</label>
                        <textarea
                          id="basvuru-not"
                          className="input textarea"
                          rows={3}
                          maxLength={1000}
                          placeholder="Galeriniz hakkında iletmek istediğiniz kısa bir açıklama"
                          value={applicationNote}
                          disabled={applicationBusy}
                          onChange={(event) => setApplicationNote(event.target.value)}
                        />
                      </div>

                      {/* Zorunlu KVKK onayı: "Başvuruyu Gönder" düğmesinin hemen üstünde. */}
                      <label className="check-row legal-check" htmlFor="basvuru-kvkk">
                        <input
                          id="basvuru-kvkk"
                          type="checkbox"
                          checked={applicationKvkk}
                          disabled={applicationBusy}
                          aria-invalid={applicationKvkkError ? true : undefined}
                          aria-describedby={applicationKvkkError ? 'basvuru-kvkk-hata' : undefined}
                          onChange={(event) => {
                            setApplicationKvkk(event.target.checked)
                            if (event.target.checked) setApplicationKvkkError(null)
                          }}
                        />
                        <span>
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
                          ’ni okudum ve bilgilerimin galeri doğrulama sürecinde
                          işlenmesini onaylıyorum.
                        </span>
                      </label>
                      {applicationKvkkError ? (
                        <span className="field-error" id="basvuru-kvkk-hata" role="alert">
                          {applicationKvkkError}
                        </span>
                      ) : null}

                      {applicationError ? (
                        <p className="form-error" role="alert">
                          {applicationError}
                        </p>
                      ) : null}

                      <div className="profile-actions">
                        <button
                          type="button"
                          className="btn btn-quiet"
                          onClick={cancelApplication}
                          disabled={applicationBusy}
                        >
                          Vazgeç
                        </button>
                        <button type="submit" className="btn btn-primary" disabled={applicationBusy}>
                          {applicationBusy ? 'Gönderiliyor…' : 'Başvuruyu Gönder'}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>
          </section>
        )}
      </div>

      {legalDoc ? <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} /> : null}
    </div>
  )
}

/** Logo önizlemesi: görsel varsa kırpılmadan, yoksa baş harf. */
function LogoPreview({ url, initial }: { url: string | null; initial: string }): ReactNode {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [url])

  return (
    <span className="logo-uploader-preview" aria-hidden="true">
      {url && !failed ? (
        <img src={url} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className="logo-uploader-initial">{initial || 'G'}</span>
      )}
    </span>
  )
}
