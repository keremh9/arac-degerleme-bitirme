// tr-TR biçimlendirme yardımcıları.
//
// Fiyatlar her yerde `formatPrice` ile yazılır: binlik ayırıcı nokta, sonda
// "TL". Tüm sayısal değerler `.num` sınıfıyla `tabular-nums` alır.

const priceFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

const integerFormatter = new Intl.NumberFormat('tr-TR', {
  maximumFractionDigits: 0,
})

const decimalFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return `${priceFormatter.format(Math.round(value))} TL`
}

/** Fiyat, "TL" olmadan: büyük sayı göstergelerinde. */
export function formatPriceNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return priceFormatter.format(Math.round(value))
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return integerFormatter.format(value)
}

export function formatKm(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return `${integerFormatter.format(value)} km`
}

export function formatYear(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return String(Math.round(value))
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  const text =
    digits === 1 ? decimalFormatter.format(value) : value.toFixed(digits).replace('.', ',')
  return `%${text}`
}

/** İşaretli tutar: "+124.500 TL" / "−124.500 TL". */
export function formatSignedPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  const magnitude = priceFormatter.format(Math.abs(Math.round(value)))
  if (Math.round(value) === 0) return '0 TL'
  return `${value > 0 ? '+' : '−'}${magnitude} TL`
}

/** "44 marka / 544 model" gibi sayısal sayımlar. */
export function formatCount(count: number): string {
  return integerFormatter.format(count)
}

// ---------------------------------------------------------------------------
// Para girdisi (İstenen Satış Fiyatı)
// ---------------------------------------------------------------------------
/**
 * Fiyat alanına yazılan metni **saf rakama** indirger.
 *
 * Harf, sembol, boşluk ve kullanıcının elle bastığı noktalar/virgüller
 * atılır; yalnızca 0–9 kalır. Sıfırla başlayan anlamsız girişler kırpılır
 * ("007" → "7"), böylece gösterilen değer her zaman tutarlıdır.
 */
export function digitsOnly(text: string): string {
  const digits = text.replace(/\D/g, '')
  return digits.replace(/^0+(?=\d)/, '')
}

/**
 * Rakam dizisini Türkiye binlik ayırıcısıyla biçimler: `1300000` → `1.300.000`.
 *
 * Bu, input'un **görünen** değeridir. API'ye `digitsOnly` çıktısı sayıya
 * çevrilerek gönderilir; biçimlendirilmiş metin asla sayı olarak kullanılmaz.
 */
export function formatPriceInput(text: string): string {
  const digits = digitsOnly(text)
  if (!digits) return ''

  // 16 hane üzeri anlamsızdır (TL olarak evrenin en pahalı arabası bile
  // 9 hanelidir); taşmayı engellemek için sınırlanır.
  const capped = digits.slice(0, 15)
  return capped.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Biçimlendirilmiş fiyat metninden sayısal değer: `"1.300.000"` → `1300000`. */
export function priceInputToNumber(text: string): number | null {
  const digits = digitsOnly(text)
  if (!digits) return null
  const value = Number(digits)
  return Number.isFinite(value) && value > 0 ? value : null
}
