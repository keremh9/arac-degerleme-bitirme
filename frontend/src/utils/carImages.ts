// Araç fotoğrafları: marka/model eşleştirmesi.
//
// Görseller Wikimedia Commons'tan indirilip `public/cars/` altına konmuştur
// (serbest lisanslı, dosya adları slug biçiminde). Eşleşme bulunamazsa kasa
// tipine göre yedek görsel döner; arayüzde asla kırık görsel oluşmaz.

/** Kasa tipi: yedek görsel seçiminde kullanılır. */
export type BodyKind = 'sedan' | 'hatchback' | 'suv'

// Marka + model → dosya adı. Anahtar küçük harfe çevrilip karşılaştırılır.
const MODEL_IMAGES: Record<string, string> = {
  'volkswagen golf': 'volkswagen-golf',
  'volkswagen passat': 'volkswagen-passat',
  'volkswagen polo': 'volkswagen-polo',
  'renault clio': 'renault-clio',
  'renault megane': 'renault-megane',
  'fiat egea': 'fiat-egea',
  'fiat tipo': 'fiat-egea',
  'fiat panda': 'fiat-panda',
  'toyota corolla': 'toyota-corolla',
  'toyota yaris': 'toyota-yaris',
  'honda civic': 'honda-civic',
  'ford focus': 'ford-focus',
  'opel astra': 'opel-astra',
  'bmw 3': 'bmw-3',
  'mercedes c': 'mercedes-c',
  'hyundai i20': 'hyundai-i20',
  'hyundai tucson': 'hyundai-tucson',
  'peugeot 3008': 'peugeot-3008',
  'skoda octavia': 'skoda-octavia',
  'nissan qashqai': 'nissan-qashqai',
  'dacia duster': 'dacia-duster',
  'audi a3': 'audi-a3',
  'seat leon': 'seat-leon',
  'citroen c3': 'citroen-c3',
  'kia ceed': 'kia-ceed',
}

// Yalnızca marka eşleşmesi: model bilinmiyorsa markanın tanıtım görseli.
const BRAND_IMAGES: Record<string, string> = {
  volkswagen: 'volkswagen-golf',
  renault: 'renault-clio',
  fiat: 'fiat-egea',
  toyota: 'toyota-corolla',
  honda: 'honda-civic',
  ford: 'ford-focus',
  opel: 'opel-astra',
  bmw: 'bmw-3',
  'mercedes-benz': 'mercedes-c',
  mercedes: 'mercedes-c',
  hyundai: 'hyundai-i20',
  peugeot: 'peugeot-3008',
  skoda: 'skoda-octavia',
  nissan: 'nissan-qashqai',
  dacia: 'dacia-duster',
  audi: 'audi-a3',
  seat: 'seat-leon',
  citroen: 'citroen-c3',
  kia: 'kia-ceed',
}

const FALLBACKS: Record<BodyKind, string> = {
  sedan: '_sedan',
  hatchback: '_hatchback',
  suv: '_suv',
}

const DEFAULT_FALLBACK = '_default'

const BASE = `${import.meta.env.BASE_URL}cars/`

function url(slug: string): string {
  return `${BASE}${slug}.jpg`
}

/** Metni karşılaştırma için sadeleştirir: küçük harf, Türkçe işaretler sade. */
function normalise(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Kasa tipi metnini üç kategoriye indirger. */
export function bodyKindOf(bodyType: string | null | undefined): BodyKind {
  const text = normalise(bodyType ?? '')
  if (text.includes('suv') || text.includes('arazi') || text.includes('pickup')) return 'suv'
  if (text.includes('hatch') || text.includes('hb')) return 'hatchback'
  return 'sedan'
}

/**
 * Araç için fotoğraf adresi.
 *
 * Sıra: marka+model eşleşmesi → marka eşleşmesi → kasa tipi yedeği.
 * Hiçbiri yoksa genel yedek döner; çağıran taraf `onError` ile ikinci
 * güvenceyi kurar.
 */
export function carImage(params: {
  brand: string
  model?: string | null
  bodyType?: string | null
}): string {
  const brand = normalise(params.brand)
  const model = normalise(params.model ?? '')

  if (model) {
    // Tam eşleşme.
    const exact = MODEL_IMAGES[`${brand} ${model}`]
    if (exact) return url(exact)

    // Model adı "Golf 1.6 TDI" gibi uzun olabilir: ilk iki kelimeye bak.
    const short = `${brand} ${model.split(' ').slice(0, 2).join(' ')}`
    const partial = MODEL_IMAGES[short]
    if (partial) return url(partial)

    // Tek kelimelik model ("Clio", "Corolla").
    const first = `${brand} ${model.split(' ')[0]}`
    const byFirst = MODEL_IMAGES[first]
    if (byFirst) return url(byFirst)
  }

  const byBrand = BRAND_IMAGES[brand]
  if (byBrand) return url(byBrand)

  return url(FALLBACKS[bodyKindOf(params.bodyType)])
}

/**
 * `onError` yedeği: ilk deneme başarısız olduğunda çağrılır.
 * Aynı adresi ikinci kez denememek için kasa tipi/genele düşer.
 */
export function carImageFallback(bodyType?: string | null): string {
  return url(FALLBACKS[bodyKindOf(bodyType)])
}

export function defaultCarImage(): string {
  return url(DEFAULT_FALLBACK)
}
