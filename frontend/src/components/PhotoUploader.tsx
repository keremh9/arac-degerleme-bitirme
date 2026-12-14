// İlan fotoğrafı seçimi: dosyadan 1–5 görsel, önizleme, kapak seçimi, kaldırma.
//
// Dosyalar burada yüklenmez; yalnızca seçilir ve önizlenir. "İlanı Yayınla"
// anında `POST /listings/upload-photos` çağrılır (bkz. CreateListingPage):
// böylece kullanıcı formu doldururken boşa dosya yüklenmez ve yarım kalan
// form diskte sahipsiz görsel bırakmaz.
//
// Doğrulama istemcide de yapılır (tür ve boyut), asıl güvenlik backend'de:
// sunucu türü dosya imzasından, boyutu bayt sayısından yeniden denetler.

import { useCallback, useMemo, useRef } from 'react'

export const MAX_PHOTOS = 5
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']

export interface PhotoItem {
  /** Yükleme tamamlanana kadar `null`; başarılı yüklemeden sonra sunucu URL'si. */
  url: string | null
  /** Önizleme adresi (yerel blob veya sunucu URL'si). */
  preview: string
  file: File | null
  name: string
}

export interface PhotoUploaderProps {
  photos: PhotoItem[]
  onChange: (next: PhotoItem[]) => void
  coverIndex: number
  onCoverChange: (index: number) => void
  disabled?: boolean
  error?: string | null
  onError: (message: string | null) => void
}

export function isAcceptedType(type: string): boolean {
  return ACCEPTED.includes(type)
}

export function PhotoUploader({
  photos,
  onChange,
  coverIndex,
  onCoverChange,
  disabled,
  error,
  onError,
}: PhotoUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)

  const remaining = MAX_PHOTOS - photos.length

  const addFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return
      onError(null)

      const incoming = Array.from(fileList)
      if (incoming.length > remaining) {
        onError(`En fazla ${MAX_PHOTOS} fotoğraf ekleyebilirsiniz.`)
      }

      const accepted: PhotoItem[] = []
      for (const file of incoming.slice(0, remaining)) {
        if (!isAcceptedType(file.type)) {
          onError('Yalnızca JPG, PNG veya WebP dosyaları yükleyebilirsiniz.')
          continue
        }
        if (file.size > MAX_PHOTO_BYTES) {
          onError(`“${file.name}” 5 MB sınırını aşıyor.`)
          continue
        }
        accepted.push({
          url: null,
          preview: URL.createObjectURL(file),
          file,
          name: file.name,
        })
      }

      if (accepted.length > 0) {
        onChange([...photos, ...accepted])
      }
      if (inputRef.current) inputRef.current.value = ''
    },
    [onChange, onError, photos, remaining],
  )

  const removeAt = useCallback(
    (index: number) => {
      const target = photos[index]
      if (target && target.file) {
        // Yerel önizleme URL'si serbest bırakılır; aksi hâlde sayfa kapanana
        // kadar bellekte kalır.
        URL.revokeObjectURL(target.preview)
      }
      const next = photos.filter((_, itemIndex) => itemIndex !== index)
      onChange(next)

      // Kaldırılan görsel kapaktan önceki bir indeksteyse kapak bir adım kayar.
      if (index < coverIndex) onCoverChange(Math.max(coverIndex - 1, 0))
      else if (index === coverIndex) onCoverChange(0)
      onError(null)
    },
    [coverIndex, onCoverChange, onChange, onError, photos],
  )

  const canAdd = remaining > 0 && !disabled
  const summary = useMemo(() => {
    if (photos.length === 0) return 'Henüz fotoğraf eklenmedi.'
    return `${photos.length} / ${MAX_PHOTOS} fotoğraf`
  }, [photos.length])

  return (
    <div className="uploader">
      <div className="uploader-head">
        <p className="uploader-title">Araç Fotoğrafları</p>
        <span className="uploader-count num">{summary}</span>
      </div>

      <p className="uploader-hint">
        Bilgisayarınızdan veya telefonunuzdan en az 1, en fazla {MAX_PHOTOS} fotoğraf seçin.
        Yalnızca JPG, PNG ve WebP; her dosya en fazla 5 MB. Kapak fotoğrafını aşağıdan
        belirleyebilirsiniz.
      </p>

      <div className="uploader-grid">
        {photos.map((photo, index) => (
          <figure className="photo-tile" key={`${photo.name}-${index}`}>
            <img src={photo.preview} alt={`${photo.name} önizleme`} />
            {index === coverIndex ? (
              <span className="photo-badge">Kapak</span>
            ) : (
              <button
                type="button"
                className="photo-badge photo-badge-action"
                onClick={() => onCoverChange(index)}
                disabled={disabled}
              >
                Kapak yap
              </button>
            )}
            <button
              type="button"
              className="photo-remove"
              onClick={() => removeAt(index)}
              disabled={disabled}
              aria-label={`${photo.name} fotoğrafını kaldır`}
            >
              ×
            </button>
          </figure>
        ))}

        {canAdd ? (
          <label className="photo-add">
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED.join(',')}
              multiple
              onChange={(event) => addFiles(event.target.files)}
              disabled={disabled}
              className="visually-hidden"
            />
            <span className="photo-add-icon" aria-hidden="true">
              +
            </span>
            <span>Fotoğraf ekle</span>
          </label>
        ) : null}
      </div>

      {photos.length === 0 ? (
        <p className="uploader-empty">
          İlanınızın vitrinde görünmesi için en az bir fotoğraf eklemenizi öneririz.
        </p>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
