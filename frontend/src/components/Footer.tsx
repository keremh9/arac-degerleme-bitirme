// Alt bilgi: sade iki sütun + telif satırı.
//
// Faz 1'de ölü çapalar (#hakkimizda, #metodoloji, #sss) kaldırıldı. Buradaki
// her bağ bir sayfaya gider veya gerçek bir dosyayı işaret eder.

export interface FooterProps {
  onNavigate: (step: 'anasayfa' | 'secim') => void
}

export function Footer({ onNavigate }: FooterProps) {
  return (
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
        <p>© 2026 Araç Değer — Mehmet Kerem Hakan</p>
        <p>Yatırım veya resmî ekspertiz tavsiyesi değildir.</p>
      </div>
    </footer>
  )
}
