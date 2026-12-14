// Erişilebilir diyalog penceresi: ESC ile kapanır, odağı içeride tutar ve
// kapandığında odağı açan öğeye geri verir.
//
// Giriş/üye ol penceresi ile ilan detayı aynı kabuğu kullanır; böylece odak
// yönetimi tek yerde yazılır ve her iki pencere de klavyeyle aynı davranır.

import { useCallback, useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

export interface ModalProps {
  title: string
  /** Başlığın altında küçük açıklama. */
  note?: string
  onClose: () => void
  children: ReactNode
  /** Başlığın sağında gösterilecek ek düğme/rozet. */
  headerExtra?: ReactNode
  /** Geniş pencereler için ek sınıf (örn. ilan galerisi). */
  className?: string
}

// Odaklanabilir öğeler: sekme sırası bunlar arasında döner.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({ title, note, onClose, children, headerExtra, className }: ModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const noteId = useId()

  // Açılışta odak pencereye taşınır; kapanışta açan öğeye geri verilir.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? panel)?.focus()

    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = overflow
      previouslyFocused?.focus?.()
    }
  }, [])

  // ESC kapatır; TAB odağı pencere içinde döndürür.
  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab') return

      const panel = panelRef.current
      if (!panel) return
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (item) => item.offsetParent !== null,
      )
      if (items.length === 0) return

      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    },
    [onClose],
  )

  return (
    <div className="modal-backdrop" onMouseDown={onClose} onKeyDown={onKeyDown}>
      <div
        className={className ? `modal ${className}` : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={note ? noteId : undefined}
        ref={panelRef}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2 className="modal-title" id={titleId}>
              {title}
            </h2>
            {note ? (
              <p className="modal-note" id={noteId}>
                {note}
              </p>
            ) : null}
          </div>
          <div className="modal-head-extra">
            {headerExtra}
            <button
              type="button"
              className="modal-close"
              onClick={onClose}
              aria-label="Pencereyi kapat"
            >
              ×
            </button>
          </div>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}
