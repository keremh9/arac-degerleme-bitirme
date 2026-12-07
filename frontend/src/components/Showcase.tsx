// Ana sayfa: ilan vitrini.
//
// Solda sabit marka menüsü (ilan sayılarıyla) ve fırsat filtresi, sağda ilan
// ızgarası. Arama üst çubuktan gelir. Hiçbir durumda sayfa alt alta yığılmaz:
// bu görünüm yalnızca ilan listesine ayrılmıştır.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { listingsApi, savedApi } from '../api/endpoints'
import type { ListingDetail, ListingWithMeta } from '../api/types'
import { formatCount } from '../lib/format'
import { useSession } from '../state/session'
import { ListingCard } from './ListingCard'
import { ReasonDrawer } from './ReasonDrawer'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

export interface ShowcaseProps {
  search: string
  onRequireAuth: (afterLogin: () => void, reason: string) => void
  onSavedChange: (delta: number) => void
  compareIds: number[]
  onToggleCompare: (listing: ListingWithMeta) => void
  refreshKey: number
}

export function Showcase({
  search,
  onRequireAuth,
  onSavedChange,
  compareIds,
  onToggleCompare,
  refreshKey,
}: ShowcaseProps) {
  const { user } = useSession()
  const [listings, setListings] = useState<ListingWithMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [brandFilter, setBrandFilter] = useState<string | null>(null)
  const [dealsOnly, setDealsOnly] = useState(false)
  const [yearFrom, setYearFrom] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [savingId, setSavingId] = useState<number | null>(null)

  const [reasonFor, setReasonFor] = useState<ListingWithMeta | null>(null)
  const [detail, setDetail] = useState<ListingDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null)
    try {
      const response = await listingsApi.list({ limit: 200 }, signal)
      setListings(response)
    } catch (caught) {
      if (isAbortError(caught)) return
      setListings([])
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'İlanlar yüklenemedi. Arka ucun çalıştığını kontrol edip yeniden deneyin.',
      )
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load, refreshKey, user?.id])

  // --- Marka sayacı -------------------------------------------------------
  // Sayaçlar fırsat filtresinden bağımsızdır: filtrenin kendisi değişince
  // kullanıcı diğer markalarda kaç ilan kaldığını görebilsin.
  const brandCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const listing of listings ?? []) {
      counts.set(listing.brand, (counts.get(listing.brand) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
  }, [listings])

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('tr-TR')
    const from = Number(yearFrom)
    const price = Number(maxPrice)

    return (listings ?? []).filter((listing) => {
      if (dealsOnly && !listing.is_deal) return false
      if (brandFilter && listing.brand !== brandFilter) return false
      if (yearFrom && Number.isFinite(from) && listing.model_year < from) return false
      if (maxPrice && Number.isFinite(price) && listing.asking_price > price) return false
      if (!term) return true
      const haystack = [listing.brand, listing.model, listing.city, listing.title]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('tr-TR')
      return haystack.includes(term)
    })
  }, [listings, search, dealsOnly, brandFilter, yearFrom, maxPrice])

  // --- Gerekçe çekmecesi --------------------------------------------------
  const detailCache = useRef<Record<number, ListingDetail>>({})

  const openReason = useCallback(
    (listing: ListingWithMeta) => {
      setReasonFor(listing)
      setDetailError(null)
      const cached = detailCache.current[listing.id]
      if (cached) {
        setDetail(cached)
        return
      }
      setDetail(null)
    },
    [],
  )

  const closeReason = useCallback(() => setReasonFor(null), [])

  useEffect(() => {
    if (!reasonFor) return
    const cached = detailCache.current[reasonFor.id]
    if (cached) {
      setDetail(cached)
      return
    }

    const controller = new AbortController()
    setDetailLoading(true)
    setDetailError(null)
    listingsApi
      .detail(reasonFor.id, controller.signal)
      .then((response) => {
        detailCache.current[reasonFor.id] = response
        setDetail(response)
        setDetailLoading(false)
      })
      .catch((caught) => {
        if (isAbortError(caught)) return
        setDetailError(
          caught instanceof ApiError
            ? caught.message
            : 'Fırsat gerekçesi yüklenemedi. Yeniden deneyin.',
        )
        setDetailLoading(false)
      })

    return () => controller.abort()
  }, [reasonFor])

  // --- Kaydet -------------------------------------------------------------
  const toggleSave = useCallback(
    (listing: ListingWithMeta) => {
      const perform = async () => {
        setSavingId(listing.id)
        try {
          if (listing.is_saved) {
            await savedApi.remove(listing.id)
          } else {
            await savedApi.save(listing.id)
          }
          setListings((current) =>
            current
              ? current.map((item) =>
                  item.id === listing.id ? { ...item, is_saved: !item.is_saved } : item,
                )
              : current,
          )
          onSavedChange(listing.is_saved ? -1 : 1)
        } catch (caught) {
          setError(
            caught instanceof ApiError
              ? caught.message
              : 'Kaydetme işlemi tamamlanamadı. Yeniden deneyin.',
          )
        } finally {
          setSavingId(null)
        }
      }

      if (!user) {
        onRequireAuth(perform, 'İlanı kaydetmek için giriş yapın. Liste yerinde kalır.')
        return
      }
      void perform()
    },
    [user, onRequireAuth, onSavedChange],
  )

  const resetFilters = useCallback(() => {
    setBrandFilter(null)
    setDealsOnly(false)
    setYearFrom('')
    setMaxPrice('')
  }, [])

  const filtersActive = dealsOnly || brandFilter !== null || yearFrom !== '' || maxPrice !== ''

  return (
    <div className="shell showcase">
      <aside className="filters" aria-label="İlan filtreleri">
        <button
          type="button"
          className="deal-filter"
          onClick={() => setDealsOnly((value) => !value)}
          aria-pressed={dealsOnly}
          data-on={dealsOnly}
        >
          <span className="deal-filter-dot" aria-hidden="true" />
          Sadece Fırsat Araçları
          <span className="deal-filter-sub">%10+ piyasa altı</span>
        </button>

        <section className="filter-block" aria-labelledby="filter-brands">
          <h2 id="filter-brands" className="filter-title">
            Araba Markaları
          </h2>
          {listings === null ? (
            <SkeletonRows rows={6} label="Markalar yükleniyor" />
          ) : (
            <ul className="brand-list">
              <li>
                <button
                  type="button"
                  className="brand-item"
                  data-selected={brandFilter === null}
                  onClick={() => setBrandFilter(null)}
                >
                  <span>Tümü</span>
                  <span className="num brand-count">{listings.length}</span>
                </button>
              </li>
              {brandCounts.map(([brand, count]) => (
                <li key={brand}>
                  <button
                    type="button"
                    className="brand-item"
                    data-selected={brandFilter === brand}
                    onClick={() => setBrandFilter(brandFilter === brand ? null : brand)}
                  >
                    <span>{brand}</span>
                    <span className="num brand-count">{count}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="filter-block" aria-labelledby="filter-basic">
          <h2 id="filter-basic" className="filter-title">
            Yıl ve fiyat
          </h2>
          <div className="filter-field">
            <label htmlFor="filter-year">En düşük model yılı</label>
            <input
              id="filter-year"
              className="input"
              inputMode="numeric"
              value={yearFrom}
              onChange={(event) => setYearFrom(event.target.value)}
              placeholder="Örn. 2018"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="filter-price">En yüksek fiyat (TL)</label>
            <input
              id="filter-price"
              className="input"
              inputMode="numeric"
              value={maxPrice}
              onChange={(event) => setMaxPrice(event.target.value)}
              placeholder="Örn. 1200000"
            />
          </div>
          {filtersActive ? (
            <button type="button" className="link-btn filter-reset" onClick={resetFilters}>
              Filtreleri temizle
            </button>
          ) : null}
        </section>
      </aside>

      <section className="showcase-main" aria-labelledby="showcase-title">
        <div className="showcase-head">
          <div>
            <h1 id="showcase-title">İlan vitrini</h1>
            <p className="showcase-note">
              {listings === null
                ? 'İlanlar yükleniyor…'
                : `${formatCount(visible.length, 'ilan', 'ilan')} gösteriliyor` +
                  (dealsOnly ? ' · yalnızca fırsatlar' : '') +
                  (search.trim() ? ' · “' + search.trim() + '” araması' : '')}
            </p>
          </div>
          {dealsOnly ? <span className="tag tag-deal">Fırsat filtresi açık</span> : null}
        </div>

        {error ? (
          <ErrorState
            title="İlan listesi getirilemedi"
            action={
              <button type="button" className="btn btn-sm" onClick={() => void load()}>
                Yeniden dene
              </button>
            }
          >
            {error}
          </ErrorState>
        ) : listings === null ? (
          <SkeletonRows rows={6} label="İlanlar yükleniyor" />
        ) : visible.length === 0 ? (
          <EmptyState
            title="Bu filtrelerle ilan bulunamadı"
            action={
              <button type="button" className="btn btn-sm" onClick={resetFilters}>
                Filtreleri temizle
              </button>
            }
          >
            Marka, yıl veya fiyat aralığını genişletmeyi deneyin.
          </EmptyState>
        ) : (
          <div className="listing-grid">
            {visible.map((listing) => (
              <ListingCard
                key={listing.id}
                listing={listing}
                inCompare={compareIds.includes(listing.id)}
                saving={savingId === listing.id}
                onOpenReason={openReason}
                onToggleSave={toggleSave}
                onToggleCompare={onToggleCompare}
              />
            ))}
          </div>
        )}
      </section>

      <ReasonDrawer
        listing={reasonFor}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onClose={closeReason}
      />
    </div>
  )
}
