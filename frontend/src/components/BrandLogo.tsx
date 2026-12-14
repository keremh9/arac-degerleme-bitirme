// Marka amblemleri — `simple-icons` paketindeki resmî vektörel logolar.
//
// Neden harici paket? Elle çizilen geometrik ikonlar markaların gerçek
// silüetini yansıtmıyordu. `simple-icons` her markanın resmî SVG `path`
// verisini `0 0 24 24` kutusunda, tek renkli olarak taşır; burada path'ler
// elle yazılmaz, doğrudan paketten gelir.
//
// Renk `fill="currentColor"`: aydınlık/gece modu ve hover rengi tek yerden
// (CSS) yönetilir, SVG içine renk gömülmez.
//
// Sürüm notu: 14.5.0 kullanılıyor. Mercedes 15.x'te paketten çıkarıldı,
// bu yüzden sekiz markanın tamamını barındıran en yüksek 14.x serisindeyiz.

import {
  siAudi,
  siFiat,
  siHonda,
  siMercedes,
  siOpel,
  siRenault,
  siToyota,
  siVolkswagen,
} from 'simple-icons'

/** Desteklenen marka anahtarları. */
export type BrandKey =
  | 'renault'
  | 'volkswagen'
  | 'fiat'
  | 'mercedes'
  | 'audi'
  | 'toyota'
  | 'honda'
  | 'opel'

/** Marka anahtarı → simple-icons kaydı (title/slug/hex/path). */
const MARKS: Record<BrandKey, { path: string; title: string }> = {
  renault: siRenault,
  volkswagen: siVolkswagen,
  fiat: siFiat,
  mercedes: siMercedes,
  audi: siAudi,
  toyota: siToyota,
  honda: siHonda,
  opel: siOpel,
}

export interface BrandLogoProps {
  brand: BrandKey
  /** Kenar uzunluğu (px). Varsayılan 36. */
  size?: number
}

/** Bir markanın resmî amblemi. Renk `currentColor`dan gelir. */
export function BrandLogo({ brand, size = 36 }: BrandLogoProps) {
  const mark = MARKS[brand]
  if (!mark) return null
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-hidden="true"
      focusable="false"
    >
      <path d={mark.path} />
    </svg>
  )
}
