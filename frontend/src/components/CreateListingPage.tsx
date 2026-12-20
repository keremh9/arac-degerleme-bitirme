// İlan Verme Sayfası (#/ilan-ver)
//
// İki giriş noktası vardır ve ikisi de **aynı** sayfayı açar:
//
//   1. Üst çubuktaki "İlan Ver" — araç sıfırdan seçilir (katalog).
//   2. Değerleme raporundaki "Bu Bilgilerle İlan Ver" — araç künyesi ve
//      modelin net tahmini fiyatı otomatik yüklenir (istenen fiyat alanına
//      yazılır; satıcı değiştirebilir).
//
// Düzenleme modu (`edit`) aynı sayfayı mevcut ilanla açar: seçici ilanın
// künyesiyle kilitli gelir, fiyat / başlık / açıklama / şehir / fotoğraflar
// güncellenebilir.
//
// Giriş yapılmamışsa sayfa içerik göstermez; üst bileşen (`App.tsx`) üyelik
// penceresini açar. Bu bileşen yalnızca oturum açıkken render edilir.
//
// Akış:
//   * Araç künyesi   → katalog (serbest metin yok) veya hazır devir
//   * Başlık         → serbest metin, araç adından öneri gelir, değiştirilebilir
//   * Açıklama       → serbest, çok satırlı satıcı notu
//   * İstenen fiyat  → yalnızca rakam; yazarken `1.300.000` biçiminde
//                      noktalanır ve canlı Fiyat Koçu çalışır
//   * Şehir          → il seçimi
//   * Fotoğraflar    → 1–5 gerçek dosya, önizleme, kapak seçimi
//
// "İlanı Yayınla": önce fotoğraflar `POST /listings/upload-photos` ile yüklenir,
// dönen gerçek URL'lerle `POST /listings` çağrılır ve kullanıcı İlanlar
// vitrinine yönlendirilir.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ApiError, listingsApi, valuationApi } from '../api/client'
import type { PredictionResponse } from '../api/types'
import type { PrefillVehicle } from '../lib/flow'
import { teknikNumber, teknikText } from '../lib/flow'
import {
  digitsOnly,
  formatKm,
  formatPrice,
  formatPriceInput,
  priceInputToNumber,
} from '../lib/format'
import { CITIES } from '../lib/cities'
import { PhotoUploader, MAX_PHOTOS } from './PhotoUploader'
import type { PhotoItem } from './PhotoUploader'
import { EMPTY_VEHICLE, VehiclePicker } from './VehiclePicker'
import type { PickedVehicle } from './VehiclePicker'
import { PriceCoachHint } from './PriceCoachHint'
import { SkeletonBlock } from './ui'

export interface CreateListingPageProps {
  /** Rapor sayfasından gelen hazır araç (üst çubuktan gelindiyse null). */
  prefill: PrefillVehicle | null
  /**
   * Düzenleme modu: mevcut ilanın kimliği ve alanları.
   *
   * Verilirse sayfa başlığı "İlanı Düzenle" olur, form mevcut değerlerle
   * açılır ve "Kaydet" `PATCH /listings/{id}` çağırır. Fotoğraf yükleme aynı
   * akışı kullanır; kapak seçimi korunur.
   */
  edit?: {
    id: number
    title: string | null
    description: string | null
    asking_price: number
    city: string | null
    photo_urls: string[]
    /** Mevcut aracın katalog alanları: form seçiciyi bu künyeyle açar. */
    brand: string
    model: string
    model_year: number
    equipment: string | null
    km: number
    damage_record: number
  } | null
  /** Başarılı yayından/düzenlemeden sonra vitrine götürür. */
  onPublished: () => void
  /** "Vazgeç" */
  onCancel: () => void
}

interface Estimate {
  loading: boolean
  error: string | null
  data: PredictionResponse | null
}

const NO_ESTIMATE: Estimate = { loading: false, error: null, data: null }

export function CreateListingPage({ prefill, edit, onPublished, onCancel }: CreateListingPageProps) {
  const editing = Boolean(edit)
  // --- Araç ---------------------------------------------------------------
  // Üç giriş: (1) rapor aktarımı (`prefill`), (2) düzenleme (mevcut ilanın
  // künyesi — seçici kilitli açılır), (3) sıfırdan ilan.
  const [vehicle, setVehicle] = useState<PickedVehicle>(() => {
    if (edit) {
      return {
        marka: edit.brand,
        model: edit.model,
        yil: Math.round(edit.model_year),
        paket: edit.equipment ?? '',
        teknik: null,
        vites: '',
        km: edit.km,
        agirHasar: edit.damage_record > 0,
      }
    }
    if (prefill) {
      return {
        marka: prefill.marka,
        model: prefill.model,
        yil: prefill.yil,
        paket: prefill.paket,
        teknik: prefill.teknik,
        vites: prefill.vites,
        km: prefill.km,
        agirHasar: prefill.agirHasar,
      }
    }
    return EMPTY_VEHICLE
  })
  const [pickerReady, setPickerReady] = useState(Boolean(prefill?.teknik))

  // --- İlan bilgileri -----------------------------------------------------
  const [title, setTitle] = useState(edit?.title ?? '')
  const [description, setDescription] = useState(edit?.description ?? '')
  // Fiyat: düzenlemede kayıtlı fiyat, rapor aktarımında modelin net tahmini,
  // sıfırdan ilanda boş başlar. Satıcı her durumda değiştirebilir.
  const [priceText, setPriceText] = useState(() => {
    if (edit) return formatPriceInput(String(Math.round(edit.asking_price)))
    if (prefill?.tahminiFiyat) {
      return formatPriceInput(String(Math.round(prefill.tahminiFiyat)))
    }
    return ''
  })
  // Şehir: düzenlemede ilanın kayıtlı şehri, rapor aktarımında değerlemede
  // seçilen il (toklama: listede yoksa boş gelir), sıfırdan ilanda boş.
  const [city, setCity] = useState(() => {
    if (edit) return edit.city ?? ''
    if (prefill?.sehir && CITIES.includes(prefill.sehir)) return prefill.sehir
    return ''
  })

  // --- Fotoğraflar --------------------------------------------------------
  // Düzenlemede mevcut fotoğraflar hazır gelir (file: null → yeniden
  // yüklenmez, mevcut URL korunur).
  const [photos, setPhotos] = useState<PhotoItem[]>(() =>
    (edit?.photo_urls ?? []).map((url, index) => ({
      url,
      file: null,
      preview: url,
      name: `Fotoğraf ${index + 1}`,
    })),
  )
  const [coverIndex, setCoverIndex] = useState(0)
  const [photoError, setPhotoError] = useState<string | null>(null)

  // --- Tahmin (adil piyasa değeri) ----------------------------------------
  const [estimate, setEstimate] = useState<Estimate>(NO_ESTIMATE)

  // --- Yayınlama ----------------------------------------------------------
  const [publishing, setPublishing] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  const [step, setStep] = useState<string | null>(null)

  const [touchedTitle, setTouchedTitle] = useState(Boolean(edit))
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // --- Tahmin isteği ------------------------------------------------------
  // Araç künyesi tamamsa modelin adil piyasa değeri anında hesaplanır; fiyat
  // koçu ve "piyasa değerinde mi" etiketi bunun üzerinden çalışır.
  const estimateBody = useMemo(() => {
    if (!pickerReady || !vehicle.paket || vehicle.yil === null) return null
    return {
      brand: vehicle.marka,
      model: vehicle.model,
      model_year: vehicle.yil,
      km: vehicle.km,
      equipment: vehicle.paket,
      engine_cc: teknikNumber(vehicle.teknik, 'engine_cc'),
      engine_power_hp: teknikNumber(vehicle.teknik, 'engine_power_hp'),
      door_count: teknikNumber(vehicle.teknik, 'door_count'),
      fuel_type: teknikText(vehicle.teknik, 'fuel_type'),
      transmission: vehicle.vites || teknikText(vehicle.teknik, 'transmission'),
      body_type: teknikText(vehicle.teknik, 'body_type'),
      drive_type: teknikText(vehicle.teknik, 'drive_type'),
      city: city || null,
      damage_record: vehicle.agirHasar ? 1 : 0,
      damage_unspecified: 0,
    }
  }, [pickerReady, vehicle, city])

  useEffect(() => {
    if (!estimateBody) {
      setEstimate(NO_ESTIMATE)
      return
    }

    const controller = new AbortController()
    setEstimate((current) => ({ ...current, loading: true, error: null }))

    valuationApi
      .predict(estimateBody, controller.signal)
      .then((data) => {
        if (!mounted.current) return
        setEstimate({ loading: false, error: null, data })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        if (!mounted.current) return
        setEstimate({
          loading: false,
          error: error instanceof Error ? error.message : 'Piyasa değeri hesaplanamadı.',
          data: null,
        })
      })

    return () => controller.abort()
  }, [estimateBody])

  // --- Başlık önerisi -----------------------------------------------------
  // Kullanıcı başlığı elle değiştirmediği sürece araç adı öneri olarak gelir;
  // dokunduğu anda öneri bir daha yazılmaz.
  const suggestedTitle =
    vehicle.marka && vehicle.model && vehicle.yil !== null
      ? `${vehicle.marka} ${vehicle.model} ${vehicle.yil}${vehicle.paket ? ` ${vehicle.paket}` : ''}`
      : ''

  useEffect(() => {
    if (touchedTitle) return
    setTitle(suggestedTitle)
  }, [suggestedTitle, touchedTitle])

  // Fiyat alanı biçimlendirilmiş metin tutar ("1.300.000"); API'ye saf sayı
  // gider. `askPrice` bu yüzden her zaman sayı ya da null'dır.
  const askPrice = priceInputToNumber(priceText)
  const prediction = estimate.data?.valuation ?? null

  // --- Künye hazır mı? ----------------------------------------------------
  const vehicleReady = Boolean(vehicle.marka && vehicle.model && vehicle.yil !== null && vehicle.paket && pickerReady)

  const canPublish =
    vehicleReady &&
    priceText.trim().length > 0 &&
    askPrice !== null &&
    !publishing &&
    !estimate.loading

  // --- Yayınla / Kaydet ---------------------------------------------------
  const publish = useCallback(async () => {
    if (!canPublish || askPrice === null) return

    setPublishing(true)
    setPublishError(null)

    try {
      // 1) Yalnızca **yeni** dosyalar yüklenir; mevcut fotoğraf URL'leri
      //    (düzenlemede) olduğu gibi korunur.
      const pending = photos.filter((photo) => photo.file !== null)
      let uploaded: string[] = []
      if (pending.length > 0) {
        setStep('Fotoğraflar yükleniyor…')
        uploaded = await listingsApi.uploadPhotos(pending.map((photo) => photo.file!))
      }

      // Fotoğraf sırası: her öğe ya mevcut URL ya da taze yüklenen URL'dir.
      // Yüklenenler `uploaded` kuyruğundan sırayla çekilir.
      const queue = [...uploaded]
      const ordered = photos
        .map((photo) => photo.url ?? queue.shift() ?? null)
        .filter((url): url is string => Boolean(url))

      // Kapak seçimi: seçilen fotoğraf listenin başına alınır.
      if (ordered.length > 1 && coverIndex > 0 && coverIndex < ordered.length) {
        const [cover] = ordered.splice(coverIndex, 1)
        if (cover) ordered.unshift(cover)
      }

      if (editing && edit) {
        // 2a) Düzenleme: var olan ilan güncellenir. Araç künyesi değiştirilmez
        //     (model tahmini aracın kimliğine bağlıdır); fiyat ve metin alanları
        //     güncellenir, bu yüzden fırsat etiketi sunucuda yeniden hesaplanır.
        setStep('Değişiklikler kaydediliyor…')
        await listingsApi.update(edit.id, {
          asking_price: askPrice,
          title: title.trim() || suggestedTitle || null,
          description: description.trim() || null,
          city: city || null,
          photo_urls: ordered,
        })
      } else {
        // 2b) Yeni ilan.
        setStep('İlan yayınlanıyor…')
        await listingsApi.create({
          brand: vehicle.marka,
          model: vehicle.model,
          model_year: vehicle.yil ?? 0,
          km: vehicle.km,
          engine_cc: teknikNumber(vehicle.teknik, 'engine_cc'),
          engine_power_hp: teknikNumber(vehicle.teknik, 'engine_power_hp'),
          door_count: teknikNumber(vehicle.teknik, 'door_count'),
          equipment: vehicle.paket,
          fuel_type: teknikText(vehicle.teknik, 'fuel_type'),
          transmission: vehicle.vites || teknikText(vehicle.teknik, 'transmission'),
          body_type: teknikText(vehicle.teknik, 'body_type'),
          drive_type: teknikText(vehicle.teknik, 'drive_type'),
          city: city || null,
          damage_record: vehicle.agirHasar ? 1 : 0,
          damage_unspecified: 0,
          asking_price: askPrice,
          title: title.trim() || suggestedTitle || null,
          description: description.trim() || null,
          photo_urls: ordered,
        })
      }

      setStep(null)
      onPublished()
    } catch (error) {
      setStep(null)
      setPublishError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : editing
            ? 'İlan güncellenemedi. Lütfen yeniden deneyin.'
            : 'İlan yayınlanamadı. Lütfen yeniden deneyin.',
      )
      setPublishing(false)
    }
  }, [
    askPrice,
    canPublish,
    city,
    coverIndex,
    description,
    edit,
    editing,
    onPublished,
    photos,
    suggestedTitle,
    title,
    vehicle,
  ])

  // --- Şehir listesi ------------------------------------------------------
  // İl listesi katalogdan gelmez (model girdisi serbest metindir ve veri
  // setindeki illerden gelir); arayüzde sabit ve alfabetik tutulur.
  const cities = CITIES

  return (
    <div className="shell listing-form">
      <div className="page-head">
        <h1>{editing ? 'İlanı Düzenle' : 'İlan Ver'}</h1>
        <p>
          {editing
            ? 'Fiyatı, başlığı, açıklamayı ve fotoğrafları güncelleyebilirsiniz. Araç künyesi (marka, model, yıl, paket) sabittir: model tahmini aracın kimliğine bağlıdır.'
            : 'Aracınızın bilgilerini katalogdan seçin, fiyatınızı yazın ve gerçek fotoğraflarınızı ekleyin. İlanınız İlanlar sayfasında yayımlanır.'}
        </p>
      </div>

      <div className="listing-layout">
        {/* --- Sol: form -------------------------------------------------- */}
        <div className="listing-main">
          <section className="card" aria-labelledby="arac-baslik">
            <div className="card-head">
              <div>
                <h2 className="card-title" id="arac-baslik">
                  Araç Bilgileri
                </h2>
                <p className="card-note">
                  {editing
                    ? 'Araç künyesi düzenlemede değiştirilemez: marka, model, yıl, paket, kilometre ve hasar kaydı ilanla birlikte sabittir.'
                    : prefill
                      ? 'Değerleme raporundan aktarıldı; gerekirse değiştirebilirsiniz.'
                      : 'Marka, model, yıl ve paketi katalogdan seçin.'}
                </p>
              </div>
            </div>
            <div className="card-body">
              <VehiclePicker
                value={vehicle}
                onChange={setVehicle}
                onReady={setPickerReady}
                disabled={publishing || editing}
              />
            </div>
          </section>

          <section className="card" aria-labelledby="detay-baslik">
            <div className="card-head">
              <div>
                <h2 className="card-title" id="detay-baslik">
                  İlan Detayları
                </h2>
                <p className="card-note">
                  Başlık ve açıklama serbest metindir; aracın teknik bilgisinden bağımsız
                  olarak istediğiniz gibi yazabilirsiniz.
                </p>
              </div>
            </div>
            <div className="card-body listing-fields">
              <div className="field">
                <label htmlFor="ilan-baslik">İlan Başlığı</label>
                <input
                  id="ilan-baslik"
                  className="input"
                  type="text"
                  maxLength={200}
                  value={title}
                  placeholder="Örn. Sahibinden, bakımlı, takas olur"
                  disabled={publishing}
                  onChange={(event) => {
                    setTouchedTitle(true)
                    setTitle(event.target.value)
                  }}
                />
                <span className="field-help">
                  {suggestedTitle
                    ? `Öneri: ${suggestedTitle} — tamamen değiştirebilirsiniz.`
                    : 'İlanınızı en iyi anlatan kısa bir başlık yazın.'}
                </span>
              </div>

              <div className="field">
                <label htmlFor="ilan-aciklama">İlan Açıklaması</label>
                <textarea
                  id="ilan-aciklama"
                  className="input textarea"
                  rows={6}
                  maxLength={4000}
                  value={description}
                  placeholder="Bakım geçmişi, boya/değişen detayları, muayene tarihi, ekstralar, pazarlık durumu…"
                  disabled={publishing}
                  onChange={(event) => setDescription(event.target.value)}
                />
                <span className="field-help">
                  {description.trim().length} / 4000 karakter · Bu metin yalnızca ilanda
                  görünür; fiyat tahminini etkilemez.
                </span>
              </div>

              <div className="field-grid">
                <div className="field">
                  <label htmlFor="ilan-fiyat">İstenen Satış Fiyatı (TL)</label>
                  <input
                    id="ilan-fiyat"
                    className="input num"
                    type="text"
                    inputMode="numeric"
                    placeholder="Örn. 1.250.000"
                    value={priceText}
                    disabled={publishing}
                    onChange={(event) => {
                      // Harf, sembol ve elle basılan ayırıcılar anında silinir;
                      // kalan rakamlar binlik noktayla gösterilir.
                      setPriceText(formatPriceInput(event.target.value))
                    }}
                    autoComplete="off"
                    aria-describedby="ilan-fiyat-yardim"
                  />
                  <span className="field-help" id="ilan-fiyat-yardim">
                    {prediction
                      ? `Modelin adil piyasa değeri: ${formatPrice(prediction.prediction)}${
                          !editing && prefill?.tahminiFiyat
                            ? ' · Değerleme sonucundan aktarıldı, değiştirebilirsiniz.'
                            : ''
                        }`
                      : 'Yalnızca rakam yazabilirsiniz; binlik ayırıcı otomatik eklenir.'}
                  </span>
                </div>

                <div className="field">
                  <label htmlFor="ilan-sehir">Şehir</label>
                  <select
                    id="ilan-sehir"
                    className="input select"
                    value={city}
                    disabled={publishing}
                    onChange={(event) => setCity(event.target.value)}
                  >
                    <option value="">Şehir seçin</option>
                    {cities.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <span className="field-help">Aracın bulunduğu il.</span>
                </div>
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="foto-baslik">
            <div className="card-head">
              <div>
                <h2 className="card-title" id="foto-baslik">
                  Fotoğraflar
                </h2>
                <p className="card-note">
                  En az 1, en fazla {MAX_PHOTOS} gerçek fotoğraf. İlk fotoğraf ilan
                  kartınızın kapağı olur.
                </p>
              </div>
            </div>
            <div className="card-body">
              <PhotoUploader
                photos={photos}
                onChange={setPhotos}
                coverIndex={coverIndex}
                onCoverChange={setCoverIndex}
                disabled={publishing}
                error={photoError}
                onError={setPhotoError}
              />
            </div>
          </section>

          {publishError ? (
            <div className="notice notice-warn" role="alert">
              <span className="notice-icon" aria-hidden="true">
                !
              </span>
              <span>{publishError}</span>
            </div>
          ) : null}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-quiet"
              onClick={onCancel}
              disabled={publishing}
            >
              ← Vazgeç
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={publish}
              disabled={!canPublish}
            >
              {publishing
                ? (step ?? (editing ? 'Kaydediliyor…' : 'Yayınlanıyor…'))
                : editing
                  ? 'Değişiklikleri Kaydet'
                  : 'İlanı Yayınla'}
            </button>
          </div>
        </div>

        {/* --- Sağ: özet + fiyat koçu ------------------------------------- */}
        <aside className="listing-side">
          <section className="card" aria-labelledby="ozet-baslik">
            <div className="card-head">
              <div>
                <h2 className="card-title" id="ozet-baslik">
                  İlan Özeti
                </h2>
                <p className="card-note">Yayımlanmadan önce son durum</p>
              </div>
            </div>
            <div className="card-body">
              <dl className="summary-list">
                <div>
                  <dt>Araç</dt>
                  <dd>
                    {vehicle.marka && vehicle.model
                      ? `${vehicle.marka} ${vehicle.model}`
                      : 'Seçilmedi'}
                    {vehicle.yil !== null ? ` · ${vehicle.yil}` : ''}
                  </dd>
                </div>
                <div>
                  <dt>Paket</dt>
                  <dd>{vehicle.paket || 'Seçilmedi'}</dd>
                </div>
                <div>
                  <dt>Kilometre</dt>
                  <dd className="num">{formatKm(vehicle.km)}</dd>
                </div>
                <div>
                  <dt>Ağır hasar</dt>
                  <dd>{vehicle.agirHasar ? 'Var' : 'Yok'}</dd>
                </div>
                <div>
                  <dt>Adil piyasa değeri</dt>
                  <dd className="num">
                    {estimate.loading ? (
                      <span className="muted">Hesaplanıyor…</span>
                    ) : prediction ? (
                      formatPrice(prediction.prediction)
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>İstenen fiyat</dt>
                  <dd className="num">{askPrice !== null ? formatPrice(askPrice) : '—'}</dd>
                </div>
                <div>
                  <dt>Fotoğraf</dt>
                  <dd className="num">{photos.length}</dd>
                </div>
              </dl>

              {estimate.error ? (
                <p className="form-error" role="alert">
                  {estimate.error}
                </p>
              ) : null}
            </div>
          </section>

          <section className="card" aria-labelledby="koc-ilan-baslik">
            <div className="card-head">
              <div>
                <h2 className="card-title" id="koc-ilan-baslik">
                  Fiyat Koçu
                </h2>
                <p className="card-note">
                  İstediğiniz fiyatın model tahminine göre nerede durduğunu gösterir.
                </p>
              </div>
            </div>
            <div className="card-body">
              {estimate.loading ? (
                <SkeletonBlock label="Piyasa aralığı hesaplanıyor" />
              ) : prediction ? (
                askPrice !== null ? (
                  <PriceCoachHint
                    text={digitsOnly(priceText)}
                    lower={prediction.lower}
                    upper={prediction.upper}
                    prediction={prediction.prediction}
                    prefix={`${vehicle.marka} ${vehicle.model}`}
                    showStatus
                  />
                ) : (
                  <p className="coach-hint">
                    İstenen satış fiyatını yazdığınızda burada canlı bir değerlendirme
                    göreceksiniz.
                  </p>
                )
              ) : (
                <p className="coach-hint">
                  Önce araç bilgilerini tamamlayın; modelin adil piyasa değeri hesaplansın.
                </p>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
