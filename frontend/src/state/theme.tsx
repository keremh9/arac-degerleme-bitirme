// Tema (aydınlık / gece) durumu.
//
// Seçim `localStorage` altında `theme` anahtarında `'light' | 'dark'` olarak
// saklanır ve `document.documentElement` üzerindeki `data-theme` özniteliğine
// yazılır; tüm renkler `theme.css` içindeki `[data-theme='dark']` bloğundan
// gelir. Bileşenler tema bilgisini yalnızca bu düğme için okur — stiller
// tamamen CSS'te kalır.
//
// İlk açılış: kayıtlı bir seçim yoksa varsayılan gece modudur (`dark`);
// işletim sistemi tercihi dikkate alınmaz. Kullanıcı anahtardan `'light'`
// seçtiğinde bu tercih kalıcıdır ve sonraki açılışlarda korunur.
//
// `index.html` içindeki küçük betik aynı anahtarı okuyup `data-theme`'i React
// yüklenmeden önce yazar: sayfa açılışında beyaz bir parlama olmaz. Betik ile
// buradaki mantık aynı olmak zorundadır (`THEME_STORAGE_KEY`, varsayılan `dark`).

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

/** `localStorage` anahtarı — `index.html`'deki açılış betiğiyle ortak. */
export const THEME_STORAGE_KEY = 'theme'

/** Kayıtlı seçim yoksa kullanılan varsayılan tema. */
export const DEFAULT_THEME = 'dark'

export type Theme = 'light' | 'dark'

/** Saklanan seçim geçerli mi? Bozuk/eski değerler yok sayılır. */
function readStoredTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    // Gizli sekmede veya depolama kapalıyken okuma hata verebilir.
    return null
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme)
}

interface ThemeContextValue {
  theme: Theme
  /** Aydınlık ↔ gece arasında geçiş yapar ve seçimi saklar. */
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => readStoredTheme() ?? DEFAULT_THEME)

  // Her değişimde kök öğeye yazılır.
  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next: Theme = current === 'dark' ? 'light' : 'dark'
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next)
      } catch {
        // Depolama yazılamıyorsa tema yine de bu oturum için değişir.
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

/** Tema durumu. `ThemeProvider` dışında çağrılırsa hata verir. */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error('useTheme yalnızca ThemeProvider içinde kullanılabilir.')
  }
  return context
}
