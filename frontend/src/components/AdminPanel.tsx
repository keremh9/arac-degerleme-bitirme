// Yönetici paneli: "Üye & Galeri Yönetimi" satırından açılan yana panel.
//
// Masaüstünde hesap menüsünün **soluna** doğru açılır (`right: 100%`), çünkü
// menü ekranın sağındadır; sağa açılsaydı görünüm dışına taşardı. Mobilde
// akordeon gibi menünün içinde aşağı açılır (CSS, `@media (max-width: 767px)`).
//
// İki sekme:
//
//   * **Üyeler** — canlı isim/e-posta arama + üye listesi. Her satırda ad,
//     e-posta, aktif ilan sayısı ve tek tıkla geçiş yapan 3'lü rol seçici
//     (Vatandaş | Galeri | Yönetici). Süper yönetici satırında seçici kilitlidir.
//   * **Galeri Başvuruları (N)** — bekleyen başvurular; Onayla / Reddet.
//
// Sözleşme: bu bileşen yalnızca `admin` rolünde render edilir (bkz. Header).
// Yine de her istek sunucuda `role == 'admin'` ile yeniden denetlenir.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ApiError, adminApi } from '../api/client'
import type { AdminUser, DealerApplication, Role } from '../api/types'

export interface AdminPanelProps {
  /** Bekleyen başvuru sayısı, başlık rozetini ve sekme etiketini besler. */
  pendingCount: number
  /** Panel kapanınca (rol değiştiyse hesap menüsünü tazelemek için). */
  onChanged?: () => void
}

type Tab = 'users' | 'applications'

const ROLE_LABEL: Record<Role, string> = {
  user: 'Vatandaş',
  dealer: 'Galeri',
  admin: 'Yönetici',
}

const ROLE_ORDER: Role[] = ['user', 'dealer', 'admin']

/** Kurucu hesabın e-postası; satırda kilit rozetini açıklamak için. */
const SUPER_ADMIN_HINT = 'Kurucu yönetici — rolü değiştirilemez'

export function AdminPanel({ pendingCount, onChanged }: AdminPanelProps) {
  const [tab, setTab] = useState<Tab>('users')
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [applications, setApplications] = useState<DealerApplication[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  // --- Yükleme ------------------------------------------------------------
  const load = useCallback(
    (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      adminApi
        .users({}, signal)
        .then((data) => {
          setUsers(data.users)
          setApplications(data.applications)
          setLoading(false)
        })
        .catch((caught: unknown) => {
          if (caught instanceof DOMException && caught.name === 'AbortError') return
          setError(
            caught instanceof Error ? caught.message : 'Üye listesi yüklenemedi.',
          )
          setLoading(false)
        })
    },
    [],
  )

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load, reloadKey])

  const reload = useCallback(() => setReloadKey((value) => value + 1), [])

  // --- Rol değiştirme -----------------------------------------------------
  const setRole = useCallback(
    async (user: AdminUser, role: Role) => {
      if (user.role === role) return
      setBusyId(user.id)
      setError(null)
      try {
        const updated = await adminApi.setRole(user.id, role)
        setUsers((current) =>
          current ? current.map((row) => (row.id === updated.id ? updated : row)) : current,
        )
        onChanged?.()
      } catch (caught) {
        setError(
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : 'Rol güncellenemedi.',
        )
      } finally {
        setBusyId(null)
      }
    },
    [onChanged],
  )

  // --- Başvuru kararı -----------------------------------------------------
  const decide = useCallback(
    async (application: DealerApplication, action: 'approve' | 'reject') => {
      setBusyId(application.id)
      setError(null)
      try {
        await adminApi.decide(application.id, action)
        // Onaylanan üyenin rolü değişti: listeyi yeniden çek.
        reload()
        onChanged?.()
      } catch (caught) {
        setError(
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : 'Başvuru sonuçlandırılamadı.',
        )
      } finally {
        setBusyId(null)
      }
    },
    [onChanged, reload],
  )

  // --- Arama --------------------------------------------------------------
  // Sunucu da arama yapıyor ama liste panelde tam geldiği için burada
  // süzülür: her tuş vuruşunda istek atmak gerekmez.
  const fold = (text: string | null) =>
    (text ?? '')
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .replace(/ı/g, 'i')
      .replace(/Ş/g, 's')
      .replace(/ş/g, 's')
      .replace(/Ğ/g, 'g')
      .replace(/ğ/g, 'g')
      .replace(/Ç/g, 'c')
      .replace(/ç/g, 'c')
      .replace(/Ö/g, 'o')
      .replace(/ö/g, 'o')
      .replace(/Ü/g, 'u')
      .replace(/ü/g, 'u')
      .toLowerCase()

  const visibleUsers = useMemo(() => {
    if (!users) return null
    const needle = fold(query.trim())
    if (!needle) return users
    return users.filter((user) =>
      [user.email, user.full_name, user.dealer_name].some((value) =>
        fold(value).includes(needle),
      ),
    )
  }, [users, query])

  return (
    <div className="admin-flyout" role="region" aria-label="Üye ve galeri yönetimi">
      <div className="admin-flyout-head">
        <p className="admin-flyout-title">
          <span>Üye &amp; Galeri Yönetimi</span>
          <span className="num">{users ? `${users.length} üye` : '—'}</span>
        </p>

        <div className="admin-tabs" role="tablist" aria-label="Yönetim sekmeleri">
          <button
            type="button"
            role="tab"
            className="admin-tab"
            aria-selected={tab === 'users'}
            onClick={() => setTab('users')}
          >
            Üyeler
          </button>
          <button
            type="button"
            role="tab"
            className="admin-tab"
            aria-selected={tab === 'applications'}
            onClick={() => setTab('applications')}
          >
            Galeri Başvuruları ({Math.max(pendingCount, applications.length)})
          </button>
        </div>

        {tab === 'users' ? (
          <input
            type="search"
            className="admin-search"
            placeholder="İsim veya e-posta ara…"
            aria-label="Üye ara"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}
      </div>

      {error ? (
        <p className="admin-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="admin-list">
        {tab === 'users' ? (
          loading && !visibleUsers ? (
            <p className="admin-empty">Yükleniyor…</p>
          ) : visibleUsers && visibleUsers.length === 0 ? (
            <p className="admin-empty">
              {query.trim() ? 'Aramayla eşleşen üye yok.' : 'Henüz kayıtlı üye yok.'}
            </p>
          ) : (
            visibleUsers?.map((user) => {
              const busy = busyId === user.id
              return (
                <div className="admin-row" key={user.id}>
                  <div className="admin-row-main">
                    <span className="admin-row-name" title={user.email}>
                      {user.full_name ?? user.email.split('@')[0]}
                      {user.dealer_name ? (
                        <span className="admin-row-sub">· {user.dealer_name}</span>
                      ) : null}
                    </span>
                    <span className="admin-row-sub" title={user.email}>
                      {user.email} · <span className="num">{user.listing_count} ilan</span>
                    </span>
                  </div>

                  {user.is_super_admin ? (
                    <span className="admin-lock" title={SUPER_ADMIN_HINT}>
                      <LockIcon />
                      Kilitli
                    </span>
                  ) : (
                    <div className="role-switch" role="group" aria-label="Rol seç">
                      {ROLE_ORDER.map((role) => (
                        <button
                          key={role}
                          type="button"
                          data-role={role}
                          aria-pressed={user.role === role}
                          disabled={busy}
                          onClick={() => setRole(user, role)}
                        >
                          {ROLE_LABEL[role]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )
        ) : loading && applications.length === 0 ? (
          <p className="admin-empty">Yükleniyor…</p>
        ) : applications.length === 0 ? (
          <p className="admin-empty">Bekleyen galeri başvurusu yok.</p>
        ) : (
          applications.map((application) => {
            const busy = busyId === application.id
            return (
              <div className="admin-app" key={application.id}>
                <span className="admin-app-name">{application.dealer_name}</span>
                <span className="admin-row-sub">
                  {application.user_full_name ?? 'Üye'} · {application.user_email ?? ''}
                </span>
                {application.tax_or_note ? (
                  <span className="admin-app-note">{application.tax_or_note}</span>
                ) : null}
                <div className="admin-app-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => decide(application, 'approve')}
                  >
                    Onayla
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => decide(application, 'reject')}
                  >
                    Reddet
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function LockIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M6 10.5V8a6 6 0 0 1 12 0v2.5M5 10.5h14v10H5v-10Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
    </svg>
  )
}
