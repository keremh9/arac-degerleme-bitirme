// Üye & Galeri Yönetimi — tam sayfa (#/yonetim).
//
// Faz 4'te bu ekran hesap menüsünün içinde, sola açılan dar bir flyout'tu.
// Flyout üye tablosunu ve başvuru kartlarını sıkıştırıyordu; bu sayfa aynı
// işlevi **geniş ve ferah** bir düzenle sunar:
//
//   1. Üst başlık + üç kompakt özet kartı (Toplam Üye / Onaylı Galeri /
//      Bekleyen Başvuru)
//   2. Sekme çubuğu: **Tüm Üyeler** ve **Galeri Başvuruları (N)**
//   3. Üyeler sekmesi: canlı arama + rol filtresi + okunaklı tablo. Tablonun
//      son sütunu tek tıkla geçiş yapan 3'lü rol seçicidir (Vatandaş |
//      Galeri | Yönetici). Kurucu yönetici satırında seçici kilitlidir.
//   4. Başvurular sekmesi: başvuranı, galeri adını, notu ve tarihi gösteren
//      kartlar; sağda **Onayla** / **Reddet**.
//
// Erişim: sayfa yalnızca `user.role === 'admin'` iken render edilir (bkz.
// App). Her istek ayrıca sunucuda `role == 'admin'` ile denetlenir; buradaki
// görünürlük yalnızca arayüz kolaylığıdır.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ApiError, adminApi } from '../api/client'
import type { AdminUser, DealerApplication, Role } from '../api/types'
import { useSession } from '../state/session'
import { Lightbox } from './Lightbox'
import { Modal } from './Modal'
import { AdminBadge, DealerBadge } from './SellerIdentity'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

export interface AdminPageProps {
  /** Rol/başvuru değiştiğinde: oturum ve menü rozeti tazelenir. */
  onChanged?: () => void
}

type Tab = 'users' | 'applications'

/** Rol filtresi: `null` = tüm roller. */
type RoleFilter = Role | null

const ROLE_LABEL: Record<Role, string> = {
  user: 'Vatandaş',
  dealer: 'Onaylı Galeri',
  admin: 'Yönetici',
}

const ROLE_ORDER: Role[] = ['user', 'dealer', 'admin']

const ROLE_FILTERS: { value: RoleFilter; label: string }[] = [
  { value: null, label: 'Tümü' },
  { value: 'admin', label: 'Yönetici' },
  { value: 'dealer', label: 'Onaylı Galeri' },
  { value: 'user', label: 'Vatandaş' },
]

/** Kurucu hesabın satırındaki kilidin açıklaması. */
const SUPER_ADMIN_HINT = 'Kurucu yönetici — rolü değiştirilemez'

/**
 * Türkçe karakterleri sadeleştirip küçük harfe indirir.
 *
 * Sunucu da aynı katlamayı yapıyor (bkz. `backend/routers/admin.py`); liste
 * sayfada tam geldiği için süzme burada yapılır ve her tuş vuruşunda istek
 * atılmaz.
 */
function fold(text: string | null): string {
  return (text ?? '')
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
}

/** Başvuru tarihi: "12 Aralık 2026". Geçersiz değerde boş döner. */
function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export function AdminPage({ onChanged }: AdminPageProps) {
  const [tab, setTab] = useState<Tab>('users')
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [applications, setApplications] = useState<DealerApplication[]>([])
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  // Açık olan görsel önizlemesi: gösterilecek tek görsel + başlık/alt yazı.
  const [preview, setPreview] = useState<{ url: string; caption: string } | null>(null)
  // Silme onayı bekleyen üye (modal açıkken dolu).
  const [pendingDelete, setPendingDelete] = useState<AdminUser | null>(null)
  const { user: sessionUser } = useSession()

  // --- Yükleme ------------------------------------------------------------
  const load = useCallback((signal?: AbortSignal) => {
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
        setError(caught instanceof Error ? caught.message : 'Üye listesi yüklenemedi.')
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load, reloadKey])

  const reload = useCallback(() => setReloadKey((value) => value + 1), [])

  // --- Özet sayılar -------------------------------------------------------
  const summary = useMemo(() => {
    const rows = users ?? []
    return {
      members: rows.length,
      dealers: rows.filter((user) => user.role === 'dealer').length,
      pending: applications.length,
    }
  }, [users, applications])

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
        // Onaylanan üyenin rolü değişti: üye listesi de tazelenir.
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

  // --- Kullanıcı silme ----------------------------------------------------
  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) return
    const target = pendingDelete
    setBusyId(target.id)
    setError(null)
    try {
      await adminApi.deleteUser(target.id)
      // Listeyi anında güncelle: satır ve varsa bekleyen başvurusu kalkar.
      setUsers((current) =>
        current ? current.filter((row) => row.id !== target.id) : current,
      )
      setApplications((current) =>
        current.filter((application) => application.user_id !== target.id),
      )
      setPendingDelete(null)
      onChanged?.()
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : 'Kullanıcı silinemedi.',
      )
      setPendingDelete(null)
    } finally {
      setBusyId(null)
    }
  }, [pendingDelete, onChanged])

  // --- Arama + rol filtresi ----------------------------------------------
  const visibleUsers = useMemo(() => {
    if (!users) return null
    const needle = fold(query.trim())
    return users.filter((user) => {
      if (roleFilter !== null && user.role !== roleFilter) return false
      if (!needle) return true
      return [user.email, user.full_name, user.dealer_name].some((value) =>
        fold(value).includes(needle),
      )
    })
  }, [users, query, roleFilter])

  const filtering = Boolean(query.trim()) || roleFilter !== null

  return (
    <div className="shell admin-page">
      {/* --- 1. Başlık ve özet kartları --------------------------------- */}
      <div className="page-head admin-page-head">
        <div className="admin-page-intro">
          <p className="eyebrow">Yönetim</p>
          <h1>Üye &amp; Galeri Yönetimi</h1>
          <p>
            Üyelerin rollerini yönetin, galeri başvurularını sonuçlandırın.
            Değişiklikler anında geçerli olur.
          </p>
        </div>

        <div className="admin-stats">
          <div className="admin-stat">
            <span className="admin-stat-label">Toplam Üye</span>
            <span className="admin-stat-value num">
              {users ? summary.members : '—'}
            </span>
          </div>
          <div className="admin-stat" data-tone="dealer">
            <span className="admin-stat-label">Onaylı Galeri</span>
            <span className="admin-stat-value num">
              {users ? summary.dealers : '—'}
            </span>
          </div>
          <div className="admin-stat" data-tone="pending">
            <span className="admin-stat-label">Bekleyen Başvuru</span>
            <span className="admin-stat-value num">
              {users ? summary.pending : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* --- 2. Sekmeler ------------------------------------------------- */}
      <div className="admin-tabbar" role="tablist" aria-label="Yönetim sekmeleri">
        <button
          type="button"
          role="tab"
          id="yonetim-tab-users"
          className="admin-tabbar-item"
          aria-selected={tab === 'users'}
          aria-controls="yonetim-panel-users"
          onClick={() => setTab('users')}
        >
          Tüm Üyeler
        </button>
        <button
          type="button"
          role="tab"
          id="yonetim-tab-applications"
          className="admin-tabbar-item"
          aria-selected={tab === 'applications'}
          aria-controls="yonetim-panel-applications"
          onClick={() => setTab('applications')}
        >
          Galeri Başvuruları
          <span className="admin-tabbar-count num">{summary.pending}</span>
        </button>
      </div>

      {error ? (
        <div className="notice notice-warn admin-notice" role="alert">
          <span className="notice-icon" aria-hidden="true">
            !
          </span>
          <span>{error}</span>
        </div>
      ) : null}

      {/* --- 3. Üyeler --------------------------------------------------- */}
      {tab === 'users' ? (
        <section
          className="card admin-card"
          id="yonetim-panel-users"
          role="tabpanel"
          aria-labelledby="yonetim-tab-users"
        >
          <div className="admin-toolbar">
            <div className="admin-toolbar-search">
              <SearchIcon />
              <input
                type="search"
                className="admin-search"
                placeholder="İsim, e-posta veya galeri adı ara…"
                aria-label="Üye ara"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>

            <div className="admin-filter" role="group" aria-label="Rol filtresi">
              {ROLE_FILTERS.map((option) => (
                <button
                  key={option.label}
                  type="button"
                  data-role={option.value ?? 'all'}
                  aria-pressed={roleFilter === option.value}
                  onClick={() => setRoleFilter(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {loading && !users ? (
            <div className="admin-loading">
              <SkeletonRows rows={6} label="Üyeler yükleniyor" />
            </div>
          ) : error && !users ? (
            <ErrorState
              title="Üye listesi yüklenemedi"
              action={
                <button type="button" className="btn btn-primary" onClick={reload}>
                  Yeniden Dene
                </button>
              }
            >
              {error}
            </ErrorState>
          ) : visibleUsers && visibleUsers.length === 0 ? (
            <EmptyState
              title="Eşleşen üye yok"
              action={
                filtering ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setQuery('')
                      setRoleFilter(null)
                    }}
                  >
                    Filtreleri Temizle
                  </button>
                ) : undefined
              }
            >
              {filtering
                ? 'Arama veya rol filtresiyle eşleşen üye bulunamadı.'
                : 'Henüz kayıtlı üye yok.'}
            </EmptyState>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Üye</th>
                    <th scope="col">E-posta</th>
                    <th scope="col">Rozet</th>
                    <th scope="col" className="admin-col-num">
                      Aktif İlan
                    </th>
                    <th scope="col" className="admin-col-role">
                      Rol
                    </th>
                    <th scope="col" className="admin-col-role">
                      İşlem
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleUsers?.map((user) => {
                    const busy = busyId === user.id
                    const name = user.full_name ?? user.email.split('@')[0]
                    // Kendi hesabı ve kurucu yönetici satırında sil butonu yok.
                    const deletable =
                      user.id !== sessionUser?.id && !user.is_super_admin
                    return (
                      <tr key={user.id} data-busy={busy ? 'true' : undefined}>
                        <td data-label="Üye">
                          <span className="admin-member">
                            <DealerLogo
                              role={user.role}
                              name={
                                user.role === 'dealer' && user.dealer_name
                                  ? user.dealer_name
                                  : (user.full_name ?? user.email)
                              }
                              logoUrl={user.dealer_logo_url}
                              size="sm"
                              onPreview={(url) =>
                                setPreview({
                                  url,
                                  caption: `${user.dealer_name ?? user.full_name ?? user.email} — galeri logosu`,
                                })
                              }
                            />
                            <span className="admin-member-text">
                              <span className="admin-member-name" title={name}>
                                {name}
                              </span>
                              {user.role === 'dealer' && user.dealer_name ? (
                                <span className="admin-member-dealer" title={user.dealer_name}>
                                  {user.dealer_name}
                                </span>
                              ) : user.is_super_admin ? (
                                <span className="admin-member-dealer">Kurucu yönetici</span>
                              ) : null}
                            </span>
                          </span>
                        </td>

                        <td data-label="E-posta">
                          <span className="admin-email" title={user.email}>
                            {user.email}
                          </span>
                        </td>

                        <td data-label="Rozet">
                          <UserBadge role={user.role} />
                        </td>

                        <td data-label="Aktif İlan" className="admin-col-num">
                          <span className="admin-count num">{user.listing_count}</span>
                        </td>

                        <td data-label="Rol" className="admin-col-role">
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
                                  {role === 'dealer' ? 'Galeri' : ROLE_LABEL[role]}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>

                        <td data-label="İşlem" className="admin-col-role">
                          {deletable ? (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm admin-delete-btn"
                              disabled={busy}
                              onClick={() => setPendingDelete(user)}
                              aria-label={`${name} kullanıcısını sil`}
                            >
                              Sil
                            </button>
                          ) : (
                            <span className="admin-delete-none" aria-hidden="true">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!loading && users ? (
            <p className="admin-foot">
              <span className="num">{visibleUsers?.length ?? 0}</span> üye gösteriliyor
              {filtering ? ` · toplam ${users.length}` : null}
            </p>
          ) : null}
        </section>
      ) : (
        /* --- 4. Başvurular --------------------------------------------- */
        <section
          className="admin-applications"
          id="yonetim-panel-applications"
          role="tabpanel"
          aria-labelledby="yonetim-tab-applications"
        >
          {loading && users === null ? (
            <div className="card admin-card admin-loading">
              <SkeletonRows rows={4} label="Başvurular yükleniyor" />
            </div>
          ) : applications.length === 0 ? (
            <div className="card admin-card">
              <EmptyState title="Bekleyen galeri başvurusu yok">
                Üyeler profil sayfalarından galeri başvurusu yaptığında başvurular burada
                listelenir.
              </EmptyState>
            </div>
          ) : (
            applications.map((application) => {
              const busy = busyId === application.id
              const date = formatDate(application.created_at)
              return (
                <article className="card admin-app-card" key={application.id}>
                  <DealerLogo
                    role="dealer"
                    name={application.dealer_name}
                    logoUrl={application.user_dealer_logo_url ?? null}
                    size="lg"
                    onPreview={(url) =>
                      setPreview({ url, caption: `${application.dealer_name} — galeri logosu` })
                    }
                  />
                  <div className="admin-app-main">
                    <h2 className="admin-app-title">{application.dealer_name}</h2>
                    <p className="admin-app-meta">
                      <span>{application.user_full_name ?? 'Üye'}</span>
                      {application.user_email ? (
                        <>
                          <span className="admin-dot" aria-hidden="true">
                            ·
                          </span>
                          <span>{application.user_email}</span>
                        </>
                      ) : null}
                      {date ? (
                        <>
                          <span className="admin-dot" aria-hidden="true">
                            ·
                          </span>
                          <span>{date}</span>
                        </>
                      ) : null}
                    </p>
                    <dl className="admin-app-details">
                      <div>
                        <dt>Yetki Belgesi No</dt>
                        <dd>{application.yetki_belgesi_no || '—'}</dd>
                      </div>
                      <div>
                        <dt>Vergi Dairesi</dt>
                        <dd>{application.vergi_dairesi || '—'}</dd>
                      </div>
                      <div>
                        <dt>VKN / TCKN</dt>
                        <dd className="num">{application.vergi_no || '—'}</dd>
                      </div>
                      <div className="admin-app-details-wide">
                        <dt>İşyeri Adresi</dt>
                        <dd>{application.adres || '—'}</dd>
                      </div>
                    </dl>
                    {application.tax_or_note ? (
                      <p className="admin-app-note">{application.tax_or_note}</p>
                    ) : (
                      <p className="admin-app-note" data-empty="true">
                        Ek not / açıklama girilmemiş.
                      </p>
                    )}
                  </div>

                  <div className="admin-app-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => decide(application, 'approve')}
                    >
                      Onayla
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busy}
                      onClick={() => decide(application, 'reject')}
                    >
                      Reddet
                    </button>
                  </div>
                </article>
              )
            })
          )}
        </section>
      )}

      {pendingDelete ? (
        <Modal
          title="Kullanıcıyı Kalıcı Olarak Sil"
          note={`${pendingDelete.full_name ?? pendingDelete.email} · ${pendingDelete.email}`}
          onClose={() => {
            if (busyId === pendingDelete.id) return
            setPendingDelete(null)
          }}
          className="modal-confirm"
        >
          <p className="admin-confirm-text">
            Bu kullanıcıyı ve bağlı ilan/verilerini kalıcı olarak silmek
            istiyor musunuz?
          </p>
          <ul className="admin-confirm-list">
            <li>İlanları, fotoğrafları ve favorileri</li>
            <li>Galeri başvuruları, logosu ve doğrulama kodları</li>
          </ul>
          <div className="admin-confirm-actions">
            <button
              type="button"
              className="btn btn-quiet"
              disabled={busyId === pendingDelete.id}
              onClick={() => setPendingDelete(null)}
            >
              Vazgeç
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busyId === pendingDelete.id}
              onClick={confirmDelete}
            >
              {busyId === pendingDelete.id ? 'Siliniyor…' : 'Kalıcı Olarak Sil'}
            </button>
          </div>
        </Modal>
      ) : null}

      {preview ? (
        <Lightbox
          photos={[preview.url]}
          index={0}
          onIndexChange={() => undefined}
          onClose={() => setPreview(null)}
          caption={preview.caption}
        />
      ) : null}
    </div>
  )
}

/** Üyenin rozeti: yönetici lacivert, onaylı galeri kehribar, vatandaş nötr. */
function UserBadge({ role }: { role: Role }) {
  if (role === 'admin') return <AdminBadge />
  if (role === 'dealer') return <DealerBadge />
  return <span className="admin-badge-plain">{ROLE_LABEL.user}</span>
}

/**
 * Yönetim panelindeki galeri logosu kutusu.
 *
 * * Logo varsa görsel `object-fit: contain` ile kırpılmadan sığdırılır;
 *   yüklenemezse (dosya silinmiş, bozuk görsel) baş harf avatarına düşülür.
 * * Görsele tıklamak büyük hâlini açan lightbox'ı tetikler.
 * * Görsel yoksa temiz bir yer tutucu: kurulum ikonu + "Logo yok" (büyük
 *   kutuda) veya baş harf (satır içi küçük kutuda).
 */
function DealerLogo({
  role,
  name,
  logoUrl,
  size,
  onPreview,
}: {
  role: Role
  name: string
  logoUrl: string | null
  size: 'sm' | 'lg'
  onPreview: (url: string) => void
}) {
  const [failed, setFailed] = useState(false)
  // Adres değişince (yeni logo yüklendi) hata durumu sıfırlanır.
  useEffect(() => {
    setFailed(false)
  }, [logoUrl])

  const initial = (name || '?').trim().slice(0, 1).toUpperCase()
  const showImage = Boolean(logoUrl) && !failed
  const label = `${name || 'Galeri'} — galeri logosu`

  if (showImage && logoUrl) {
    return (
      <button
        type="button"
        className="admin-avatar admin-avatar-button"
        data-role={role}
        data-size={size}
        aria-label={`${label} — büyüt`}
        title="Büyütmek için tıklayın"
        onClick={() => onPreview(logoUrl)}
      >
        <img src={logoUrl} alt="" loading="lazy" onError={() => setFailed(true)} />
      </button>
    )
  }

  if (size === 'lg') {
    return (
      <span className="admin-avatar admin-avatar-placeholder" data-role={role} data-size={size} aria-hidden="true">
        <GalleryIcon />
        <span className="admin-avatar-note">{failed ? 'Görsel yüklenemedi' : 'Logo yok'}</span>
      </span>
    )
  }

  return (
    <span className="admin-avatar" data-role={role} aria-hidden="true">
      {initial}
    </span>
  )
}

function GalleryIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="3.2"
        y="5"
        width="17.6"
        height="14"
        rx="2.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <circle cx="8.4" cy="9.8" r="1.5" fill="currentColor" />
      <path
        d="m4.4 17 4.6-4.4 3.4 3.1 2.8-2.4 4.4 3.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function SearchIcon() {
  return (
    <svg
      className="admin-search-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="11" cy="11" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="m16 16 4.4 4.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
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
