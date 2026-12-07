// Kurumsal alt bilgi: sade üç sütun + telif satırı.

export interface FooterProps {
  onNavigate: (page: 'degerle' | 'vitrin' | 'ilan-ver') => void
  onOpenSaved: () => void
  onOpenAuth: (mode: 'login' | 'register') => void
  signedIn: boolean
}

export function Footer({ onNavigate, onOpenSaved, onOpenAuth, signedIn }: FooterProps) {
  return (
    <footer className="footer">
      <div className="shell footer-inner">
        <div className="footer-brand">
          <p className="footer-title">Araç Değer</p>
          <p className="footer-text">
            İkinci el araç ilanlarını makine öğrenmesiyle değerleyen, piyasa altı fırsatları
            işaretleyen bir platform.
          </p>
        </div>

        <nav className="footer-col" aria-labelledby="footer-kurumsal">
          <h2 id="footer-kurumsal">Kurumsal</h2>
          <ul>
            <li>
              <a href="#hakkimizda">Hakkımızda</a>
            </li>
            <li>
              <a href="#metodoloji">Veri ve Model Metodolojisi</a>
            </li>
          </ul>
        </nav>

        <nav className="footer-col" aria-labelledby="footer-hizmetler">
          <h2 id="footer-hizmetler">Hizmetler</h2>
          <ul>
            <li>
              <button type="button" onClick={() => onNavigate('degerle')}>
                Araç Değerleme
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('vitrin')}>
                Fırsat İlanları
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('ilan-ver')}>
                İlan Ver
              </button>
            </li>
          </ul>
        </nav>

        <nav className="footer-col" aria-labelledby="footer-yardim">
          <h2 id="footer-yardim">Yardım</h2>
          <ul>
            <li>
              <a href="#sss">Sıkça Sorulan Sorular</a>
            </li>
            <li>
              <a href="#iletisim">İletişim</a>
            </li>
            <li>
              {signedIn ? (
                <button type="button" onClick={onOpenSaved}>
                  Kaydettiklerim
                </button>
              ) : (
                <button type="button" onClick={() => onOpenAuth('login')}>
                  Giriş Yap
                </button>
              )}
            </li>
          </ul>
        </nav>
      </div>

      <div className="shell footer-legal">
        <p>
          © 2026 Araç Değer — İstanbul Topkapı Üniversitesi Yazılım Mühendisliği Bitirme Projesi
        </p>
      </div>
    </footer>
  )
}
