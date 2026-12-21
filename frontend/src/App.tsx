// Uygulama kabuğu ve sayfa yönlendirmesi.
//
// Sayfalar:
//
//   anasayfa → açılış ve piyasa nabzı
//   secim    → Marka → Model → Yıl → Paket kolonları
//   kmy      → Kilometre ve ağır hasar
//   rapor    → Sonuç ve analiz raporu
//   ilanlar       → İlanlar vitrini (herkese açık; "İlanlarım" modu giriş ister)
//   ilan-ver      → İlan oluşturma (giriş zorunlu)
//   ilan-detay    → Tek ilanın tam sayfası (#/ilan/<id>)
//   kaydedilenler → Kaydedilen ilanlar (giriş zorunlu)
//   hesabim       → Hesabım / Bilgilerimi Düzenle tam sayfası (giriş zorunlu)
//   yonetim       → Üye & Galeri Yönetimi tam sayfası (yalnızca yönetici)
//
// Adres çubuğu hash ile yönetilir (#/secim, #/kmy, #/rapor, #/ilanlar,
// #/ilan-ver, #/ilan/<id>, #/kaydedilenler, #/hesabim, #/yonetim). Böylece tarayıcı
// geri/ileri tuşları sorunsuz çalışır ve ilan detayının adresi paylaşılabilir.
//
// Üst çubuktaki logo ile ana sayfadaki "Aracını Değerle" düğmesi iki farklı
// yere gider; ikisi de seçim hafızasını EMPTY_FLOW'a sıfırlar (bkz. aşağıda).
//
// Üyelik: oturum durumu `SessionProvider`'dan gelir. İlan verme ve kaydetme
// gibi giriş gerektiren eylemler, kullanıcı giriş yapmamışsa `AuthModal`
// penceresini açar ve gerekli işareti (`forListing`) taşır.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { adminApi, listingsApi, prefetchCatalogBrands } from './api/client'
import { AdminPage } from './components/AdminPage'
import { AuthModal } from './components/AuthModal'
import { CreateListingPage } from './components/CreateListingPage'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { HomePage } from './components/HomePage'
import { IntroGate } from './components/IntroSplash'
import { KmDamagePage } from './components/KmDamagePage'
import { ListingDetailPage } from './components/ListingDetailPage'
import { ListingsPage } from './components/ListingsPage'
import { PhoneNotice } from './components/PhoneNotice'
import { ProfilePage } from './components/ProfilePage'
import { ReportPage } from './components/ReportPage'
import { SavedListingsPage } from './components/SavedListingsPage'
import { SelectPage } from './components/SelectPage'
import type { CatalogSpecs } from './api/types'
import {
  EMPTY_FLOW,
  hashForListing,
  hashForStep,
  hasVehicle,
  listingIdFromHash,
  normalizeCity,
  stepFromHash,
  toPrefill,
} from './lib/flow'
import type { FlowState, PrefillVehicle, Step } from './lib/flow'
import { DEFAULT_LISTING_FILTERS, dealerFilter } from './lib/listingFilters'
import type { ListingFilters } from './lib/listingFilters'
import { useSession } from './state/session'

/** İlan verme sayfasının düzenleme modunda ihtiyaç duyduğu alanlar. */
interface CreateListingEdit {
  id: number
  title: string | null
  description: string | null
  asking_price: number
  city: string | null
  photo_urls: string[]
  brand: string
  model: string
  model_year: number
  equipment: string | null
  km: number
  damage_record: number
}

export function App() {
  const { user, loading: sessionLoading, logout, refreshUser } = useSession()

  // Başlangıç adımı doğrudan adres çubuğundan okunur.
  const [flow, setFlow] = useState<FlowState>(() => ({
    ...EMPTY_FLOW,
    step: stepFromHash(window.location.hash),
    ilanId: listingIdFromHash(window.location.hash),
  }))

  // Rapor hesaplama durumu (Sayfa 3 → 4 geçişinde).
  const [calculating, setCalculating] = useState(false)
  const [calculationError, setCalculationError] = useState<string | null>(null)

  // --- Üyelik penceresi --------------------------------------------------
  // `null` kapalı. `forListing` true ise ilan verme amacıyla açıldı ve
  // pencerede uyarı kutusu gösterilir.
  const [authModal, setAuthModal] = useState<{ forListing: boolean } | null>(null)
  // "Bilgilerimi Düzenle" artık pencere değil, #/hesabim tam sayfasıdır.

  // --- İlan verme --------------------------------------------------------
  // `prefill`: rapor sayfasından gelindiyse hazır araç; sıfırdan gelindiyse null.
  const [prefill, setPrefill] = useState<PrefillVehicle | null>(null)
  // Düzenleme: ilan verme sayfası mevcut ilanla açılır (`onEdit`).
  const [editing, setEditing] = useState<CreateListingEdit | null>(null)
  // Vitrin listesinin yenilenmesi için sayaç (yeni ilan yayımlandığında artar).
  const [listingsVersion, setListingsVersion] = useState(0)
  const [mineOnly, setMineOnly] = useState(false)
  // Vitrin filtreleri uygulama düzeyinde tutulur: ilan detayından "← İlanlara
  // Dön" ile gelindiğinde veya galeri adına tıklanıp tek galeriye süzüldüğünde
  // seçim kaybolmaz.
  const [listingFilters, setListingFilters] = useState<ListingFilters>(DEFAULT_LISTING_FILTERS)

  // --- Katalog ön yükleme ------------------------------------------------
  // İlk mount'ta (splash oynarken arka planda) marka listesi sessizce
  // istenir ve önbelleğe yazılır; araç seçim ekranı açıldığında liste anında
  // görünür.
  useEffect(() => {
    prefetchCatalogBrands()
  }, [])

  // --- Yönlendirme -------------------------------------------------------
  // Adres çubuğundaki değişiklikleri (geri/ileri tuşu) izler.
  useEffect(() => {
    const onHashChange = () => {
      setFlow((current) => ({
        ...current,
        step: stepFromHash(window.location.hash),
        ilanId: listingIdFromHash(window.location.hash),
      }))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const goTo = useCallback((step: Step, extra?: Partial<FlowState>) => {
    const target = hashForStep(step)
    if (window.location.hash !== target) {
      // pushState yerine hash atanır: tarayıcı geçmişine gerçek bir kayıt
      // eklenir, böylece geri tuşu bir önceki sayfaya döner.
      window.location.hash = target
    }
    setFlow((current) => ({ ...current, ...extra, step }))
  }, [])

  /**
   * Tam sayfa ilan detayına gider (#/ilan/<id>).
   *
   * Detay kendi rotasını taşır: adres paylaşılabilir, geri tuşu vitrine
   * döner ve sayfa yenilendiğinde aynı ilan açılır.
   */
  const openListing = useCallback(
    (listingId: number) => {
      const target = hashForListing(listingId)
      if (window.location.hash !== target) {
        window.location.hash = target
      }
      setFlow((current) => ({ ...current, step: 'ilan-detay', ilanId: listingId }))
    },
    [],
  )

  /** İlan detayından vitrine dönüş. */
  const backToListings = useCallback(() => goTo('ilanlar'), [goTo])

  /**
   * İlan detayındaki galeri adına tıklama: vitrin yalnızca o onaylı galerinin
   * ilanlarını gösterecek şekilde süzülür (diğer filtreler sıfırlanır).
   */
  const browseDealer = useCallback(
    (dealerName: string) => {
      setMineOnly(false)
      setListingFilters(dealerFilter(dealerName))
      goTo('ilanlar')
    },
    [goTo],
  )

  /** Galeri filtresini kaldır (vitrindeki "Galeri: X ✕" çipi). */
  const clearDealerFilter = useCallback(() => {
    setListingFilters((current) => ({ ...current, dealer: '' }))
  }, [])

  /** Hesap menüsü: "Üye & Galeri Yönetimi" tam sayfası. */
  const openAdmin = useCallback(() => goTo('yonetim'), [goTo])

  // Sayfa değişince yukarı dön.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [flow.step])

  // --- Seçim eylemleri ---------------------------------------------------
  // Her seçim kendisinden sonraki adımları temizler; ayrıca `vites` de sıfırlanır
  // çünkü yeni paketin vites seçenekleri farklı olabilir.
  const pickBrand = useCallback((marka: string) => {
    setCalculationError(null)
    setFlow((current) => ({
      ...current,
      marka,
      model: '',
      yil: null,
      paket: '',
      teknik: null,
      vites: '',
      kayitSayisi: 0,
      dusukVeri: false,
      veriSetindeVar: true,
    }))
  }, [])

  const pickModel = useCallback((model: string) => {
    setCalculationError(null)
    setFlow((current) => ({
      ...current,
      model,
      yil: null,
      paket: '',
      teknik: null,
      vites: '',
      kayitSayisi: 0,
      dusukVeri: false,
      veriSetindeVar: true,
    }))
  }, [])

  const pickYear = useCallback((yil: number) => {
    setCalculationError(null)
    setFlow((current) => ({
      ...current,
      yil,
      paket: '',
      teknik: null,
      vites: '',
      kayitSayisi: 0,
      dusukVeri: false,
      veriSetindeVar: true,
    }))
  }, [])

  const pickPackage = useCallback((paket: string) => {
    setCalculationError(null)
    setFlow((current) => ({
      ...current,
      paket,
      teknik: null,
      vites: '',
      kayitSayisi: 0,
      dusukVeri: false,
      veriSetindeVar: true,
    }))
  }, [])

  // Künye yüklendiğinde kayıt sayısı ve düşük veri bayrağı akışa yazılır.
  const specsLoaded = useCallback((paket: string, specs: CatalogSpecs) => {
    setFlow((current) => {
      if (current.paket !== paket) return current
      return {
        ...current,
        teknik: specs,
        // Paket birden fazla vitesle satıldıysa en yaygın olan varsayılan gelir.
        vites: specs.vites_secenekleri[0] ?? '',
        kayitSayisi: specs.kayit_sayisi,
        dusukVeri: specs.dusuk_veri,
        veriSetindeVar: specs.veri_setinde_var,
      }
    })
  }, [])

  // Kullanıcı künye kartındaki vites düğmelerinden birini seçtiğinde.
  const setVites = useCallback((vites: string) => {
    setCalculationError(null)
    setFlow((current) => ({ ...current, vites }))
  }, [])

  const clearPackage = useCallback(() => {
    setCalculationError(null)
    setFlow((current) => ({
      ...current,
      paket: '',
      teknik: null,
      vites: '',
      kayitSayisi: 0,
      dusukVeri: false,
      veriSetindeVar: true,
    }))
  }, [])

  const setKm = useCallback((km: number) => {
    setFlow((current) => ({ ...current, km }))
  }, [])

  // Km & Hasar adımındaki "Model Yılı" alanı: katalogdan seçilen yıl
  // düzeltilebilir. Yıl boşaltılırsa rapor üretilemez (buton kilitlenir).
  const setYear = useCallback((yil: number | null) => {
    setCalculationError(null)
    setFlow((current) => ({ ...current, yil }))
  }, [])

  const setDamage = useCallback((agirHasar: boolean) => {
    setFlow((current) => ({ ...current, agirHasar }))
  }, [])

  // İl / Şehir: yalnızca listedeki iller kabul edilir (modelin eğitildiği
  // kategoriler); beklenmeyen bir değer başlangıç iline düşer.
  const setCity = useCallback((sehir: string) => {
    setCalculationError(null)
    setFlow((current) => ({ ...current, sehir: normalizeCity(sehir) }))
  }, [])

  // --- Adım geçişleri ----------------------------------------------------
  /**
   * Ana sayfadaki "Aracını Değerle": akış sıfırlanır ve doğrudan 1. Adım:
   * Araç Seçimi (secim) ekranı boş açılır. Önceki değerlemeden kalan seçim
   * asla hatırlanmaz.
   */
  const startValuation = useCallback(() => {
    setCalculationError(null)
    setCalculating(false)
    goTo('secim', EMPTY_FLOW)
  }, [goTo])

  /**
   * Ana sayfadaki marka kartı: akış sıfırlanır ve 1. Adım, **o marka seçili**
   * olarak açılır. `catalog` değeri katalogdaki gerçek marka adıdır
   * (örn. "Mercedes-Benz"); SelectPage marka listesini yükleyip bu satırı
   * seçili gösterir ve model listesini otomatik açar.
   */
  const startValuationWithBrand = useCallback(
    (brand: string) => {
      setCalculationError(null)
      setCalculating(false)
      goTo('secim', { ...EMPTY_FLOW, marka: brand })
    },
    [goTo],
  )

  /**
   * Üst çubuktaki logo: akış sıfırlanır ve kullanıcı en baştaki açılış
   * sayfasına (anasayfa) döner. Seçim hafızası yine tamamen temizlenir.
   */
  const goHome = useCallback(() => {
    setCalculationError(null)
    setCalculating(false)
    setMineOnly(false)
    goTo('anasayfa', EMPTY_FLOW)
  }, [goTo])

  const continueToKm = useCallback(() => {
    if (!hasVehicle(flow)) return
    goTo('kmy')
  }, [flow, goTo])

  const backToSelection = useCallback(() => goTo('secim'), [goTo])

  const calculate = useCallback(() => {
    if (!hasVehicle(flow)) {
      setCalculationError('Önce araç seçimini tamamlayın.')
      return
    }
    setCalculating(true)
    setCalculationError(null)
    // Rapor sayfası isteği kendisi atar; burada yalnızca geçiş yapılır.
    setCalculating(false)
    goTo('rapor')
  }, [flow, goTo])

  const editInformation = useCallback(() => goTo('secim'), [goTo])

  // Üst çubuktaki adım izleyicisi için gezinme: ileri adıma geçiş yalnızca
  // gereken veriler tamamsa yapılır. Akış dışı sayfalara geçişte değerleme
  // seçimi korunur (kullanıcı raporuna geri dönebilir).
  const navigateStep = useCallback(
    (step: Step) => {
      if (step === 'anasayfa') return goTo('anasayfa')
      if (step === 'secim') return goTo('secim')
      if (step === 'kmy') {
        if (!hasVehicle(flow)) return goTo('secim')
        return goTo('kmy')
      }
      if (step === 'rapor') {
        if (!hasVehicle(flow)) return goTo('secim')
        return goTo('rapor')
      }
      // ilanlar / ilan-ver: değerleme seçimi kenarda tutulur.
      return goTo(step)
    },
    [flow, goTo],
  )

  // --- İlan verme akışı --------------------------------------------------
  /** İlan verme sayfasını açar; giriş yoksa önce üyelik penceresi çıkar. */
  const openCreateListing = useCallback(
    (vehicle: PrefillVehicle | null) => {
      if (!user) {
        // Niyet saklanır: giriş/üye ol başarılı olunca doğrudan form açılır.
        setPrefill(vehicle)
        setAuthModal({ forListing: true })
        return
      }
      setPrefill(vehicle)
      goTo('ilan-ver')
    },
    [goTo, user],
  )

  /** Üst çubuktaki "İlan Ver": araç sıfırdan seçilir (düzenleme modu kapanır). */
  const createFromHeader = useCallback(() => {
    setEditing(null)
    openCreateListing(null)
  }, [openCreateListing])

  /**
   * Rapor sayfasındaki "Bu Bilgilerle İlan Ver": araç künyesi + modelin net
   * tahmini fiyatı ilan formuna aktarılır (fiyat alanına başlangıç değeri).
   */
  const createFromReport = useCallback(
    (prediction: number | null) => openCreateListing(toPrefill(flow, prediction)),
    [flow, openCreateListing],
  )

  /** Giriş/üye ol başarılı olduğunda bekleyen hedefe devam edilir. */
  const onAuthSuccess = useCallback(() => {
    const pending = authModal
    setAuthModal(null)
    if (pending?.forListing) {
      goTo('ilan-ver')
    }
  }, [authModal, goTo])

  const onPublished = useCallback(() => {
    setPrefill(null)
    setEditing(null)
    setMineOnly(false)
    // Yeni yayımlanan ilan, vitrindeki eski filtrelerin altında gizli
    // kalmasın: vitrin filtresi "Tümü"ye sıfırlanır (bkz. ListingsPage).
    setListingFilters(DEFAULT_LISTING_FILTERS)
    setListingsVersion((value) => value + 1)
    goTo('ilanlar')
  }, [goTo])

  /**
   * Düzenle: ilan özeti API'den tazelenir ve ilan verme sayfası o ilanla,
   * düzenleme modunda açılır. Vitrindeki kartın sahip olduğu alanlar özetle
   * yetinilebilirdi; ancak karttan gelen veri bayatlamış olabilir (başka
   * sekmede güncellenmiş fiyat gibi), bu yüzden sunucudan okunur.
   */
  const editListing = useCallback(
    async (listingId: number) => {
      try {
        const detail = await listingsApi.detail(listingId)
        setPrefill(null)
        setEditing({
          id: detail.id,
          title: detail.title,
          description: detail.description,
          asking_price: detail.asking_price,
          city: detail.city,
          photo_urls: detail.photo_urls,
          brand: detail.brand,
          model: detail.model,
          model_year: detail.model_year,
          equipment: detail.equipment,
          km: detail.km,
          damage_record: detail.damage_record,
        })
        goTo('ilan-ver')
      } catch {
        // Okunamazsa düzenleme açılmaz; kullanıcı vitrinde kalır.
        setListingsVersion((value) => value + 1)
      }
    },
    [goTo],
  )

  /** İlan detayından silme sonrası: vitrine dön ve listeyi tazele. */
  const onListingDeleted = useCallback(() => {
    setListingsVersion((value) => value + 1)
    goTo('ilanlar')
  }, [goTo])

  const openMyListings = useCallback(() => {
    if (!user) {
      setAuthModal({ forListing: false })
      return
    }
    setMineOnly(true)
    setListingFilters(DEFAULT_LISTING_FILTERS)
    setListingsVersion((value) => value + 1)
    goTo('ilanlar')
  }, [goTo, user])

  /** Üst çubuk menüsü: "Kaydettiklerim". Giriş yoksa üyelik penceresi açılır. */
  const openSaved = useCallback(() => {
    if (!user) {
      setAuthModal({ forListing: false })
      return
    }
    goTo('kaydedilenler')
  }, [goTo, user])

  /** Üst çubuk menüsü: "Bilgilerimi Düzenle" → #/hesabim tam sayfası. */
  const openProfile = useCallback(() => goTo('hesabim'), [goTo])

  /** Telefon uyarısındaki "Numara Ekle": giriş yoksa üyelik penceresi. */
  const openProfileOrAuth = useCallback(() => {
    if (!user) {
      setAuthModal({ forListing: false })
      return
    }
    goTo('hesabim')
  }, [goTo, user])

  const toggleMine = useCallback(() => {
    setMineOnly((current) => !current)
  }, [])

  // --- Yönetim rozeti ----------------------------------------------------
  // Bekleyen galeri başvurusu sayısı: hesap menüsündeki kehribar rozet ve
  // yönetim panelinin sekme etiketi buradan beslenir. Yalnızca admin için
  // sorulur; diğer rollerde istek atılmaz.
  const [pendingApplications, setPendingApplications] = useState(0)

  const loadPendingApplications = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setPendingApplications(0)
      return
    }
    try {
      const data = await adminApi.users({})
      setPendingApplications(data.pending_application_count)
    } catch {
      // Sayaç yalnızca bir göstergedir; hata sessizce yutulur.
    }
  }, [user])

  useEffect(() => {
    void loadPendingApplications()
  }, [loadPendingApplications])

  /** Yönetim panelinde bir değişiklik olduğunda: oturum + sayaç tazelenir. */
  const handleAdminChanged = useCallback(() => {
    void refreshUser()
    void loadPendingApplications()
  }, [loadPendingApplications, refreshUser])

  const handleLogout = useCallback(() => {
    logout()
    setMineOnly(false)
    // Giriş (yeğâne yönetici için yetki) gerektiren sayfadaysa vitrine dön.
    if (
      flow.step === 'ilan-ver' ||
      flow.step === 'kaydedilenler' ||
      flow.step === 'hesabim' ||
      flow.step === 'yonetim'
    ) {
      goTo('ilanlar')
    }
  }, [flow.step, goTo, logout])

  // İlan verme sayfası giriş gerektirir: oturum yoksa pencereyi aç.
  const needsAuthForListing = flow.step === 'ilan-ver' && !user
  useEffect(() => {
    if (needsAuthForListing) {
      setAuthModal({ forListing: true })
    }
  }, [needsAuthForListing])

  /**
   * Yönetim sayfası yalnızca yöneticiye açıktır.
   *
   * Oturum yüklenirken beklenir (yoksa yenilemede yönetici bir an vitrine
   * düşerdi). Çıkış yapan, yetkisi düşürülen veya adresi elle yazan yetkisiz
   * kullanıcı açılışa yönlendirilir; sayfa render edilmez.
   */
  const adminForbidden =
    flow.step === 'yonetim' && !sessionLoading && user?.role !== 'admin'
  useEffect(() => {
    if (adminForbidden) goTo('anasayfa')
  }, [adminForbidden, goTo])

  // --- Sayfa --------------------------------------------------------------
  const page = useMemo(() => {
    switch (flow.step) {
      case 'secim':
        return (
          <SelectPage
            flow={flow}
            onPickBrand={pickBrand}
            onPickModel={pickModel}
            onPickYear={pickYear}
            onPickPackage={pickPackage}
            onSpecsLoaded={specsLoaded}
            onPickTransmission={setVites}
            onClearPackage={clearPackage}
            onContinue={continueToKm}
          />
        )
      case 'kmy':
        return (
          <KmDamagePage
            flow={flow}
            onKmChange={setKm}
            onYearChange={setYear}
            onDamageChange={setDamage}
            onCityChange={setCity}
            onBack={backToSelection}
            onCalculate={calculate}
            calculating={calculating}
            error={calculationError}
          />
        )
      case 'rapor':
        return (
          <ReportPage
            flow={flow}
            onEdit={editInformation}
            onCreateListing={createFromReport}
          />
        )
      case 'ilanlar':
        return (
          <ListingsPage
            userId={user?.id ?? null}
            userRole={user?.role ?? null}
            onRequireAuth={() => setAuthModal({ forListing: false })}
            onCreateListing={createFromHeader}
            mineOnly={mineOnly}
            onToggleMine={toggleMine}
            filters={listingFilters}
            onFiltersChange={setListingFilters}
            onClearDealer={clearDealerFilter}
            refreshKey={listingsVersion}
            onOpenListing={openListing}
            onEditListing={(id) => void editListing(id)}
            onBrowseDealer={browseDealer}
          />
        )
      case 'ilan-detay':
        return flow.ilanId !== null ? (
          <ListingDetailPage
            listingId={flow.ilanId}
            userId={user?.id ?? null}
            userRole={user?.role ?? null}
            onBack={backToListings}
            onRequireAuth={() => setAuthModal({ forListing: false })}
            onEdit={(id) => void editListing(id)}
            onDeleted={onListingDeleted}
            onBrowseDealer={browseDealer}
          />
        ) : (
          <div className="shell" style={{ paddingTop: 'var(--space-7)' }}>
            <p className="card-note">İlan bulunamadı.</p>
          </div>
        )
      case 'kaydedilenler':
        return user ? (
          <SavedListingsPage
            userId={user.id}
            onOpenListing={openListing}
            onBrowseListings={() => goTo('ilanlar')}
          />
        ) : (
          <div className="shell" style={{ paddingTop: 'var(--space-7)' }}>
            <p className="card-note">Kaydettiklerinizi görmek için üye girişi yapmanız gerekmektedir.</p>
          </div>
        )
      case 'ilan-ver':
        return user ? (
          <CreateListingPage
            prefill={prefill}
            edit={editing}
            onPublished={onPublished}
            onCancel={() => {
              setEditing(null)
              goTo('ilanlar')
            }}
          />
        ) : (
          <div className="shell" style={{ paddingTop: 'var(--space-7)' }}>
            <p className="card-note">İlan vermek için üye girişi yapmanız gerekmektedir.</p>
          </div>
        )
      case 'hesabim':
        return user ? (
          <ProfilePage onChange={refreshUser} />
        ) : sessionLoading ? null : (
          <div className="shell" style={{ paddingTop: 'var(--space-7)' }}>
            <p className="card-note">Bilgilerinizi düzenlemek için üye girişi yapmanız gerekmektedir.</p>
          </div>
        )
      case 'yonetim':
        // Yetki denetimi yukarıdaki efektte yapılır; yönlendirme tamamlanana
        // kadar boş bir kabuk çizilir (sayfa görünmez).
        return !sessionLoading && user?.role === 'admin' ? (
          <AdminPage onChanged={handleAdminChanged} />
        ) : null
      case 'anasayfa':
      default:
        return (
          <HomePage
            onStart={startValuation}
            onPickBrand={startValuationWithBrand}
            onBrowseListings={() => navigateStep('ilanlar')}
          />
        )
    }
  }, [
    calculate,
    calculating,
    calculationError,
    clearPackage,
    continueToKm,
    createFromHeader,
    createFromReport,
    editInformation,
    flow,
    goTo,
    listingsVersion,
    listingFilters,
    mineOnly,
    browseDealer,
    clearDealerFilter,
    navigateStep,
    onPublished,
    pickBrand,
    pickModel,
    pickPackage,
    pickYear,
    prefill,
    setCity,
    setDamage,
    setKm,
    setYear,
    setVites,
    specsLoaded,
    startValuation,
    startValuationWithBrand,
    toggleMine,
    user,
    backToSelection,
    backToListings,
    openListing,
    editing,
    editListing,
    onListingDeleted,
    handleAdminChanged,
    refreshUser,
    sessionLoading,
  ])

  return (
    // IntroGate: açılış animasyonu (oturum başına 1 kez) sayfanın üzerinde
    // oynar; sayfa ve Navbar arkada hazır bekler, logo Navbar'daki yerine süzülür.
    <IntroGate>
    <div className="page">
      <Header
        step={flow.step}
        user={user}
        onRestart={goHome}
        onNavigate={navigateStep}
        onCreateListing={createFromHeader}
        onOpenAuth={() => setAuthModal({ forListing: false })}
        onOpenMyListings={openMyListings}
        onOpenSaved={openSaved}
        onOpenProfile={openProfile}
        onLogout={handleLogout}
        onOpenAdmin={openAdmin}
        pendingApplications={pendingApplications}
      />
      <main className="main">
        {/* Telefon eksikse yönlendirici uyarı (Google girişi sonrası vb.). */}
        <div className="shell">
          <PhoneNotice user={user} onOpenProfile={openProfileOrAuth} />
        </div>
        {page}
      </main>
      <Footer
        onNavigate={(step) => {
          if (step === 'secim') navigateStep('secim')
          else goTo('anasayfa')
        }}
      />

      {authModal ? (
        <AuthModal
          forListing={authModal.forListing}
          onClose={() => setAuthModal(null)}
          onSuccess={onAuthSuccess}
        />
      ) : null}

    </div>
    </IntroGate>
  )
}
