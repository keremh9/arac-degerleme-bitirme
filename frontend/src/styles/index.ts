// Yazı tipleri kendi paketlerinden gelir: harici CDN yok, çevrimdışı da
// çalışır. Yalnızca gerekli ağırlıklar ve latin/latin-ext alt kümeleri
// yüklenir; latin-ext Türkçe karakterleri (ğ, ş, ı, İ, ç, ö, ü) kapsar.
import '@fontsource-variable/fraunces/wght.css'
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-ext-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-ext-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/ibm-plex-sans/latin-ext-600.css'
import '@fontsource/ibm-plex-mono/latin-400.css'

// Belirteçler önce, bileşen stilleri sonra.
import '../theme.css'
import './app.css'
import './forms.css'
import './report.css'
import './tables.css'
import './feedback.css'
