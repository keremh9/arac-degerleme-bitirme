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
import type {
  LoginBody,
  ProfileUpdateBody,
  RegisterBody,
  RegisterResponse,
  ResendVerificationResponse,
  TokenResponse,
  User,
} from '../api/types'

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
  /**
   * Kayıt: hesap açılır ve doğrulama kodu gönderilir; **oturum açılmaz**.
   * Kullanıcı `verifyEmail` ile kodu girene kadar ziyaretçi kalır.
   */
  register: (body: RegisterBody) => Promise<RegisterResponse>
  /** 6 haneli kodu onaylar; başarılıysa oturum açılır. */
  verifyEmail: (email: string, code: string) => Promise<User>
  /** Yeni doğrulama kodu ister (60 sn sunucu sınırı). */
  resendVerification: (email: string) => Promise<ResendVerificationResponse>
  /** Google Identity Services popup'ından alınan `access_token` ile giriş/üye ol. */
  loginWithGoogle: (accessToken: string) => Promise<User>
  /** Ad soyad, telefon ve telefon iletişim izni güncellemesi. */
  updateProfile: (body: ProfileUpdateBody) => Promise<User>
  /**
   * Kullanıcıyı sunucudan yeniden okur.
   *
   * Rol veya galeri kimliği başka bir yoldan değişmiş olabilir (yönetici
   * panelinde kendi rolünüz, galeri başvurusunun onaylanması). Menüdeki
   * rozetlerin ve ilan hakkı göstergesinin tazelenmesi için çağrılır.
   */
  refreshUser: () => Promise<User | null>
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

  const register = useCallback(async (body: RegisterBody) => authApi.register(body), [])

  const verifyEmail = useCallback(
    async (email: string, code: string) =>
      applyToken(await authApi.verifyEmail({ email, code })),
    [applyToken],
  )

  const resendVerification = useCallback(
    async (email: string) => authApi.resendVerification(email),
    [],
  )

  const loginWithGoogle = useCallback(
    async (accessToken: string) => applyToken(await authApi.google(accessToken)),
    [applyToken],
  )

  const updateProfile = useCallback(async (body: ProfileUpdateBody) => {
    const profile = await authApi.updateProfile(body)
    setUser(profile)
    return profile
  }, [])

  const refreshUser = useCallback(async () => {
    if (!getToken()) return null
    try {
      const profile = await authApi.me()
      setUser(profile)
      return profile
    } catch {
      // Oturum geçersizse temizle; ağ hatasında mevcut kullanıcı korunur.
      return user
    }
  }, [user])

  const logout = useCallback(() => {
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo<SessionValue>(
    () => ({
      user,
      loading,
      login,
      register,
      verifyEmail,
      resendVerification,
      loginWithGoogle,
      updateProfile,
      refreshUser,
      logout,
    }),
    [
      user,
      loading,
      login,
      register,
      verifyEmail,
      resendVerification,
      loginWithGoogle,
      updateProfile,
      refreshUser,
      logout,
    ],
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

/**
 * Kullanıcının **kendi** ekranda göreceği ad: ad soyad, yoksa e-postanın başı.
 *
 * Bu yalnızca kendi hesabını gören kullanıcı içindir. İlanlarda satıcı adı
 * her zaman sunucudan maskelenmiş gelir (`owner_display_name`), burada
 * yeniden üretilmez.
 */
export function displayName(user: User | null): string {
  if (!user) return ''
  const name = user.full_name?.trim()
  if (name) return name
  return user.email.split('@')[0] ?? user.email
}

/** Üst çubuktaki kullanıcı adı: tam ad ("Kerem Hakan"). */
export function headerName(user: User | null): string {
  return displayName(user)
}
