// Yasal metin penceresi: KVKK Aydınlatma Metni, Gizlilik Politikası ve
// Kullanım Koşulları. Koyu/aydınlık temayla uyumludur (yalnızca tema
// belirteçlerini kullanır).
//
// Davranış ortak `Modal` kabuğundan gelir: ESC kapatır, dışarı tıklama
// kapatır, odak pencere içinde döner ve kapanınca açan öğeye geri döner.
// Altta ayrıca belirgin "Anladım, Kapat" düğmesi vardır.
//
// Kayıt formu ve galeri başvurusu metne bağlantı verir; Footer ise üç belgeyi
// sırayla açar. Metinler `lib/legal.ts` içindedir (tek kaynak).

import { LEGAL_DOCS } from '../lib/legal'
import type { LegalDocKey } from '../lib/legal'
import { Modal } from './Modal'

export interface LegalModalProps {
  doc: LegalDocKey
  onClose: () => void
}

export function LegalModal({ doc, onClose }: LegalModalProps) {
  const content = LEGAL_DOCS[doc]

  return (
    <Modal
      title={content.title}
      note={content.updated}
      onClose={onClose}
      className="modal-legal"
    >
      <div className="legal-doc">
        <p className="legal-summary">{content.summary}</p>

        {content.sections.map((section) => (
          <section className="legal-section" key={section.heading}>
            <h3 className="legal-heading">{section.heading}</h3>
            {section.paragraphs.map((paragraph, index) => (
              <p className="legal-paragraph" key={index}>
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>

      <div className="legal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Anladım, Kapat
        </button>
      </div>
    </Modal>
  )
}
