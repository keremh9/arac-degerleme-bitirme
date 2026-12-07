// Giriş bölümü: iddialı başlık, ölçüm şeridi ve değerleme formunun kendisi.
//
// Form vitrinin parçası: sayfa açılır açılmaz kullanılabilir, ayrı bir
// "hemen başla" düğmesine gerek yok.

import { formatNumber, formatPrice } from '../lib/format'
import type { Valuation } from '../api/types'
import { VehicleForm } from './VehicleForm'
import type { VehicleDraft } from '../lib/vehicle'
import type { FormError } from '../lib/vehicle'

export interface HeroProps {
  draft: VehicleDraft
  onDraftChange: (patch: Partial<VehicleDraft>) => void
  onSubmit: () => void
  busy: boolean
  error: string | null
  errorField: keyof VehicleDraft | null
  /** Son hesaplanan tahmin: formun altında tek satır özet. */
  latest: { vehicleTitle: string; valuation: Valuation } | null
  onShowReport: () => void
  listingCount: number | null
  onStartListing: () => void
}

/** Ölçüm şeridindeki sayılar modelin kendi raporlarından gelir. */
const STATS = [
  { value: '202.282', label: 'eğitimde kullanılan gerçek ilan' },
  { value: '%80', label: 'konformal güven aralığı' },
  { value: '0,97', label: 'test R² değeri' },
]

export function Hero({
  draft,
  onDraftChange,
  onSubmit,
  busy,
  error,
  errorField,
  latest,
  onShowReport,
  listingCount,
  onStartListing,
}: HeroProps) {
  return (
    <section className="hero">
      <div className="shell hero-inner">
        <p className="eyebrow">Makine öğrenmesiyle ikinci el araç değerleme</p>
        <h1 className="hero-title stack-3">
          Aracınızın <em>gerçek</em> piyasa değerini öğrenin.
        </h1>
        <p className="hero-lead">
          İlan sitelerindeki istenen fiyat bir tahmin değil, bir temenni. Araç Değer, 202 bin
          gerçek ilanla eğitilmiş modelle size piyasanın ne dediğini gösterir — bir aralıkla
          birlikte.
        </p>

        <div className="stat-strip">
          {STATS.map((stat) => (
            <div className="stat" key={stat.label}>
              <p className="stat-value">{stat.value}</p>
              <p className="stat-label">{stat.label}</p>
            </div>
          ))}
        </div>

        <div className="quote-card stack-6">
          <div className="quote-head">
            <div>
              <p className="quote-title">Aracınızı girin</p>
              <p className="quote-sub">
                Marka, model, yıl ve kilometre yeterli. Teknik alanlar isteğe bağlı.
              </p>
            </div>
            <span className="tag tag-brand">Ücretsiz · üyelik gerekmez</span>
          </div>

          <HeroQuoteBody
            draft={draft}
            onDraftChange={onDraftChange}
            onSubmit={onSubmit}
            busy={busy}
            error={error}
            errorField={errorField}
          />

          <div className="quote-foot">
            {latest ? (
              <button type="button" className="quote-foot-note link-btn" onClick={onShowReport}>
                Son tahmin: <strong>{latest.vehicleTitle}</strong> için{' '}
                <strong>{formatPrice(latest.valuation.prediction)}</strong> — raporu gör
              </button>
            ) : (
              <p className="quote-foot-note">
                Ortalama hesaplama süresi <strong>0,3 saniye</strong>. Girdiğiniz bilgiler
                kaydedilmez.
              </p>
            )}
            {listingCount !== null ? (
              <button type="button" className="btn btn-sm" onClick={onStartListing}>
                İlan mı vereceksiniz? <span className="num">({formatNumber(listingCount)})</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  )
}

// Formun gövdesi ayrı bileşen: Hero'nun okunabilirliği için.
function HeroQuoteBody({
  draft,
  onDraftChange,
  onSubmit,
  busy,
  error,
  errorField,
}: {
  draft: VehicleDraft
  onDraftChange: (patch: Partial<VehicleDraft>) => void
  onSubmit: () => void
  busy: boolean
  error: string | null
  errorField: keyof VehicleDraft | null
}) {
  return (
    <div className="quote-body">
      <VehicleForm
        draft={draft}
        onChange={onDraftChange}
        onSubmit={onSubmit}
        busy={busy}
        submitLabel="Fiyatı Hesapla"
        error={error}
        errorField={errorField}
        variant="quote"
      />
    </div>
  )
}

export type { FormError }
