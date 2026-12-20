// Fotoğraf büyütme (lightbox).
//
// İlan detay sayfasındaki fotoğrafa tıklandığında tam ekran açılır. Gezinme:
//
//   * Ekranın sol/sağ kenarındaki ok düğmeleri
//   * Klavye: ArrowLeft / ArrowRight (gezinme), Escape (kapat)
//   * Küçük resim şeridi (birden fazla fotoğraf varsa)
//
// Odak tuzağı ve gövde kaydırma kilidi `Modal` bileşenindeki mantığın aynısı
// ama tam ekran olduğu için ayrı yazılmıştır. Tek fotoğraf varsa oklar gizlenir.

import { useCallback, useEffect, useRef, useState } from 'react'

export interface LightboxProps {
  photos: string[]
  /** Açılıştaki fotoğrafın sırası. */
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
  /** Ekran okuyucular için: fotoğrafın hangi ilana ait olduğu. */
  caption?: string
}

export function Lightbox({ photos, index, onIndexChange, onClose, caption }: LightboxProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const count = photos.length

  const goPrev = useCallback(() => {
    if (count < 2) return
    onIndexChange((index - 1 + count) % count)
  }, [count, index, onIndexChange])

  const goNext = useCallback(() => {
    if (count < 2) return
    onIndexChange((index + 1) % count)
  }, [count, index, onIndexChange])

  // Klavye: oklar gezinir, Escape kapatır. Yakalama (capture) aşamasında
  // dinlenir ki alttaki sayfanın kendi kısayolları araya girmesin.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goPrev()
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        goNext()
      }
    }

    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [goNext, goPrev, onClose])

  // Açılışta odak kapatma düğmesine gider; kapanışta gövde kaydırması geri gelir.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeRef.current?.focus()

    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = overflow
      previouslyFocused?.focus?.()
    }
  }, [])

  const current = photos[index] ?? photos[0]

  // Adres açılamazsa (silinmiş dosya, bozuk görsel) kırık görsel simgesi
  // yerine sade metin gösterilir. Fotoğraf değişince durum sıfırlanır.
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    setBroken(false)
  }, [current])

  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={caption ? `${caption} — fotoğraf görüntüleyici` : 'Fotoğraf görüntüleyici'}
      ref={panelRef}
      tabIndex={-1}
      onMouseDown={(event) => {
        // Yalnızca arka plana (görselin dışına) tıklamak kapatır.
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="lightbox-bar">
        {count > 1 ? (
          <span className="lightbox-count num" aria-live="polite">
            {index + 1} / {count}
          </span>
        ) : caption ? (
          <span className="lightbox-count">{caption}</span>
        ) : (
          <span className="lightbox-count num" aria-live="polite">
            {index + 1} / {count}
          </span>
        )}
        <button
          type="button"
          className="lightbox-close"
          onClick={onClose}
          ref={closeRef}
          aria-label="Fotoğraf görüntüleyiciyi kapat"
        >
          ×
        </button>
      </div>

      <div className="lightbox-stage">
        {count > 1 ? (
          <button
            type="button"
            className="lightbox-arrow"
            data-dir="prev"
            onClick={goPrev}
            aria-label="Önceki fotoğraf"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M15 5l-7 7 7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}

        {current && !broken ? (
          <img
            className="lightbox-image"
            src={current}
            alt={caption ?? 'İlan fotoğrafı'}
            onError={() => setBroken(true)}
          />
        ) : current ? (
          <span className="lightbox-empty">Görsel yüklenemedi.</span>
        ) : (
          <span className="lightbox-empty">Fotoğraf yok</span>
        )}

        {count > 1 ? (
          <button
            type="button"
            className="lightbox-arrow"
            data-dir="next"
            onClick={goNext}
            aria-label="Sonraki fotoğraf"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M9 5l7 7-7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
      </div>

      {count > 1 ? (
        <div className="lightbox-thumbs">
          {photos.map((url, position) => (
            <button
              key={url}
              type="button"
              className="lightbox-thumb"
              aria-pressed={position === index}
              aria-label={`${position + 1}. fotoğraf`}
              onClick={() => onIndexChange(position)}
            >
              <img src={url} alt="" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
