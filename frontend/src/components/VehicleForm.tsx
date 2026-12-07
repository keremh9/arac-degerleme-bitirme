// Araç formu: değerleme ve rapor paneli tarafından paylaşılır.
//
// Alanlar etiketlidir, tabular dizilir ve klavyeyle dolaşılabilir. Teknik
// alanlar "Teknik bilgiler" katlaması altında durur; zorunlu dört alan
// (marka, model, yıl, kilometre) her zaman görünür.

import { useId } from 'react'

import type { DamageChoice, VehicleDraft } from '../lib/vehicle'
import {
  BODY_TYPES,
  BRANDS,
  CITIES,
  COLORS,
  DRIVE_TYPES,
  FUEL_TYPES,
  SELLER_TYPES,
  TRANSMISSIONS,
  modelsFor,
} from '../lib/vehicle'

export interface VehicleFormProps {
  draft: VehicleDraft
  onChange: (patch: Partial<VehicleDraft>) => void
  onSubmit: () => void
  busy: boolean
  submitLabel: string
  /** Sunucudan veya doğrulamadan gelen hata. */
  error: string | null
  errorField?: keyof VehicleDraft | null
  children?: React.ReactNode
  formId?: string
  /**
   * `quote`: giriş bölümündeki geniş kart için dört kolonlu ızgara ve
   * düğmeleri alt şeritte. Varsayılan: tek sütunlu panel.
   */
  variant?: 'panel' | 'quote'
}

const DAMAGE_CHOICES: DamageChoice[] = ['Yok', 'Var', 'Belirtilmemiş']

export function VehicleForm({
  draft,
  onChange,
  onSubmit,
  busy,
  submitLabel,
  error,
  errorField,
  children,
  formId,
  variant = 'panel',
}: VehicleFormProps) {
  const ids = useId()
  const models = modelsFor(draft.brand)
  const quote = variant === 'quote'

  function invalid(field: keyof VehicleDraft): true | undefined {
    return errorField === field ? true : undefined
  }

  const fields = (
    <>
      <div className="field">
        <label htmlFor={`${ids}-brand`}>Marka</label>
        <input
          id={`${ids}-brand`}
          className="input"
          list={`${ids}-brands`}
          value={draft.brand}
          onChange={(event) => onChange({ brand: event.target.value, model: '' })}
          aria-invalid={invalid('brand')}
          autoComplete="off"
        />
        <datalist id={`${ids}-brands`}>
          {BRANDS.map((brand) => (
            <option key={brand} value={brand} />
          ))}
        </datalist>
      </div>

      <div className="field">
        <label htmlFor={`${ids}-model`}>Model</label>
        <input
          id={`${ids}-model`}
          className="input"
          list={`${ids}-models`}
          value={draft.model}
          onChange={(event) => onChange({ model: event.target.value })}
          aria-invalid={invalid('model')}
          autoComplete="off"
        />
        <datalist id={`${ids}-models`}>
          {models.map((model) => (
            <option key={model} value={model} />
          ))}
        </datalist>
      </div>

      <div className="field">
        <label htmlFor={`${ids}-year`}>Model yılı</label>
        <input
          id={`${ids}-year`}
          className="input"
          inputMode="numeric"
          value={draft.model_year}
          onChange={(event) => onChange({ model_year: event.target.value })}
          aria-invalid={invalid('model_year')}
          autoComplete="off"
        />
      </div>

      <div className="field">
        <label htmlFor={`${ids}-km`}>Kilometre</label>
        <input
          id={`${ids}-km`}
          className="input"
          inputMode="numeric"
          value={draft.km}
          onChange={(event) => onChange({ km: event.target.value })}
          aria-invalid={invalid('km')}
          autoComplete="off"
        />
      </div>
    </>
  )

  const damage = (
    <div className="field">
      <span className="field-label" id={`${ids}-damage-label`}>
        Ağır hasar kaydı
      </span>
      <div className="radio-row" role="radiogroup" aria-labelledby={`${ids}-damage-label`}>
        {DAMAGE_CHOICES.map((choice) => (
          <label
            key={choice}
            className="radio-chip"
            data-checked={draft.damage === choice ? 'true' : 'false'}
          >
            <input
              type="radio"
              name={`${ids}-damage`}
              value={choice}
              checked={draft.damage === choice}
              onChange={() => onChange({ damage: choice })}
            />
            {choice}
          </label>
        ))}
      </div>
    </div>
  )

  const technical = (
    <details className="disclosure">
      <summary>Teknik bilgiler (isteğe bağlı)</summary>
      <div className="disclosure-body">
        <div className="field-grid">
          <div className="field">
            <label htmlFor={`${ids}-fuel`}>Yakıt tipi</label>
            <select
              id={`${ids}-fuel`}
              className="select"
              value={draft.fuel_type}
              onChange={(event) => onChange({ fuel_type: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {FUEL_TYPES.map((fuel) => (
                <option key={fuel} value={fuel}>
                  {fuel}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-transmission`}>Vites</label>
            <select
              id={`${ids}-transmission`}
              className="select"
              value={draft.transmission}
              onChange={(event) => onChange({ transmission: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {TRANSMISSIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-body`}>Kasa tipi</label>
            <select
              id={`${ids}-body`}
              className="select"
              value={draft.body_type}
              onChange={(event) => onChange({ body_type: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {BODY_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-color`}>Renk</label>
            <select
              id={`${ids}-color`}
              className="select"
              value={draft.color}
              onChange={(event) => onChange({ color: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {COLORS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-city`}>Şehir</label>
            <select
              id={`${ids}-city`}
              className="select"
              value={draft.city}
              onChange={(event) => onChange({ city: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {CITIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-seller`}>Satıcı</label>
            <select
              id={`${ids}-seller`}
              className="select"
              value={draft.seller_type}
              onChange={(event) => onChange({ seller_type: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {SELLER_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-drive`}>Çekiş</label>
            <select
              id={`${ids}-drive`}
              className="select"
              value={draft.drive_type}
              onChange={(event) => onChange({ drive_type: event.target.value })}
            >
              <option value="">Seçilmedi</option>
              {DRIVE_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-cc`}>Motor hacmi (cc)</label>
            <input
              id={`${ids}-cc`}
              className="input"
              inputMode="numeric"
              value={draft.engine_cc}
              onChange={(event) => onChange({ engine_cc: event.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor={`${ids}-hp`}>Motor gücü (hp)</label>
            <input
              id={`${ids}-hp`}
              className="input"
              inputMode="numeric"
              value={draft.engine_power_hp}
              onChange={(event) => onChange({ engine_power_hp: event.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor={`${ids}-doors`}>Kapı sayısı</label>
            <input
              id={`${ids}-doors`}
              className="input"
              inputMode="numeric"
              value={draft.door_count}
              onChange={(event) => onChange({ door_count: event.target.value })}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${ids}-equipment`}>Donanım / paket</label>
          <input
            id={`${ids}-equipment`}
            className="input"
            value={draft.equipment}
            onChange={(event) => onChange({ equipment: event.target.value })}
            placeholder="Örn. Comfortline"
            autoComplete="off"
          />
          <span className="field-hint">Boş bırakılabilir; fiyata etkisi açıklamada görünür.</span>
        </div>
      </div>
    </details>
  )

  const submitButton = (
    <button
      type="submit"
      className={quote ? 'btn btn-primary btn-lg' : 'btn btn-primary'}
      disabled={busy}
      aria-busy={busy || undefined}
    >
      {busy ? <span className="btn-busy">Hesaplanıyor</span> : submitLabel}
    </button>
  )

  if (quote) {
    return (
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
        noValidate
      >
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="quote-fields">
          {fields}
          <div className="span-2">{damage}</div>
        </div>

        <div className="quote-fields stack-5">
          <div className="span-2">{technical}</div>
          <div className="span-2 align-self-end">
            <div className="form-actions">
              {submitButton}
            </div>
          </div>
        </div>

        {children}
      </form>
    )
  }

  return (
    <form
      className="form-panel"
      id={formId}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      noValidate
    >
      <div>
        <p className="eyebrow">Araç bilgileri</p>
        <p className="field-hint">
          Dört alan zorunlu. Teknik alanlar boş kalırsa model bunları kendi doldurur.
        </p>
      </div>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="field-row">
        <div className="field">
          <label htmlFor={`${ids}-brand`}>Marka</label>
          <input
            id={`${ids}-brand`}
            className="input"
            list={`${ids}-brands`}
            value={draft.brand}
            onChange={(event) => onChange({ brand: event.target.value, model: '' })}
            aria-invalid={invalid('brand')}
            autoComplete="off"
          />
          <datalist id={`${ids}-brands`}>
            {BRANDS.map((brand) => (
              <option key={brand} value={brand} />
            ))}
          </datalist>
        </div>

        <div className="field">
          <label htmlFor={`${ids}-model`}>Model</label>
          <input
            id={`${ids}-model`}
            className="input"
            list={`${ids}-models`}
            value={draft.model}
            onChange={(event) => onChange({ model: event.target.value })}
            aria-invalid={invalid('model')}
            autoComplete="off"
          />
          <datalist id={`${ids}-models`}>
            {models.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor={`${ids}-year`}>Model yılı</label>
          <input
            id={`${ids}-year`}
            className="input"
            inputMode="numeric"
            value={draft.model_year}
            onChange={(event) => onChange({ model_year: event.target.value })}
            aria-invalid={invalid('model_year')}
            autoComplete="off"
          />
        </div>

        <div className="field">
          <label htmlFor={`${ids}-km`}>Kilometre</label>
          <input
            id={`${ids}-km`}
            className="input"
            inputMode="numeric"
            value={draft.km}
            onChange={(event) => onChange({ km: event.target.value })}
            aria-invalid={invalid('km')}
            autoComplete="off"
          />
        </div>
      </div>

      {damage}
      {technical}
      {children}

      <div className="form-actions">{submitButton}</div>
    </form>
  )
}

