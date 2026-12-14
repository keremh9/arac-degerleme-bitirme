// Sayfa 1 — Açılış ve Piyasa Nabzı
//
// Üç bölüm:
//   1. Hero — koyu lacivert kurumsal başlık, sağda 5 bantlı interaktif örnek
//      fiyat göstergesi ve "Aracını Değerle" düğmesi.
//   2. Canlı veri özeti bandı — GET /market-trends'ten gelen gerçek rakamlar:
//      analiz edilen ilan, model R², kapsanan marka/model, Türkiye medyanı.
//   3. Metodoloji kartları — Nedir / Nasıl Hesaplıyoruz? / Önemli Bilgilendirme.

import { useEffect, useMemo, useState } from 'react'

import { marketApi } from '../api/client'
import type { MarketTrends } from '../api/types'
import { formatCount, formatNumber, formatPrice, formatPriceNumber } from '../lib/format'
import { EmptyState, ErrorState, SectionHeading, SkeletonBlock } from './ui'

// Veri seti ve model künyesi: gerçek artefaktlardan gelen sabit değerler.
// 197.873 — models/lgbm_real_v2_metrics.json `dataset.clean_rows`
// R² = 0.9724 — aynı dosyanın `v2.test.r2` değeri
const DATASET_ROWS = 197_873
const MODEL_R2 = 0.9724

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

export function HomePage({ onStart }: { onStart: () => void }) {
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
  const median = trends?.price.median ?? null

  // Bant aralıkları medyan üzerinden hesaplanır.
  const bands = useMemo(() => {
    const base = median ?? 0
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
            <span className="hero-eyebrow">
              Kurumsal araç değerleme · 2026
            </span>
            <h1>
              Aracınızın gerçek piyasa değeri,
              <br />
              <em>tahminle değil veriyle.</em>
            </h1>
            <p className="hero-lead">
              197.873 gerçek ikinci el ilanıyla eğitilen LightGBM modeli; her tahmin
              için konformal güven aralığı, SHAP karar analizi ve 2026 gider/vergi
              özeti üretir. Serbest metin yok — araç katalogdan seçilir.
            </p>

            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={onStart}>
                Aracını Değerle
              </button>
              <span className="tag tag-ink">
                3 adım · üyeliksiz · ücretsiz
              </span>
            </div>

            <dl className="hero-meta">
              <div>
                <dt>Model</dt>
                <dd>LightGBM v2</dd>
              </div>
              <div>
                <dt>Aralık</dt>
                <dd>Konformal %80</dd>
              </div>
              <div>
                <dt>Açıklama</dt>
                <dd>SHAP (TL)</dd>
              </div>
            </dl>
          </div>

          {/* 5 bantlı interaktif örnek fiyat göstergesi */}
          <div className="gauge-card">
            <div className="gauge-head">
              <p>Örnek piyasa bandı</p>
              <span className="tag tag-ink">{selected.label}</span>
            </div>

            {loading ? (
              <SkeletonBlock label="Piyasa bandı yükleniyor" />
            ) : median === null ? (
              <p className="gauge-range">Piyasa verisi şu anda yüklenemedi.</p>
            ) : (
              <>
                <p className="gauge-value num">
                  {formatPriceNumber(selected.lowValue)} – {formatPriceNumber(selected.highValue)}
                </p>
                <p className="gauge-range">
                  Türkiye medyanı {formatPrice(median)} · seçili bant aralığı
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
                  Bantlar Türkiye geneli medyan değer üzerinden örnek olarak ölçeklenmiştir.
                  Kendi aracınız için gerçek tahmin, seçtiğiniz marka-model-yıl-kilometreye
                  göre hesaplanır.
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      {/* --- Canlı veri özeti bandı ------------------------------------- */}
      <div className="shell">
        <section className="metrics" aria-label="Canlı veri özeti">
          <div className="metric">
            <p className="metric-label">Analiz Edilen Gerçek İlan</p>
            <p className="metric-value num">{formatCount(DATASET_ROWS)}</p>
            <p className="metric-note">TÜBİTAK 2209-A veri setinden temizlenen kayıt</p>
          </div>

          <div className="metric">
            <p className="metric-label">Model Doğruluk Skoru</p>
            <p className="metric-value num">
              R² = {MODEL_R2.toFixed(3).replace('.', ',')}
            </p>
            <p className="metric-note">LightGBM v2 · %20 test kümesi</p>
          </div>

          <div className="metric">
            <p className="metric-label">Kapsanan Marka / Model</p>
            <p className="metric-value num">
              {loading ? '—' : `${formatNumber(brands)} Marka`}
              {loading ? null : <small> / {formatNumber(models)} Model</small>}
            </p>
            <p className="metric-note">
              {loading ? 'Katalog yükleniyor' : 'Veri setinde temsil edilen gerçek kombinasyon'}
            </p>
          </div>

          <div className="metric">
            <p className="metric-label">Türkiye Geneli Medyan</p>
            <p className="metric-value num">
              {loading ? '—' : median === null ? '—' : formatPrice(median)}
            </p>
            <p className="metric-note">Tüm veri setinin medyan ikinci el değeri</p>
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

        {/* --- Metodoloji kartları -------------------------------------- */}
        <section className="section" aria-label="Metodoloji">
          <SectionHeading
            eyebrow="Metodoloji"
            title="Rakamların arkasında ne var?"
            note="Ürün, altında çalışan veri ve modeli açıkça anlatır. Aşağıdaki üç kart, ne yaptığımızı, nasıl hesapladığımızı ve neyi vaat etmediğimizi özetler."
          />

          <div className="method-grid">
            <article className="card method">
              <span className="method-num" aria-hidden="true">
                1
              </span>
              <h3>Nedir?</h3>
              <p>
                Araç Değer, ikinci el bir aracın <strong>piyasa değerini</strong> gerçek
                ilan verisiyle tahmin eden kurumsal bir değerleme ürünüdür. Seçtiğiniz araç
                için net bir fiyat, o fiyatın istatistiksel olarak güvenilir alt–üst bandı,
                fiyatı neyin ittiğinin açıklaması ve alım-satımda ödeyeceğiniz 2026
                giderleri tek raporda birleşir.
              </p>
              <ul className="method-list">
                <li>
                  <span>Araç seçimi</span>
                  <strong>Katalog</strong>
                </li>
                <li>
                  <span>Fiyat tahmini</span>
                  <strong>LightGBM v2</strong>
                </li>
                <li>
                  <span>Güven aralığı</span>
                  <strong>Konformal</strong>
                </li>
              </ul>
            </article>

            <article className="card method">
              <span className="method-num" aria-hidden="true">
                2
              </span>
              <h3>Nasıl Hesaplıyoruz?</h3>
              <p>
                Açık kaynak <strong>TÜBİTAK 2209-A</strong> veri setinden temizlenen{' '}
                <strong>197.873</strong> kayıtla eğitilen bir <strong>LightGBM</strong>{' '}
                modeli kullanıyoruz. Her tahmin için ayrıca <strong>konformal</strong>{' '}
                yöntemle ampirik kapsaması %80 olan bir güven aralığı kalibre edilir;
                SHAP ile fiyatı yukarı ve aşağı çeken faktörler TL cinsinden raporlanır.
                İlan metinleri, fotoğraflar veya canlı ikinci el sitelerinden kazınan
                güncel veri <strong>kullanılmaz</strong>.
              </p>
              <ul className="method-list">
                <li>
                  <span>Temizlenen kayıt</span>
                  <strong className="num">197.873</strong>
                </li>
                <li>
                  <span>Test R²</span>
                  <strong className="num">0,9724</strong>
                </li>
                <li>
                  <span>Aralık kapsaması</span>
                  <strong className="num">%80,5</strong>
                </li>
              </ul>
            </article>

            <article className="card method">
              <span className="method-num" aria-hidden="true">
                3
              </span>
              <h3>Önemli Bilgilendirme</h3>
              <p>
                Tahminler istatistiksel model çıktısıdır; <strong>resmî ekspertiz</strong>{' '}
                veya <strong>yatırım tavsiyesi değildir</strong>. Aracın gerçek durumu
                (kaporta, mekanik, bakım geçmişi) tahmine yansımaz. Veri setinde yeterli
                kaydı olmayan paketlerde tahmin sapması yükselebilir; bu paketler katalogda
                yıldızla işaretlenir. Gider ve vergi tutarları 2026 resmî tarifelerinden
                hesaplanır, ancak sigorta primleri sürücünün hasarsızlık basamağına ve ile
                göre değişir.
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
              Arka uç çalışıyor ancak piyasa özeti dönmedi. Birkaç saniye sonra yeniden
              deneyin.
            </EmptyState>
          </div>
        ) : null}
      </div>
    </>
  )
}
