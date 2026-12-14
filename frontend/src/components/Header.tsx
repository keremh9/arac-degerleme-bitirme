// Üst çubuk: solda "Araç Değer" logo + tek satır ürün etiketi, ortada adım
// izleyici, sağda vitrin ve üyelik işlemleri.
//
// Sağ tarafın düzeni (soldan sağa):
//
//   İlanlar        → herkese açık vitrin (#/ilanlar)
//   İlan Ver       → kehribar vurgulu; giriş yoksa önce üye penceresi açılır
//   Üye işlemleri  → ziyaretçi: "Giriş Yap / Üye Ol"
//                    üye     : ad + "İlanlarım" + "Çıkış"
//
// Adım izleyici yalnızca değerleme akışında (Araç Seçimi → Km & Hasar →
// Analiz Raporu) anlamlıdır; vitrin ve ilan sayfalarında gizlenir.

import { Fragment } from 'react'

import type { Step } from '../lib/flow'
import { isFlowStep } from '../lib/flow'
import type { User } from '../api/types'
import { displayName } from '../state/session'
import { Logo } from './ui'

export interface HeaderProps {
  step: Step
  user: User | null
  /** Logoya basıldığında: seçim hafızasını sıfırlayıp açılış sayfasına döner. */
  onRestart: () => void
  onNavigate: (step: Step) => void
  /** "İlan Ver": giriş yoksa önce üyelik penceresi açılır. */
  onCreateListing: () => void
  /** "Giriş Yap / Üye Ol" */
  onOpenAuth: () => void
  /** "İlanlarım / Kaydettiklerim" */
  onOpenMyListings: () => void
  onLogout: () => void
}

interface FlowStepItem {
  step: Step
  label: string
}

const STEPS: FlowStepItem[] = [
  { step: 'secim', label: 'Araç Seçimi' },
  { step: 'kmy', label: 'Km & Hasar' },
  { step: 'rapor', label: 'Analiz Raporu' },
]

const ORDER: Step[] = ['anasayfa', 'secim', 'kmy', 'rapor']

export function Header({
  step,
  user,
  onRestart,
  onNavigate,
  onCreateListing,
  onOpenAuth,
  onOpenMyListings,
  onLogout,
}: HeaderProps) {
  // Akış dışındaki sayfalarda hiçbir adım aktif değildir.
  const currentIndex = ORDER.indexOf(step)
  const inFlow = isFlowStep(step)

  return (
    <header className="header">
      <div className="shell header-inner">
        <button
          type="button"
          className="brand"
          onClick={onRestart}
          aria-label="Araç Değer — açılış sayfasına dön"
        >
          <Logo />
          <span className="brand-tagline">2. El Araç Değerleme</span>
        </button>

        {inFlow ? (
          <nav className="steps" aria-label="Değerleme adımları">
            {STEPS.map((item, index) => {
              const itemIndex = ORDER.indexOf(item.step)
              const isCurrent = item.step === step
              const isDone = currentIndex > itemIndex && currentIndex !== -1
              const clickable = isCurrent || isDone

              return (
                <Fragment key={item.step}>
                  <button
                    type="button"
                    className="step"
                    data-done={isDone ? 'true' : 'false'}
                    aria-current={isCurrent ? 'step' : undefined}
                    disabled={!clickable}
                    onClick={() => onNavigate(item.step)}
                  >
                    <span className="step-num num" aria-hidden="true">
                      {index + 1}
                    </span>
                    {item.label}
                  </button>
                  {index < STEPS.length - 1 ? (
                    <span className="step-sep" aria-hidden="true">
                      →
                    </span>
                  ) : null}
                </Fragment>
              )
            })}
          </nav>
        ) : (
          <span className="header-spacer" aria-hidden="true" />
        )}

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-sm header-link"
            onClick={() => onNavigate('ilanlar')}
            aria-current={step === 'ilanlar' ? 'page' : undefined}
          >
            İlanlar
          </button>

          <button type="button" className="btn btn-sm btn-primary header-cta" onClick={onCreateListing}>
            İlan Ver
          </button>

          <span className="header-divider" aria-hidden="true" />

          {user ? (
            <div className="header-account">
              <span className="account-name" title={user.email}>
                {displayName(user)}
              </span>
              <button type="button" className="btn btn-sm btn-quiet" onClick={onOpenMyListings}>
                İlanlarım
              </button>
              <button type="button" className="btn btn-sm btn-quiet" onClick={onLogout}>
                Çıkış
              </button>
            </div>
          ) : (
            <div className="header-account">
              <button type="button" className="btn btn-sm" onClick={onOpenAuth}>
                Giriş Yap / Üye Ol
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
