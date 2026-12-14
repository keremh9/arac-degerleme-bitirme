// Ortak, küçük arayüz parçaları. Hepsi tema belirteçlerini kullanır.

import type { ReactNode } from 'react'

import logoUrl from '../assets/logo.png'

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------
// Tek kullanım: üst çubuk. Oran korunur, renk değiştirilmez.
export function Logo({ alt = 'Araç Değer' }: { alt?: string }) {
  return <img src={logoUrl} alt={alt} />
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
