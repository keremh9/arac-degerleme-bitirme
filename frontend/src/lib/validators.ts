// Anlık (istemci tarafı) doğrulama yardımcıları: kısa, tek satırlık geri
// bildirimler. Sunucu kurallarıyla aynı mantığı taşırlar; sunucu yine de
// tek yetkili doğrulama noktasıdır.
//
//   * Telefon: `05XX XXX XX XX` otomatik maskeleme + 05 başlangıç kontrolü
//   * VKN / TCKN: 10 hane → VKN (Şirket), 11 hane → Mod-10 TCKN sağlaması
//   * Kilometre: binlik noktalı metin girişi + yıl–km çapraz kontrolü

import { digitsOnly } from './format'

// ---------------------------------------------------------------------------
// Telefon
// ---------------------------------------------------------------------------
/**
 * Telefon alanını yazarken `05XX XXX XX XX` biçimine sokar.
 *
 * Yalnızca rakamlar tutulur; baştaki `0` dışındaki rakamlar 4-3-2-2 gruplar.
 * 11 hane aşılmaz. "5" ile başlanırsa başa 0 eklenir (cep numarası alışkanlığı).
 */
export function maskPhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length === 1 && digits === '5') digits = '0' + digits
  digits = digits.slice(0, 11)
  const parts = [digits.slice(0, 4), digits.slice(4, 7), digits.slice(7, 9), digits.slice(9, 11)]
  return parts.filter(Boolean).join(' ')
}

export interface Feedback {
  ok: boolean
  text: string
}

/** Telefon alanı için tek satırlık anlık geri bildirim. Boşsa `null`. */
export function phoneFeedback(value: string): Feedback | null {
  const digits = value.replace(/\D/g, '')
  if (!digits) return null
  if (!digits.startsWith('0')) return { ok: false, text: 'Telefon 0 ile başlamalı.' }
  if (digits.length > 1 && digits[1] !== '5') {
    return { ok: false, text: 'Cep numarası 05 ile başlamalı.' }
  }
  if (digits.length === 11) return { ok: true, text: '✓ Geçerli cep numarası.' }
  return { ok: false, text: `${digits.length} / 11 hane` }
}

// ---------------------------------------------------------------------------
// VKN / TCKN
// ---------------------------------------------------------------------------
/**
 * 11 haneli T.C. Kimlik Numarası Mod-10 sağlaması.
 *
 * İlk hane 0 olamaz; 10. hane `((tek_toplam)*7 − (çift_toplam)) mod 10`;
 * 11. hane ilk on hanenin toplamının `mod 10`'udur. Sunucudaki
 * `schemas.is_valid_tckn` ile birebir aynıdır.
 */
export function isValidTckn(value: string): boolean {
  if (!/^\d{11}$/.test(value)) return false
  if (value[0] === '0') return false
  const d = value.split('').map(Number)
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!
  const even = d[1]! + d[3]! + d[5]! + d[7]!
  if ((odd * 7 - even) % 10 !== d[9]) return false
  return d.slice(0, 10).reduce((sum, n) => sum + n, 0) % 10 === d[10]
}

/**
 * Vergi kimlik numarası alanı için tek satırlık anlık geri bildirim.
 *
 *   * 10 hane → `✓ VKN (Şirket)`
 *   * 11 hane → Mod-10 kontrolü: `✓ Geçerli TCKN` / `Geçersiz TCKN`
 *   * Diğer uzunluk → nötr sayaç (`4 / 10 veya 11 hane`)
 */
export function taxNumberFeedback(value: string): Feedback | null {
  const digits = value.replace(/\D/g, '')
  if (!digits) return null
  if (digits.length === 10) return { ok: true, text: '✓ VKN (Şirket)' }
  if (digits.length === 11) {
    return isValidTckn(digits)
      ? { ok: true, text: '✓ Geçerli TCKN' }
      : { ok: false, text: 'Geçersiz TCKN' }
  }
  if (digits.length > 11) return { ok: false, text: 'En fazla 11 hane olabilir.' }
  return { ok: false, text: `${digits.length} / 10 veya 11 hane` }
}

// ---------------------------------------------------------------------------
// Kilometre ve yıl
// ---------------------------------------------------------------------------
export const YEAR_MIN = 1990
export const YEAR_MAX = 2027
export const KM_INPUT_MAX = 400_000
export const PLATE_YEAR = 2026

/** Kilometre metnini binlik noktalı biçime çevirir: `145000` → `145.000`. */
export function formatKmInput(text: string): string {
  const digits = digitsOnly(text).slice(0, 7)
  if (!digits) return ''
  const capped = Math.min(Number(digits), KM_INPUT_MAX)
  return String(capped).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Biçimlendirilmiş kilometre metninden sayı; boşsa `null`. */
export function kmInputToNumber(text: string): number | null {
  const digits = digitsOnly(text)
  if (!digits) return null
  const value = Number(digits)
  if (!Number.isFinite(value)) return null
  return Math.min(Math.max(value, 0), KM_INPUT_MAX)
}

/**
 * Yıl–kilometre çapraz kontrolü. Uyumsuz değilse `null`.
 *
 * Yıllık ortalama `km / (2026 − yıl + 1)` hesaplanır; 40.000 km/yıl üzeri
 * "Yıl için yüksek km" yumuşak uyarısıdır (engellemez). Yıl 1990–2027
 * dışındaysa aralık uyarısı döner.
 */
export function yearKmFeedback(year: number | null, km: number | null): Feedback | null {
  if (year === null || !Number.isFinite(year)) return null
  if (year < YEAR_MIN || year > YEAR_MAX) {
    return { ok: false, text: `Yıl ${YEAR_MIN}–${YEAR_MAX} aralığında olmalı.` }
  }
  if (km === null || km <= 0) return null
  const age = Math.max(PLATE_YEAR - year + 1, 1)
  const annual = km / age
  if (annual > 40_000) return { ok: false, text: 'Yıl için yüksek km' }
  return null
}
