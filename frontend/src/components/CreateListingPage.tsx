// İlan Ver sayfası.
//
// Sol: araç formu + fotoğraf alanı + istenen fiyat. Sağ: canlı fiyat koçu,
// ancak ve ancak istenen fiyat girildiğinde görünür — sayfa açılışında boş
// yere yer kaplamaz.

import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { listingsApi } from '../api/endpoints'
import type { ListingWithMeta, PricePreview, VehicleInput } from '../api/types'
import { formatPrice, formatSignedPercent } from '../lib/format'
import { draftToVehicleInput, vehicleTitle } from '../lib/vehicle'
import type { FormError, VehicleDraft } from '../lib/vehicle'
import { carImage } from '../utils/carImages'
import { useSession } from '../state/session'
import { SkeletonRows } from './ui'
import { VehicleForm } from './VehicleForm'

export interface CreateListingPageProps {
  draft: VehicleDraft
  onDraftChange: (patch: Partial<VehicleDraft>) => void
  askingPrice: string
  onAskingPriceChange: (value: string) => void
  title: string
  onTitleChange: (value: string) => void
  description: string
  onDescriptionChange: (value: string) => void
  photoUrl: string
  onPhotoUrlChange: (value: string) => void
  onRequireAuth: (afterLogin: () => void, reason: string) => void
  onCreated: (listing: ListingWithMeta) => void
  created: ListingWithMeta | null
  onClearCreated: () => void
  onGoToShowcase: () => void
}

function parsePrice(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed.replace(/\s/g, '').replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function CreateListingPage({
  draft,
  onDraftChange,
  askingPrice,
  onAskingPriceChange,
  title,
  onTitleChange,
  description,
  onDescriptionChange,
  photoUrl,
  onPhotoUrlChange,
  onRequireAuth,
  onCreated,
  created,
  onClearCreated,
  onGoToShowcase,
}: CreateListingPageProps) {
  const { user } = useSession()
  const ids = useId()
  const [preview, setPreview] = useState<PricePreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<keyof VehicleDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const price = parsePrice(askingPrice)
  const formComplete = Boolean(draft.brand.trim() && draft.model.trim() && draft.model_year && draft.km)

  // Fiyat koçu yalnızca form geçerli VE istenen fiyat girilmişse çalışır.
  useEffect(() => {
    if (price === null || !formComplete) {
      setPreview(null)
      setPreviewError(null)
      setPreviewLoading(false)
      return
    }

    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(draft)
    } catch {
      setPreview(null)
      return
    }

    const timer = window.setTimeout(() => {
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller

      setPreviewLoading(true)
      listingsApi
        .previewPrice({ ...vehicle, asking_price: price }, controller.signal)
        .then((response) => {
          setPreview(response)
          setPreviewError(null)
        })
        .catch((caught) => {
          if (isAbortError(caught)) return
          setPreview(null)
          setPreviewError(
            caught instanceof ApiError
              ? caught.message
              : 'Fiyat koçu şu anda yanıt vermiyor. İlan bilgileri korunur.',
          )
        })
        .finally(() => {
          if (!controller.signal.aborted) setPreviewLoading(false)
        })
    }, 450)

    return () => window.clearTimeout(timer)
  }, [draft, price, formComplete])

  const create = useCallback(async () => {
    setError(null)
    setErrorField(null)

    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(draft)
    } catch (caught) {
      const formError = caught as FormError
      setError(formError.message)
      setErrorField(formError.field ?? null)
      return
    }

    if (price === null) {
      setError('İstenen fiyat boş veya geçersiz. Örneğin 1450000 yazın.')
      return
    }

    const perform = async () => {
      setBusy(true)
      try {
        const listing = await listingsApi.create({
          ...vehicle,
          asking_price: price,
          title: title.trim() || null,
          description: description.trim() || null,
          photo_url: photoUrl.trim() || null,
        })
        onCreated(listing)
      } catch (caught) {
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'İlan oluşturulamadı. Bağlantıyı kontrol edip yeniden deneyin.',
        )
      } finally {
        setBusy(false)
      }
    }

    if (!user) {
      onRequireAuth(
        () => void perform(),
        'İlan vermek için giriş yapın. Girdiğiniz bilgiler korunur.',
      )
      return
    }

    await perform()
  }, [draft, price, title, description, photoUrl, user, onRequireAuth, onCreated])

  const diffKind =
    preview?.diff_pct == null
      ? 'near'
      : preview.is_deal
        ? 'deal'
        : preview.diff_pct > 0
          ? 'over'
          : 'near'

  const photo = photoUrl.trim() || carImage({ brand: draft.brand, model: draft.model })

  if (created) {
    return (
      <div className="shell narrow">
        <div className="state">
          <p className="state-title">İlanınız yayınlandı</p>
          <p className="state-text">
            {created.brand} {created.model} — istenen fiyat{' '}
            <span className="num">{formatPrice(created.asking_price)}</span>, model tahmini{' '}
            <span className="num">{formatPrice(created.predicted_price)}</span>.
            {created.is_deal
              ? ` Fiyat, fırsat kuralına uyuyor (%${Math.abs(Math.round(created.diff_pct))} piyasa altı) ve vitrinde fırsat etiketiyle listelenir.`
              : ' İlan vitrinde yayında.'}
          </p>
          <div className="state-action row-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={onGoToShowcase}>
              Vitrine git
            </button>
            <button type="button" className="btn btn-sm" onClick={onClearCreated}>
              Yeni ilan ver
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="shell page-grid">
      <section className="page-form" aria-labelledby="create-title">
        <div className="page-head">
          <h1 id="create-title">İlan Ver</h1>
          <p className="page-note">
            Aracın bilgilerini ve satış fiyatını girin. Fiyat koçu, istenen fiyatı model tahminiyle
            karşılaştırır.
          </p>
        </div>

        <VehicleForm
          draft={draft}
          onChange={onDraftChange}
          onSubmit={create}
          busy={busy}
          submitLabel="İlanı Yayınla"
          error={error}
          errorField={errorField}
        >
          <div className="field-row">
            <div className="field">
              <label htmlFor={`${ids}-price`}>İstenen fiyat (TL)</label>
              <input
                id={`${ids}-price`}
                className="input"
                inputMode="numeric"
                value={askingPrice}
                onChange={(event) => onAskingPriceChange(event.target.value)}
                placeholder="Örn. 1450000"
              />
              <span className="field-hint">Fiyat koçu bu alan dolunca çalışır.</span>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-title`}>Başlık (isteğe bağlı)</label>
              <input
                id={`${ids}-title`}
                className="input"
                value={title}
                onChange={(event) => onTitleChange(event.target.value)}
                placeholder={vehicleTitle({
                  brand: draft.brand || 'Marka',
                  model: draft.model || 'Model',
                  model_year: draft.model_year || 'Yıl',
                })}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-photo`}>Fotoğraf bağlantısı (isteğe bağlı)</label>
            <input
              id={`${ids}-photo`}
              className="input"
              value={photoUrl}
              onChange={(event) => onPhotoUrlChange(event.target.value)}
              placeholder="Boş bırakılırsa marka ve modele göre fotoğraf atanır"
              autoComplete="off"
            />
            <span className="field-hint">
              Yüklenen fotoğraf kullanılamazsa marka/modele uygun görsel gösterilir.
            </span>
          </div>

          <div className="field">
            <label htmlFor={`${ids}-description`}>Açıklama (isteğe bağlı)</label>
            <textarea
              id={`${ids}-description`}
              className="textarea"
              value={description}
              onChange={(event) => onDescriptionChange(event.target.value)}
              placeholder="Bakım geçmişi, değişen parçalar, lastik durumu…"
            />
          </div>
        </VehicleForm>
      </section>

      <section className="page-side" aria-label="Fiyat koçu">
        {price !== null && formComplete ? (
          <div className="report">
            <div className="report-vehicle-head report-vehicle-head--compact">
              <img className="report-photo" src={photo} alt="" aria-hidden="true" />
              <div className="report-vehicle-info">
                <p className="eyebrow">Canlı fiyat koçu</p>
                <h2>
                  {draft.brand} {draft.model}
                </h2>
              </div>
            </div>

            <div className="report-body">
              {previewLoading && !preview ? (
                <SkeletonRows rows={4} label="Fiyat koçu hesaplanıyor" />
              ) : previewError ? (
                <p className="form-error" role="alert">
                  {previewError}
                </p>
              ) : preview ? (
                <>
                  <div className="estimate">
                    <span className="estimate-value num">
                      {formatPrice(preview.valuation.prediction)}
                    </span>
                    <span className="estimate-label">model tahmini</span>
                  </div>
                  <div className="band">
                    <div className="band-track">
                      <div className="band-fill band-fill-full" />
                    </div>
                    <div className="band-scale num">
                      <span>{formatPrice(preview.valuation.lower)}</span>
                      <span>{formatPrice(preview.valuation.upper)}</span>
                    </div>
                    <p className="band-caption">
                      %{Math.round(preview.valuation.coverage * 100)} güven aralığı.
                    </p>
                  </div>
                </>
              ) : null}
            </div>

            {preview && preview.diff_pct !== null ? (
              <div className="panel-section">
                <h3>İstenen fiyat</h3>
                <div className="compare-rows">
                  <div className="compare-row">
                    <dt>İstenen fiyat</dt>
                    <dd className="price">{formatPrice(price)}</dd>
                  </div>
                  <div className="compare-row">
                    <dt>Model tahmini</dt>
                    <dd className="price">{formatPrice(preview.valuation.prediction)}</dd>
                  </div>
                  <div className="compare-row">
                    <dt>Fark</dt>
                    <dd className="diff" data-kind={diffKind}>
                      {formatSignedPercent(preview.diff_pct)}
                    </dd>
                  </div>
                </div>
                <p className="panel-lead stack-3">{preview.summary}</p>
                <p className="band-caption">
                  {preview.is_deal
                    ? `Bu fiyat fırsat kuralına (%${Math.round(preview.deal_threshold_pct)} altı) uyuyor ve vitrinde fırsat etiketiyle görünür.`
                    : `Fırsat sayılmak için tahminin %${Math.round(preview.deal_threshold_pct)}'inden fazla altında olmalı.`}
                </p>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="side-guide">
            <h2>Fiyat koçu bekliyor</h2>
            <p className="side-guide-text">
              Marka, model, yıl, kilometre ve <strong>istenen fiyat</strong> girildiğinde model
              tahmini burada belirir. Boş alan varken bu sütun yer kaplamaz.
            </p>
            <ul className="side-guide-list">
              <li>Tahmin canlıdır: her değişiklikte yenilenir.</li>
              <li>Fiyat, tahminin %10 altındaysa ilan fırsat sayılır.</li>
              <li>Kaydetmeden deneyebilirsiniz.</li>
            </ul>
          </div>
        )}
      </section>
    </div>
  )
}
