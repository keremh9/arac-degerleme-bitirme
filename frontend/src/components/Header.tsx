// Üst çubuk: solda "Araç Değer" logo + tek satır ürün etiketi, ortada adım
// izleyici, sağda vitrin ve üyelik işlemleri.
//
// Sağ tarafın düzeni (soldan sağa):
//
//   İlanlar   → herkese açık vitrin (#/ilanlar)
//   İlan Ver  → kehribar vurgulu; giriş yoksa önce üye penceresi açılır
//   Hesap     → ziyaretçi: "Giriş Yap / Üye Ol"
//               üye     : yalnızca kullanıcının adı + aşağı ok; üzerine
//                         gelindiğinde/tıklandığında açılır menü çıkar:
//                           İlanlarım · Kaydettiklerim
//                           [admin ise] Üye & Galeri Yönetimi ▸
//                           Bilgilerimi Düzenle · Çıkış Yap
//   Tema      → en sağdaki ay/güneş kaydırmalı anahtarı; aydınlık ↔ gece
//               modu (seçim kalıcı). Hesap menüsünün sağında durur ki
//               "İlanlar / İlan Ver / Hesap" üçlüsü kesintisiz kalsın.
//
// **Faz 3 — yönetim flyout'u:** "Üye & Galeri Yönetimi" satırı yalnızca
// `user.role === 'admin'` olduğunda görünür ve `Bilgilerimi Düzenle`nin hemen
// üstünde durur. Üzerine gelindiğinde veya tıklandığında menünün **soluna**
// doğru açılan panel (`AdminPanel`) sağa taşma yapmaz. Satırdaki kehribar
// sayı rozeti bekleyen galeri başvurularını gösterir.
//
// Adım izleyici yalnızca değerleme akışında (Araç Seçimi → Km & Hasar →
// Analiz Raporu) anlamlıdır; vitrin, ilan detayı ve ilan verme sayfalarında
// gizlenir.

import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react'

import type { Step } from '../lib/flow'
import { isFlowStep } from '../lib/flow'
import type { User } from '../api/types'
import { headerName } from '../state/session'
import { useTheme } from '../state/theme'
import { AdminBadge, DealerBadge } from './SellerIdentity'
import { AdminPanel } from './AdminPanel'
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
  /** Menü: "İlanlarım" */
  onOpenMyListings: () => void
  /** Menü: "Kaydettiklerim" */
  onOpenSaved: () => void
  /** Menü: "Bilgilerimi Düzenle" */
  onOpenProfile: () => void
  onLogout: () => void
  /** Bekleyen galeri başvurusu sayısı (yönetici menüsündeki rozet). */
  pendingApplications?: number
  /** Yönetici panelinde rol/başvuru değiştiğinde (oturumu tazelemek için). */
  onAdminChanged?: () => void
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
  onOpenSaved,
  onOpenProfile,
  onLogout,
  pendingApplications = 0,
  onAdminChanged,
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
            <AccountMenu
              user={user}
              onOpenMyListings={onOpenMyListings}
              onOpenSaved={onOpenSaved}
              onOpenProfile={onOpenProfile}
              onLogout={onLogout}
              pendingApplications={pendingApplications}
              onAdminChanged={onAdminChanged}
            />
          ) : (
            <div className="header-account">
              <button type="button" className="btn btn-sm" onClick={onOpenAuth}>
                Giriş Yap / Üye Ol
              </button>
            </div>
          )}

          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------------------
// Tema anahtarı
// ---------------------------------------------------------------------------
// Hap biçiminde yana kaydırmalı anahtar. Kapsülün solunda Ay, sağında Güneş
// durur; topuz gece modunda solda (Ay üzerinde), aydınlık modda sağda (Güneş
// üzerinde) bulunur. İki ikon her durumda yalnızca bir kez çizilir: etkin
// olan ikon topuzun içinde, diğeri kanalın karşı ucunda durur. Böylece
// "Ay solda / Güneş sağda" yerleşimi hiç bozulmaz.
//
// Erişilebilirlik: `role="switch"` + `aria-checked` gece modunun açık olup
// olmadığını bildirir; ad `<html data-theme>` ile birlikte duyurulur.
function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  const dark = theme === 'dark'

  return (
    <button
      type="button"
      role="switch"
      className="theme-switch"
      onClick={toggleTheme}
      aria-checked={dark}
      aria-label="Tema değiştir"
      title={dark ? 'Gündüz moduna geç' : 'Gece moduna geç'}
    >
      <span className="theme-switch-track" aria-hidden="true">
        <span className="theme-switch-slot" data-side="left">
          {dark ? null : <MoonIcon />}
        </span>
        <span className="theme-switch-slot" data-side="right">
          {dark ? <SunIcon /> : null}
        </span>
      </span>
      <span className="theme-switch-thumb" aria-hidden="true">
        {dark ? <MoonIcon /> : <SunIcon />}
      </span>
    </button>
  )
}

function MoonIcon() {
  return (
    <svg
      className="theme-switch-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.9 8.9 0 1 0 11.1 11.1Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg
      className="theme-switch-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="4.1" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Hesap menüsü
// ---------------------------------------------------------------------------
// Üst çubukta yalnızca kullanıcının adı ve aşağı ok durur. Menü hem fareyle
// üzerine gelince hem de tıklanınca açılır:
//
//   * Hover: fareyle gezinmek isteyen kullanıcı için beklemesiz erişim.
//   * Tıklama: klavye ve dokunmatik kullanıcı için kalıcı açılma. Tıklamayla
//     açılan menü, dışarı tıklanana veya Escape'e basılana kadar açık kalır.
//
// Klavye davranışı: Escape kapatır, ArrowDown ilk seçeneğe, ArrowUp son
// seçeneğe odak taşır; odak menüden çıkınca menü kapanır.
function AccountMenu({
  user,
  onOpenMyListings,
  onOpenSaved,
  onOpenProfile,
  onLogout,
  pendingApplications,
  onAdminChanged,
}: {
  user: User
  onOpenMyListings: () => void
  onOpenSaved: () => void
  onOpenProfile: () => void
  onLogout: () => void
  pendingApplications: number
  onAdminChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  // Tıklamayla açıldıysa fare çekilince kapanmamalı.
  const [pinned, setPinned] = useState(false)
  // Yönetim flyout'u: fareyle veya tıklamayla açılır (satırın hover'ı).
  const [adminOpen, setAdminOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuId = useId()

  const close = useCallback(() => {
    setOpen(false)
    setPinned(false)
    setAdminOpen(false)
  }, [])

  // Dışarı tıklama ve Escape menüyü kapatır.
  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Flyout açıksa önce yalnızca o kapanır; menü açık kalır.
        setAdminOpen((wasOpen) => {
          if (wasOpen) return false
          close()
          buttonRef.current?.focus()
          return false
        })
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  // Odak menüden tamamen çıkarsa (Tab ile) menü kapanır.
  const onBlur = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setOpen(false)
      setPinned(false)
      setAdminOpen(false)
    }
  }, [])

  const onButtonKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    setOpen(true)
    setPinned(true)
    // Odak, render tamamlandıktan sonra ilk/son seçeneğe taşınır.
    window.requestAnimationFrame(() => {
      const items = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
      if (!items || items.length === 0) return
      const target = event.key === 'ArrowDown' ? items[0] : items[items.length - 1]
      target?.focus()
    })
  }, [])

  /** Menü seçeneği: eylemi çalıştırır ve menüyü kapatır. */
  const item = (label: string, action: () => void, tone?: 'danger') => (
    <button
      type="button"
      role="menuitem"
      className="account-menu-item"
      data-tone={tone}
      onClick={() => {
        close()
        action()
      }}
    >
      {label}
    </button>
  )

  const isAdmin = user.role === 'admin'

  return (
    <div
      className="account-menu"
      ref={wrapRef}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) {
          setOpen(false)
          setAdminOpen(false)
        }
      }}
      onBlur={onBlur}
    >
      <button
        type="button"
        className="account-trigger"
        ref={buttonRef}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        title={user.email}
        onClick={() => {
          if (open && pinned) {
            close()
          } else {
            setOpen(true)
            setPinned(true)
          }
        }}
        onKeyDown={onButtonKeyDown}
      >
        <span className="account-name">{headerName(user)}</span>
        {/* Kullanıcının kendi rozeti: yönetici veya onaylı galeri ise. */}
        {user.role === 'admin' ? <AdminBadge compact /> : null}
        {user.role === 'dealer' ? <DealerBadge compact /> : null}
        <svg
          className="account-caret"
          width="10"
          height="6"
          viewBox="0 0 10 6"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M1 1l4 4 4-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open ? (
        <div className="account-menu-panel" role="menu" id={menuId} ref={menuRef}>
          {item('İlanlarım', onOpenMyListings)}
          {item('Kaydettiklerim', onOpenSaved)}

          {/* --- Yönetim flyout'u (yalnızca admin) ----------------------- */}
          {isAdmin ? (
            <div
              className="account-menu-manage-wrap"
              style={{ position: 'relative' }}
              onMouseEnter={() => setAdminOpen(true)}
              onMouseLeave={() => setAdminOpen(false)}
            >
              <button
                type="button"
                role="menuitem"
                className="account-menu-item account-menu-manage"
                aria-haspopup="true"
                aria-expanded={adminOpen}
                onClick={() => setAdminOpen((value) => !value)}
              >
                <span>Üye &amp; Galeri Yönetimi</span>
                {pendingApplications > 0 ? (
                  <span
                    className="account-menu-badge"
                    aria-label={`${pendingApplications} bekleyen galeri başvurusu`}
                  >
                    {pendingApplications}
                  </span>
                ) : (
                  <ChevronLeftIcon />
                )}
              </button>

              {adminOpen ? (
                <AdminPanel
                  pendingCount={pendingApplications}
                  onChanged={onAdminChanged}
                />
              ) : null}
            </div>
          ) : null}

          {item('Bilgilerimi Düzenle', onOpenProfile)}
          <span className="account-menu-sep" aria-hidden="true" />
          {item('Çıkış Yap', onLogout, 'danger')}
        </div>
      ) : null}
    </div>
  )
}

/** Flyout'un sola açıldığını ima eden ince ok (satırın sağında). */
function ChevronLeftIcon() {
  return (
    <svg width="8" height="12" viewBox="0 0 8 12" aria-hidden="true" focusable="false">
      <path
        d="M6.5 1 1.5 6l5 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
