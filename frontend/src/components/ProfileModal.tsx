// "Bilgilerimi Düzenle" penceresi.
//
// Üst çubuktaki kullanıcı menüsünden ve Google sonrası telefon uyarısındaki
// bağlantıdan açılır. İçerik kullanıcının **rolüne** göre değişir:
//
//   Herkes        → Ad Soyad, Telefon, telefon iletişim izni
//                   + Hesap bilgi kartı (rol ve ilan hakkı)
//   Onaylı Galeri → ek olarak Galeri Adı, opsiyonel Galeri Adresi ve Galeri
//                   Logosu yükleme kutusu
//   Bireysel Üye  → ek olarak "Onaylı Galeri Hesabına Geçiş" başvuru kartı
//                   (başvurusu varsa "Başvurunuz yönetici incelemesinde")
//
// Numarayı silmek izni de kapatır (sunucu bunu zorunlu kılar): numarasız bir
// izin yanıltıcı olurdu. Bu yüzden numara boşken onay kutusu devre dışıdır.

import { useEffect, useRef, useState } from 'react'

import { ApiError, dealerApi } from '../api/client'
import type { Role } from '../api/types'
import { useSession } from '../state/session'
import { Modal } from './Modal'

export interface ProfileModalProps {
  onClose: () => void
  /** Kaydedildikten sonra (üst çubuktaki uyarıyı kapatmak için). */
  onSaved?: () => void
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
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export function ProfileModal({ onClose, onSaved }: ProfileModalProps) {
  const { user, updateProfile, refreshUser } = useSession()

  const [fullName, setFullName] = useState(user?.full_name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [allowPhone, setAllowPhone] = useState(Boolean(user?.allow_phone_contact))

  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  // --- Galeri alanları ----------------------------------------------------
  const isDealer = user?.role === 'dealer'
  const isAdmin = user?.role === 'admin'
  const canHaveGallery = isDealer || isAdmin
  const [dealerName, setDealerName] = useState(user?.dealer_name ?? '')
  const [dealerAddress, setDealerAddress] = useState(user?.dealer_address ?? '')
  const [logoUrl, setLogoUrl] = useState(user?.dealer_logo_url ?? null)
  const [logoError, setLogoError] = useState<string | null>(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const logoInputRef = useRef<HTMLInputElement | null>(null)

  // --- Başvuru (bireysel üye) ---------------------------------------------
  const [applicationName, setApplicationName] = useState('')
  const [applicationNote, setApplicationNote] = useState('')
  const [applicationError, setApplicationError] = useState<string | null>(null)
  const [applicationBusy, setApplicationBusy] = useState(false)
  const [applicationStatus, setApplicationStatus] = useState(
    user?.dealer_application_status ?? null,
  )

  // Numara boşaltıldığında izin de kapanır: arayüz, sunucunun kuralını
  // önceden uygular ki kullanıcı 422 hatasıyla karşılaşmasın.
  useEffect(() => {
    if (!phone.trim() && allowPhone) setAllowPhone(false)
  }, [phone, allowPhone])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return

    setSaving(true)
    setError(null)
    try {
      await updateProfile({
        full_name: fullName.trim() || null,
        phone: phone.trim() || null,
        allow_phone_contact: Boolean(phone.trim()) && allowPhone,
        // Galeri adı yalnızca galeri/yönetici rolünde gönderilir; sunucu
        // diğer rollerde 403 döner.
        ...(canHaveGallery
          ? {
              dealer_name: dealerName.trim() || null,
              dealer_address: dealerAddress.trim() || null,
            }
          : {}),
      })
      setSaved(true)
      setSaving(false)
      onSaved?.()
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Bilgiler kaydedilemedi. Lütfen yeniden deneyin.',
      )
      setSaving(false)
    }
  }

  // --- Logo yükleme -------------------------------------------------------
  const uploadLogo = async (file: File) => {
    setLogoError(null)
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      setLogoError('Yalnızca PNG, JPG veya WebP yükleyebilirsiniz.')
      return
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo 2 MB sınırını aşıyor. Daha küçük bir görsel seçin.')
      return
    }

    setLogoBusy(true)
    try {
      const updated = await dealerApi.uploadLogo(file)
      setLogoUrl(updated.dealer_logo_url)
      await refreshUser()
    } catch (caught) {
      setLogoError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Logo yüklenemedi.',
      )
    } finally {
      setLogoBusy(false)
    }
  }

  // --- Galeri başvurusu ---------------------------------------------------
  const submitApplication = async (event: React.FormEvent) => {
    event.preventDefault()
    if (applicationBusy) return
    if (applicationName.trim().length < 2) {
      setApplicationError('Galeri adı en az 2 karakter olmalı.')
      return
    }

    setApplicationBusy(true)
    setApplicationError(null)
    try {
      const application = await dealerApi.apply({
        dealer_name: applicationName.trim(),
        tax_or_note: applicationNote.trim() || null,
      })
      setApplicationStatus(application.status)
      await refreshUser()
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

  const roleInfo = ROLE_INFO[user?.role ?? 'user']

  return (
    <Modal
      title="Bilgilerimi Düzenle"
      note="İletişim bilgileriniz yalnızca izin verdiğinizde ilanlarınızda görünür."
      onClose={onClose}
      className="modal-auth modal-profile"
    >
      {/* --- Hesap bilgi kartı: rol ve ilan hakkı ------------------------- */}
      <div className="account-role-card" data-role={user?.role ?? 'user'}>
        <div className="account-role-card-head">
          <span className="account-role-card-label">{roleInfo.label}</span>
          <span className="account-role-card-quota">{roleInfo.quota}</span>
        </div>
        <p className="account-role-card-note">{roleInfo.note}</p>
      </div>

      <form className="auth-form" onSubmit={submit} noValidate>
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
            placeholder="0532 123 45 67"
            value={phone}
            maxLength={30}
            disabled={saving}
            onChange={(event) => setPhone(event.target.value)}
          />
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

        {/* --- Onaylı galeri: ad ve logo ------------------------------- */}
        {canHaveGallery ? (
          <fieldset className="profile-gallery">
            <legend className="profile-gallery-legend">Galeri Bilgileri</legend>

            <div className="field">
              <label htmlFor="profil-galeri-ad">Galeri Adı</label>
              <input
                id="profil-galeri-ad"
                className="input"
                type="text"
                placeholder="Örn. Hakan Otomotiv"
                value={dealerName}
                maxLength={200}
                disabled={saving}
                onChange={(event) => setDealerName(event.target.value)}
              />
              <span className="field-help">
                İlanlarınızda ve vitrin kartlarında görünen ticari ünvan.
              </span>
            </div>

            <div className="field">
              <label htmlFor="profil-galeri-adres">Galeri Adresi (opsiyonel)</label>
              <input
                id="profil-galeri-adres"
                className="input"
                type="text"
                placeholder="Örn. Atatürk Cad. No: 42, Şişli / İstanbul"
                value={dealerAddress}
                maxLength={300}
                disabled={saving}
                onChange={(event) => setDealerAddress(event.target.value)}
              />
              <span className="field-help">
                İlan detayındaki satıcı kartında, galeri adınızın altında görünür.
                Boş bırakırsanız adres satırı çizilmez.
              </span>
            </div>

            <div className="field">
              <span className="field-label">Galeri Logosu</span>
              <div className="logo-uploader">
                <span className="logo-uploader-preview" aria-hidden="true">
                  {logoUrl ? (
                    <img src={logoUrl} alt="" />
                  ) : (
                    <span className="logo-uploader-initial">
                      {(dealerName || fullName || 'G').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </span>
                <div className="logo-uploader-body">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={logoBusy}
                    onClick={() => logoInputRef.current?.click()}
                  >
                    {logoBusy ? 'Yükleniyor…' : logoUrl ? 'Logoyu Değiştir' : 'Logo Yükle'}
                  </button>
                  <span className="field-help">PNG, JPG veya WebP · en fazla 2 MB.</span>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="visually-hidden"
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
          </fieldset>
        ) : null}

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
          <button type="button" className="btn btn-quiet" onClick={onClose} disabled={saving}>
            Kapat
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </div>
      </form>

      {/* --- Bireysel üye: galeri başvurusu ------------------------------ */}
      {user && !canHaveGallery ? (
        <section className="application-card" aria-labelledby="basvuru-baslik">
          <h3 className="application-title" id="basvuru-baslik">
            Onaylı Galeri Hesabına Geçiş
          </h3>

          {applicationStatus === 'pending' ? (
            <div className="notice notice-info" role="status">
              <span className="notice-icon" aria-hidden="true">
                ⏳
              </span>
              <span>Başvurunuz yönetici incelemesinde.</span>
            </div>
          ) : (
            <>
              <p className="application-note">
                Onaylı galeri hesabı, ilan limitini 30’a çıkarır ve ilanlarınızda
                galeri adınız ve logonuzla görünmenizi sağlar.
              </p>

              {applicationStatus === 'rejected' ? (
                <p className="form-error" role="alert">
                  Önceki başvurunuz reddedildi. Bilgilerinizi güncelleyip yeniden
                  başvurabilirsiniz.
                </p>
              ) : null}

              <form className="auth-form" onSubmit={submitApplication} noValidate>
                <div className="field">
                  <label htmlFor="basvuru-galeri-ad">Galeri Adı</label>
                  <input
                    id="basvuru-galeri-ad"
                    className="input"
                    type="text"
                    placeholder="Örn. Hakan Otomotiv"
                    value={applicationName}
                    maxLength={200}
                    disabled={applicationBusy}
                    onChange={(event) => setApplicationName(event.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="basvuru-not">Vergi No / Kısa Bilgi</label>
                  <textarea
                    id="basvuru-not"
                    className="input textarea"
                    rows={3}
                    maxLength={1000}
                    placeholder="Vergi numaranız veya galeriniz hakkında kısa bir açıklama"
                    value={applicationNote}
                    disabled={applicationBusy}
                    onChange={(event) => setApplicationNote(event.target.value)}
                  />
                </div>

                {applicationError ? (
                  <p className="form-error" role="alert">
                    {applicationError}
                  </p>
                ) : null}

                <button type="submit" className="btn btn-primary" disabled={applicationBusy}>
                  {applicationBusy ? 'Gönderiliyor…' : 'Başvuruyu Gönder'}
                </button>
              </form>
            </>
          )}
        </section>
      ) : null}
    </Modal>
  )
}
