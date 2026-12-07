// "Fiyatı Ne Değiştirir?" — what-if simülatörü.
//
// İki kontrol: kilometre ve model yılı. Her değişiklikte /predict/what-if
// çağrılır ve fark TL + yüzde olarak gösterilir. Sonuç gelene kadar önceki
// sonuç korunur, böylece panel zıplamaz.

import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { valuationApi } from '../api/endpoints'
import type { VehicleInput, WhatIfResponse } from '../api/types'
import { formatPrice, formatSignedPercent, formatSignedPrice } from '../lib/format'

export interface WhatIfSimulatorProps {
  base: VehicleInput | null
  disabled?: boolean
}

interface ScenarioField {
  key: 'km' | 'model_year'
  label: string
  step: number
  hint: string
}

const FIELDS: ScenarioField[] = [
  { key: 'km', label: 'Kilometre', step: 10_000, hint: 'Örn. 120000' },
  { key: 'model_year', label: 'Model yılı', step: 1, hint: 'Örn. 2018' },
]

export function WhatIfSimulator({ base, disabled }: WhatIfSimulatorProps) {
  const ids = useId()
  const [values, setValues] = useState<Record<'km' | 'model_year', string>>({
    km: '',
    model_year: '',
  })
  const [result, setResult] = useState<WhatIfResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)

  // Baz araç değişince senaryo değerlerini sıfırla: eski araçla karşılaştırma
  // yapmak yanıltıcı olurdu.
  useEffect(() => {
    setValues({ km: '', model_year: '' })
    setResult(null)
    setError(null)
  }, [base])

  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [])

  const run = useCallback(async () => {
    if (!base) return

    const changes: Record<string, number> = {}
    for (const field of FIELDS) {
      const raw = values[field.key].trim()
      if (!raw) continue
      const parsed = Number(raw.replace(/\s/g, '').replace(/\./g, '').replace(',', '.'))
      if (!Number.isFinite(parsed) || parsed < 0) {
        setError(`${field.label} için geçerli bir sayı girin.`)
        setResult(null)
        return
      }
      changes[field.key] = parsed
    }

    if (Object.keys(changes).length === 0) {
      setResult(null)
      setError('Senaryo için en az bir alanı doldurun.')
      return
    }

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller

    setBusy(true)
    setError(null)
    try {
      const response = await valuationApi.whatIf({ base, changes }, controller.signal)
      setResult(response)
    } catch (caught) {
      if (isAbortError(caught)) return
      setResult(null)
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Senaryo hesaplanamadı. Değerleri kontrol edip yeniden deneyin.',
      )
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }, [base, values])

  const direction = result
    ? result.delta_tl > 0
      ? 'up'
      : result.delta_tl < 0
        ? 'down'
        : 'flat'
    : 'flat'

  return (
    <div>
      <p className="panel-lead">
        Bir alanı değiştirip senaryoyu görün: tahminin ne kadar oynadığını TL ve yüzde olarak
        gösterir.
      </p>

      <div className="whatif-controls stack-4">
        {FIELDS.map((field) => (
          <div className="field" key={field.key}>
            <label htmlFor={`${ids}-${field.key}`}>{field.label}</label>
            <input
              id={`${ids}-${field.key}`}
              className="input"
              inputMode="numeric"
              placeholder={
                base
                  ? `Şu an: ${
                      field.key === 'km'
                        ? Math.round(base.km).toLocaleString('tr-TR')
                        : Math.round(base.model_year)
                    }`
                  : field.hint
              }
              value={values[field.key]}
              onChange={(event) =>
                setValues((current) => ({ ...current, [field.key]: event.target.value }))
              }
              disabled={disabled || !base}
            />
          </div>
        ))}

        <button
          type="button"
          className="btn"
          onClick={run}
          disabled={disabled || !base || busy}
          aria-busy={busy || undefined}
        >
          {busy ? <span className="btn-busy">Hesaplanıyor</span> : 'Senaryoyu Gör'}
        </button>
      </div>

      {error ? (
        <p className="form-error stack-3" role="alert">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="whatif-result" data-direction={direction} aria-live="polite">
          <p className="whatif-delta">
            {formatSignedPrice(result.delta_tl)} ({formatSignedPercent(result.delta_pct)})
          </p>
          <p className="whatif-summary">
            Senaryoda tahmin {formatPrice(result.scenario.prediction)}; şu anki durumda{' '}
            {formatPrice(result.base.prediction)}.
          </p>
        </div>
      ) : null}
    </div>
  )
}
