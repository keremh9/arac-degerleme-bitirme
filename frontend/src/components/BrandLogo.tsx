// Marka amblemleri — kendi çizdiğimiz sade, tek renkli (monokrom) SVG'ler.
//
// Neden harici görsel yok? Dışarıdan çekilen marka logoları kırılabilir, telif
// ve marka kullanımı belirsizdir, farklı çözünürlük/kontrastlarda tutarsız
// görünür. Burada her marka için tanınan **geometrik silüet** yeniden
// çizilmiştir: Renault elması, VW iç içe V-W, Fiat rozeti, Mercedes üç
// köşeli yıldız, Audi dört halka, Toyota üç elips, Honda H ve Opel şimşeği.
//
// Hepsi `currentColor` kullanır: kart hover'ında renk tek yerden (CSS)
// değişir, SVG içine renk gömülmez.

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

// Ortak çizim öznitelikleri: ölçek ne olursa olsun keskin kenar.
const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinejoin: 'round' as const,
  strokeLinecap: 'round' as const,
}

// ---------------------------------------------------------------------------
// Tek tek amblemler (24×24 kutu)
// ---------------------------------------------------------------------------
function RenaultMark() {
  // Elmas: dış eşkenar dörtgen + içte ikinci eşkenar dörtgen.
  return (
    <>
      <path d="M12 2.4 21.2 12 12 21.6 2.8 12Z" {...stroke} />
      <path d="M12 6.9 17.3 12 12 17.1 6.7 12Z" {...stroke} />
    </>
  )
}

function VolkswagenMark() {
  // Daire içinde iç içe V ve W.
  return (
    <>
      <circle cx="12" cy="12" r="9.2" {...stroke} />
      <path d="M7.6 7.8 12 15.4 16.4 7.8" {...stroke} />
      <path d="M9.1 7.8 12 12.6 14.9 7.8" {...stroke} />
    </>
  )
}

function FiatMark() {
  // Rozet: yuvarlatılmış kalkan + içinde yatay şerit.
  return (
    <>
      <path
        d="M4.4 4.6h15.2v11.3c0 1.7-3.4 3.6-7.6 4.9-4.2-1.3-7.6-3.2-7.6-4.9Z"
        {...stroke}
      />
      <path d="M8.2 12.2h7.6" {...stroke} />
      <path d="M12 8.4v7.6" {...stroke} />
    </>
  )
}

function MercedesMark() {
  // Üç köşeli yıldız: halka + üç ışın.
  return (
    <>
      <circle cx="12" cy="12" r="9.2" {...stroke} />
      <path d="M12 2.8V12" {...stroke} />
      <path d="M12 12 4.1 16.6" {...stroke} />
      <path d="M12 12 19.9 16.6" {...stroke} />
    </>
  )
}

function AudiMark() {
  // Dört iç içe halka.
  return (
    <>
      <circle cx="4.7" cy="12" r="3.4" {...stroke} />
      <circle cx="9.55" cy="12" r="3.4" {...stroke} />
      <circle cx="14.45" cy="12" r="3.4" {...stroke} />
      <circle cx="19.3" cy="12" r="3.4" {...stroke} />
    </>
  )
}

function ToyotaMark() {
  // Üç elips: dış yatay + dikey + iç yatay.
  return (
    <>
      <ellipse cx="12" cy="12" rx="10.4" ry="7.1" {...stroke} />
      <ellipse cx="12" cy="12" rx="4.5" ry="7.1" {...stroke} />
      <ellipse cx="12" cy="10.5" rx="7.2" ry="3.1" {...stroke} />
    </>
  )
}

function HondaMark() {
  // H amblemi: yuvarlatılmış çerçeve içinde H.
  return (
    <>
      <path
        d="M6.1 3.2h11.8c1.6 0 2.9 1.3 2.9 2.9v11.8c0 1.6-1.3 2.9-2.9 2.9H6.1c-1.6 0-2.9-1.3-2.9-2.9V6.1c0-1.6 1.3-2.9 2.9-2.9Z"
        {...stroke}
      />
      <path d="M8.4 7.6v8.8M15.6 7.6v8.8M8.4 12h7.2" {...stroke} />
    </>
  )
}

function OpelMark() {
  // Şimşek halkası: daire + içinden geçen yıldırım.
  return (
    <>
      <circle cx="12" cy="12" r="9.2" {...stroke} />
      <path d="M13.6 4.6 8.4 12.6h3.6l-1.6 6.8 5.2-8.1h-3.6Z" {...stroke} />
    </>
  )
}

const MARKS: Record<BrandKey, () => JSX.Element> = {
  renault: RenaultMark,
  volkswagen: VolkswagenMark,
  fiat: FiatMark,
  mercedes: MercedesMark,
  audi: AudiMark,
  toyota: ToyotaMark,
  honda: HondaMark,
  opel: OpelMark,
}

export interface BrandLogoProps {
  brand: BrandKey
  /** Kenar uzunluğu (px). Varsayılan 24. */
  size?: number
}

/** Bir markanın monokrom amblemi. Renk `currentColor`dan gelir. */
export function BrandLogo({ brand, size = 24 }: BrandLogoProps) {
  const Mark = MARKS[brand]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-hidden="true"
      focusable="false"
    >
      <Mark />
    </svg>
  )
}
