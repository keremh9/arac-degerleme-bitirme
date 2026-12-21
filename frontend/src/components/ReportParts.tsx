// Sayfa 4 — Sonuç ve Analiz Raporu, parçalarına ayrılmış bileşenler.
//
// Her alt bileşen tek bir görev yapar ve gerçek veriden beslenir:
//   * ValueCard   — net değer + konformal güven aralığı + 5 bantlı gösterge
//   * ShapCard    — POST /explain'ten gelen gerçek SHAP katkıları (yeşil/kırmızı)
//   * CompareBar  — GET /comparables'tan gelen emsal medyanı ve aralığı
//   * PriceCoach  — kullanıcının fiyatını konformal aralıkla karşılaştırır
//   * ExpenseCard — 2026 gider/vergi özetini tablo olarak gösterir

import { useState } from 'react'

import type {
  ComparableResponse,
  Explanation,
  GiderOzeti,
  PredictionResponse,
  VehicleSelection,
} from '../api/types'
import {
  formatKm,
  formatNumber,
  formatPrice,
  formatPriceNumber,
  formatSignedPrice,
  formatYear,
} from '../lib/format'
import { teknikGorunum } from '../lib/flow'
import { PriceCoachHint, parsePrice } from './PriceCoachHint'
import { ErrorState, SkeletonBlock } from './ui'

// ---------------------------------------------------------------------------
// Üst şerit: teknik künye + Bilgileri Düzenle
// ---------------------------------------------------------------------------
export function ReportStrip({
  selection,
  km,
  hasDamage,
  city,
  onEdit,
  onCreateListing,
}: {
  selection: VehicleSelection
  km: number
  hasDamage: boolean
  city: string
  onEdit: () => void
  onCreateListing: () => void
}) {
  return (
    <div className="report-strip">
      <div className="report-strip-title">
        <span className="eyebrow">Değerleme raporu</span>
        {/* Not: "Bu Bilgilerle İlan Ver" düğmesi araç künyesini **ve** net
            tahmini fiyatı ilan formuna taşır (bkz. ReportPage →
            onCreateListing(prediction)). */}
        <h1>
          {selection.marka} {selection.model} {formatYear(selection.yil)}
        </h1>
        <div className="report-strip-meta">
          <span className="tag">{selection.paket}</span>
          {selection.teknik ? (
            <>
              {teknikGorunum(selection.teknik, 'engine_cc') ? (
                <span className="tag">{teknikGorunum(selection.teknik, 'engine_cc')}</span>
              ) : null}
              {teknikGorunum(selection.teknik, 'fuel_type') ? (
                <span className="tag">{teknikGorunum(selection.teknik, 'fuel_type')}</span>
              ) : null}
              {selection.vites || teknikGorunum(selection.teknik, 'transmission') ? (
                <span className="tag">
                  {selection.vites || teknikGorunum(selection.teknik, 'transmission')}
                </span>
              ) : null}
              {teknikGorunum(selection.teknik, 'body_type') ? (
                <span className="tag">{teknikGorunum(selection.teknik, 'body_type')}</span>
              ) : null}
              {teknikGorunum(selection.teknik, 'drive_type') ? (
                <span className="tag">{teknikGorunum(selection.teknik, 'drive_type')}</span>
              ) : null}
            </>
          ) : null}
          <span className="tag num">{formatKm(km)}</span>
          {city ? <span className="tag">{city}</span> : null}
          <span className="tag">{hasDamage ? 'Ağır hasar kaydı var' : 'Ağır hasar kaydı yok'}</span>
          {selection.dusukVeri ? (
            <span className="tag tag-warn" title="Veri setinde yeterli kayıt yok">
              * düşük veri
            </span>
          ) : null}
        </div>
      </div>

      <div className="report-strip-actions">
        <button type="button" className="btn" onClick={onEdit}>
          Bilgileri Düzenle
        </button>
        <button type="button" className="btn btn-primary" onClick={onCreateListing}>
          Bu Bilgilerle İlan Ver
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sol ana kart: net değer, konformal band, 5 bantlı ibreli gösterge
// ---------------------------------------------------------------------------
const DIAL_LABELS = [
  'Düşük',
  'Ortalama Altı',
  'Piyasa Ortalaması',
  'Ortalama Üstü',
  'Yüksek',
] as const

/**
 * Bant kademesinin renk belirteci.
 *
 * Renkler `theme.css`'teki `--band-1..5` üzerinden gelir; böylece ana
 * sayfadaki örnek bant ile buradaki ibreli gösterge **aynı** hiyerarşiyi
 * kullanır. 3. kademe kurumsal laciverttir ve beyaz yazıyla okunur.
 */
const DIAL_COLORS = [
  'var(--band-1)',
  'var(--band-2)',
  'var(--band-3)',
  'var(--band-4)',
  'var(--band-5)',
] as const

export function ValueCard({ data }: { data: PredictionResponse }) {
  const { valuation } = data
  const { prediction, lower, upper, coverage } = valuation

  // İbre, konformal aralık içinde tahminin göreli konumuna yerleşir.
  // Aralık dar olduğunda bile tahmin ortada kalır: bu bir "güven
  // göstergesi"dir, matematiksel bir yüzdelik değildir.
  const span = Math.max(upper - lower, 1)
  const withinBand = (prediction - lower) / span
  // 5 bandın her biri %20 genişlikte; ibre kendi bandının ortasında durur.
  const bandIndex = Math.min(Math.max(Math.floor(withinBand * 5), 0), 4)
  const needleLeft = (bandIndex + 0.5) * 20

  const brand = typeof data.vehicle.brand === 'string' ? data.vehicle.brand : ''
  const model = typeof data.vehicle.model === 'string' ? data.vehicle.model : ''

  return (
    <section className="card value-card" aria-labelledby="deger-baslik">
      <div className="value-main">
        <p className="value-label" id="deger-baslik">
          Tahmini net piyasa değeri
        </p>
        <p className="value-number num">{formatPrice(prediction)}</p>

        <div className="value-band">
          <span className="value-band-label">
            %{Math.round(coverage * 100)} güven aralığı
          </span>
          <span className="band-range num">
            {formatPrice(lower)} <span>—</span> {formatPrice(upper)}
          </span>
        </div>

        <p className="card-note" style={{ marginTop: 'var(--space-3)' }}>
          {brand} {model} için konformal yöntemle kalibre edilmiş aralık. Bant, ampirik
          olarak %{Math.round(coverage * 100)} olasılıkla gerçek piyasa fiyatını içerir.
        </p>
      </div>

      <div className="dial">
        <div
          className="dial-track"
          role="img"
          aria-label={`Fiyat göstergesi: ${DIAL_LABELS[bandIndex] ?? 'Piyasa Ortalaması'}`}
        >
          <span />
          <span />
          <span />
          <span />
          <span />
          <span className="dial-needle" style={{ left: `${needleLeft}%` }} />
        </div>
        <div className="dial-labels">
          {DIAL_LABELS.map((label, index) => {
            const active = index === bandIndex
            return (
              <span key={label} data-active={active ? 'true' : undefined}>
                {/* Aktif kademe, kendi renk kademesinden ince bir çizgi alır.
                    Metnin rengi koyu kalır: 10px yeşil/kırmızı yazı beyaz
                    zeminde okunmaz, çizgi ise rengi güvenle taşır. */}
                <span
                  className="dial-marker"
                  aria-hidden="true"
                  style={active ? { background: DIAL_COLORS[index] } : undefined}
                />
                {label}
              </span>
            )
          })}
        </div>
        <div className="dial-scale num">
          <span>{formatPriceNumber(lower)} TL</span>
          <span>{formatPriceNumber(upper)} TL</span>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Sağ kart: SHAP karar analizi
// ---------------------------------------------------------------------------
export function ShapCard({
  explanation,
  loading,
  error,
  onRetry,
}: {
  explanation: Explanation | null
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  // Hata durumunda sonsuz iskelet yok: temiz bir hata ve yeniden dene.
  if (error) {
    return (
      <section className="card" aria-labelledby="shap-baslik">
        <div className="card-head">
          <div>
            <h2 className="card-title" id="shap-baslik">
              Fiyatı Neler Etkiledi?
            </h2>
            <p className="card-note">SHAP tabanlı karar analizi</p>
          </div>
        </div>
        <div className="card-body">
          <ErrorState
            title="Karar analizi alınamadı"
            action={
              <button type="button" className="btn btn-sm" onClick={onRetry}>
                Yeniden Dene
              </button>
            }
          >
            {error}
          </ErrorState>
        </div>
      </section>
    )
  }

  if (loading || !explanation) {
    return (
      <section className="card" aria-labelledby="shap-baslik">
        <div className="card-head">
          <div>
            <h2 className="card-title" id="shap-baslik">
              Fiyatı Neler Etkiledi?
            </h2>
            <p className="card-note">SHAP tabanlı karar analizi</p>
          </div>
        </div>
        <div className="card-body">
          <SkeletonBlock label="Karar analizi hesaplanıyor" />
          <div style={{ marginTop: 'var(--space-4)' }}>
            <SkeletonBlock label="Faktör katkıları" />
          </div>
        </div>
      </section>
    )
  }

  // İki ayrı grup: fiyatı artıranlar ve düşürenler. Her grup kendi içinde
  // mutlak TL büyüklüğüne göre sıralanır ve en fazla 3 etken gösterilir.
  // Çubuk uzunlukları iki grupta ortak ölçek kullanır, böylece gruplar
  // birbiriyle karşılaştırılabilir kalır.
  const byMagnitude = (list: typeof explanation.top_positive) =>
    [...list].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, 3)

  const positiveFactors = byMagnitude(explanation.top_positive)
  const negativeFactors = byMagnitude(explanation.top_negative)

  const maxAbs = Math.max(
    ...[...positiveFactors, ...negativeFactors].map((factor) => Math.abs(factor.contribution)),
    1,
  )

  // Sade etki satırı: etiket solda, işaretli tutar (+) yeşil / (−) kırmızı
  // sağda, altında ince tek yönlü çubuk. Çubuk uzunluğu mutlak TL katkısına
  // göre 0–100% ölçeklenir; iki grup ortak ölçeği paylaşır.
  const renderFactor = (factor: (typeof positiveFactors)[number]) => {
    const positive = factor.contribution >= 0
    const width = Math.max((Math.abs(factor.contribution) / maxAbs) * 100, 2)
    return (
      <div className="factor" key={factor.feature}>
        <div className="factor-head">
          <span className="factor-label">{factor.label}</span>
          <span className="factor-amount" data-sign={positive ? 'positive' : 'negative'}>
            <span className="factor-sign" aria-hidden="true">
              {positive ? '+' : '−'}
            </span>
            {formatSignedPrice(Math.abs(factor.contribution)).replace(/^[+−]/, '')}
          </span>
        </div>
        <div className="factor-bar" aria-hidden="true">
          <span data-sign={positive ? 'positive' : 'negative'} style={{ width: `${width}%` }} />
        </div>
      </div>
    )
  }

  // Özet cümlesi düz Türkçe metindir; olası yıldız (*) işaretleri temizlenir.
  const summaryText = explanation.summary ? explanation.summary.replace(/\*/g, '').trim() : ''

  return (
    <section className="card" aria-labelledby="shap-baslik">
      <div className="card-head">
        <div>
          <h2 className="card-title" id="shap-baslik">
            Fiyatı Neler Etkiledi?
          </h2>
          <p className="card-note">Fiyatı yukarı (+) ve aşağı (−) çeken başlıca etkenler</p>
        </div>
      </div>

      <div className="card-body">
        <div className="factor-groups">
          <div className="factor-group">
            <h3 className="factor-group-title" data-sign="positive">
              Fiyatı Artıran Başlıca Etkenler
            </h3>
            {positiveFactors.length > 0 ? (
              <div className="factor-list">{positiveFactors.map(renderFactor)}</div>
            ) : (
              <p className="factor-empty">Fiyatı artıran belirgin bir etken yok.</p>
            )}
          </div>

          <div className="factor-group">
            <h3 className="factor-group-title" data-sign="negative">
              Fiyatı Düşüren Başlıca Etkenler
            </h3>
            {negativeFactors.length > 0 ? (
              <div className="factor-list">{negativeFactors.map(renderFactor)}</div>
            ) : (
              <p className="factor-empty">Fiyatı düşüren belirgin bir etken yok.</p>
            )}
          </div>
        </div>

        {summaryText ? <p className="summary-line">{summaryText}</p> : null}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Orta şerit: emsal kıyaslaması
// ---------------------------------------------------------------------------
export function CompareBar({
  comparables,
  prediction,
  loading,
  error,
}: {
  comparables: ComparableResponse | null
  prediction: number
  loading: boolean
  error: string | null
}) {
  if (loading) {
    return (
      <section className="compare-strip" aria-label="Veri seti emsal kıyaslaması">
        <div className="compare-cell" style={{ gridColumn: '1 / -1' }}>
          <SkeletonBlock label="Emsal kayıtlar yükleniyor" />
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className="notice" role="alert" aria-label="Emsal kıyaslaması">
        <span className="notice-icon" aria-hidden="true">
          !
        </span>
        <span>Emsal kıyaslaması alınamadı: {error}</span>
      </section>
    )
  }

  const summary = comparables?.summary ?? null
  const comparableCount = summary?.count ?? 0
  const median = summary?.median_price ?? null

  if (!summary || comparableCount === 0 || median === null) {
    return (
      <section className="notice" aria-label="Emsal kıyaslaması">
        <span className="notice-icon" aria-hidden="true">
          *
        </span>
        <span>
          Bu araç için veri setinde yeterli sayıda benzer kayıt bulunamadı; emsal
          kıyaslaması gösterilmiyor.
        </span>
      </section>
    )
  }

  const diff = prediction - median
  const diffPct = median !== 0 ? (diff / median) * 100 : 0

  return (
    <section className="compare-strip num" aria-label="Veri seti emsal kıyaslaması">
      <dl className="compare-cell">
        <dt>Emsal Kayıt</dt>
        <dd>
          {formatNumber(comparableCount)}
          <small>En benzer {formatNumber(comparableCount)} ilan</small>
        </dd>
      </dl>
      <dl className="compare-cell">
        <dt>Emsal Medyan</dt>
        <dd>
          {formatPrice(median)}
          <small>Veri setindeki gerçek kayıtlar</small>
        </dd>
      </dl>
      <dl className="compare-cell">
        <dt>Emsal Aralığı</dt>
        <dd style={{ fontSize: 'var(--text-base)' }}>
          {formatPrice(summary.min_price)} – {formatPrice(summary.max_price)}
          <small>En düşük ve en yüksek emsal</small>
        </dd>
      </dl>
      <dl className="compare-cell" data-highlight={Math.abs(diffPct) >= 5 ? 'true' : undefined}>
        <dt>Model Tahmini</dt>
        <dd>
          {formatPrice(prediction)}
          <small>
            Emsal medyanından {formatSignedPrice(diff)} (
            {diffPct >= 0 ? '+' : '−'}
            {Math.abs(diffPct).toFixed(1).replace('.', ',')}%)
          </small>
        </dd>
      </dl>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Alt şerit sol: hafif fiyat koçu
// ---------------------------------------------------------------------------
export function PriceCoach({
  lower,
  upper,
  prediction,
  prefix,
}: {
  lower: number
  upper: number
  prediction: number
  prefix: string
}) {
  return (
    <section className="card" aria-labelledby="koc-baslik">
      <div className="card-head">
        <div>
          <h2 className="card-title" id="koc-baslik">
            Fiyat Koçu
          </h2>
          <p className="card-note">
            Aklınızdaki fiyatı yazın; modelin güven aralığıyla karşılaştıralım.
          </p>
        </div>
      </div>
      <div className="card-body">
        <PriceCoachInput lower={lower} upper={upper} prediction={prediction} prefix={prefix} />
      </div>
    </section>
  )
}

function PriceCoachInput({
  lower,
  upper,
  prediction,
  prefix,
}: {
  lower: number
  upper: number
  prediction: number
  prefix: string
}) {
  const [text, setText] = useState('')

  return (
    <>
      <div className="coach-input">
        <div className="field">
          <label htmlFor="koc-fiyat">Düşündüğünüz fiyat (TL)</label>
          <input
            id="koc-fiyat"
            className="input num"
            type="text"
            inputMode="numeric"
            placeholder="Örn. 850000"
            value={text}
            onChange={(event) => setText(event.target.value)}
            autoComplete="off"
          />
        </div>
      </div>

      {parsePrice(text) === null ? (
        <p className="coach-hint" style={{ marginTop: 'var(--space-4)' }}>
          Fiyat girdiğinizde modelin güven aralığına göre bir yorum göreceksiniz.
        </p>
      ) : (
        <PriceCoachHint
          text={text}
          lower={lower}
          upper={upper}
          prediction={prediction}
          prefix={prefix}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Alt şerit sağ: 2026 gider ve vergi özeti
// ---------------------------------------------------------------------------
export function ExpenseCard({
  gider,
  plakaDegisimi,
  onTogglePlaka,
  updating,
  error,
}: {
  gider: GiderOzeti
  plakaDegisimi: boolean
  onTogglePlaka: (value: boolean) => void
  updating: boolean
  error: string | null
}) {
  const { noter_devir, plaka_basim, mtv, sigorta } = gider

  return (
    <section className="card" aria-labelledby="gider-baslik">
      <div className="card-head">
        <div>
          <h2 className="card-title" id="gider-baslik">
            2026 Gider ve Vergi Özeti
          </h2>
          <p className="card-note">
            Resmî 2026 tarifelerinden hesaplanır · {gider.surum}
          </p>
        </div>
        <label className="expense-toggle">
          <input
            type="checkbox"
            checked={plakaDegisimi}
            onChange={(event) => onTogglePlaka(event.target.checked)}
            disabled={updating}
          />
          Plaka değişimi
        </label>
      </div>

      <div className="card-body">
        <table className="expense-table">
          <caption>Alım-satım giderleri</caption>
          <tbody>
            <tr>
              <th scope="row">
                {noter_devir.kalem}
                <span className="expense-note" style={{ display: 'block' }}>
                  {noter_devir.alt_kalemler.map((kalem, index) => (
                    <span key={kalem.ad}>
                      {index > 0 ? ' · ' : ''}
                      {kalem.ad}: <strong className="num">{formatPrice(kalem.tutar)}</strong>
                    </span>
                  ))}
                </span>
              </th>
              <td className="amount num">{formatPrice(noter_devir.toplam)}</td>
            </tr>

            <tr data-muted={!plaka_basim.uygulandi ? 'true' : undefined}>
              <th scope="row">
                Plaka Basım Ücreti
                <span className="expense-note" style={{ display: 'block' }}>
                  {plaka_basim.uygulandi
                    ? 'Plaka değişikliği istendi (TŞOF tescil plakası)'
                    : 'Yalnızca plaka değişimi istenirse eklenir'}
                </span>
              </th>
              <td className="amount num">
                {plaka_basim.uygulandi ? formatPrice(plaka_basim.tutar) : '—'}
              </td>
            </tr>

            <tr>
              <th scope="row">
                {mtv.kalem}
                <span className="expense-note" style={{ display: 'block' }}>
                  {mtv.motor_hacmi_dilimi} · {mtv.yas_grubu} yaş · araç yaşı{' '}
                  <span className="num">{mtv.arac_yasi}</span>
                </span>
              </th>
              <td className="amount num">
                {formatPrice(mtv.yillik_tutar)}
                <small>
                  {mtv.taksit_sayisi} × {formatPrice(mtv.taksit_tutari)}
                </small>
              </td>
            </tr>

            <tr data-group="sigorta">
              <th scope="row">
                {sigorta.trafik.kalem}
                <span className="expense-note" style={{ display: 'block' }}>
                  {sigorta.trafik.not}
                </span>
              </th>
              <td className="amount num">{formatPrice(sigorta.trafik.tutar ?? null)}</td>
            </tr>

            <tr data-group="sigorta">
              <th scope="row">
                {sigorta.kasko.kalem}
                <span className="expense-note" style={{ display: 'block' }}>
                  {sigorta.kasko.not}
                </span>
              </th>
              <td className="amount num">
                {formatPrice(sigorta.kasko.alt ?? null)} –{' '}
                {formatPrice(sigorta.kasko.ust ?? null)}
              </td>
            </tr>
          </tbody>
        </table>

        <dl className="expense-total">
          <dt>Yıllık toplam (sigorta hariç)</dt>
          <dd className="num">{formatPrice(gider.yillik_toplam)}</dd>
        </dl>

        <p className="expense-note" style={{ marginTop: 'var(--space-3)' }}>
          <strong>Not:</strong>{' '}
          {mtv.varsayilan_dilim_kullanildi
            ? 'Motor hacmi bilgisi bulunamadığı için MTV 1301-1600 cc dilimine göre hesaplandı. '
            : ''}
          Sigorta primleri sürücünün hasarsızlık basamağına ve ile göre değişir; tablo bir
          referans aralığıdır, teklif değildir.
        </p>

        {error ? (
          <p className="expense-note" role="alert" style={{ marginTop: 'var(--space-2)' }}>
            <strong>Gider özeti güncellenemedi:</strong> {error}
          </p>
        ) : null}
      </div>
    </section>
  )
}
