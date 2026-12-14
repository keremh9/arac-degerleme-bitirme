// Fiyat Koçu göstergesi: yazılan fiyatı modelin tahmini ve güven aralığıyla
// karşılaştırır.
//
// İki yerde kullanılır:
//   * Değerleme raporunda (ReportParts.tsx → PriceCoach)
//   * İlan verme formunda, istenen satış fiyatının altında (canlı)
//
// Yorum tamamen konformal aralık üzerinden üretilir; sabit eşik yoktur.
// İlan formunda ek olarak vitrin etiketi (fırsat / piyasa değerinde / üstü)
// gösterilir; etiket backend'in `deal_threshold_pct` kuralıyla aynıdır.

import { useDeferredValue } from 'react'

import { formatPrice } from '../lib/format'

export interface PriceCoachVerdict {
  tone: 'inside' | 'high' | 'low'
  message: string
}

/** Aralıkla karşılaştırma: fiyat alt–üst bandın neresinde? */
export function compareToBand(price: number, lower: number, upper: number): PriceCoachVerdict {
  if (price >= lower && price <= upper) {
    return {
      tone: 'inside',
      message: 'Piyasa aralığında. Bu fiyat modelin %80 güven aralığının içinde kalıyor.',
    }
  }

  if (price > upper) {
    const overPct = ((price - upper) / upper) * 100
    return {
      tone: 'high',
      message: `Aralığın %${overPct.toFixed(1).replace('.', ',')} üzerinde. Bu fiyattan satış süresi uzayabilir.`,
    }
  }

  const underPct = ((lower - price) / lower) * 100
  return {
    tone: 'low',
    message: `Aralığın %${underPct.toFixed(1).replace('.', ',')} altında. Bu fiyatta araç hızlı satılabilir.`,
  }
}

/** "850.000" / "850000" / "850.000,50" → sayı; çözülemezse null. */
export function parsePrice(text: string): number | null {
  const cleaned = text.replace(/\s/g, '').replace(/\./g, '').replace(',', '.')
  if (!cleaned) return null
  const value = Number(cleaned)
  if (!Number.isFinite(value) || value <= 0) return null
  return value
}

export interface PriceCoachHintProps {
  text: string
  lower: number
  upper: number
  prediction: number
  prefix: string
  /** İlanda vitrin etiketi de gösterilir. */
  showStatus?: boolean
  /** Backend'deki fırsat eşiği (yüzde, pozitif sayı). */
  dealThresholdPct?: number
}

/**
 * Canlı yorum satırı. Boş/geçersiz girdide sessizce `null` döner; çağıran
 * taraf kendi boş durum metnini gösterir.
 */
export function PriceCoachHint({
  text,
  lower,
  upper,
  prediction,
  prefix,
  showStatus = false,
  dealThresholdPct = 10,
}: PriceCoachHintProps) {
  const deferred = useDeferredValue(text)
  const parsed = parsePrice(deferred)
  if (parsed === null) return null

  const verdict = compareToBand(parsed, lower, upper)
  const diffPct = prediction > 0 ? ((parsed - prediction) / prediction) * 100 : 0
  const isDeal = diffPct <= -Math.abs(dealThresholdPct)

  return (
    <div className="coach-result" aria-live="polite">
      <p className="coach-verdict" data-tone={verdict.tone}>
        {verdict.message}
      </p>

      {showStatus ? (
        <p className="coach-status">
          <span className="tag" data-price-status={isDeal ? 'deal' : diffPct > 5 ? 'high' : 'fair'}>
            {isDeal ? 'Fırsat etiketi alır' : diffPct > 5 ? 'Piyasa üstü' : 'Piyasa değerinde'}
          </span>
          <span className="coach-diff num">
            Modele göre {diffPct >= 0 ? '+' : '−'}
            {Math.abs(diffPct).toFixed(1).replace('.', ',')}%
          </span>
        </p>
      ) : null}

      <p className="coach-hint">
        {prefix} için modelin %80 konformal aralığı{' '}
        <strong className="num">
          {formatPrice(lower)} – {formatPrice(upper)}
        </strong>
        , net tahmin <strong className="num">{formatPrice(prediction)}</strong>. Bu bir
        pazarlık referansıdır; resmî ekspertiz veya yatırım tavsiyesi değildir.
      </p>
    </div>
  )
}
