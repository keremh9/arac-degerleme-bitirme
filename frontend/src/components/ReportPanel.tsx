// Rapor paneli: nokta tahmini, %80 konformal aralık, SHAP faktörleri,
// what-if simülatörü ve emsal tablosu tek sütunda.
//
// Panel bir kart yığını değil; ince çizgilerle ayrılmış tek bir yüzey.

import { formatCount, formatPrice, formatSignedPrice } from '../lib/format'
import type { Comparable, ComparableSummary, Explanation, Valuation } from '../api/types'
import { SkeletonRows } from './ui'

// ---------------------------------------------------------------------------
// Tahmin + aralık
// ---------------------------------------------------------------------------
export function EstimateBlock({ valuation }: { valuation: Valuation }) {
  const span = Math.max(valuation.upper - valuation.lower, 1)
  const lowerPct = 0
  const upperPct = 100
  const markerPct = Math.min(
    100,
    Math.max(0, ((valuation.prediction - valuation.lower) / span) * 100),
  )
  const coveragePct = Math.round(valuation.coverage * 100)

  return (
    <div>
      <div className="estimate">
        <span className="estimate-value">{formatPrice(valuation.prediction)}</span>
        <span className="estimate-label">tahmini piyasa değeri</span>
      </div>

      <div className="band">
        <div
          className="band-track"
          role="img"
          aria-label={`Güven aralığı ${formatPrice(valuation.lower)} ile ${formatPrice(valuation.upper)} arası, tahmin ${formatPrice(valuation.prediction)}`}
        >
          <div
            className="band-fill"
            style={{ left: `${lowerPct}%`, right: `${100 - upperPct}%` }}
          />
          <div className="band-marker" style={{ left: `${markerPct}%` }} />
        </div>
        <div className="band-scale">
          <span>{formatPrice(valuation.lower)}</span>
          <span>{formatPrice(valuation.upper)}</span>
        </div>
        <p className="band-caption">
          %{coveragePct} güven aralığı. Gerçek fiyat bu bandın dışına çıkabilir; bant daraldıkça
          tahmin güvenilirleşir.
        </p>
      </div>

      {valuation.notes.length > 0 ? (
        <ul className="notes">
          {valuation.notes.map((note) => (
            <li key={note}>
              <strong>Not:</strong> {note}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// SHAP faktörleri
// ---------------------------------------------------------------------------
export function FactorsBlock({
  explanation,
  describeValue,
}: {
  explanation: Explanation
  describeValue: (feature: string, value: string | number | null) => string | null
}) {
  const positives = explanation.top_positive
  const negatives = explanation.top_negative
  const factors = [...positives, ...negatives]
  const scale = Math.max(
    ...factors.map((factor) => Math.abs(factor.contribution)),
    1,
  )

  if (factors.length === 0) {
    return <p className="panel-lead">Bu araç için belirgin bir fiyat etkisi öne çıkmadı.</p>
  }

  return (
    <div className="factors">
      {factors.map((factor) => {
        const direction = factor.contribution > 0 ? 'up' : 'down'
        const width = Math.min(50, (Math.abs(factor.contribution) / scale) * 50)
        const value = describeValue(factor.feature, factor.value)

        return (
          <div className="factor" key={`${factor.feature}-${factor.contribution}`}>
            <div className="factor-name">
              {factor.label}
              {value ? <span className="factor-value">{value}</span> : null}
            </div>
            <div className="factor-bar" aria-hidden="true">
              <div
                className="factor-fill"
                data-direction={direction}
                style={{ width: `${width}%` }}
              />
            </div>
            <div className="factor-amount" data-direction={direction}>
              {formatSignedPrice(factor.contribution)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Emsal tablosu
// ---------------------------------------------------------------------------
export function ComparablesTable({
  comparables,
  summary,
  loading,
}: {
  comparables: Comparable[]
  summary: ComparableSummary | null
  loading?: boolean
}) {
  if (loading) {
    return <SkeletonRows rows={4} label="Emsal ilanlar yükleniyor" />
  }

  if (comparables.length === 0) {
    return (
      <p className="panel-lead">
        Bu marka ve model için yakın emsal bulunamadı. Tahmin yalnızca modelin genel eğilimine
        dayanıyor.
      </p>
    )
  }

  return (
    <>
      <div className="table-wrap">
        <table className="data">
          <caption>
            {formatCount(comparables.length, 'emsal ilan', 'emsal ilan')} — en benzer üstte.
            {summary?.median_price != null
              ? ` Ortanca fiyat ${formatPrice(summary.median_price)}.`
              : ''}
          </caption>
          <thead>
            <tr>
              <th scope="col">Araç</th>
              <th scope="col" className="num">
                Yıl
              </th>
              <th scope="col" className="num">
                Kilometre
              </th>
              <th scope="col">Yakıt</th>
              <th scope="col">Şehir</th>
              <th scope="col" className="price">
                Fiyat
              </th>
            </tr>
          </thead>
          <tbody>
            {comparables.map((item, index) => (
              <tr key={`${item.brand}-${item.model}-${item.model_year}-${item.km}-${index}`}>
                <td>
                  {item.brand} {item.model}
                  {item.equipment ? <span className="board-sub">{item.equipment}</span> : null}
                </td>
                <td className="num">{Math.round(item.model_year)}</td>
                <td className="num">{Math.round(item.km).toLocaleString('tr-TR')}</td>
                <td>{item.fuel_type ?? '—'}</td>
                <td>{item.city ?? '—'}</td>
                <td className="price">{formatPrice(item.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {summary ? (
        <p className="band-caption">
          Emsal aralığı {formatPrice(summary.min_price)} – {formatPrice(summary.max_price)}.
        </p>
      ) : null}
    </>
  )
}
