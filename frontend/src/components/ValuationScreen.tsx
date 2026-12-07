// Değerleme ekranı: solda araç formu, sağda tek rapor paneli.
//
// Soldaki form 5, sağdaki rapor 7 sütun: simetrik iki eşit kart değil.
// Rapor panelinin içinde sırayla tahmin + aralık, SHAP faktörleri,
// what-if simülatörü ve emsal tablosu bulunur.

import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { valuationApi } from '../api/endpoints'
import type { Comparable, ComparableSummary, Explanation, Valuation, VehicleInput } from '../api/types'
import { describeFactorValue, draftToVehicleInput, vehicleTitle } from '../lib/vehicle'
import type { FormError, VehicleDraft } from '../lib/vehicle'
import { ComparablesTable, EstimateBlock, FactorsBlock } from './ReportPanel'
import { SkeletonRows } from './ui'
import { VehicleForm } from './VehicleForm'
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
}

export function ValuationScreen({ draft, onDraftChange }: ValuationScreenProps) {
  const [state, setState] = useState<ValuationState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<keyof VehicleDraft | null>(null)
  const [compsLoading, setCompsLoading] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [])

  // Değerlemeyi çalıştırır. Kararlı bir işlev olması, açılıştaki otomatik
  // çağrının tek kez (geliştirme kipinde iki kez, ikincisi tamamlanır)
  // çalışmasını sağlar.
  const perform = useCallback(async (vehicle: VehicleInput, signal: AbortSignal) => {
    setLoading(true)
    setCompsLoading(true)
    setError(null)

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

      // Açıklama ve emsaller tahminden bağımsız; biri gecikirse diğeri
      // gösterilmeye devam eder.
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
      setError(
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
  }, [])

  const submit = useCallback(() => {
    setError(null)
    setErrorField(null)

    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(draft)
    } catch (caught) {
      const formError = caught as FormError
      setError(formError.message)
      setErrorField(formError.field ?? null)
      return
    }

    // Önceki istek hâlâ uçuyorsa iptal et: en son gönderilen değerler geçerli.
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    void perform(vehicle, controller.signal)
  }, [draft, perform])

  // İlk açılışta rapor paneli boş kalmasın diye başlangıç aracı bir kez
  // hesaplanır. StrictMode'da efekt iki kez çalışır; ilk istek iptal edilir,
  // ikincisi tamamlanır ve panel dolar.
  const initialDraft = useRef(draft)
  useEffect(() => {
    const controller = new AbortController()
    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(initialDraft.current)
    } catch {
      return () => controller.abort()
    }
    void perform(vehicle, controller.signal)
    return () => controller.abort()
  }, [perform])

  return (
    <section className="section" aria-labelledby="valuation-title">
      <div className="section-head">
        <div>
          <h1 id="valuation-title" className="page-title">
            Aracınızın piyasa değerini görün
          </h1>
          <p className="section-note">
            Model, 202 bin gerçek ilanla eğitildi. Tahminin yanında %80 güven aralığı ve fiyatı
            hangi özelliklerin çektiği birlikte gelir.
          </p>
        </div>
      </div>

      <div className="grid12">
        <div className="col-form">
          <VehicleForm
            draft={draft}
            onChange={onDraftChange}
            onSubmit={submit}
            busy={loading}
            submitLabel="Fiyatı Hesapla"
            error={error}
            errorField={errorField}
          />
        </div>

        <div className="col-report">
          <div className="report" ref={reportRef}>
            <div className="report-head">
              <div>
                <p className="report-vehicle">
                  {state ? vehicleTitle(state.vehicle) : 'Rapor bekleniyor'}
                </p>
                <p className="report-meta">
                  {state
                    ? [
                        `${Math.round(state.vehicle.km).toLocaleString('tr-TR')} km`,
                        state.vehicle.fuel_type ?? null,
                        state.vehicle.transmission ?? null,
                        state.vehicle.city ?? null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Formu doldurup “Fiyatı Hesapla” düğmesine basın.'}
                </p>
              </div>
              {state?.valuation.novelty_score != null && state.valuation.novelty_score > 0.5 ? (
                <span className="tag" title="Bu araç eğitim verisinde seyrek görülen bir profil">
                  Seyrek profil
                </span>
              ) : null}
            </div>

            <div className="report-body">
              {loading && !state ? (
                <SkeletonRows rows={4} label="Fiyat tahmini hesaplanıyor" />
              ) : state ? (
                <EstimateBlock valuation={state.valuation} />
              ) : (
                <p className="panel-lead">
                  Tahmin burada görünecek: nokta değeri, alt ve üst sınır.
                </p>
              )}
            </div>

            {state ? (
              <>
                <div className="panel-section">
                  <h3>Fiyatı ne değiştiriyor?</h3>
                  {state.explanation ? (
                    <>
                      <p className="panel-lead">{stripMarkdown(state.explanation.summary)}</p>
                      <div className="stack-4">
                        <FactorsBlock
                          explanation={state.explanation}
                          describeValue={describeFactorValue}
                        />
                      </div>
                      <p className="band-caption">
                        Katkılar TL cinsindendir ve modelin ortalama tahmininden sapmayı gösterir.
                      </p>
                    </>
                  ) : (
                    <SkeletonRows rows={5} label="Fiyat faktörleri hesaplanıyor" />
                  )}
                </div>

                <div className="panel-section">
                  <h3>Fiyatı ne değiştirir?</h3>
                  <WhatIfSimulator base={state.vehicle} />
                </div>

                <div className="panel-section">
                  <h3>Emsal araçlar</h3>
                  {compsLoading ? (
                    <SkeletonRows rows={4} label="Emsal ilanlar yükleniyor" />
                  ) : (
                    <ComparablesTable
                      comparables={state.comparables}
                      summary={state.summary}
                    />
                  )}
                </div>
              </>
            ) : null}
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
