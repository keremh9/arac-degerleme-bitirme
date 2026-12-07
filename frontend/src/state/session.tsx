// Oturum durumu: JWT + kullanıcı bilgisi. Uygulamanın tek yerden
// "giriş yapıldı mı" sorusunu yanıtlamasını sağlar.
//
// Token localStorage'da tutulur (bkz. api/client.ts). Saklama başarısız olursa
// oturum yalnızca bellekte yaşar ve sayfa yenilendiğinde düşer; uygulama bunu
// ziyaretçi olarak sürdürür.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { clearSession, readStoredUser, readToken, storeSession } from '../api/client'
import { authApi } from '../api/endpoints'
import type { TokenResponse, User } from '../api/types'

interface SessionValue {
  user: User | null
  token: string | null
  ready: boolean
  signIn: (response: TokenResponse) => void
  signOut: () => void
  refreshUser: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => readStoredUser())
  const [token, setToken] = useState<string | null>(() => readToken())
  const [ready, setReady] = useState(false)

  // Saklanan oturumu sunucuya doğrulat: token süresi dolmuş olabilir.
  useEffect(() => {
    if (!readToken()) {
      setReady(true)
      return
    }

    let cancelled = false
    authApi
      .me()
      .then((fresh) => {
        if (cancelled) return
        setUser(fresh)
        const current = readToken()
        if (current) storeSession(current, fresh)
      })
      .catch(() => {
        if (cancelled) return
        clearSession()
        setUser(null)
        setToken(null)
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const signIn = useCallback((response: TokenResponse) => {
    storeSession(response.access_token, response.user)
    setToken(response.access_token)
    setUser(response.user)
  }, [])

  const signOut = useCallback(() => {
    clearSession()
    setToken(null)
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    try {
      const fresh = await authApi.me()
      setUser(fresh)
      const current = readToken()
      if (current) storeSession(current, fresh)
    } catch {
      // Oturum düştüyse kullanıcıyı ziyaretçiye çevir.
      clearSession()
      setToken(null)
      setUser(null)
    }
  }, [])

  const value = useMemo<SessionValue>(
    () => ({ user, token, ready, signIn, signOut, refreshUser }),
    [user, token, ready, signIn, signOut, refreshUser],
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
