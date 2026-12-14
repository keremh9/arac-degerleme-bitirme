// Üyelik oturumu: JWT'nin saklanması ve kullanıcı bilgisi.
//
// Belirteç `localStorage`'da tutulur; sayfa yenilendiğinde giriş korunur.
// `api/client.ts` her istekte buradaki belirteci okur, `SessionProvider`
// bileşeni ise arayüzün gördüğü kullanıcı durumunu yönetir.
//
// Ziyaretçi ile üye arasındaki tek fark bu dosyadadır: token yoksa uygulama
// ziyaretçi modunda çalışır, tüm okuma uç noktaları açıktır.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { authApi } from '../api/client'
import type { LoginBody, RegisterBody, TokenResponse, User } from '../api/types'

const TOKEN_KEY = 'aracdeger.token'

export function getToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    // Gizli sekme / kapalı depolama: giriş yalnızca bu sekme süresince yaşar.
    return null
  }
}

function setToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* depolama kapalıysa sessizce geç: oturum bellekte kalır */
  }
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------
export interface SessionValue {
  user: User | null
  /** İlk açılışta belirteçle kullanıcı doğrulanana kadar true. */
  loading: boolean
  login: (body: LoginBody) => Promise<User>
  register: (body: RegisterBody) => Promise<User>
  logout: () => void
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  // Açılışta: belirteç varsa kimin belirteci olduğunu sor.
  useEffect(() => {
    if (!getToken()) {
      setLoading(false)
      return
    }

    const controller = new AbortController()
    authApi
      .me(controller.signal)
      .then((profile) => {
        setUser(profile)
        setLoading(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        // Belirteç geçersiz/süresi dolmuş: temizle ve ziyaretçi olarak devam et.
        setToken(null)
        setUser(null)
        setLoading(false)
      })

    return () => controller.abort()
  }, [])

  const applyToken = useCallback((response: TokenResponse): User => {
    setToken(response.access_token)
    setUser(response.user)
    return response.user
  }, [])

  const login = useCallback(
    async (body: LoginBody) => applyToken(await authApi.login(body)),
    [applyToken],
  )

  const register = useCallback(
    async (body: RegisterBody) => applyToken(await authApi.register(body)),
    [applyToken],
  )

  const logout = useCallback(() => {
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo<SessionValue>(
    () => ({ user, loading, login, register, logout }),
    [user, loading, login, register, logout],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) {
    throw new Error('useSession yalnızca SessionProvider içinde kullanılabilir.')
  }
  return value
}

/** Kullanıcının ekranda görünecek adı: ad soyad, yoksa e-postanın başı. */
export function displayName(user: User | null): string {
  if (!user) return ''
  const name = user.full_name?.trim()
  if (name) return name
  return user.email.split('@')[0] ?? user.email
}
