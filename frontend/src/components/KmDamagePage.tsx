// Sayfa 3 — Kilometre, Model Yılı, Ağır Hasar ve İl / Şehir
//
// Kilometre hem sürüklemeli çubukla (0–400.000 km, 5.000 adım) hem elle
// yazılarak girilebilir: yalnızca rakam kabul edilir, binlik ayırıcı nokta
// otomatik eklenir (145.000) ve 0–400.000 km ile sınırlıdır. Çubuk, büyük
// sayı, yazı kutusu, yıllık ortalama ve hazır değer düğmeleri aynı `flow.km`
// değerinden beslenir; biri değişince hepsi anında güncellenir. Hazır değerler
// tek tıkla seçilebilir. Model yılı da bu adımda düzeltilebilir (1990–2027);
// yıl–km çapraz kontrolü aşırı yüksek kilometrede "Yıl için yüksek km"
// yumuşak uyarısı verir (engellemez).
// Ağır hasar kaydı iki sade seçim kutusudur; "Yok" varsayılan seçilidir.
// İl / Şehir, modelin eğitildiği 15 ili (`lib/cities.ts`) sunan bir açılır
// listedir; seçilen il tahmin ve SHAP açıklamasına `city` olarak gider.
// Altta "Araç Değerini Hesapla" düğmesi raporu başlatır.

import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'

import type { FlowState } from '../lib/flow'
import { KM_MAX, KM_MIN, KM_PRESETS, KM_STEP, YEAR_MAX, YEAR_MIN } from '../lib/flow'
import { CITIES } from '../lib/cities'
import { formatKm } from '../lib/format'
import { formatKmInput, kmInputToNumber, yearKmFeedback } from '../lib/validators'

interface KmDamagePageProps {
  flow: FlowState
  onKmChange: (km: number) => void
  onYearChange: (year: number | null) => void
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
  onYearChange,
  onDamageChange,
  onCityChange,
  onBack,
  onCalculate,
  calculating,
  error,
}: KmDamagePageProps) {
  // --- Kilometre metin alanı -----------------------------------------------
  // Görünen değer binlik noktalı metindir ("145.000"); akışa saf sayı gider.
  // Akıştaki km dışarıdan değişirse (hazır değer düğmesi) metin ona uyar.
  const [kmText, setKmText] = useState(() =>
    flow.km > 0 ? formatKmInput(String(flow.km)) : '',
  )
  useEffect(() => {
    // Akıştaki sayı, metnin gösterdiği sayıdan farklıysa (örn. başka bir
    // sayfadan dönüldüğünde) metin akışa eşitlenir. Yazarken sayı ve metin
    // aynı olduğundan burada müdahale edilmez.
    if ((kmInputToNumber(kmText) ?? 0) !== flow.km) {
      setKmText(flow.km > 0 ? formatKmInput(String(flow.km)) : '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.km])

  // --- Model yılı metin alanı ----------------------------------------------
  const [yearText, setYearText] = useState(() => (flow.yil !== null ? String(flow.yil) : ''))
  useEffect(() => {
    if (flow.yil !== null && String(flow.yil) !== yearText) setYearText(String(flow.yil))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.yil])

  const yearValue = yearText.length === 4 ? Number(yearText) : null
  const yearError =
    yearText.length > 0 && yearText.length !== 4
      ? 'Yıl 4 haneli olmalı (1990–2027).'
      : yearValue !== null && (yearValue < YEAR_MIN || yearValue > YEAR_MAX)
        ? `Yıl ${YEAR_MIN}–${YEAR_MAX} aralığında olmalı.`
        : null
  const yearValid = yearValue !== null && !yearError
  // Yıl–km çapraz kontrolü: yumuşak uyarı (engellemez).
  const crossFeedback = yearKmFeedback(yearValid ? yearValue : null, flow.km)
  const kmFeedback = flow.km > KM_MAX ? `${formatKm(KM_MAX)} üst sınırı aşılamaz.` : null

  // --- Sürüklemeli çubuk -----------------------------------------------------
  // Çubuk 5.000 km adımlarla ilerler; elle yazılan değer adıma tam oturmuyorsa
  // tutamak en yakın adımda durur (akıştaki sayı yine kullanıcının yazdığıdır).
  const sliderValue = Math.min(
    KM_MAX,
    Math.max(KM_MIN, Math.round(flow.km / KM_STEP) * KM_STEP),
  )
  const sliderProgress = ((sliderValue - KM_MIN) / (KM_MAX - KM_MIN)) * 100
  const sliderStyle = { '--km-progress': `${sliderProgress}%` } as CSSProperties

  const onKmText = (raw: string) => {
    const formatted = formatKmInput(raw)
    setKmText(formatted)
    onKmChange(kmInputToNumber(formatted) ?? 0)
  }

  const onYearText = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4)
    setYearText(digits)
    const parsed = digits.length === 4 ? Number(digits) : null
    if (parsed !== null && parsed >= YEAR_MIN && parsed <= YEAR_MAX) {
      onYearChange(parsed)
    } else if (parsed === null && digits.length === 0) {
      onYearChange(null)
    }
  }

  const canCalculate = yearValid && !calculating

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
              {yearValid ? Math.round(flow.km / Math.max(2026 - yearValue! + 1, 1)).toLocaleString('tr-TR') : '—'} km
            </strong>
            <br />
            Model yılına göre hesaplanır
          </span>
        </div>

        {/* Sürüklemeli kilometre çubuğu: büyük sayının hemen altında, tam genişlik.
            0–400.000 km, 5.000 km adım; dolgu rengi `--km-progress` ile ilerler. */}
        <div className="km-slider-block">
          <label htmlFor="km-slider" className="visually-hidden">
            Kilometre (0 ile 400.000 km arası, 5.000 km adımlarla)
          </label>
          <input
            id="km-slider"
            className="slider km-slider"
            type="range"
            min={KM_MIN}
            max={KM_MAX}
            step={KM_STEP}
            value={sliderValue}
            style={sliderStyle}
            onChange={(event) => onKmChange(Number(event.target.value))}
            aria-valuetext={formatKm(sliderValue)}
          />
          <div className="slider-scale km-slider-scale" aria-hidden="true">
            <span>0 km</span>
            <span>{formatKm(KM_MAX)}</span>
          </div>
        </div>

        <div className="slider-wrap km-entry-wrap">
          <div className="km-entry-grid">
            <div className="field">
              <label htmlFor="km-input">Kilometre</label>
              <input
                id="km-input"
                className="input num km-entry-input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Örn. 145.000"
                value={kmText}
                onChange={(event) => onKmText(event.target.value)}
                aria-invalid={Boolean(kmFeedback || crossFeedback) || undefined}
                aria-describedby="km-input-geri-bildirim"
              />
              <span
                className="field-feedback"
                id="km-input-geri-bildirim"
                data-tone={kmFeedback || crossFeedback ? 'warn' : undefined}
                aria-live="polite"
              >
                {kmFeedback ?? crossFeedback?.text ?? `${formatKm(KM_MIN)} – ${formatKm(KM_MAX)} arası; binlik nokta otomatik eklenir.`}
              </span>
            </div>

            <div className="field">
              <label htmlFor="km-yil">Model Yılı</label>
              <input
                id="km-yil"
                className="input num"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Örn. 2021"
                value={yearText}
                maxLength={4}
                onChange={(event) => onYearText(event.target.value)}
                aria-invalid={Boolean(yearError) || undefined}
                aria-describedby="km-yil-geri-bildirim"
              />
              <span
                className="field-feedback"
                id="km-yil-geri-bildirim"
                data-tone={yearError ? 'warn' : yearValid ? 'ok' : undefined}
                aria-live="polite"
              >
                {yearError ?? (yearValid ? `✓ ${yearValue}` : `${YEAR_MIN}–${YEAR_MAX} aralığı`)}
              </span>
            </div>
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
          disabled={!canCalculate}
        >
          {calculating ? 'Hesaplanıyor…' : 'Araç Değerini Hesapla'}
        </button>
      </div>
    </div>
  )
}
