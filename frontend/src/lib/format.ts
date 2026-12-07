// tr-TR biçimlendirme yardımcıları.
//
// Fiyatlar her yerde `formatPrice` ile yazılır: binlik ayırıcı nokta, ondalık
// virgül, sonda "TL". Tablo ve panel hücrelerinde `.price` sınıfı sağa yaslar
// ve `tabular-nums` uygular.

const priceFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

const priceWithKurusFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const numberFormatter = new Intl.NumberFormat('tr-TR', {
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

/** Kuruşlu fiyat: yalnızca kıyas tablosunda fark gösterilirken kullanılır. */
export function formatPriceExact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return `${priceWithKurusFormatter.format(value)} TL`
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return numberFormatter.format(value)
}

export function formatKm(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return `${numberFormatter.format(value)} km`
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

/** İşaretli yüzde: fark tablolarında yönü göstermek için. */
export function formatSignedPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  const magnitude = Math.abs(value)
  const text =
    digits === 1 ? decimalFormatter.format(magnitude) : magnitude.toFixed(digits).replace('.', ',')
  if (value === 0) return `%${text}`
  return `${value > 0 ? '+' : '−'}%${text}`
}

/** İşaretli tutar: "−124.500 TL" biçiminde. */
export function formatSignedPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  const magnitude = priceFormatter.format(Math.abs(Math.round(value)))
  if (value === 0) return `0 TL`
  return `${value > 0 ? '+' : '−'}${magnitude} TL`
}

/** Türkçe "ve" ile birleştirme: ["a","b","c"] → "a, b ve c". */
export function joinWithVe(items: string[]): string {
  const clean = items.filter(Boolean)
  if (clean.length === 0) return ''
  if (clean.length === 1) return clean[0] as string
  return `${clean.slice(0, -1).join(', ')} ve ${clean[clean.length - 1]}`
}

/** Türkçe çoğul eki gerektirmeyen biçimde "3 ilan" gibi metin. */
export function formatCount(count: number, singular: string, plural: string): string {
  return `${numberFormatter.format(count)} ${count === 1 ? singular : plural}`
}
