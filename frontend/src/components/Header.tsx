// Üst çubuk: solda "Araç Değer" logo, ortada kurumsal adım izleyici,
// sağda Faz 2 için hazır pasif "Üye Girişi" alanı.
//
// Tüm sayfalarda sabittir. Adım izleyici değerleme akışının neresinde
// olduğumuzu gösterir: 1. Araç Seçimi → 2. Km & Hasar → 3. Analiz Raporu.

import { Fragment } from 'react'

import type { Step } from '../lib/flow'
import { Logo } from './ui'

export interface HeaderProps {
  step: Step
  onNavigate: (step: Step) => void
}

const STEPS: { step: Step; label: string }[] = [
  { step: 'secim', label: 'Araç Seçimi' },
  { step: 'kmy', label: 'Km & Hasar' },
  { step: 'rapor', label: 'Analiz Raporu' },
]

const ORDER: Step[] = ['anasayfa', 'secim', 'kmy', 'rapor']

export function Header({ step, onNavigate }: HeaderProps) {
  // Anasayfada hiçbir adım aktif değildir; akış sayfalarında bulunulan
  // adım işaretlenir ve geçmiş adımlara dönülebilir.
  const currentIndex = ORDER.indexOf(step)

  return (
    <header className="header">
      <div className="shell header-inner">
        <button
          type="button"
          className="brand"
          onClick={() => onNavigate('anasayfa')}
          aria-label="Araç Değer — ana sayfa"
        >
          <Logo />
          <span className="brand-name">
            <strong>Araç Değer</strong>
            <span>Kurumsal Değerleme</span>
          </span>
        </button>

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

        <div className="header-account">
          {/* Pasif alan: üyelik ve ilan yayınlama Faz 2'de bağlanacak. */}
          <span className="account-locked" aria-label="Üye girişi Faz 2'de aktif olacak">
            Üye Girişi
            <span className="tag-soon">Yakında</span>
          </span>
        </div>
      </div>
    </header>
  )
}
