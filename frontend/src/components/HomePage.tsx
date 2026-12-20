// Sayfa 1 — Açılış ve Piyasa Nabzı
//
// Üç bölüm:
//   1. Hero — sade başlık, kısa açıklama, sağda 5 bantlı interaktif örnek
//      fiyat göstergesi ve "Aracını Değerle" düğmesi.
//   2. Canlı piyasa göstergeleri — GET /market-trends'ten gelen gerçek
//      rakamlar: kapsanan marka/model, Türkiye medyanı, en çok ilanı olan
//      marka ve 2026 gider/vergi özeti.
//   3. En Çok Değerlenen Markalar — 8 marka, 4×2 ızgara (mobilde 2×4).
//      Karta tıklamak değerleme akışını o marka seçili olarak başlatır.
//   4. Metodoloji kartları — Nedir / Nasıl Hesaplıyoruz? / Önemli
//      Bilgilendirme.
//
// Dil son kullanıcıya yöneliktir: model adı, doğruluk skoru, veri seti adı
// gibi teknik terimler arayüzde gösterilmez.

import { useEffect, useMemo, useState } from 'react'

import { marketApi } from '../api/client'
import type { MarketTrends } from '../api/types'
import { POPULAR_BRANDS } from '../lib/flow'
import type { PopularBrand } from '../lib/flow'
import { formatCount, formatNumber, formatPrice, formatPriceNumber } from '../lib/format'
import { BrandLogo } from './BrandLogo'
import { EmptyState, ErrorState, SectionHeading } from './ui'

// 5 bantlı örnek gösterge: medyan piyasa değerinin katları. Bantlar medyan
// üzerinden tanımlanır, böylece piyasa verisi geldiğinde somut TL aralıkları
// hesaplanabilir.
const BAND_DEFINITIONS = [
  { label: 'Düşük', low: 0.55, high: 0.8, weight: 0.5 },
  { label: 'Ortalama Altı', low: 0.8, high: 0.95, weight: 0.72 },
  { label: 'Piyasa Ortalaması', low: 0.95, high: 1.15, weight: 1 },
  { label: 'Ortalama Üstü', low: 1.15, high: 1.45, weight: 0.82 },
  { label: 'Yüksek', low: 1.45, high: 2.0, weight: 0.45 },
] as const

// Hero bandı ilk karede API beklemeden çizilir: gerçek medyan değeri
// (`GET /market-trends`) gelene kadar veri setinin tipik ikinci el medyanı
// örnek ölçek olarak kullanılır. Değer gelince bantlar sessizce güncellenir.
const DEFAULT_MEDIAN = 860_000

export function HomePage({
  onStart,
  onPickBrand,
  onBrowseListings,
}: {
  onStart: () => void
  /** Marka kartı: değerleme o marka seçili olarak başlar. */
  onPickBrand: (catalogBrand: string) => void
  onBrowseListings: () => void
}) {
  const [trends, setTrends] = useState<MarketTrends | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)

  // Hero göstergesinde seçili bant.
  const [activeBand, setActiveBand] = useState(2)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)

    marketApi
      .trends(controller.signal)
      .then((data) => {
        setTrends(data)
        setLoading(false)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        setError(caught instanceof Error ? caught.message : 'Piyasa verisi yüklenemedi.')
        setLoading(false)
      })

    return () => controller.abort()
  }, [retry])

  const brands = trends?.brand_count ?? 0
  const models = trends?.model_count ?? 0
  const liveMedian = trends?.price.median ?? null
  const median = liveMedian ?? DEFAULT_MEDIAN
  // Bandın gerçek piyasa medyanıyla mı yoksa varsayılan örnekle mi çizildiği.
  const medianIsLive = liveMedian !== null
  // En çok ilanı olan marka: veri setindeki gerçek sayımdan gelir.
  const topBrand = trends?.top_brands[0] ?? null

  // Bant aralıkları medyan üzerinden hesaplanır. İlk karede varsayılan medyan
  // kullanılır; gerçek rakam gelince aynı bantlar yeniden ölçeklenir.
  const bands = useMemo(() => {
    const base = median
    return BAND_DEFINITIONS.map((band) => ({
      ...band,
      lowValue: base ? Math.round((base * band.low) / 1000) * 1000 : null,
      highValue: base ? Math.round((base * band.high) / 1000) * 1000 : null,
    }))
  }, [median])

  const selected = bands[activeBand] ?? {
    label: BAND_DEFINITIONS[2].label,
    lowValue: null,
    highValue: null,
  }

  return (
    <>
      {/* --- Hero ------------------------------------------------------- */}
      <section className="hero">
        <div className="shell hero-inner">
          <div className="hero-copy">
            <h1>
              Aracınızın piyasa değerini
              <br />
              <em>dakikalar içinde öğrenin.</em>
            </h1>
            <p className="hero-lead">
              Aracınızın marka, model, yıl, kilometre ve hasar bilgilerine göre
              güncel piyasa değerini, güvenilir fiyat aralığını ve 2026 yılı
              alım-satım / vergi gider özetini saniyeler içinde öğrenin.
            </p>

            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={onStart}>
                Aracını Değerle
              </button>
              <button type="button" className="btn btn-lg" onClick={onBrowseListings}>
                İlanlara Göz At
              </button>
              <span className="tag tag-ink">3 adım · üyeliksiz · ücretsiz</span>
            </div>
          </div>

          {/* 5 bantlı interaktif örnek fiyat göstergesi */}
          <div className="gauge-card">
            <div className="gauge-head">
              <p>Örnek piyasa bandı</p>
              <span className="tag tag-ink">{selected.label}</span>
            </div>

            <p className="gauge-value num">
              {formatPriceNumber(selected.lowValue)} – {formatPriceNumber(selected.highValue)}
            </p>
            <p className="gauge-range">
              {medianIsLive
                ? `Türkiye medyanı ${formatPrice(median)} · seçili bant aralığı`
                : 'Örnek piyasa ölçeği · seçili bant aralığı'}
            </p>

            <div className="gauge-bands" role="group" aria-label="Fiyat bandı seçimi">
              {bands.map((band, index) => (
                <button
                  key={band.label}
                  type="button"
                  className="gauge-band"
                  aria-pressed={index === activeBand}
                  onClick={() => setActiveBand(index)}
                >
                  <span className="gauge-band-bar" aria-hidden="true">
                    <span style={{ height: `${band.weight * 100}%` }} />
                  </span>
                  <span className="gauge-band-label">{band.label}</span>
                </button>
              ))}
            </div>
            <p className="gauge-foot">
              Bantlar Türkiye geneli medyan değer üzerinden örnek olarak
              ölçeklenmiştir. Kendi aracınız için gerçek tahmin, seçtiğiniz
              marka-model-yıl-kilometreye göre hesaplanır.
            </p>
          </div>
        </div>
      </section>

      {/* --- Canlı piyasa göstergeleri ---------------------------------- */}
      <div className="shell">
        <section className="metrics" aria-label="Piyasa göstergeleri">
          <div className="metric">
            <p className="metric-label">Kapsanan Marka / Model</p>
            <p className="metric-value num">
              {loading ? '—' : `${formatNumber(brands)} Marka`}
              {loading ? null : <small> / {formatNumber(models)} Model</small>}
            </p>
            <p className="metric-note">Tüm binek araç segmentleri</p>
          </div>

          <div className="metric">
            <p className="metric-label">Türkiye Geneli Medyan Değer</p>
            <p className="metric-value num">
              {loading ? '—' : median === null ? '—' : formatPrice(median)}
            </p>
            <p className="metric-note">Güncel ikinci el piyasa ortancası</p>
          </div>

          <div className="metric">
            <p className="metric-label">En Çok İlanı Olan Marka</p>
            <p className="metric-value">
              {loading ? '—' : (topBrand?.brand ?? '—')}
            </p>
            <p className="metric-note">
              {topBrand
                ? `${formatCount(topBrand.listing_count)} ilanla ilk sırada`
                : 'Piyasa verisi yükleniyor'}
            </p>
          </div>

          <div className="metric">
            <p className="metric-label">2026 Gider ve Vergi Özeti</p>
            <p className="metric-value">Noter + MTV + Sigorta</p>
            <p className="metric-note">Resmî 2026 tarifeleriyle anlık hesaplanır</p>
          </div>
        </section>

        {error ? (
          <div style={{ marginTop: 'var(--space-5)' }}>
            <ErrorState
              title="Piyasa verisi alınamadı"
              action={
                <button type="button" className="btn btn-sm" onClick={() => setRetry((n) => n + 1)}>
                  Yeniden Dene
                </button>
              }
            >
              {error}
            </ErrorState>
          </div>
        ) : null}

        {/* --- En Çok Değerlenen Markalar -------------------------------- */}
        <section className="section brands-section" aria-labelledby="markalar-baslik">
          <SectionHeading
            title="En Çok Değerlenen Markalar"
            note="Türkiye genelinde en sık piyasa değeri sorgulanan markaları tek tıkla seçip değerleme başlatabilirsiniz."
            id="markalar-baslik"
          />

          <div className="brand-grid">
            {POPULAR_BRANDS.map((brand) => (
              <BrandCard key={brand.key} brand={brand} onPick={() => onPickBrand(brand.catalog)} />
            ))}
          </div>
        </section>

        {/* --- Metodoloji kartları -------------------------------------- */}
        <section className="section method-section" aria-label="Nasıl çalışır">
          <SectionHeading
            eyebrow="Nasıl çalışır?"
            title="Rakamlar nereden geliyor?"
            note="Üç kısa başlıkta ne yaptığımızı, değeri nasıl hesapladığımızı ve neyi vaat etmediğimizi özetledik."
          />

          <div className="method-grid">
            <article className="card method">
              <span className="method-num" aria-hidden="true">
                1
              </span>
              <h3>Nedir?</h3>
              <p>
                Araç Değer, ikinci el bir aracın <strong>güncel piyasa değerini</strong>{' '}
                gerçek ilan verileriyle hesaplayan bir değerleme aracıdır. Seçtiğiniz
                araç için net bir fiyat, o fiyatın güvenilir alt–üst aralığı, fiyatı
                neyin yukarı ya da aşağı çektiği ve alım-satımda ödeyeceğiniz 2026
                giderleri tek raporda birleşir.
              </p>
              <ul className="method-list">
                <li>
                  <span>Araç seçimi</span>
                  <strong>Katalogdan</strong>
                </li>
                <li>
                  <span>Fiyat tahmini</span>
                  <strong>Piyasa verisiyle</strong>
                </li>
                <li>
                  <span>Güven aralığı</span>
                  <strong>%80 olasılıkla</strong>
                </li>
              </ul>
            </article>

            <article className="card method">
              <span className="method-num" aria-hidden="true">
                2
              </span>
              <h3>Nasıl Hesaplıyoruz?</h3>
              <p>
                Değerleme, Türkiye ikinci el pazarına ait <strong>yaklaşık 200 bin
                gerçek araç ilanından</strong> öğrenen bir istatistiksel modelle
                yapılır. Model; marka, model, yıl, kilometre, motor hacmi, yakıt,
                vites, kasa tipi ve hasar geçmişini birlikte değerlendirir. Her
                tahminin yanında, gerçek fiyatı <strong>%80 olasılıkla</strong>{' '}
                içeren bir güven aralığı ve fiyatı yukarı–aşağı çeken etkenlerin
                TL karşılığı gösterilir. İlan metinleri, fotoğraflar veya başka
                sitelerden çekilen canlı veri <strong>kullanılmaz</strong>.
              </p>
              <ul className="method-list">
                <li>
                  <span>Değerlendirilen ilan</span>
                  <strong className="num">≈ 200 bin</strong>
                </li>
                <li>
                  <span>Güven aralığı</span>
                  <strong className="num">%80</strong>
                </li>
                <li>
                  <span>Gider tarifesi</span>
                  <strong className="num">2026</strong>
                </li>
              </ul>
            </article>

            <article className="card method">
              <span className="method-num" aria-hidden="true">
                3
              </span>
              <h3>Önemli Bilgilendirme</h3>
              <p>
                Sonuçlar istatistiksel bir tahmindir;{' '}
                <strong>resmî ekspertiz</strong> veya{' '}
                <strong>yatırım tavsiyesi değildir</strong>. Aracın gerçek durumu
                (kaporta, mekanik, bakım geçmişi) tahmine yansımaz. Hakkında az
                veri bulunan araçlarda tahmin sapabilir; bu araçlar katalogda
                yıldızla işaretlenir. Gider ve vergi tutarları 2026 resmî
                tarifelerinden hesaplanır, ancak sigorta primleri sürücünün
                hasarsızlık basamağına ve ile göre değişir.
              </p>
              <ul className="method-list">
                <li>
                  <span>Resmî ekspertiz</span>
                  <strong>Değildir</strong>
                </li>
                <li>
                  <span>Gider tarifesi</span>
                  <strong>2026</strong>
                </li>
                <li>
                  <span>Sigorta primi</span>
                  <strong>Değişken</strong>
                </li>
              </ul>
            </article>
          </div>
        </section>

        {!loading && !error && !trends ? (
          <div style={{ marginTop: 'var(--space-6)' }}>
            <EmptyState title="Piyasa verisi boş">
              Arka uç çalışıyor ancak piyasa özeti dönmedi. Birkaç saniye sonra
              yeniden deneyin.
            </EmptyState>
          </div>
        ) : null}
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Marka kartı
// ---------------------------------------------------------------------------
// Kart tamamı bir düğmedir: klavyeyle de (Enter/Space) çalışır ve tek bir
// dokunma hedefi oluşturur. Logolar `BrandLogo` içindeki monokrom SVG'lerden
// gelir; hover'da kehribar kenarlık + hafif yükselme CSS'te tanımlıdır.
function BrandCard({ brand, onPick }: { brand: PopularBrand; onPick: () => void }) {
  return (
    <button
      type="button"
      className="brand-card"
      onClick={onPick}
      aria-label={`${brand.label} markasıyla değerleme başlat`}
    >
      <span className="brand-card-logo" aria-hidden="true">
        <BrandLogo brand={brand.key} size={36} />
      </span>
      <span className="brand-card-name">{brand.label}</span>
      <span className="brand-card-action">
        Değerini Hesapla
        <span className="brand-card-arrow" aria-hidden="true">
          →
        </span>
      </span>
    </button>
  )
}
