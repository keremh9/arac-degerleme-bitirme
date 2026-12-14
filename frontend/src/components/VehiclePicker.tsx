// Katalogdan araç seçimi — ilan formu için kompakt sürüm.
//
// Değerleme akışındaki dört kolonlu seçim ekranıyla **aynı kaynağı** kullanır
// (GET /catalog + GET /catalog/specs) ama dikey ve dar bir alana sığacak
// biçimde yerleştirilmiştir: dört açılır liste, kilometre kaydırıcısı, ağır
// hasar seçimi ve paket künyesi özeti.
//
// Serbest metin yoktur: marka, model, yıl ve paket yalnızca katalogdan
// seçilebilir. Vites, paket iki şanzımanla satıldıysa seçilebilir hâle gelir.

import { useEffect, useState } from 'react'

import { catalogApi } from '../api/client'
import type { CatalogOption, CatalogSpecs } from '../api/types'
import { KM_MAX, KM_MIN, KM_PRESETS, KM_STEP } from '../lib/flow'
import { formatKm } from '../lib/format'
import { SkeletonRows } from './ui'

export interface PickedVehicle {
  marka: string
  model: string
  yil: number | null
  paket: string
  teknik: CatalogSpecs | null
  vites: string
  km: number
  agirHasar: boolean
}

export const EMPTY_VEHICLE: PickedVehicle = {
  marka: '',
  model: '',
  yil: null,
  paket: '',
  teknik: null,
  vites: '',
  km: 100_000,
  agirHasar: false,
}

interface VehiclePickerProps {
  value: PickedVehicle
  onChange: (next: PickedVehicle) => void
  /** Künye hazır olduğunda (tahmin ve önizleme bunu bekler). */
  onReady?: (ready: boolean) => void
  disabled?: boolean
}

interface Options {
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: CatalogOption[]
  error: string | null
}

const IDLE: Options = { status: 'idle', items: [], error: null }

export function VehiclePicker({ value, onChange, onReady, disabled }: VehiclePickerProps) {
  const [brands, setBrands] = useState<Options>({ ...IDLE, status: 'loading' })
  const [models, setModels] = useState<Options>(IDLE)
  const [years, setYears] = useState<Options>(IDLE)
  const [packages, setPackages] = useState<Options>(IDLE)

  const [specsLoading, setSpecsLoading] = useState(false)
  const [specsError, setSpecsError] = useState<string | null>(null)

  // --- Markalar ---------------------------------------------------------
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

  // --- Modeller ---------------------------------------------------------
  useEffect(() => {
    setModels(IDLE)
    if (!value.marka) return

    const controller = new AbortController()
    setModels({ status: 'loading', items: [], error: null })
    catalogApi
      .list({ seviye: 'model', marka: value.marka }, controller.signal)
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
  }, [value.marka])

  // --- Yıllar -----------------------------------------------------------
  useEffect(() => {
    setYears(IDLE)
    if (!value.marka || !value.model) return

    const controller = new AbortController()
    setYears({ status: 'loading', items: [], error: null })
    catalogApi
      .list({ seviye: 'yil', marka: value.marka, model: value.model }, controller.signal)
      .then((data) => setYears({ status: 'ready', items: data.secenekler, error: null }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setYears({
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Yıllar yüklenemedi.',
        })
      })
    return () => controller.abort()
  }, [value.marka, value.model])

  // --- Paketler ---------------------------------------------------------
  useEffect(() => {
    setPackages(IDLE)
    if (!value.marka || !value.model || value.yil === null) return

    const controller = new AbortController()
    setPackages({ status: 'loading', items: [], error: null })
    catalogApi
      .list(
        { seviye: 'paket', marka: value.marka, model: value.model, yil: value.yil },
        controller.signal,
      )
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
  }, [value.marka, value.model, value.yil])

  // --- Teknik künye -----------------------------------------------------
  useEffect(() => {
    setSpecsError(null)
    if (!value.paket || value.yil === null) {
      onReady?.(false)
      return
    }

    const controller = new AbortController()
    setSpecsLoading(true)
    catalogApi
      .specs(
        { marka: value.marka, model: value.model, yil: value.yil, paket: value.paket },
        controller.signal,
      )
      .then((data) => {
        setSpecsLoading(false)
        if (!data.bulundu) {
          onReady?.(false)
          return
        }
        const vites = value.vites || data.vites_secenekleri[0] || ''
        onChange({ ...value, teknik: data, vites })
        onReady?.(true)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setSpecsError(error instanceof Error ? error.message : 'Teknik künye yüklenemedi.')
        setSpecsLoading(false)
        onReady?.(false)
      })
    return () => controller.abort()
    // `value` nesnesi her tuş vuruşunda değişmesin diye yalnızca kimlik alanları
    // izlenir; künye yalnızca paket seçimi değiştiğinde yeniden istenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.marka, value.model, value.yil, value.paket])

  const pickBrand = (marka: string) =>
    onChange({ ...EMPTY_VEHICLE, km: value.km, agirHasar: value.agirHasar, marka })

  const pickModel = (model: string) =>
    onChange({ ...EMPTY_VEHICLE, km: value.km, agirHasar: value.agirHasar, marka: value.marka, model })

  const pickYear = (yil: number) =>
    onChange({
      ...EMPTY_VEHICLE,
      km: value.km,
      agirHasar: value.agirHasar,
      marka: value.marka,
      model: value.model,
      yil,
    })

  const pickPackage = (paket: string) =>
    onChange({ ...value, paket, teknik: null, vites: '' })

  const secenekler = value.teknik?.vites_secenekleri ?? []

  return (
    <div className="picker">
      <div className="picker-grid">
        <div className="field">
          <label htmlFor="ilan-marka">Marka</label>
          <select
            id="ilan-marka"
            className="input select"
            value={value.marka}
            disabled={disabled || brands.status !== 'ready'}
            onChange={(event) => pickBrand(event.target.value)}
          >
            <option value="">Marka seçin</option>
            {brands.items.map((option) => (
              <option key={option.ad} value={option.ad}>
                {option.ad}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="ilan-model">Model</label>
          <select
            id="ilan-model"
            className="input select"
            value={value.model}
            disabled={disabled || !value.marka || models.status !== 'ready'}
            onChange={(event) => pickModel(event.target.value)}
          >
            <option value="">Model seçin</option>
            {models.items.map((option) => (
              <option key={option.ad} value={option.ad}>
                {option.ad}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="ilan-yil">Model Yılı</label>
          <select
            id="ilan-yil"
            className="input select"
            value={value.yil === null ? '' : String(value.yil)}
            disabled={disabled || !value.model || years.status !== 'ready'}
            onChange={(event) => pickYear(Number(event.target.value))}
          >
            <option value="">Yıl seçin</option>
            {years.items.map((option) => (
              <option key={option.ad} value={option.yil ?? option.ad}>
                {option.ad}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="ilan-paket">Paket / Donanım</label>
          <select
            id="ilan-paket"
            className="input select"
            value={value.paket}
            disabled={disabled || value.yil === null || packages.status !== 'ready'}
            onChange={(event) => pickPackage(event.target.value)}
          >
            <option value="">Paket seçin</option>
            {packages.items.map((option) => (
              <option key={option.ad} value={option.ad}>
                {option.ad}
                {option.dusuk_veri ? ' (sınırlı veri)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {brands.status === 'error' ? (
        <p className="form-error" role="alert">
          {brands.error}
        </p>
      ) : models.status === 'error' || years.status === 'error' || packages.status === 'error' ? (
        <p className="form-error" role="alert">
          {models.error ?? years.error ?? packages.error}
        </p>
      ) : null}

      {/* Teknik künye: paket seçilince otomatik dolar */}
      {value.paket ? (
        <div className="picker-specs" aria-live="polite">
          {specsLoading ? (
            <SkeletonRows rows={2} label="Teknik künye yükleniyor" />
          ) : specsError ? (
            <p className="form-error" role="alert">
              {specsError}
            </p>
          ) : value.teknik ? (
            <>
              <div className="picker-tags">
                {Object.entries(value.teknik.teknik).map(([key, alan]) => (
                  <span className="tag" key={key}>
                    {alan.etiket}: {alan.metin ?? '—'}
                  </span>
                ))}
              </div>
              {secenekler.length > 1 ? (
                <div className="field picker-vites">
                  <span className="field-label">Vites</span>
                  <span className="vites-group" role="group" aria-label="Vites tipi seçimi">
                    {secenekler.map((secenek) => (
                      <button
                        key={secenek}
                        type="button"
                        className="vites-choice"
                        aria-pressed={value.vites === secenek}
                        disabled={disabled}
                        onClick={() => onChange({ ...value, vites: secenek })}
                      >
                        {secenek}
                      </button>
                    ))}
                  </span>
                  <span className="spec-hint">
                    Bu paket iki şanzımanla satıldı; değerlemede seçtiğiniz vites kullanılır.
                  </span>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {/* Kilometre */}
      <div className="field">
        <label htmlFor="ilan-km">
          Kilometre <span className="num">{formatKm(value.km)}</span>
        </label>
        <input
          id="ilan-km"
          className="slider"
          type="range"
          min={KM_MIN}
          max={KM_MAX}
          step={KM_STEP}
          value={value.km}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, km: Number(event.target.value) })}
          aria-valuetext={formatKm(value.km)}
        />
        <div className="slider-ticks" role="group" aria-label="Hazır kilometre seçenekleri">
          {KM_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="km-chip num"
              aria-pressed={value.km === preset}
              disabled={disabled}
              onClick={() => onChange({ ...value, km: preset })}
            >
              {preset === 0 ? '0 km' : formatKm(preset)}
            </button>
          ))}
        </div>
      </div>

      {/* Ağır hasar */}
      <div className="field">
        <span className="field-label">Ağır hasar kaydı</span>
        <div className="vites-group" role="group" aria-label="Ağır hasar kaydı">
          <button
            type="button"
            className="vites-choice"
            aria-pressed={!value.agirHasar}
            disabled={disabled}
            onClick={() => onChange({ ...value, agirHasar: false })}
          >
            Yok
          </button>
          <button
            type="button"
            className="vites-choice"
            aria-pressed={value.agirHasar}
            disabled={disabled}
            onClick={() => onChange({ ...value, agirHasar: true })}
          >
            Var
          </button>
        </div>
      </div>
    </div>
  )
}
