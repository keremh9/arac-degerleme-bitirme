// Değerleme raporu: tam genişlikte, iki sütunlu düzen.
//
// Solda tahmin + güven aralığı + what-if, sağda SHAP faktörleri ve emsaller.
// Rapor form altında belirir; sayfa akışı bozulmaz, kullanıcı aşağı kayar.

import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { valuationApi } from '../api/endpoints'
import type {
  Comparable,
  ComparableSummary,
  Explanation,
  Valuation,
  VehicleInput,
} from '../api/types'
import { formatKm, formatYear } from '../lib/format'
import { describeFactorValue, draftToVehicleInput, vehicleTitle } from '../lib/vehicle'
import type { FormError, VehicleDraft } from '../lib/vehicle'
import { ComparablesTable, EstimateBlock, FactorsBlock } from './ReportPanel'
import { SkeletonRows } from './ui'
import { WhatIfSimulator } from './WhatIfSimulator'

interface ValuationState {
  vehicle: VehicleInput
  valuation: Valuation
  explanation: Explanation | null
  comparables: Comparable[]
  summary: ComparableSummary | null
}

export interface ValuationScreenProps {
  draft: VehicleDraft
  onDraftChange: (patch: Partial<VehicleDraft>) => void
  /** Hero formundan gelen hesaplama isteği; aynı state'i paylaşırlar. */
  requestToken: number
  onError: (message: string | null, field: keyof VehicleDraft | null) => void
  onResult: (result: { vehicleTitle: string; valuation: Valuation } | null) => void
  reportRef?: React.Ref<HTMLElement>
}

export function ValuationScreen({
  draft,
  requestToken,
  onError,
  onResult,
  reportRef,
}: ValuationScreenProps) {
  const [state, setState] = useState<ValuationState | null>(null)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [compsLoading, setCompsLoading] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const lastToken = useRef(0)
  const initialDraft = useRef(draft)

  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [])

  const perform = useCallback(
    async (vehicle: VehicleInput, signal: AbortSignal) => {
      setLoading(true)
      setCompsLoading(true)
      setFailure(null)

      try {
        const prediction = await valuationApi.predict(vehicle, signal)
        if (signal.aborted) return

        setState({
          vehicle,
          valuation: prediction.valuation,
          explanation: null,
          comparables: [],
          summary: null,
        })
        onResult({
          vehicleTitle: vehicleTitle(vehicle),
          valuation: prediction.valuation,
        })

        const [explanation, comps] = await Promise.allSettled([
          valuationApi.explain(vehicle, signal),
          valuationApi.comparables(
            {
              brand: vehicle.brand,
              model: vehicle.model,
              model_year: vehicle.model_year,
              km: vehicle.km,
            },
            signal,
          ),
        ])
        if (signal.aborted) return

        setState((current) =>
          current
            ? {
                ...current,
                explanation: explanation.status === 'fulfilled' ? explanation.value : null,
                comparables: comps.status === 'fulfilled' ? comps.value.comparables : [],
                summary: comps.status === 'fulfilled' ? comps.value.summary : null,
              }
            : current,
        )
      } catch (caught) {
        if (isAbortError(caught)) return
        setState(null)
        setFailure(
          caught instanceof ApiError
            ? caught.message
            : 'Fiyat hesaplanamadı. Bağlantıyı kontrol edip yeniden deneyin.',
        )
      } finally {
        if (!signal.aborted) {
          setLoading(false)
          setCompsLoading(false)
        }
      }
    },
    [onResult],
  )

  // Hero formu her gönderdiğinde requestToken artar; iş burada yürür.
  useEffect(() => {
    if (requestToken === 0 || requestToken === lastToken.current) return
    lastToken.current = requestToken

    onError(null, null)

    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(draft)
    } catch (caught) {
      const formError = caught as FormError
      onError(formError.message, formError.field ?? null)
      return
    }

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    void perform(vehicle, controller.signal)
  }, [requestToken, draft, perform, onError])

  // İlk açılışta form hazır bir araçla geldiği için bir kez hesaplanır.
  // Kendi iptal denetleyicisini kurar: StrictMode ilk denemeyi iptal eder,
  // ikinci deneme tamamlanır ve rapor dolar.
  useEffect(() => {
    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(initialDraft.current)
    } catch {
      return
    }

    const controller = new AbortController()
    controllerRef.current = controller
    void perform(vehicle, controller.signal)

    return () => controller.abort()
  }, [perform])

  if (failure) {
    return (
      <section className="section" ref={reportRef}>
        <div className="shell">
          <div className="state" data-tone="error" role="alert">
            <p className="state-title">Fiyat hesaplanamadı</p>
            <p className="state-text">{failure}</p>
          </div>
        </div>
      </section>
    )
  }

  if (!state) return null

  return (
    <section className="section" ref={reportRef} aria-labelledby="report-title">
      <div className="shell">
        <div className="section-head">
          <div>
            <p className="eyebrow">Değerleme raporu</p>
            <h2 id="report-title" className="stack-2">
              {vehicleTitle(state.vehicle)}
            </h2>
            <p className="section-note">
              {[
                formatYear(state.vehicle.model_year),
                formatKm(state.vehicle.km),
                state.vehicle.fuel_type,
                state.vehicle.transmission,
                state.vehicle.city,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>

        <div className="report">
          <div className="report-head">
            <div>
              <p className="report-vehicle">
                {loading ? 'Tahmin güncelleniyor…' : 'Piyasa değeri tahmini'}
              </p>
              <p className="report-meta">
                Modelin bu araç için öngördüğü aralık ve fiyatı belirleyen etkenler.
              </p>
            </div>
            {state.valuation.novelty_score > 0.5 ? (
              <span className="tag" title="Bu araç eğitim verisinde seyrek görülen bir profil">
                Seyrek profil
              </span>
            ) : null}
          </div>

          <div className="report-body">
            {loading ? (
              <SkeletonRows rows={4} label="Fiyat tahmini hesaplanıyor" />
            ) : (
              <EstimateBlock valuation={state.valuation} />
            )}
          </div>

          <div className="report-columns">
            <div>
              <div className="panel-section">
                <h3>Fiyatı ne değiştirir?</h3>
                <WhatIfSimulator base={state.vehicle} />
              </div>

              <div className="panel-section stack-6">
                <h3>Emsal araçlar</h3>
                {compsLoading ? (
                  <SkeletonRows rows={4} label="Emsal ilanlar yükleniyor" />
                ) : (
                  <ComparablesTable comparables={state.comparables} summary={state.summary} />
                )}
              </div>
            </div>

            <div className="panel-section">
              <h3>Fiyatı ne değiştiriyor?</h3>
              {state.explanation ? (
                <>
                  <p className="panel-lead">{stripMarkdown(state.explanation.summary)}</p>
                  <FactorsBlock
                    explanation={state.explanation}
                    describeValue={describeFactorValue}
                  />
                  <p className="band-caption stack-4">
                    Katkılar TL cinsindendir ve modelin ortalama tahmininden sapmayı gösterir.
                  </p>
                </>
              ) : (
                <SkeletonRows rows={6} label="Fiyat faktörleri hesaplanıyor" />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/** API özeti markdown vurgu (**kalın**) içerir; düz metne çevirir. */
function stripMarkdown(text: string): string {
  return text.replace(/\*\*/g, '')
}
