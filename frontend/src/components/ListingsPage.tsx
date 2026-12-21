// İlanlar vitrini (#/ilanlar).
//
// Vitrin herkese açıktır: gerçek kullanıcıların yüklediği ilanlar **4 sütunlu
// kompakt** ızgarada listelenir (bkz. ListingCard). Hiç ilan yoksa sahte veri
// gösterilmez; kurumsal bir boş durum kartı ve "İlk İlanı Oluştur" düğmesi
// çıkar.
//
// Faz 3 değişiklikleri:
//   * Kartlarda "Kaydet" düğmesi **yoktur**; kaydetme yalnızca ilan detayında.
//   * Düzenle / Sil ikonları yalnızca ilan sahibine veya admin'e görünür.
//
// Faz 5.2 — sol filtre sütunu (bkz. ListingFilterSidebar):
//   * Masaüstünde (≥1200px) vitrin iki kolonludur: solda 272px sabit filtre
//     kenar çubuğu, sağda 4 sütunlu ilan ızgarası.
//   * Dar ekranda filtre sütunu gizlenir; "Filtreler" düğmesiyle açılan bir
//     panel (drawer) olarak görünür. Seçili filtre sayısı düğmede rozet olur.
//   * Sağ üstte sonuç sayacı ve sıralama (En Yeni / Fiyat Artan / Fiyat
//     Azalan / Km En Düşük) yer alır. Sıralama değişince hemen uygulanır.
//   * Filtreler `App` düzeyinde saklanır; detaydan dönüşte korunur.
//
// Satıcı gizliliği: kartlarda maskelenmiş ad ("Kerem H.") veya onaylı
// galeride ticari ünvan görünür; e-posta ve tam soyad hiçbir yerde yazılmaz
// (sunucu da göndermez).

import { useCallback, useEffect, useState } from 'react'

import { ApiError, listingsApi } from '../api/client'
import type { ListingSort, ListingWithMeta, Role } from '../api/types'
import { activeFilterCount, filtersToQuery } from '../lib/listingFilters'
import type { ListingFilters } from '../lib/listingFilters'
import { formatCount, formatPriceNumber } from '../lib/format'
import { digitsOnly } from '../lib/format'
import { EmptyState, ErrorState, ListingSkeletonGrid } from './ui'
import { ListingCard } from './ListingCard'
import { ListingFilterSidebar } from './ListingFilterSidebar'

export interface ListingsPageProps {
  /** Giriş yapmış kullanıcının kimliği; ziyaretçide null. */
  userId: number | null
  /** Giriş yapan kullanıcının rolü (Düzenle/Sil görünürlüğü için). */
  userRole?: Role | null
  /** Giriş yoksa işlem için üyelik penceresi açılır. */
  onRequireAuth: () => void
  onCreateListing: () => void
  /** Yalnızca kendi ilanlarını gösterme modu ("İlanlarım"). */
  mineOnly: boolean
  onToggleMine: () => void
  /** Uygulanmış filtreler (App düzeyinde saklanır). */
  filters: ListingFilters
  onFiltersChange: (next: ListingFilters) => void
  /** Galeri filtresini kaldır (araç çubuğundaki "Galeri: X ✕" çipi). */
  onClearDealer: () => void
  /** Liste yenilenmesini tetiklemek için dış sayaç (ilan yayımlandığında). */
  refreshKey: number
  /** Karta tıklandığında: tam sayfa ilan detayına gider (#/ilan/<id>). */
  onOpenListing: (listingId: number) => void
  /** Düzenle ikonu: ilan verme sayfasına o ilanla gider. */
  onEditListing?: (listingId: number) => void
  /** Karttaki onaylı galeri adına tıklama: yalnızca o galeri listelenir. */
  onBrowseDealer?: (dealerName: string) => void
}

const SORT_OPTIONS: { value: ListingSort; label: string }[] = [
  { value: 'newest', label: 'En Yeni' },
  { value: 'price_asc', label: 'Fiyat Artan' },
  { value: 'price_desc', label: 'Fiyat Azalan' },
  { value: 'km_asc', label: 'Km En Düşük' },
]

export function ListingsPage({
  userId,
  userRole = null,
  onRequireAuth,
  onCreateListing,
  mineOnly,
  onToggleMine,
  filters,
  onFiltersChange,
  onClearDealer,
  refreshKey,
  onOpenListing,
  onEditListing,
  onBrowseDealer,
}: ListingsPageProps) {
  const [items, setItems] = useState<ListingWithMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // Dar ekranda filtre paneli açık mı? Masaüstünde CSS her zaman gösterir.
  const [panelOpen, setPanelOpen] = useState(false)

  const isAdmin = userRole === 'admin'

  // Sorgu nesnesi: filtreler veya mod değişmedikçe kimliği değişmez; efekt
  // yalnızca gerçek bir değişiklikte yeniden istek atar.
  const queryKey = JSON.stringify(filtersToQuery(filters, mineOnly))
  const filterCount = mineOnly ? 0 : activeFilterCount(filters)

  // --- Liste --------------------------------------------------------------
  useEffect(() => {
    // "İlanlarım" yalnızca giriş yapmış kullanıcı için anlamlıdır.
    if (mineOnly && userId === null) {
      onRequireAuth()
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError(null)

    const query = JSON.parse(queryKey) as ReturnType<typeof filtersToQuery>
    listingsApi
      .list(query, controller.signal)
      .then((data) => {
        setItems(data)
        setLoading(false)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        setError(caught instanceof Error ? caught.message : 'İlanlar yüklenemedi.')
        setLoading(false)
      })

    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, refreshKey, retry, userId])

  const reload = useCallback(() => setRetry((value) => value + 1), [])

  // --- Sil ----------------------------------------------------------------
  const remove = useCallback(
    async (listing: ListingWithMeta) => {
      const confirmed = window.confirm(
        `“${listing.title ?? `${listing.brand} ${listing.model}`}” ilanı kalıcı olarak silinecek. Onaylıyor musunuz?`,
      )
      if (!confirmed) return

      setBusyId(listing.id)
      setActionError(null)
      try {
        await listingsApi.remove(listing.id)
        setItems((current) => (current ? current.filter((item) => item.id !== listing.id) : current))
      } catch (caught) {
        setActionError(
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : 'İlan silinemedi.',
        )
      } finally {
        setBusyId(null)
      }
    },
    [],
  )

  const setSort = (sort: ListingSort) => onFiltersChange({ ...filters, sort })

  /**
   * Tüm vitrin filtrelerini sıfırlar (sıralama korunur).
   *
   * "Temizle" çipi ve boş durumdaki "Filtreleri Temizle" düğmesi aynı
   * işlevi paylaşır; galeri filtresi App düzeyinde ayrı tutulduğu için
   * `onClearDealer` da çağrılır.
   */
  const clearAllFilters = useCallback(() => {
    onClearDealer()
    onFiltersChange({
      brand: '',
      model: '',
      pkg: '',
      minPrice: '',
      maxPrice: '',
      minYear: '',
      maxYear: '',
      minKm: '',
      maxKm: '',
      damage: '',
      onlyDealers: false,
      dealer: '',
      sort: filters.sort,
    })
  }, [filters.sort, onClearDealer, onFiltersChange])

  // Aktif filtre özeti: araç çubuğunun altında "Etiket ×" çipleri + "Temizle".
  // Her çip yalnızca kendi filtresini kaldırır; "Temizle" hepsini sıfırlar.
  const chips: { key: string; label: string; onRemove: () => void }[] = []
  if (!mineOnly) {
    if (filters.dealer) {
      chips.push({
        key: 'dealer',
        label: `Galeri: ${filters.dealer}`,
        onRemove: onClearDealer,
      })
    }
    if (filters.brand) {
      chips.push({
        key: 'brand',
        label: filters.brand,
        onRemove: () => onFiltersChange({ ...filters, brand: '', model: '', pkg: '' }),
      })
    }
    if (filters.model) {
      chips.push({
        key: 'model',
        label: filters.model,
        onRemove: () => onFiltersChange({ ...filters, model: '', pkg: '' }),
      })
    }
    if (filters.pkg) {
      chips.push({
        key: 'pkg',
        label: filters.pkg,
        onRemove: () => onFiltersChange({ ...filters, pkg: '' }),
      })
    }
    if (filters.minPrice || filters.maxPrice) {
      const min = filters.minPrice ? formatPriceNumber(Number(digitsOnly(filters.minPrice))) : '0'
      const max = filters.maxPrice
        ? formatPriceNumber(Number(digitsOnly(filters.maxPrice)))
        : 'Sınırsız'
      chips.push({
        key: 'price',
        label: `${min} – ${max} TL`,
        onRemove: () => onFiltersChange({ ...filters, minPrice: '', maxPrice: '' }),
      })
    }
    if (filters.minYear || filters.maxYear) {
      chips.push({
        key: 'year',
        label: `${filters.minYear || '1990'} – ${filters.maxYear || '2027'}`,
        onRemove: () => onFiltersChange({ ...filters, minYear: '', maxYear: '' }),
      })
    }
    if (filters.minKm || filters.maxKm) {
      const min = filters.minKm ? formatCount(Number(digitsOnly(filters.minKm))) : '0'
      const max = filters.maxKm ? formatCount(Number(digitsOnly(filters.maxKm))) : 'Sınırsız'
      chips.push({
        key: 'km',
        label: `${min} – ${max} km`,
        onRemove: () => onFiltersChange({ ...filters, minKm: '', maxKm: '' }),
      })
    }
    if (filters.damage) {
      chips.push({
        key: 'damage',
        label: filters.damage === 'clear' ? 'Ağır Hasarsız' : 'Ağır Hasar Kayıtlı',
        onRemove: () => onFiltersChange({ ...filters, damage: '' }),
      })
    }
    if (filters.onlyDealers) {
      chips.push({
        key: 'onlyDealers',
        label: 'Onaylı Galeriler',
        onRemove: () => onFiltersChange({ ...filters, onlyDealers: false }),
      })
    }
  }

  const hasActiveFilters = filterCount > 0

  const emptyTitle = mineOnly
    ? 'Henüz ilanınız yok'
    : hasActiveFilters
      ? 'Bu filtrelerle eşleşen ilan yok'
      : 'Henüz yayımlanmış ilan yok'

  return (
    <div className="shell listings-page">
      <div className="page-head">
        <div>
          <h1>{mineOnly ? 'İlanlarım' : 'İlanlar'}</h1>
          <p>
            {mineOnly
              ? 'Yayımladığınız ilanlar. Bir ilanı düzenleyebilir, silebilir veya detayını açabilirsiniz.'
              : 'Satıcıların yayımladığı gerçek araç ilanları. Sol taraftaki filtrelerle daraltın, karta tıklayarak detaylara ve 2026 gider özetine ulaşın.'}
          </p>
        </div>

        <div className="page-head-actions">
          {userId !== null ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onToggleMine}
              aria-pressed={mineOnly}
            >
              {mineOnly ? 'Tüm İlanlar' : 'İlanlarım'}
            </button>
          ) : null}
          <button type="button" className="btn btn-primary btn-sm" onClick={onCreateListing}>
            İlan Ver
          </button>
        </div>
      </div>

      {actionError ? (
        <div className="notice notice-warn" role="alert">
          <span className="notice-icon" aria-hidden="true">
            !
          </span>
          <span>{actionError}</span>
        </div>
      ) : null}

      <div className="listings-layout">
        {/* --- Sol: filtre kenar çubuğu (dar ekranda açılır panel) -------- */}
        <ListingFilterSidebar
          filters={filters}
          onApply={(next) => {
            onFiltersChange(next)
            // Mobil panel: uygulanınca kapanır ki sonuçlar hemen görünsün.
            setPanelOpen(false)
          }}
          mineOnly={mineOnly}
          open={panelOpen}
          id="ilan-filtre-paneli"
        />

        <section className="listings-results" aria-label="İlan sonuçları">
          {/* --- Araç çubuğu: mobil filtre düğmesi + sayaç + sıralama ------- */}
          <div className="listings-toolbar">
            {!mineOnly ? (
              <button
                type="button"
                className="btn btn-sm listings-filter-toggle"
                aria-expanded={panelOpen}
                aria-controls="ilan-filtre-paneli"
                onClick={() => setPanelOpen((value) => !value)}
              >
                {panelOpen ? 'Filtreleri Kapat' : 'Filtreler'}
                {filterCount > 0 ? (
                  <span className="filter-count-badge num">{filterCount}</span>
                ) : null}
              </button>
            ) : (
              <span className="listings-toolbar-spacer" />
            )}

            <div className="listings-toolbar-right">
              <span className="listings-count num" role="status" aria-live="polite">
                {loading
                  ? 'Yükleniyor…'
                  : items
                    ? `${formatCount(items.length)} ilan bulundu`
                    : '—'}
              </span>
              <label className="listings-sort" htmlFor="ilan-siralama">
                <span className="listings-sort-label">Sırala</span>
                <select
                  id="ilan-siralama"
                  className="input select input-sm"
                  value={filters.sort}
                  onChange={(event) => setSort(event.target.value as ListingSort)}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* --- Seçili filtre çipleri ------------------------------------- */}
          {chips.length > 0 ? (
            <div className="listings-chips" aria-label="Seçili filtreler">
              {chips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="filter-chip"
                  onClick={chip.onRemove}
                  aria-label={`${chip.label} filtresini kaldır`}
                >
                  <span>{chip.label}</span>
                  <span aria-hidden="true">✕</span>
                </button>
              ))}
              {/* Hepsi birden: erişilebilir ad "Tüm filtreleri temizle" ki
                  filtre panelindeki "Temizle" düğmesiyle karışmasın. */}
              <button
                type="button"
                className="filter-chip filter-chip-clear"
                onClick={clearAllFilters}
                aria-label="Tüm filtreleri temizle"
              >
                Temizle
              </button>
            </div>
          ) : null}

          {loading ? (
            <ListingSkeletonGrid count={8} />
          ) : error ? (
            <ErrorState
              title="İlanlar yüklenemedi"
              action={
                <button type="button" className="btn btn-primary" onClick={reload}>
                  Yeniden Dene
                </button>
              }
            >
              {error}
            </ErrorState>
          ) : items && items.length === 0 ? (
            <EmptyState
              title={emptyTitle}
              action={
                hasActiveFilters ? (
                  <button type="button" className="btn btn-primary" onClick={clearAllFilters}>
                    Filtreleri Temizle
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={onCreateListing}>
                    İlk İlanı Oluştur
                  </button>
                )
              }
            >
              {mineOnly
                ? 'İlk ilanınızı oluşturduğunuzda burada listelenecek.'
                : hasActiveFilters
                  ? 'Filtreleri gevşetmeyi veya temizlemeyi deneyin.'
                  : 'Vitrin gerçek satıcı ilanlarıyla dolar. İlk ilanı siz oluşturun: aracınızı katalogdan seçin, fiyatınızı yazın ve fotoğraflarınızı ekleyin.'}
            </EmptyState>
          ) : (
            <div className="listing-grid">
              {items?.map((listing) => (
                <ListingCard
                  key={listing.id}
                  listing={listing}
                  isOwner={userId !== null && listing.owner_id === userId}
                  isAdmin={isAdmin}
                  busy={busyId === listing.id}
                  onOpen={() => onOpenListing(listing.id)}
                  onEdit={onEditListing ? () => onEditListing(listing.id) : undefined}
                  onRemove={() => remove(listing)}
                  onBrowseDealer={mineOnly ? undefined : onBrowseDealer}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
