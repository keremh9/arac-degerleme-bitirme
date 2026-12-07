// Form durumu ile API girdisi arasındaki dönüşüm ve doğrulama.
//
// Form alanları metin olarak tutulur (kullanıcı yazarken "120000" gibi ara
// değerler geçerlidir); API'ye göndermeden önce burada sayıya çevrilir ve
// eksik zorunlu alanlar anlaşılır bir Türkçe mesajla bildirilir.

import { BRAND_MODELS } from '../data/catalogue'
import type { VehicleInput } from '../api/types'

export type DamageChoice = 'Yok' | 'Var' | 'Belirtilmemiş'

export interface VehicleDraft {
  brand: string
  model: string
  model_year: string
  km: string
  engine_cc: string
  engine_power_hp: string
  door_count: string
  equipment: string
  fuel_type: string
  transmission: string
  body_type: string
  color: string
  city: string
  seller_type: string
  drive_type: string
  damage: DamageChoice
}

export const BRANDS: string[] = Object.keys(BRAND_MODELS).sort((a, b) =>
  a.localeCompare(b, 'tr'),
)

export function modelsFor(brand: string): string[] {
  const key = Object.keys(BRAND_MODELS).find(
    (candidate) => candidate.localeCompare(brand, 'tr', { sensitivity: 'base' }) === 0,
  )
  return key ? (BRAND_MODELS[key] ?? []) : []
}

export const FUEL_TYPES = ['Benzin', 'Dizel', 'Hibrit', 'Elektrik', 'Benzin&LPG'] as const
export const TRANSMISSIONS = ['Manuel', 'Otomatik'] as const
export const BODY_TYPES = [
  'Sedan',
  'Hatchback',
  'SUV',
  'Station Wagon',
  'Coupe',
  'Cabrio',
  'MPV',
  'Pickup',
  'Roadster',
] as const
export const DRIVE_TYPES = ['Önden Çekişli', 'Arkadan İtişli', '4x4'] as const
export const SELLER_TYPES = ['Sahibinden', 'Galeriden', 'Bayiden'] as const

export const CITIES = [
  'İstanbul',
  'Ankara',
  'İzmir',
  'Antalya',
  'Bursa',
  'Kocaeli',
  'Adana',
  'Konya',
  'Gaziantep',
  'Kayseri',
  'Mersin',
  'Eskişehir',
  'Samsun',
  'Denizli',
  'Şanlıurfa',
  'Malatya',
  'Trabzon',
  'Erzurum',
  'Van',
  'Diyarbakır',
  'Sakarya',
  'Tekirdağ',
  'Muğla',
  'Aydın',
  'Manisa',
  'Balıkesir',
  'Hatay',
  'Kahramanmaraş',
  'Ordu',
  'Sivas',
] as const

export const COLORS = [
  'Beyaz',
  'Siyah',
  'Gri',
  'Füme',
  'Gümüş',
  'Lacivert',
  'Mavi',
  'Kırmızı',
  'Bordo',
  'Bej',
  'Kahverengi',
  'Yeşil',
  'Sarı',
  'Turuncu',
  'Diğer',
] as const

export const EMPTY_DRAFT: VehicleDraft = {
  brand: '',
  model: '',
  model_year: '',
  km: '',
  engine_cc: '',
  engine_power_hp: '',
  door_count: '',
  equipment: '',
  fuel_type: '',
  transmission: '',
  body_type: '',
  color: '',
  city: '',
  seller_type: '',
  drive_type: '',
  damage: 'Yok',
}

// Açılışta formun boş görünmemesi için makul bir başlangıç aracı. Kullanıcı
// her alanı değiştirebilir; bu bir örnek değil, düzenlenebilir varsayılandır.
export const STARTER_DRAFT: VehicleDraft = {
  ...EMPTY_DRAFT,
  brand: 'Volkswagen',
  model: 'Golf',
  model_year: '2020',
  km: '90000',
  fuel_type: 'Benzin',
  transmission: 'Otomatik',
  body_type: 'Hatchback',
  color: 'Beyaz',
  city: 'İstanbul',
  seller_type: 'Sahibinden',
  drive_type: 'Önden Çekişli',
  damage: 'Yok',
}

export class FormError extends Error {
  readonly field: keyof VehicleDraft | null

  constructor(message: string, field: keyof VehicleDraft | null = null) {
    super(message)
    this.name = 'FormError'
    this.field = field
  }
}

function numberOrNull(value: string, label: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const normalized = trimmed.replace(/\s/g, '').replace(/\./g, '').replace(',', '.')
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new FormError(`${label} negatif olamaz; sayı girin.`, null)
  }
  return parsed
}

function textOrNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed || null
}

/**
 * Form taslağını API girdisine çevirir.
 *
 * Zorunlu alanlar: marka, model, model yılı, kilometre. Hata mesajı hangi
 * alanın düzeltilmesi gerektiğini söyler.
 */
export function draftToVehicleInput(draft: VehicleDraft): VehicleInput {
  if (!draft.brand.trim()) {
    throw new FormError('Marka alanı boş. Listeden seçin veya yazın.', 'brand')
  }
  if (!draft.model.trim()) {
    throw new FormError('Model alanı boş. Listeden seçin veya yazın.', 'model')
  }

  const year = numberOrNull(draft.model_year, 'Model yılı')
  if (year === null) {
    throw new FormError('Model yılı boş. Örneğin 2020 yazın.', 'model_year')
  }
  if (year < 1950 || year > 2030) {
    throw new FormError('Model yılı 1950 ile 2030 arasında olmalı.', 'model_year')
  }

  const km = numberOrNull(draft.km, 'Kilometre')
  if (km === null) {
    throw new FormError('Kilometre boş. Örneğin 90000 yazın.', 'km')
  }
  if (km > 2_000_000) {
    throw new FormError('Kilometre 2.000.000 üzerinde olamaz.', 'km')
  }

  const damageRecord = draft.damage === 'Var' ? 1 : 0
  const damageUnspecified = draft.damage === 'Belirtilmemiş' ? 1 : 0

  return {
    brand: draft.brand.trim(),
    model: draft.model.trim(),
    model_year: year,
    km,
    engine_cc: numberOrNull(draft.engine_cc, 'Motor hacmi'),
    engine_power_hp: numberOrNull(draft.engine_power_hp, 'Motor gücü'),
    door_count: numberOrNull(draft.door_count, 'Kapı sayısı'),
    equipment: textOrNull(draft.equipment),
    fuel_type: textOrNull(draft.fuel_type),
    transmission: textOrNull(draft.transmission),
    body_type: textOrNull(draft.body_type),
    color: textOrNull(draft.color),
    city: textOrNull(draft.city),
    seller_type: textOrNull(draft.seller_type),
    drive_type: textOrNull(draft.drive_type),
    damage_record: damageRecord,
    damage_unspecified: damageUnspecified,
  }
}

/** Değerleme isteği için araç + kapsama oranı gövdesi. */
export function draftToPredictBody(draft: VehicleDraft) {
  return { ...draftToVehicleInput(draft) }
}

/** Kısa araç adı: "Volkswagen Golf 2020". */
export function vehicleTitle(vehicle: {
  brand: string
  model: string
  model_year: number | string
}): string {
  const year = String(vehicle.model_year).trim()
  return [vehicle.brand, vehicle.model, year].filter(Boolean).join(' ')
}

/** SHAP faktör değerini okunur metne çevirir. */
export function describeFactorValue(feature: string, value: string | number | null): string | null {
  if (value === null || value === undefined || value === '') return null

  if (feature === 'damage_record') {
    return value ? 'Hasar kaydı var' : 'Hasar kaydı yok'
  }
  if (feature === 'damage_unspecified') {
    return value ? 'Belirtilmemiş' : 'Belirtilmiş'
  }
  if (feature === 'km' || feature === 'km_per_year') {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? `${Math.round(numeric).toLocaleString('tr-TR')} km` : null
  }
  if (feature === 'engine_cc') {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? `${Math.round(numeric).toLocaleString('tr-TR')} cc` : null
  }
  if (feature === 'engine_power_hp') {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? `${Math.round(numeric)} hp` : null
  }
  if (feature === 'model_year' || feature === 'vehicle_age') {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? String(Math.round(numeric)) : null
  }
  if (feature === 'door_count') {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? `${Math.round(numeric)} kapı` : null
  }
  if (feature === 'power_per_liter') {
    const numeric = Number(value)
    return Number.isFinite(numeric)
      ? `${numeric.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} hp/L`
      : null
  }
  return String(value)
}
