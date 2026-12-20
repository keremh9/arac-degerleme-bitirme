// İlanlar vitrini filtrelerinin tek tanımı.
//
// Filtreler uygulama düzeyinde (`App.tsx`) tutulur; böylece ilan detayından
// "← İlanlara Dön" ile gelindiğinde, galeri adına tıklandığında veya
// "İlanlarım" ile vitrin arasında geçildiğinde seçim kaybolmaz.
//
// Sayısal alanlar **metin** olarak tutulur: kullanıcının yazdığı rakam dizisi
// input'un görünen değeridir; API'ye yalnızca geçerli sayılar gider.

import type { ListingQuery, ListingSort } from '../api/types'
import { digitsOnly } from './format'

/** Ağır hasar filtresi: '' = tümü, 'clear' = kaydı yok, 'recorded' = kayıtlı. */
export type DamageChoice = '' | 'clear' | 'recorded'

export interface ListingFilters {
  /** Katalogdaki Marka adı ('' = tümü). */
  brand: string
  /** Katalogdaki Model adı ('' = tümü). */
  model: string
  /** Katalogdaki Paket/Donanım adı ('' = tümü); ilanın `equipment` alanıyla eşleşir. */
  pkg: string
  minPrice: string
  maxPrice: string
  minYear: string
  maxYear: string
  minKm: string
  maxKm: string
  damage: DamageChoice
  onlyDealers: boolean
  /** Tek bir onaylı galeriye süzme (galeri adına tıklandığında dolar). */
  dealer: string
  sort: ListingSort
}

export const DEFAULT_LISTING_FILTERS: ListingFilters = {
  brand: '',
  model: '',
  pkg: '',
  minPrice: '',
  maxPrice: '',
  minYear: '',
  maxYear: '',
  minKm: '',
  maxKm: '',
  damage: '',
  onlyDealers: false,
  dealer: '',
  sort: 'newest',
}

/**
 * "Galeri X'in ilanları" filtresi: tüm diğer filtreler sıfırlanır.
 *
 * Galeri vitrindeki adına tıklandığında kullanıcı o galerinin **tüm**
 * ilanlarını görmek ister; önceki marka/fiyat filtresi sonucu boş bırakmasın.
 */
export function dealerFilter(dealerName: string): ListingFilters {
  return { ...DEFAULT_LISTING_FILTERS, dealer: dealerName }
}

/** Sıfırdan farklı kaç filtre seçili? (mobil "Filtreler" düğmesi rozeti) */
export function activeFilterCount(filters: ListingFilters): number {
  let count = 0
  if (filters.brand) count += 1
  if (filters.model) count += 1
  if (filters.pkg) count += 1
  if (filters.minPrice) count += 1
  if (filters.maxPrice) count += 1
  if (filters.minYear) count += 1
  if (filters.maxYear) count += 1
  if (filters.minKm) count += 1
  if (filters.maxKm) count += 1
  if (filters.damage) count += 1
  if (filters.onlyDealers) count += 1
  if (filters.dealer) count += 1
  return count
}

/** Sayısal filtre metnini geçerli sayıya çevirir; boş/geçersizse undefined. */
function numeric(text: string): number | undefined {
  const digits = digitsOnly(text)
  if (!digits) return undefined
  const value = Number(digits)
  return Number.isFinite(value) ? value : undefined
}

/**
 * Filtreleri `GET /listings` sorgu parametrelerine çevirir.
 *
 * Boş alanlar gönderilmez. `owner_me` (İlanlarım modu) çağıran tarafından
 * eklenir; galeri filtresi ve "sadece onaylı galeriler" İlanlarım modunda
 * anlamsızdır, yine de sunucu bu ikisini birlikte doğru süzer.
 */
export function filtersToQuery(filters: ListingFilters, mineOnly: boolean): ListingQuery {
  const query: ListingQuery = {
    sort: filters.sort,
    limit: 200,
  }
  if (mineOnly) {
    query.owner_me = true
    return query
  }
  if (filters.brand) query.brand = filters.brand
  if (filters.model) query.model = filters.model
  if (filters.pkg) query.package = filters.pkg
  if (filters.dealer) query.dealer = filters.dealer
  const minPrice = numeric(filters.minPrice)
  const maxPrice = numeric(filters.maxPrice)
  const minYear = numeric(filters.minYear)
  const maxYear = numeric(filters.maxYear)
  const minKm = numeric(filters.minKm)
  const maxKm = numeric(filters.maxKm)
  if (minPrice !== undefined) query.min_price = minPrice
  if (maxPrice !== undefined) query.max_price = maxPrice
  if (minYear !== undefined) query.min_year = minYear
  if (maxYear !== undefined) query.max_year = maxYear
  if (minKm !== undefined) query.min_km = minKm
  if (maxKm !== undefined) query.max_km = maxKm
  if (filters.damage) query.damage = filters.damage
  if (filters.onlyDealers) query.only_dealers = true
  return query
}
