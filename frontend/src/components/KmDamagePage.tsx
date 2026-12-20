// Sayfa 3 — Kilometre, Ağır Hasar ve İl / Şehir
//
// Kilometre elle yazılmaz: 0–400.000 km arasında 5.000 km adımlarla ilerleyen
// bir kaydırma çubuğu vardır ve seçilen değer üstte büyük gösterilir.
// Ağır hasar kaydı iki sade seçim kutusudur; "Yok" varsayılan seçilidir.
// İl / Şehir, modelin eğitildiği 15 ili (`lib/cities.ts`) sunan bir açılır
// listedir; seçilen il tahmin ve SHAP açıklamasına `city` olarak gider.
// Altta "Araç Değerini Hesapla" düğmesi raporu başlatır.

import type { FlowState } from '../lib/flow'
import { KM_MAX, KM_MIN, KM_PRESETS, KM_STEP } from '../lib/flow'
import { CITIES } from '../lib/cities'
import { formatKm } from '../lib/format'

interface KmDamagePageProps {
  flow: FlowState
  onKmChange: (km: number) => void
  onDamageChange: (hasDamage: boolean) => void
  onCityChange: (city: string) => void
  onBack: () => void
  onCalculate: () => void
  calculating: boolean
  error: string | null
}

export function KmDamagePage({
  flow,
  onKmChange,
  onDamageChange,
  onCityChange,
  onBack,
  onCalculate,
  calculating,
  error,
}: KmDamagePageProps) {
  return (
    <div className="shell form-page">
      <div className="page-head">
        <h1>Kilometre ve Ağır Hasar</h1>
        <p>
          Aracın kilometre bilgisini kaydırma çubuğuyla seçin ve ağır hasar kaydı olup
          olmadığını belirtin. Değerleme üyeliksiz ve ücretsizdir.
        </p>
      </div>

      {/* Seçili araç özeti */}
      <div className="report-strip">
        <div className="report-strip-title">
          <span className="eyebrow">Seçilen araç</span>
          <h2>
            {flow.marka} {flow.model} {flow.yil}
          </h2>
        </div>
        <div className="report-strip-meta">
          <span className="tag">{flow.paket}</span>
          {flow.teknik?.teknik.engine_cc?.metin ? (
            <span className="tag">{flow.teknik.teknik.engine_cc.metin}</span>
          ) : null}
          {flow.teknik?.teknik.transmission?.metin ? (
            <span className="tag">{flow.teknik.teknik.transmission.metin}</span>
          ) : null}
          {flow.teknik?.teknik.fuel_type?.metin ? (
            <span className="tag">{flow.teknik.teknik.fuel_type.metin}</span>
          ) : null}
          {flow.dusukVeri ? (
            <span className="tag tag-warn" title="Veri setinde yeterli kayıt yok">
              * düşük veri
            </span>
          ) : null}
          {flow.sehir ? <span className="tag">{flow.sehir}</span> : null}
        </div>
      </div>

      {/* --- Kilometre --------------------------------------------------- */}
      <section className="card stage" aria-labelledby="km-baslik">
        <div className="stage-head">
          <div>
            <h2 id="km-baslik" className="stage-title">
              Kilometre
            </h2>
            <p className="stage-note">
              Kilometre, ikinci el fiyatının en belirleyici değişkenlerinden biridir.
              5.000 km adımlarla 0 ile 400.000 km arasında seçim yapın.
            </p>
          </div>
        </div>

        <div className="km-readout">
          <span className="km-value num" aria-live="polite">
            {formatKm(flow.km).replace(' km', '')}
          </span>
          <span className="km-unit">km</span>
          <span className="km-hint">
            Yıllık ortalama{' '}
            <strong className="num">
              {flow.yil ? Math.round(flow.km / Math.max(2026 - flow.yil + 1, 1)).toLocaleString('tr-TR') : '—'} km
            </strong>
            <br />
            Model yılına göre hesaplanır
          </span>
        </div>

        <div className="slider-wrap">
          <label htmlFor="km-slider" className="visually-hidden">
            Kilometre (0 ile 400.000 km arası)
          </label>
          <input
            id="km-slider"
            className="slider"
            type="range"
            min={KM_MIN}
            max={KM_MAX}
            step={KM_STEP}
            value={flow.km}
            onChange={(event) => onKmChange(Number(event.target.value))}
            aria-valuetext={formatKm(flow.km)}
          />
          <div className="slider-scale" aria-hidden="true">
            <span>0</span>
            <span>100.000</span>
            <span>200.000</span>
            <span>300.000</span>
            <span>400.000</span>
          </div>

          <div className="slider-ticks" role="group" aria-label="Hazır kilometre seçenekleri">
            {KM_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="km-chip num"
                aria-pressed={flow.km === preset}
                onClick={() => onKmChange(preset)}
              >
                {preset === 0 ? '0 km' : formatKm(preset)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* --- Ağır hasar --------------------------------------------------- */}
      <section className="card stage" aria-labelledby="hasar-baslik">
        <div className="stage-head">
          <div>
            <h2 id="hasar-baslik" className="stage-title">
              Ağır Hasar Kaydı
            </h2>
            <p className="stage-note">
              Ağır hasar kaydı, aracın ticari değerini doğrudan etkiler. Kayıt yoksa
              varsayılan seçenek geçerlidir.
            </p>
          </div>
        </div>

        <div className="choice-row" role="group" aria-label="Ağır hasar kaydı">
          <button
            type="button"
            className="choice"
            aria-pressed={!flow.agirHasar}
            onClick={() => onDamageChange(false)}
          >
            <span className="choice-mark" aria-hidden="true" />
            <span className="choice-text">
              <strong>Ağır Hasar Kaydı Yok</strong>
              <span>Kaza veya ağır hasar kaydı bulunmuyor (varsayılan).</span>
            </span>
          </button>

          <button
            type="button"
            className="choice"
            aria-pressed={flow.agirHasar}
            onClick={() => onDamageChange(true)}
          >
            <span className="choice-mark" aria-hidden="true" />
            <span className="choice-text">
              <strong>Ağır Hasar Kaydı Var</strong>
              <span>Araç başına kaza veya ağır hasar kaydı işlenmiş.</span>
            </span>
          </button>
        </div>
      </section>

      {/* --- İl / Şehir --------------------------------------------------- */}
      <section className="card stage" aria-labelledby="sehir-baslik">
        <div className="stage-head">
          <div>
            <h2 id="sehir-baslik" className="stage-title">
              İl / Şehir
            </h2>
            <p className="stage-note">
              Aracın bulunduğu ili seçin. Bölgesel piyasa farkı hem tahmini
              değere hem de fiyatı etkileyen etkenlere yansır.
            </p>
          </div>
        </div>

        <div className="field city-field">
          <label htmlFor="degerleme-sehir">Şehir</label>
          <select
            id="degerleme-sehir"
            className="input select"
            value={flow.sehir}
            onChange={(event) => onCityChange(event.target.value)}
            aria-describedby="degerleme-sehir-yardim"
          >
            {CITIES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <span className="field-help" id="degerleme-sehir-yardim">
            Modelin eğitildiği iller arasından seçim yapılır.
          </span>
        </div>
      </section>

      {error ? (
        <div className="notice notice-warn" role="alert" style={{ marginTop: 'var(--space-4)' }}>
          <span className="notice-icon" aria-hidden="true">
            !
          </span>
          <span>{error}</span>
        </div>
      ) : null}

      <div className="form-actions">
        <button type="button" className="btn btn-quiet" onClick={onBack}>
          ← Araç Seçimine Dön
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onCalculate}
          disabled={calculating}
        >
          {calculating ? 'Hesaplanıyor…' : 'Araç Değerini Hesapla'}
        </button>
      </div>
    </div>
  )
}
