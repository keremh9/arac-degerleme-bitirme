// Sayfa 4 — Sonuç ve Analiz Raporu
//
// Rapor sayfası tüm veri isteklerini kendi yönetir:
//
//   POST /predict     → net değer, konformal aralık, 2026 gider özeti
//   POST /explain     → SHAP katkıları (hata verirse temiz "yeniden dene")
//   GET  /comparables → veri seti emsal medyanı ve aralığı
//   POST /expenses    → plaka değişimi gibi bir seçim değiştiğinde yalnızca
//                       gider özetini günceller (değerleme tekrarlanmaz)
//
// Düzen:
//   Üst şerit : teknik künye + "Bilgileri Düzenle"
//   Sol kart  : net değer + konformal bant + 5 bantlı gösterge
//   Sağ kart  : SHAP karar analizi (yeşil/kırmızı çubuklar)
//   Orta şerit: emsal kıyaslaması
//   Alt sol   : hafif fiyat koçu · Alt sağ: 2026 gider ve vergi özeti

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ApiError, valuationApi } from '../api/client'
import type {
  ComparableResponse,
  Explanation,
  GiderOzeti,
  PredictionResponse,
  PredictBody,
} from '../api/types'
import type { FlowState } from '../lib/flow'
import { teknikNumber, teknikText, toSelection } from '../lib/flow'
import { CompareBar, ExpenseCard, PriceCoach, ReportStrip, ShapCard, ValueCard } from './ReportParts'
import { ErrorState, SkeletonBlock } from './ui'

interface ReportPageProps {
  flow: FlowState
  onEdit: () => void
  /**
   * "Bu Bilgilerle İlan Ver": ilan formuna hazır araçla geçer. Net tahmini
   * fiyat da iletilir; form "İstenen Satış Fiyatı" alanına bu değeri yazar.
   * Tahmin henüz gelmediyse (veya hata verdiyse) ``null`` gider.
   */
  onCreateListing: (prediction: number | null) => void
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return fallback
}

export function ReportPage({ flow, onEdit, onCreateListing }: ReportPageProps) {
  const selection = useMemo(() => toSelection(flow), [flow])

  // Tahmin gövdesi: seçim ve km/hasar değişmedikçe kimliği değişmez.
  const body = useMemo<PredictBody | null>(() => {
    if (!selection) return null
    return {
      brand: selection.marka,
      model: selection.model,
      model_year: selection.yil,
      km: flow.km,
      equipment: selection.paket,
      engine_cc: teknikNumber(selection.teknik, 'engine_cc'),
      engine_power_hp: teknikNumber(selection.teknik, 'engine_power_hp'),
      door_count: teknikNumber(selection.teknik, 'door_count'),
      fuel_type: teknikText(selection.teknik, 'fuel_type'),
      // Vites, künyedeki baskın değer değil kullanıcının seçimidir; paket tek
      // vitesliyse bu değer künyedeki tek seçenektir.
      transmission: selection.vites || teknikText(selection.teknik, 'transmission'),
      body_type: teknikText(selection.teknik, 'body_type'),
      drive_type: teknikText(selection.teknik, 'drive_type'),
      // İl / Şehir hem tahmine hem SHAP açıklamasına gider. Değer her zaman
      // lib/cities.ts listesinden gelir (bkz. flow.sehir / normalizeCity).
      city: flow.sehir,
      damage_record: flow.agirHasar ? 1 : 0,
      damage_unspecified: 0,
    }
  }, [selection, flow.km, flow.agirHasar, flow.sehir])

  const [data, setData] = useState<PredictionResponse | null>(null)
  const [predictionError, setPredictionError] = useState<string | null>(null)
  const [predictionLoading, setPredictionLoading] = useState(true)
  const [predictionRetry, setPredictionRetry] = useState(0)

  const [explanation, setExplanation] = useState<Explanation | null>(null)
  const [explainError, setExplainError] = useState<string | null>(null)
  const [explainLoading, setExplainLoading] = useState(true)
  const [explainRetry, setExplainRetry] = useState(0)

  const [comparables, setComparables] = useState<ComparableResponse | null>(null)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [compareLoading, setCompareLoading] = useState(true)

  const [gider, setGider] = useState<GiderOzeti | null>(null)
  const [plakaDegisimi, setPlakaDegisimi] = useState(false)
  const [giderError, setGiderError] = useState<string | null>(null)
  const [giderLoading, setGiderLoading] = useState(false)

  // --- Tahmin -----------------------------------------------------------
  useEffect(() => {
    if (!body) return

    const controller = new AbortController()
    setPredictionLoading(true)
    setPredictionError(null)

    valuationApi
      .predict(body, controller.signal)
      .then((response) => {
        setData(response)
        setGider(response.gider_ozeti)
        setPredictionLoading(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setPredictionError(messageOf(error, 'Değerleme tamamlanamadı.'))
        setPredictionLoading(false)
      })

    return () => controller.abort()
  }, [body, predictionRetry])

  // --- SHAP -------------------------------------------------------------
  useEffect(() => {
    if (!body) return

    const controller = new AbortController()
    setExplainLoading(true)
    setExplainError(null)

    valuationApi
      .explain(body, controller.signal)
      .then((response) => {
        setExplanation(response)
        setExplainLoading(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setExplainError(messageOf(error, 'SHAP açıklaması alınamadı.'))
        setExplainLoading(false)
      })

    return () => controller.abort()
  }, [body, explainRetry])

  // --- Emsaller ---------------------------------------------------------
  useEffect(() => {
    if (!selection) return
    const current = selection

    const controller = new AbortController()
    setCompareLoading(true)
    setCompareError(null)

    valuationApi
      .comparables(
        {
          brand: current.marka,
          model: current.model,
          model_year: current.yil,
          km: flow.km,
        },
        controller.signal,
      )
      .then((response) => {
        setComparables(response)
        setCompareLoading(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setCompareError(messageOf(error, 'Emsal kayıtlar alınamadı.'))
        setCompareLoading(false)
      })

    return () => controller.abort()
    // Emsaller yalnızca araç kimliği ve km değişince yeniden istenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.marka, selection?.model, selection?.yil, flow.km])

  // --- Plaka değişimi: yalnızca gider özeti yenilenir --------------------
  const togglePlaka = useCallback(
    (value: boolean) => {
      setPlakaDegisimi(value)
      setGiderError(null)
      if (!body) return

      const controller = new AbortController()
      setGiderLoading(true)
      valuationApi
        .expenses({ ...body, plaka_degisimi: value }, controller.signal)
        .then((response) => {
          setGider(response)
          setGiderLoading(false)
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return
          setGiderError(messageOf(error, 'Gider özeti güncellenemedi.'))
          setGiderLoading(false)
        })
    },
    [body],
  )

  if (!selection) {
    return (
      <div className="shell" style={{ paddingTop: 'var(--space-7)' }}>
        <ErrorState
          title="Araç seçimi eksik"
          action={
            <button type="button" className="btn btn-primary" onClick={onEdit}>
              Araç Seç
            </button>
          }
        >
          Rapor üretmek için marka, model, yıl ve paket seçmelisiniz.
        </ErrorState>
      </div>
    )
  }

  return (
    <div className="shell">
      <ReportStrip
        selection={selection}
        km={flow.km}
        hasDamage={flow.agirHasar}
        city={flow.sehir}
        onEdit={onEdit}
        onCreateListing={() => onCreateListing(data?.valuation.prediction ?? null)}
      />

      {predictionLoading ? (
        <div
          className="card"
          style={{ marginTop: 'var(--space-5)', padding: 'var(--space-6)' }}
          role="status"
          aria-live="polite"
        >
          <SkeletonBlock label="Değerleme hesaplanıyor" />
          <div style={{ marginTop: 'var(--space-4)' }}>
            <SkeletonBlock label="Konformal güven aralığı hesaplanıyor" />
          </div>
        </div>
      ) : predictionError ? (
        <div style={{ marginTop: 'var(--space-5)' }}>
          <ErrorState
            title="Değerleme hesaplanamadı"
            action={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setPredictionRetry((n) => n + 1)}
              >
                Yeniden Dene
              </button>
            }
          >
            {predictionError}
          </ErrorState>
        </div>
      ) : data ? (
        <>
          <div className="report-grid">
            <ValueCard data={data} />
            <ShapCard
              explanation={explanation}
              loading={explainLoading}
              error={explainError}
              onRetry={() => setExplainRetry((n) => n + 1)}
            />
          </div>

          <CompareBar
            comparables={comparables}
            prediction={data.valuation.prediction}
            loading={compareLoading}
            error={compareError}
          />

          <div className="bottom-grid">
            <PriceCoach
              lower={data.valuation.lower}
              upper={data.valuation.upper}
              prediction={data.valuation.prediction}
              prefix={`${selection.marka} ${selection.model}`}
            />

            {gider ? (
              <ExpenseCard
                gider={gider}
                plakaDegisimi={plakaDegisimi}
                onTogglePlaka={togglePlaka}
                updating={giderLoading}
                error={giderError}
              />
            ) : (
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">2026 Gider ve Vergi Özeti</h2>
                    <p className="card-note">Henüz hesaplanmadı</p>
                  </div>
                </div>
                <div className="card-body">
                  <p className="card-note">Gider özeti bu tahmin için üretilemedi.</p>
                </div>
              </section>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}
