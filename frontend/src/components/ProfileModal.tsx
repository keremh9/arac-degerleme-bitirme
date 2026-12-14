// "Bilgilerimi Düzenle" penceresi.
//
// Üst çubuktaki kullanıcı menüsünden ve Google sonrası telefon uyarısındaki
// bağlantıdan açılır. Üç alan düzenlenir:
//
//   1. Ad Soyad
//   2. Telefon Numarası
//   3. "İlanlarımda telefon numaram üzerinden bana ulaşılmasına izin veriyorum"
//
// Numarayı silmek izni de kapatır (sunucu bunu zorunlu kılar): numarasız bir
// izin yanıltıcı olurdu. Bu yüzden numara boşken onay kutusu devre dışıdır.

import { useEffect, useState } from 'react'

import { ApiError } from '../api/client'
import { useSession } from '../state/session'
import { Modal } from './Modal'

export interface ProfileModalProps {
  onClose: () => void
  /** Kaydedildikten sonra (üst çubuktaki uyarıyı kapatmak için). */
  onSaved?: () => void
}

export function ProfileModal({ onClose, onSaved }: ProfileModalProps) {
  const { user, updateProfile } = useSession()

  const [fullName, setFullName] = useState(user?.full_name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [allowPhone, setAllowPhone] = useState(Boolean(user?.allow_phone_contact))

  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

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

  return (
    <Modal
      title="Bilgilerimi Düzenle"
      note="İletişim bilgileriniz yalnızca izin verdiğinizde ilanlarınızda görünür."
      onClose={onClose}
      className="modal-auth"
    >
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
    </Modal>
  )
}
