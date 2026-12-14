// Sayfa 2 — Araç Seçim Sayfası (Oto360 kolon yapısı)
//
// Serbest metin yazımı yoktur: kullanıcı yalnızca katalogdan seçer.
// Yan yana dört kolon: Marka → Model → Yıl → Paket. Üstte breadcrumb.
// Kayıt sayısı 5'in altındaki seçenekler gri ve yıldızlı gösterilir; böyle
// bir paket seçilirse altta uyarı çıkar. Paket seçilince teknik künye
// (Yakıt, Vites, Kasa, Motor Hacmi) kart olarak açılır. Paket veri setinde
// birden fazla vites tipiyle satılmışsa Vites alanı salt okunur kalmaz;
// kullanıcı Manuel / Otomatik düğmelerinden birini seçer.

import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { catalogApi } from '../api/client'
import type { CatalogOption, CatalogSpecs } from '../api/types'
import type { FlowState } from '../lib/flow'
import { EmptyState, ErrorState, SkeletonRows } from './ui'

interface SelectPageProps {
  flow: FlowState
  onPickBrand: (marka: string) => void
  onPickModel: (model: string) => void
  onPickYear: (yil: number) => void
  /** Paket seçimi: yalnızca paket adı taşınır; künye ayrı yüklenir. */
  onPickPackage: (paket: string) => void
  /** Künye yüklendiğinde teknik bilgiyi akış durumuna yazar. */
  onSpecsLoaded: (paket: string, specs: CatalogSpecs) => void
  /** Kullanıcı künye kartından vites seçtiğinde çağrılır. */
  onPickTransmission: (vites: string) => void
  onClearPackage: () => void
  onContinue: () => void
}

interface Loaded {
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: CatalogOption[]
  error: string | null
}

const IDLE: Loaded = { status: 'idle', items: [], error: null }

export function SelectPage({
  flow,
  onPickBrand,
  onPickModel,
  onPickYear,
  onPickPackage,
  onSpecsLoaded,
  onPickTransmission,
  onClearPackage,
  onContinue,
}: SelectPageProps) {
  const [brands, setBrands] = useState<Loaded>({ ...IDLE, status: 'loading' })
  const [models, setModels] = useState<Loaded>(IDLE)
  const [years, setYears] = useState<Loaded>(IDLE)
  const [packages, setPackages] = useState<Loaded>(IDLE)

  const [specs, setSpecs] = useState<CatalogSpecs | null>(null)
  const [specsError, setSpecsError] = useState<string | null>(null)
  const [specsLoading, setSpecsLoading] = useState(false)

  // Üstteki seçim değiştiğinde ilgili liste başa döner.
  const modelListRef = useRef<HTMLDivElement | null>(null)
  const yearListRef = useRef<HTMLDivElement | null>(null)
  const packageListRef = useRef<HTMLDivElement | null>(null)

  // --- Marka ------------------------------------------------------------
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

  // --- Model ------------------------------------------------------------
  useEffect(() => {
    setModels(IDLE)
    if (!flow.marka) return

    const controller = new AbortController()
    setModels({ status: 'loading', items: [], error: null })
    catalogApi
      .list({ seviye: 'model', marka: flow.marka }, controller.signal)
      .then((data) => {
        setModels({ status: 'ready', items: data.secenekler, error: null })
        modelListRef.current?.scrollTo({ top: 0 })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setModels({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Modeller yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [flow.marka])

  // --- Yıl --------------------------------------------------------------
  useEffect(() => {
    setYears(IDLE)
    if (!flow.marka || !flow.model) return

    const controller = new AbortController()
    setYears({ status: 'loading', items: [], error: null })
    catalogApi
      .list({ seviye: 'yil', marka: flow.marka, model: flow.model }, controller.signal)
      .then((data) => {
        setYears({ status: 'ready', items: data.secenekler, error: null })
        yearListRef.current?.scrollTo({ top: 0 })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setYears({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Yıllar yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [flow.marka, flow.model])

  // --- Paket ------------------------------------------------------------
  useEffect(() => {
    setPackages(IDLE)
    if (!flow.marka || !flow.model || flow.yil === null) return

    const controller = new AbortController()
    setPackages({ status: 'loading', items: [], error: null })
    catalogApi
      .list(
        { seviye: 'paket', marka: flow.marka, model: flow.model, yil: flow.yil },
        controller.signal,
      )
      .then((data) => {
        setPackages({ status: 'ready', items: data.secenekler, error: null })
        packageListRef.current?.scrollTo({ top: 0 })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setPackages({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Paketler yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [flow.marka, flow.model, flow.yil])

  // --- Teknik künye -----------------------------------------------------
  // Paket seçildiğinde künye yüklenir ve akış durumuna yazılır. Böylece
  // rapor sayfası teknik bilgiyi yeniden istemek zorunda kalmaz.
  useEffect(() => {
    setSpecs(null)
    setSpecsError(null)
    if (!flow.paket || flow.yil === null) return

    const controller = new AbortController()
    setSpecsLoading(true)
    catalogApi
      .specs(
        { marka: flow.marka, model: flow.model, yil: flow.yil, paket: flow.paket },
        controller.signal,
      )
      .then((data) => {
        setSpecs(data)
        setSpecsLoading(false)
        if (data.bulundu) onSpecsLoaded(flow.paket, data)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setSpecsError(error instanceof Error ? error.message : 'Teknik künye yüklenemedi.')
        setSpecsLoading(false)
      })
    return () => controller.abort()
  }, [flow.marka, flow.model, flow.yil, flow.paket, onSpecsLoaded])

  const pickModel = useCallback((option: CatalogOption) => onPickModel(option.ad), [onPickModel])

  const pickYear = useCallback(
    (option: CatalogOption) => {
      if (option.yil !== undefined) onPickYear(option.yil)
    },
    [onPickYear],
  )

  const ready = Boolean(flow.paket && specs?.bulundu && !specsLoading)

  return (
    <div className="shell">
      <div className="page-head">
        <h1>Araç Seçimi</h1>
        <p>
          Marka, model, yıl ve paketi sırayla seçin. Aracın yakıt, vites, kasa ve motor
          hacmi bilgisi seçtiğiniz pakete göre otomatik gelir; serbest metin girişi yoktur.
          Kayıt sayısı düşük paketler yıldızla işaretlenir.
        </p>
      </div>

      {/* Breadcrumb: seçilen adımların yolu */}
      <nav className="crumbs" aria-label="Seçim yolu">
        <span className="crumb" data-current={!flow.marka}>
          Marka{flow.marka ? `: ${flow.marka}` : ''}
        </span>
        {flow.marka ? (
          <>
            <span className="crumb-sep" aria-hidden="true">
              /
            </span>
            <span className="crumb" data-current={!flow.model}>
              Model{flow.model ? `: ${flow.model}` : ''}
            </span>
          </>
        ) : null}
        {flow.model ? (
          <>
            <span className="crumb-sep" aria-hidden="true">
              /
            </span>
            <span className="crumb" data-current={flow.yil === null}>
              Yıl{flow.yil !== null ? `: ${flow.yil}` : ''}
            </span>
          </>
        ) : null}
        {flow.yil !== null ? (
          <>
            <span className="crumb-sep" aria-hidden="true">
              /
            </span>
            <span className="crumb" data-current={!flow.paket}>
              Paket{flow.paket ? `: ${flow.paket}` : ''}
            </span>
          </>
        ) : null}
      </nav>

      <div className="columns">
        <Column
          index={1}
          title="Marka"
          count={brands.status === 'ready' ? brands.items.length : null}
          loading={brands.status === 'loading'}
          error={brands.error}
          empty="Markalar yükleniyor…"
        >
          {brands.items.map((option) => (
            <Option
              key={option.ad}
              option={option}
              selected={flow.marka === option.ad}
              onSelect={() => onPickBrand(option.ad)}
            />
          ))}
        </Column>

        <Column
          index={2}
          ref={modelListRef}
          title="Model"
          locked={!flow.marka}
          lockedText="Önce marka seçin."
          count={models.status === 'ready' ? models.items.length : null}
          loading={models.status === 'loading'}
          error={models.error}
          empty="Bu markada listelenecek model yok."
        >
          {models.items.map((option) => (
            <Option
              key={option.ad}
              option={option}
              selected={flow.model === option.ad}
              onSelect={() => pickModel(option)}
            />
          ))}
        </Column>

        <Column
          index={3}
          ref={yearListRef}
          title="Yıl"
          locked={!flow.model}
          lockedText="Önce model seçin."
          count={years.status === 'ready' ? years.items.length : null}
          loading={years.status === 'loading'}
          error={years.error}
          empty="Bu modelde listelenecek yıl yok."
        >
          {years.items.map((option) => (
            <Option
              key={option.ad}
              option={option}
              selected={flow.yil !== null && String(flow.yil) === option.ad}
              onSelect={() => pickYear(option)}
            />
          ))}
        </Column>

        <Column
          index={4}
          ref={packageListRef}
          title="Paket"
          locked={flow.yil === null}
          lockedText="Önce yıl seçin."
          count={packages.status === 'ready' ? packages.items.length : null}
          loading={packages.status === 'loading'}
          error={packages.error}
          empty="Bu araçta listelenecek paket yok."
        >
          {packages.items.map((option) => (
            <Option
              key={option.ad}
              option={option}
              selected={flow.paket === option.ad}
              onSelect={() => onPickPackage(option.ad)}
            />
          ))}
        </Column>
      </div>

      {/* Teknik künye: paket seçilince açılır; vites seçilebilir olabilir */}
      {flow.paket ? (
        <section className="specs" aria-live="polite">
          <div className="specs-head">
            <p className="specs-title">
              Teknik Künye
              <span className="tag">{flow.paket}</span>
            </p>
            <span className="tag tag-brand">Otomatik dolduruldu</span>
          </div>

          {specsLoading ? (
            <div className="card-body">
              <SkeletonRows rows={2} label="Teknik künye yükleniyor" />
            </div>
          ) : specsError ? (
            <div className="card-body">
              <ErrorState title="Teknik künye alınamadı">{specsError}</ErrorState>
            </div>
          ) : specs?.bulundu ? (
            <>
              <dl className="specs-grid">
                {Object.entries(specs.teknik).map(([key, alan]) => {
                  // Paket birden fazla vitesle satıldıysa Vites alanı salt
                  // okunur kalmaz: kullanıcı lehine seçim düğmeleri çıkar.
                  const secenekler = specs.vites_secenekleri
                  if (key === 'transmission' && secenekler.length > 1) {
                    return (
                      <div className="spec spec-wide" key={key}>
                        <dt>{alan.etiket}</dt>
                        <dd>
                          <span
                            className="vites-group"
                            role="group"
                            aria-label="Vites tipi seçimi"
                          >
                            {secenekler.map((secenek) => (
                              <button
                                key={secenek}
                                type="button"
                                className="vites-choice"
                                aria-pressed={flow.vites === secenek}
                                onClick={() => onPickTransmission(secenek)}
                              >
                                {secenek}
                              </button>
                            ))}
                          </span>
                          <span className="spec-hint">
                            Bu paket iki şanzımanla satıldı; seçtiğiniz vites
                            değerlemede kullanılır.
                          </span>
                        </dd>
                      </div>
                    )
                  }
                  return (
                    <div className="spec" key={key}>
                      <dt>{alan.etiket}</dt>
                      <dd>{alan.metin ?? '—'}</dd>
                    </div>
                  )
                })}
              </dl>
              <div className="specs-foot">
                <p>
                  {specs.veri_setinde_var
                    ? `Bu paket veri setinde ${specs.kayit_sayisi} gerçek kayıtla temsil ediliyor; teknik bilgiler bu kayıtların baskın değerleridir.`
                    : 'Bu paketin veri setinde kaydı yok; teknik bilgiler üretici künyesinden gelir ve tahmin sapması yüksek olabilir.'}
                </p>
                <button type="button" className="btn btn-quiet btn-sm" onClick={onClearPackage}>
                  Paketi Kaldır
                </button>
              </div>
            </>
          ) : (
            <div className="card-body">
              <EmptyState title="Künye bulunamadı">
                Bu paket için teknik bilgi bulunamadı. Başka bir paket seçin.
              </EmptyState>
            </div>
          )}
        </section>
      ) : null}

      {/* Düşük veri uyarısı */}
      {flow.dusukVeri && flow.paket ? (
        <div className="notice notice-warn" style={{ marginTop: 'var(--space-4)' }}>
          <span className="notice-icon" aria-hidden="true">
            *
          </span>
          <span>
            Bu araç paketi için veri setinde sınırlı sayıda kayıt bulunmaktadır
            {flow.veriSetindeVar
              ? ` (${flow.kayitSayisi} kayıt)`
              : ' (bu model veri setinde hiç yok)'}
            ; tahmin sapması yüksek olabilir.
          </span>
        </div>
      ) : null}

      <div className="form-actions">
        <span className="expense-note">
          {ready
            ? 'Araç seçimi tamamlandı. Sıradaki adım kilometre ve hasar bilgisi.'
            : 'Devam etmek için bir paket seçin.'}
        </span>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={onContinue}>
          Devam Et → Km &amp; Hasar
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Kolon ve seçenek
// ---------------------------------------------------------------------------
interface ColumnProps {
  index: number
  title: string
  locked?: boolean
  lockedText?: string
  count: number | null
  loading: boolean
  error: string | null
  empty: string
  children: ReactNode
}

const Column = forwardRef<HTMLDivElement, ColumnProps>(function Column(
  { index, title, locked, lockedText, count, loading, error, empty, children },
  listRef,
) {
  const hasItems = Array.isArray(children) && children.length > 0

  return (
    <section className="column" data-locked={locked ? 'true' : 'false'} aria-label={title}>
      <div className="column-head">
        <span className="column-title">
          <span className="column-step" aria-hidden="true">
            {index}
          </span>
          {title}
        </span>
        {count !== null && !locked ? <span className="column-count num">{count}</span> : null}
      </div>

      <div className="column-list" ref={listRef}>
        {locked ? (
          <p className="column-empty">{lockedText}</p>
        ) : error ? (
          <p className="column-empty">{error}</p>
        ) : loading ? (
          <div style={{ padding: 'var(--space-3)' }}>
            <SkeletonRows rows={5} label={`${title} yükleniyor`} />
          </div>
        ) : hasItems ? (
          children
        ) : (
          <p className="column-empty">{empty}</p>
        )}
      </div>
    </section>
  )
})

interface OptionProps {
  option: CatalogOption
  selected: boolean
  onSelect: () => void
}

// Kayıt sayısı 5'in altındaki seçenekler gri ve yıldızlı görünür.
function Option({ option, selected, onSelect }: OptionProps) {
  const low = option.dusuk_veri
  return (
    <button
      type="button"
      className="option"
      aria-pressed={selected}
      data-low={low ? 'true' : undefined}
      onClick={onSelect}
      title={
        low
          ? option.kayit_sayisi > 0
            ? `Veri setinde yalnızca ${option.kayit_sayisi} kayıt`
            : 'Bu araç veri setinde yok'
          : `${option.kayit_sayisi} kayıt`
      }
    >
      <span className="option-name">
        {option.ad}
        {low ? (
          <span className="option-star" aria-label="düşük veri">
            *
          </span>
        ) : null}
      </span>
      <span className="option-count num">{option.kayit_sayisi}</span>
    </button>
  )
}
