// Alt bilgi: sade iki sütun + telif satırı + yasal bağlantılar.
//
// Faz 1'de ölü çapalar (#hakkimizda, #metodoloji, #sss) kaldırıldı. Buradaki
// her bağ bir sayfaya gider veya gerçek bir dosyayı işaret eder.
//
// Telif satırının solundaki küçük amblem, `public/favicon.svg`teki kurumsal
// işaretin (lacivert zemin + kehribar şerit) 18×18 kullanımıdır: aynı dosya
// hem sekme simgesi hem marka işareti olarak tek kaynaktan gelir.
//
// Yasal bağlantılar (KVKK · Gizlilik Politikası · Kullanım Koşulları) aynı
// `LegalModal` penceresini açar; metinler `lib/legal.ts` içindedir.

import { useState } from 'react'

import type { LegalDocKey } from '../lib/legal'
import { LegalModal } from './LegalModal'

export interface FooterProps {
  onNavigate: (step: 'anasayfa' | 'secim') => void
}

const LEGAL_LINKS: { key: LegalDocKey; label: string }[] = [
  { key: 'kvkk', label: 'KVKK' },
  { key: 'gizlilik', label: 'Gizlilik Politikası' },
  { key: 'kosullar', label: 'Kullanım Koşulları' },
]

export function Footer({ onNavigate }: FooterProps) {
  const [openDoc, setOpenDoc] = useState<LegalDocKey | null>(null)

  return (
    <>
      <footer className="footer">
        <div className="shell footer-inner">
          <div className="footer-brand">
            <p className="footer-title">Araç Değer</p>
            <p>
              İkinci el aracınızın güncel piyasa değerini, güvenilir fiyat aralığını
              ve 2026 yılı alım-satım, vergi ve sigorta giderlerini tek raporda
              görün.
            </p>
          </div>

          <nav className="footer-col" aria-labelledby="footer-akis">
            <h2 id="footer-akis">Değerleme</h2>
            <ul>
              <li>
                <button type="button" className="footer-link" onClick={() => onNavigate('secim')}>
                  Araç Seçimi
                </button>
              </li>
              <li>
                <button type="button" className="footer-link" onClick={() => onNavigate('anasayfa')}>
                  Piyasa Nabzı
                </button>
              </li>
            </ul>
          </nav>

          <nav className="footer-col" aria-labelledby="footer-kaynak">
            <h2 id="footer-kaynak">Veri ve Kaynak</h2>
            <ul>
              <li>Güncel İkinci El Piyasa Verileri</li>
              <li>İstatistiksel Değerleme Motoru</li>
              <li>2026 Resmî Noter, MTV ve Sigorta Tarifeleri</li>
            </ul>
          </nav>
        </div>

        <div className="shell footer-legal">
          <p className="footer-copyright">
            <img
              className="footer-mark"
              src="/favicon.svg"
              width={18}
              height={18}
              alt=""
              aria-hidden="true"
            />
            <span>© 2026 Araç Değer — Mehmet Kerem Hakan</span>
          </p>

          {/* Yasal bağlantılar: tek satır, sade; tıklanınca LegalModal açılır. */}
          <nav className="footer-legal-links" aria-label="Yasal metinler">
            {LEGAL_LINKS.map((link, index) => (
              <span className="footer-legal-item" key={link.key}>
                {index > 0 ? (
                  <span className="footer-legal-sep" aria-hidden="true">
                    ·
                  </span>
                ) : null}
                <button
                  type="button"
                  className="footer-legal-link"
                  onClick={() => setOpenDoc(link.key)}
                >
                  {link.label}
                </button>
              </span>
            ))}
          </nav>

          <p>Yatırım veya resmî ekspertiz tavsiyesi değildir.</p>
        </div>
      </footer>

      {openDoc ? <LegalModal doc={openDoc} onClose={() => setOpenDoc(null)} /> : null}
    </>
  )
}
