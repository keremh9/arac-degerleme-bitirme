// İlanlar vitrini — sol filtre kenar çubuğu.
//
// Masaüstünde (≥1200px) vitrinin solunda sabit 260–280px'lik sütun olarak
// durur; dar ekranlarda "Filtreler" düğmesiyle açılıp kapanan bir panele
// dönüşür (bkz. app.css → `.listings-layout`).
//
// En üstte katalogdaki mevcut hiyerarşi vardır: **Marka → Model → Paket**.
// Değerleme sihirbazı ve ilan formuyla **aynı kaynak** (GET /catalog) ve
// aynı alanlar kullanılır; ayrı bir "seri" alanı yoktur — paket listesi
// "1.6 TDI Comfortline" gibi donanım adlarından oluşur ve ilanın
// `equipment` alanıyla birebir eşleşir.
//
// Filtreler **taslak** olarak tutulur: yazarken istek atılmaz, "Filtrele"
// düğmesi (veya formun Enter'ı) uygulanmış filtreleri üst bileşene iletir.
// "Temizle" tüm taslağı sıfırlar ve uygular.

import { useEffect, useMemo, useState } from 'react'

import { catalogApi } from '../api/client'
import type { CatalogOption } from '../api/types'
import { DEFAULT_LISTING_FILTERS } from '../lib/listingFilters'
import type { DamageChoice, ListingFilters } from '../lib/listingFilters'
import { digitsOnly, formatKm, formatPriceInput } from '../lib/format'
import { YEAR_MAX, YEAR_MIN } from '../lib/validators'

export interface ListingFilterSidebarProps {
  /** Uygulanmış (sunucuya giden) filtreler. */
  filters: ListingFilters
  /** "Filtrele" veya "Temizle": yeni filtreler uygulanır. */
  onApply: (next: ListingFilters) => void
  /** "İlanlarım" modunda katalog/fiyat filtreleri anlamsızdır; gizlenir. */
  mineOnly: boolean
  /** Dar ekranda panel açık mı? */
  open: boolean
  /** Panelin benzersiz kimliği (aria-controls). */
  id?: string
}

interface Options {
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: CatalogOption[]
  error: string | null
}

const IDLE: Options = { status: 'idle', items: [], error: null }

// Sayısal aralık doğrulaması: iki uç da doluysa min ≤ max olmalı.
function invalidRange(min: string, max: string): boolean {
  const a = digitsOnly(min)
  const b = digitsOnly(max)
  return Boolean(a && b && Number(a) > Number(b))
}

function yearValue(text: string): string {
  return digitsOnly(text).slice(0, 4)
}

export function ListingFilterSidebar({
  filters,
  onApply,
  mineOnly,
  open,
  id = 'ilan-filtre-paneli',
}: ListingFilterSidebarProps) {
  // --- Taslak -------------------------------------------------------------
  const [draft, setDraft] = useState<ListingFilters>(filters)

  // Uygulanmış filtre dışarıdan değişince (galeri filtresi, "İlanlarım",
  // yayın sonrası sıfırlama) taslak ona eşitlenir.
  useEffect(() => {
    setDraft(filters)
  }, [filters])

  const [rangeError, setRangeError] = useState<string | null>(null)

  const patch = (changes: Partial<ListingFilters>) => {
    setDraft((current) => ({ ...current, ...changes }))
    setRangeError(null)
  }

  // --- Katalog: Marka → Model → Paket -------------------------------------
  const [brands, setBrands] = useState<Options>({ ...IDLE, status: 'loading' })
  const [models, setModels] = useState<Options>(IDLE)
  const [packages, setPackages] = useState<Options>(IDLE)

  useEffect(() => {
    const controller = new AbortController()
    catalogApi
      .list({ seviye: 'marka' }, controller.signal)
      .then((data) => setBrands({ status: 'ready', items: data.secenekler, error: null }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setBrands({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Markalar yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    setModels(IDLE)
    if (!draft.brand) return
    const controller = new AbortController()
    setModels({ status: 'loading', items: [], error: null })
    catalogApi
      .list({ seviye: 'model', marka: draft.brand }, controller.signal)
      .then((data) => setModels({ status: 'ready', items: data.secenekler, error: null }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setModels({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Modeller yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [draft.brand])

  // Paketler yıl sorulmadan istenir: `GET /catalog?seviye=paket&marka&model`
  // marka-modelin tüm yıllardaki paketlerini birleştirir.
  useEffect(() => {
    setPackages(IDLE)
    if (!draft.brand || !draft.model) return
    const controller = new AbortController()
    setPackages({ status: 'loading', items: [], error: null })
    catalogApi
      .list({ seviye: 'paket', marka: draft.brand, model: draft.model }, controller.signal)
      .then((data) => setPackages({ status: 'ready', items: data.secenekler, error: null }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setPackages({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Paketler yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [draft.brand, draft.model])

  const catalogError =
    brands.status === 'error'
      ? brands.error
      : models.status === 'error'
        ? models.error
        : packages.status === 'error'
          ? packages.error
          : null

  // --- Uygula / Temizle ---------------------------------------------------
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (invalidRange(draft.minPrice, draft.maxPrice)) {
      setRangeError('Fiyat aralığında en düşük değer en yüksekten büyük olamaz.')
      return
    }
    if (invalidRange(draft.minYear, draft.maxYear)) {
      setRangeError('Yıl aralığında en düşük değer en yüksekten büyük olamaz.')
      return
    }
    if (invalidRange(draft.minKm, draft.maxKm)) {
      setRangeError('Kilometre aralığında en düşük değer en yüksekten büyük olamaz.')
      return
    }
    // Sıralama filtre panelinin dışında; o anki değeri korunur.
    onApply({ ...draft, sort: filters.sort })
  }

  const clear = () => {
    setRangeError(null)
    setDraft({ ...DEFAULT_LISTING_FILTERS, sort: filters.sort })
    onApply({ ...DEFAULT_LISTING_FILTERS, sort: filters.sort })
  }

  const damageChoices: { value: DamageChoice; label: string }[] = useMemo(
    () => [
      { value: '', label: 'Tümü' },
      { value: 'clear', label: 'Ağır Hasarsız' },
      { value: 'recorded', label: 'Ağır Hasar Kayıtlı' },
    ],
    [],
  )

  return (
    <aside
      className="filter-sidebar card"
      id={id}
      aria-label="İlan filtreleri"
      data-open={open ? 'true' : 'false'}
    >
      <form className="filter-form" onSubmit={submit} noValidate>
        <div className="filter-head">
          <h2 className="filter-title">Filtreler</h2>
          {!mineOnly && filters.dealer ? (
            <p className="filter-dealer-note">
              Galeri: <strong>{filters.dealer}</strong>
            </p>
          ) : null}
        </div>

        {mineOnly ? (
          <p className="filter-empty-note">
            Kendi ilanlarınız listeleniyor. Arama filtreleri yalnızca tüm ilanlarda
            kullanılabilir.
          </p>
        ) : (
          <>
            {/* --- Marka → Model → Paket (katalog hiyerarşisi) ------------- */}
            <fieldset className="filter-group">
              <legend className="filter-legend">Araç</legend>

              <div className="field">
                <label htmlFor="filtre-marka">Marka</label>
                <select
                  id="filtre-marka"
                  className="input select"
                  value={draft.brand}
                  disabled={brands.status !== 'ready'}
                  onChange={(event) =>
                    // Marka değişince bağımlı alt seçimler sıfırlanır.
                    patch({ brand: event.target.value, model: '', pkg: '' })
                  }
                >
                  <option value="">Tüm markalar</option>
                  {brands.items.map((option) => (
                    <option key={option.ad} value={option.ad}>
                      {option.ad}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="filtre-model">Model</label>
                <select
                  id="filtre-model"
                  className="input select"
                  value={draft.model}
                  disabled={!draft.brand || models.status !== 'ready'}
                  onChange={(event) =>
                    patch({ model: event.target.value, pkg: '' })
                  }
                >
                  <option value="">Tüm modeller</option>
                  {models.items.map((option) => (
                    <option key={option.ad} value={option.ad}>
                      {option.ad}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="filtre-paket">Paket / Donanım</label>
                <select
                  id="filtre-paket"
                  className="input select"
                  value={draft.pkg}
                  disabled={!draft.model || packages.status !== 'ready'}
                  onChange={(event) => patch({ pkg: event.target.value })}
                >
                  <option value="">Tüm paketler</option>
                  {packages.items.map((option) => (
                    <option key={option.ad} value={option.ad}>
                      {option.ad}
                    </option>
                  ))}
                </select>
              </div>

              {catalogError ? (
                <p className="form-error" role="alert">
                  {catalogError}
                </p>
              ) : null}
            </fieldset>

            {/* --- Fiyat ---------------------------------------------------- */}
            <fieldset className="filter-group">
              <legend className="filter-legend">Fiyat Aralığı (₺)</legend>
              <div className="filter-range">
                <div className="field">
                  <label htmlFor="filtre-min-fiyat">Min</label>
                  <input
                    id="filtre-min-fiyat"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={draft.minPrice}
                    autoComplete="off"
                    onChange={(event) =>
                      patch({ minPrice: formatPriceInput(event.target.value) })
                    }
                  />
                </div>
                <span className="filter-range-sep" aria-hidden="true">
                  –
                </span>
                <div className="field">
                  <label htmlFor="filtre-max-fiyat">Max</label>
                  <input
                    id="filtre-max-fiyat"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="Sınırsız"
                    value={draft.maxPrice}
                    autoComplete="off"
                    onChange={(event) =>
                      patch({ maxPrice: formatPriceInput(event.target.value) })
                    }
                  />
                </div>
              </div>
            </fieldset>

            {/* --- Yıl ------------------------------------------------------ */}
            <fieldset className="filter-group">
              <legend className="filter-legend">Yıl Aralığı</legend>
              <div className="filter-range">
                <div className="field">
                  <label htmlFor="filtre-min-yil">Min</label>
                  <input
                    id="filtre-min-yil"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="2010"
                    value={draft.minYear}
                    maxLength={4}
                    autoComplete="off"
                    onChange={(event) => patch({ minYear: yearValue(event.target.value) })}
                  />
                </div>
                <span className="filter-range-sep" aria-hidden="true">
                  –
                </span>
                <div className="field">
                  <label htmlFor="filtre-max-yil">Max</label>
                  <input
                    id="filtre-max-yil"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="2026"
                    value={draft.maxYear}
                    maxLength={4}
                    autoComplete="off"
                    onChange={(event) => patch({ maxYear: yearValue(event.target.value) })}
                  />
                </div>
              </div>
              <span
                className="field-feedback"
                data-tone={
                  (draft.minYear && Number(draft.minYear) < YEAR_MIN) ||
                  (draft.maxYear && Number(draft.maxYear) > YEAR_MAX)
                    ? 'warn'
                    : undefined
                }
              >
                {(draft.minYear && Number(draft.minYear) < YEAR_MIN) ||
                (draft.maxYear && Number(draft.maxYear) > YEAR_MAX)
                  ? `Yıl ${YEAR_MIN}–${YEAR_MAX} aralığında olmalı.`
                  : `${YEAR_MIN}–${YEAR_MAX} arası`}
              </span>
            </fieldset>

            {/* --- Kilometre ------------------------------------------------ */}
            <fieldset className="filter-group">
              <legend className="filter-legend">Kilometre</legend>
              <div className="filter-range">
                <div className="field">
                  <label htmlFor="filtre-min-km">Min</label>
                  <input
                    id="filtre-min-km"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="0 km"
                    value={draft.minKm}
                    autoComplete="off"
                    onChange={(event) =>
                      patch({ minKm: formatPriceInput(event.target.value) })
                    }
                  />
                </div>
                <span className="filter-range-sep" aria-hidden="true">
                  –
                </span>
                <div className="field">
                  <label htmlFor="filtre-max-km">Max</label>
                  <input
                    id="filtre-max-km"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="400.000 km"
                    value={draft.maxKm}
                    autoComplete="off"
                    onChange={(event) =>
                      patch({ maxKm: formatPriceInput(event.target.value) })
                    }
                  />
                </div>
              </div>
              {draft.minKm || draft.maxKm ? (
                <span className="field-help num">
                  {draft.minKm ? formatKm(Number(digitsOnly(draft.minKm))) : '0 km'} –{' '}
                  {draft.maxKm ? formatKm(Number(digitsOnly(draft.maxKm))) : 'sınırsız'}
                </span>
              ) : null}
            </fieldset>

            {/* --- Ağır hasar --------------------------------------------------- */}
            <fieldset className="filter-group">
              <legend className="filter-legend">Ağır Hasar Durumu</legend>
              <div className="field">
                <label htmlFor="filtre-hasar" className="visually-hidden">
                  Ağır hasar durumu
                </label>
                <select
                  id="filtre-hasar"
                  className="input select"
                  value={draft.damage}
                  onChange={(event) =>
                    patch({ damage: event.target.value as DamageChoice })
                  }
                >
                  {damageChoices.map((choice) => (
                    <option key={choice.value || 'all'} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </div>
            </fieldset>

            {/* --- Sadece onaylı galeriler ----------------------------------- */}
            <label className="check-row filter-check" htmlFor="filtre-galeri">
              <input
                id="filtre-galeri"
                type="checkbox"
                checked={draft.onlyDealers}
                onChange={(event) => patch({ onlyDealers: event.target.checked })}
              />
              <span>Sadece Onaylı Galeriler</span>
            </label>
          </>
        )}

        {rangeError ? (
          <p className="form-error" role="alert">
            {rangeError}
          </p>
        ) : null}

        <div className="filter-actions">
          <button type="submit" className="btn btn-primary btn-sm">
            Filtrele
          </button>
          <button type="button" className="btn btn-sm" onClick={clear}>
            Temizle
          </button>
        </div>
      </form>
    </aside>
  )
}
