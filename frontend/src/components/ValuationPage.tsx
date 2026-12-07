// Araç Değerle sayfası.
//
// Sayfa açıldığında rapor YOKTUR: solda boş form, sağda kısa yönlendirme.
// "Fiyatı Hesapla"ya basıldığında sağ sütunda araç fotoğrafı + tahmin + %80
// aralık ve altında üç sekmeli içerik (SHAP / senaryo / emsaller) açılır.
// Böylece form sola yaslanıp sağda metrelerce uzayan boşluk oluşmaz.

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
import { carImage, carImageFallback, defaultCarImage } from '../utils/carImages'
import { ComparablesTable, EstimateBlock, FactorsBlock } from './ReportPanel'
import { SkeletonRows } from './ui'
import { VehicleForm } from './VehicleForm'
import { WhatIfSimulator } from './WhatIfSimulator'

type Tab = 'etkenler' | 'senaryo' | 'emsaller'

const TABS: { key: Tab; label: string }[] = [
  { key: 'etkenler', label: 'Fiyat Etkenleri (SHAP)' },
  { key: 'senaryo', label: 'Senaryo (What-If)' },
  { key: 'emsaller', label: 'Benzer Emsaller' },
]

interface ReportState {
  vehicle: VehicleInput
  valuation: Valuation
  explanation: Explanation | null
  comparables: Comparable[]
  summary: ComparableSummary | null
}

export interface ValuationPageProps {
  draft: VehicleDraft
  onDraftChange: (patch: Partial<VehicleDraft>) => void
  vehiclePhotoUrl: string
  onVehiclePhotoUrlChange: (value: string) => void
}

export function ValuationPage({
  draft,
  onDraftChange,
  vehiclePhotoUrl,
  onVehiclePhotoUrlChange,
}: ValuationPageProps) {
  const [state, setState] = useState<ReportState | null>(null)
  const [loading, setLoading] = useState(false)
  const [compsLoading, setCompsLoading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<keyof VehicleDraft | null>(null)
  const [tab, setTab] = useState<Tab>('etkenler')

  const controllerRef = useRef<AbortController | null>(null)
  const reportRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const perform = useCallback(async (vehicle: VehicleInput, signal: AbortSignal) => {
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
      setTab('etkenler')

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

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    void perform(vehicle, controller.signal)

    window.setTimeout(() => {
      reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 150)
  }, [draft, perform])

  const photo =
    vehiclePhotoUrl.trim() ||
    (state
      ? carImage({
          brand: state.vehicle.brand,
          model: state.vehicle.model,
          bodyType: state.vehicle.body_type,
        })
      : '')

  return (
    <div className="shell page-grid">
      <section className="page-form" aria-labelledby="valuation-form-title">
        <div className="page-head">
          <h1 id="valuation-form-title">Araç Değerle</h1>
          <p className="page-note">
            Aracın bilgilerini girin; model bu araç için piyasa değerini ve %80 güven aralığını
            hesaplasın.
          </p>
        </div>

        <VehicleForm
          draft={draft}
          onChange={onDraftChange}
          onSubmit={submit}
          busy={loading}
          submitLabel="Fiyatı Hesapla"
          error={error}
          errorField={errorField}
        >
          <div className="field">
            <label htmlFor="valuation-photo">Fotoğraf bağlantısı (isteğe bağlı)</label>
            <input
              id="valuation-photo"
              className="input"
              value={vehiclePhotoUrl}
              onChange={(event) => onVehiclePhotoUrlChange(event.target.value)}
              placeholder="Boş bırakılırsa marka ve modele göre seçilir"
              autoComplete="off"
            />
          </div>
        </VehicleForm>
      </section>

      <section className="page-side" ref={reportRef} aria-live="polite">
        {failure ? (
          <div className="state" data-tone="error" role="alert">
            <p className="state-title">Fiyat hesaplanamadı</p>
            <p className="state-text">{failure}</p>
          </div>
        ) : !state ? (
          <div className="side-guide">
            <h2>Rapor burada açılacak</h2>
            <p className="side-guide-text">
              Soldaki dört zorunlu alanı doldurup <strong>Fiyatı Hesapla</strong> düğmesine basın.
              Tahmini fiyat, %80 güven aralığı, fiyatı belirleyen etkenler, senaryo simülatörü ve
              emsal ilanlar bu sütunda sekmeler hâlinde görünür.
            </p>
            <ul className="side-guide-list">
              <li>Tahmin, 202.282 gerçek ilanla eğitilmiş modele dayanır.</li>
              <li>%80 aralık, konformal yöntemle hesaplanır.</li>
              <li>Etkenler SHAP katkılarıdır; TL cinsindendir.</li>
            </ul>
          </div>
        ) : (
          <article className="report">
            <div className="report-vehicle-head">
              <img
                className="report-photo"
                src={photo}
                alt={`${state.vehicle.brand} ${state.vehicle.model}`}
                onError={(event) => {
                  const target = event.currentTarget
                  const fallback = carImageFallback(state.vehicle.body_type)
                  if (target.dataset.fallback === '1') {
                    target.src = defaultCarImage()
                    target.dataset.fallback = '2'
                    return
                  }
                  if (target.dataset.fallback !== '2') {
                    target.src = fallback
                    target.dataset.fallback = '1'
                  }
                }}
              />
              <div className="report-vehicle-info">
                <h2>{vehicleTitle(state.vehicle)}</h2>
                <p className="listing-sub">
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

            <div className="report-body">
              {loading ? (
                <SkeletonRows rows={4} label="Fiyat tahmini hesaplanıyor" />
              ) : (
                <EstimateBlock valuation={state.valuation} />
              )}
            </div>

            <div className="tabs" role="tablist" aria-label="Rapor ayrıntıları">
              {TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  id={`tab-${item.key}`}
                  aria-selected={tab === item.key}
                  aria-controls={`panel-${item.key}`}
                  className="tab"
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div
              className="tab-panel"
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              tabIndex={0}
            >
              {tab === 'etkenler' ? (
                state.explanation ? (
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
                  <SkeletonRows rows={6} label="Fiyat etkenleri hesaplanıyor" />
                )
              ) : tab === 'senaryo' ? (
                <WhatIfSimulator base={state.vehicle} />
              ) : compsLoading ? (
                <SkeletonRows rows={5} label="Emsal ilanlar yükleniyor" />
              ) : (
                <ComparablesTable comparables={state.comparables} summary={state.summary} />
              )}
            </div>
          </article>
        )}
      </section>
    </div>
  )
}

/** API özeti **kalın** vurgusu içerir; düz metne çevirir. */
function stripMarkdown(text: string): string {
  return text.replace(/\*\*/g, '')
}
