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
