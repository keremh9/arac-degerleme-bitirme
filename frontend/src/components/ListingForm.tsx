// İlan oluşturma: araç formu + satıcının istenen fiyatı + canlı fiyat koçu.
//
// Fiyat koçu, formdaki değerler değiştikçe /listings/preview-price çağırır
// ve istenen fiyatın tahmine göre nerede durduğunu söyler. Kaydetmek giriş
// gerektirir; ziyaretçi kaydetmeye çalışırsa ilan kaybolmaz, giriş paneli
// açılır ve giriş sonrası kaydetme kaldığı yerden sürer.

import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { ApiError, isAbortError } from '../api/client'
import { listingsApi } from '../api/endpoints'
import type { ListingWithMeta, PricePreview, VehicleInput } from '../api/types'
import { formatPrice, formatSignedPercent } from '../lib/format'
import { draftToVehicleInput, vehicleTitle } from '../lib/vehicle'
import type { FormError, VehicleDraft } from '../lib/vehicle'
import { useSession } from '../state/session'
import { SkeletonRows } from './ui'
import { VehicleForm } from './VehicleForm'

export interface ListingFormProps {
  draft: VehicleDraft
  onDraftChange: (patch: Partial<VehicleDraft>) => void
  askingPrice: string
  onAskingPriceChange: (value: string) => void
  onRequireAuth: (afterLogin: () => void, reason: string) => void
  onCreated: (listing: ListingWithMeta) => void
  title: string
  onTitleChange: (value: string) => void
  description: string
  onDescriptionChange: (value: string) => void
}

function parsePrice(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed.replace(/\s/g, '').replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function ListingForm({
  draft,
  onDraftChange,
  askingPrice,
  onAskingPriceChange,
  onRequireAuth,
  onCreated,
  title,
  onTitleChange,
  description,
  onDescriptionChange,
}: ListingFormProps) {
  const { user } = useSession()
  const ids = useId()
  const [preview, setPreview] = useState<PricePreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<keyof VehicleDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [])

  // Canlı fiyat koçu: form geçerliyse ve fiyat girildiyse gecikmeli çalışır.
  useEffect(() => {
    let vehicle: VehicleInput
    try {
      vehicle = draftToVehicleInput(draft)
    } catch {
      setPreview(null)
      setPreviewError(null)
      return
    }

    const price = parsePrice(askingPrice)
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
              : 'Fiyat koçu şu anda yanıt vermiyor. Değerler kaydedilmeyecek.',
          )
        })
        .finally(() => {
          if (!controller.signal.aborted) setPreviewLoading(false)
        })
    }, 450)

    return () => window.clearTimeout(timer)
  }, [draft, askingPrice])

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

    const price = parsePrice(askingPrice)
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
      onRequireAuth(() => void perform(), 'İlan oluşturmak için giriş yapın. Girdiğiniz bilgiler korunur.')
      return
    }

    await perform()
  }, [draft, askingPrice, title, description, user, onRequireAuth, onCreated])

  const diffKind =
    preview?.diff_pct == null ? 'near' : preview.is_deal ? 'deal' : preview.diff_pct > 0 ? 'over' : 'near'

  return (
    <div className="grid12">
      <div className="col-form">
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
              <span className="field-hint">Satışa çıkarmak istediğiniz fiyat.</span>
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
      </div>

      <div className="col-report">
        <div className="report">
          <div className="report-head">
            <div>
              <p className="report-vehicle">Fiyat koçu</p>
              <p className="report-meta">
                Formdaki değerler değiştikçe tahmin güncellenir; kayıt gerekmez.
              </p>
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
                  <span className="estimate-value">{formatPrice(preview.valuation.prediction)}</span>
                  <span className="estimate-label">model tahmini</span>
                </div>

                <div className="band">
                  <div className="band-track">
                    <div className="band-fill band-fill-full" />
                  </div>
                  <div className="band-scale">
                    <span>{formatPrice(preview.valuation.lower)}</span>
                    <span>{formatPrice(preview.valuation.upper)}</span>
                  </div>
                  <p className="band-caption">
                    %{Math.round(preview.valuation.coverage * 100)} güven aralığı.
                  </p>
                </div>
              </>
            ) : (
              <p className="panel-lead">
                Marka, model, yıl, kilometre ve istenen fiyatı girin; tahmin burada belirir.
              </p>
            )}
          </div>

          {preview ? (
            <div className="panel-section">
              <h3>İstenen fiyat</h3>
              {preview.diff_pct === null ? (
                <p className="panel-lead">
                  Fiyat girilmedi. Bir fiyat yazdığınızda tahminle farkını burada görürsünüz.
                </p>
              ) : (
                <>
                  <div className="compare-rows">
                    <div className="compare-row">
                      <dt>İstenen fiyat</dt>
                      <dd className="price">{formatPrice(parsePrice(askingPrice))}</dd>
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
                  <p className="panel-lead stack-3">
                    {preview.summary}
                  </p>
                  {preview.is_deal ? (
                    <p className="band-caption">
                      Bu fiyat, fırsat kuralına (%{Math.round(preview.deal_threshold_pct)} altı)
                      uyuyor ve “Günün Fırsat Araçları” listesinde görünür.
                    </p>
                  ) : (
                    <p className="band-caption">
                      Fırsat sayılmak için tahminin %{Math.round(preview.deal_threshold_pct)}
                      ’inden fazla altında olmalı.
                    </p>
                  )}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
