// Ortak, küçük arayüz parçaları. Hepsi tema belirteçlerini kullanır.

import type { ReactNode } from 'react'

import logoUrl from '../assets/logo.png'
import logoDarkUrl from '../assets/logo-dark.png'
import { useTheme } from '../state/theme'

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------
// Tek kullanım: üst çubuk. Oran korunur, orijinal dosyaya dokunulmaz.
//
// Aydınlık modda kullanıcının eklediği orijinal `logo.png` birebir gösterilir.
// Gece modunda koyu lacivert "Araç" harfleri koyu lacivert zeminde kaybolduğu
// için ayrı üretilmiş `logo-dark.png` kullanılır: yalnızca "Araç" pikselleri
// kırık beyaza (#F8FAFC) çevrilmiştir; turuncu "Değer" etiketi ve saydam
// arka plan (alpha) hiç değiştirilmemiştir.
export function Logo({ alt = 'Araç Değer' }: { alt?: string }) {
  const { theme } = useTheme()

  return (
    <img
      src={theme === 'dark' ? logoDarkUrl : logoUrl}
      alt={alt}
      // Açılış animasyonu süzülürken hedef ölçü bu görselden okunur ve
      // animasyon süresince `[data-intro]` kuralıyla gizlenir (bkz. IntroSplash).
      data-intro-logo=""
    />
  )
}

// ---------------------------------------------------------------------------
// İskelet
// ---------------------------------------------------------------------------
export function SkeletonRows({
  rows = 3,
  label = 'Yükleniyor',
}: {
  rows?: number
  label?: string
}) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="skeleton-line"
          data-width={index === 0 ? 'medium' : index % 3 === 0 ? 'short' : 'wide'}
        />
      ))}
    </div>
  )
}

export function SkeletonBlock({ label = 'Yükleniyor' }: { label?: string }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">{label}</span>
      <div className="skeleton-block" />
      <div className="skeleton-line" data-width="medium" />
      <div className="skeleton-line" data-width="short" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// İlan kartı iskeleti
// ---------------------------------------------------------------------------
// Vitrin yüklenirken gerçek kartın yerini alır: kapak sabit 16/10 orandadır
// (kart zıplamaz), altında üç satır parıltı durur. Konteyner `role=status`
// taşır; içindeki parçalar dekoratiftir. `aria-hidden` gerçek kartlar
// gelince listeden kaldırıldığında ekran okuyucu yalnızca gerçek içeriği görür.
export function ListingSkeletonCard() {
  return (
    <div className="listing-card card listing-skeleton" aria-hidden="true">
      <div className="listing-media skeleton-surface" />
      <div className="listing-body">
        <div className="skeleton-line skeleton-surface" data-width="medium" />
        <div className="skeleton-line skeleton-surface" data-width="wide" />
        <div className="listing-skeleton-foot">
          <div className="skeleton-line skeleton-surface" data-width="short" />
          <div className="skeleton-line skeleton-surface" data-width="short" />
        </div>
      </div>
    </div>
  )
}

/** Vitrinin yükleme hâli: sabit oranlı N adet kart iskeleti. */
export function ListingSkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="listing-grid" role="status" aria-live="polite" aria-label="İlanlar yükleniyor">
      {Array.from({ length: count }, (_, index) => (
        <ListingSkeletonCard key={index} />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Durum kutuları
// ---------------------------------------------------------------------------
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="state">
      <p className="state-title">{title}</p>
      <p className="state-text">{children}</p>
      {action ? <div className="state-action">{action}</div> : null}
    </div>
  )
}

// Hata durumu: ne olduğu ve ne yapılacağı. Sonsuz iskelette takılmaz.
export function ErrorState({
  title = 'İşlem tamamlanamadı',
  children,
  action,
}: {
  title?: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="state" data-tone="error" role="alert">
      <p className="state-title">{title}</p>
      <p className="state-text">{children}</p>
      {action ? <div className="state-action">{action}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bölüm başlığı
// ---------------------------------------------------------------------------
export function SectionHeading({
  eyebrow,
  title,
  note,
  actions,
  id,
}: {
  eyebrow?: string
  title: string
  note?: string
  actions?: ReactNode
  id?: string
}) {
  return (
    <div className="section-head">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h2 id={id} className="section-title">
          {title}
        </h2>
        {note ? <p className="section-note">{note}</p> : null}
      </div>
      {actions}
    </div>
  )
}
