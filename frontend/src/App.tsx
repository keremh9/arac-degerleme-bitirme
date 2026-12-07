// Uygulama kabuğu ve sayfa yönlendirmesi.
//
// Her ana işlev kendi görünümünde açılır; aynı anda ekranda hem değerleme,
// hem ilan verme, hem vitrin görünmez:
//
//   vitrin        → ana sayfa, ilan listesi + sol filtre menüsü
//   degerle       → Araç Değerle (form solda, rapor sağda, sekmeli)
//   ilan-ver      → İlan Ver (form solda, fiyat koçu sağda)
//   kaydedilenler → Kaydettiklerim
//   karsilastir   → seçilen 2–3 ilanın karşılaştırması
//
// Giriş paneli katman olarak açılır; giriş gerektiren eylem bekletilir.

import { useCallback, useEffect, useState } from 'react'

import { savedApi } from './api/endpoints'
import type { ListingWithMeta } from './api/types'
import { AuthPanel } from './components/AuthPanel'
import { CompareScreen } from './components/CompareScreen'
import { COMPARE_LIMIT, CompareTray } from './components/CompareTray'
import { CreateListingPage } from './components/CreateListingPage'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import type { Page } from './components/Header'
import { Showcase } from './components/Showcase'
import { SavedPage } from './components/SavedPage'
import { ValuationPage } from './components/ValuationPage'
import { STARTER_DRAFT, type VehicleDraft } from './lib/vehicle'
import { useSession } from './state/session'

interface AuthRequest {
  mode: 'login' | 'register'
  reason?: string
  afterLogin?: () => void
}

export function App() {
  const { user } = useSession()
  const [page, setPage] = useState<Page>('vitrin')

  // Arama yalnızca vitrini süzer.
  const [search, setSearch] = useState('')

  // Değerleme sayfası
  const [valuationDraft, setValuationDraft] = useState<VehicleDraft>(STARTER_DRAFT)
  const [valuationPhotoUrl, setValuationPhotoUrl] = useState('')

  // İlan verme sayfası
  const [listingDraft, setListingDraft] = useState<VehicleDraft>(STARTER_DRAFT)
  const [askingPrice, setAskingPrice] = useState('')
  const [listingTitle, setListingTitle] = useState('')
  const [listingDescription, setListingDescription] = useState('')
  const [listingPhotoUrl, setListingPhotoUrl] = useState('')
  const [createdListing, setCreatedListing] = useState<ListingWithMeta | null>(null)

  // Ortak durum
  const [auth, setAuth] = useState<AuthRequest | null>(null)
  const [savedCount, setSavedCount] = useState(0)
  const [savedRefresh, setSavedRefresh] = useState(0)
  const [showcaseRefresh, setShowcaseRefresh] = useState(0)
  const [compareSelection, setCompareSelection] = useState<ListingWithMeta[]>([])

  // Sayfa değişince yukarı dön.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [page])

  // Üst çubuktaki sayaç gerçek veriden gelir.
  useEffect(() => {
    if (!user) {
      setSavedCount(0)
      return
    }

    const controller = new AbortController()
    savedApi
      .list(controller.signal)
      .then((items) => setSavedCount(items.length))
      .catch(() => {
        // Sayaç yalnızca bilgilendirici.
      })

    return () => controller.abort()
  }, [user, savedRefresh])

  const requestAuth = useCallback((afterLogin: (() => void) | undefined, reason: string) => {
    setAuth({ mode: 'login', reason, ...(afterLogin ? { afterLogin } : {}) })
  }, [])

  const openAuth = useCallback((mode: 'login' | 'register') => {
    setAuth({ mode })
  }, [])

  const closeAuth = useCallback(() => setAuth(null), [])

  const handleSignedIn = useCallback(() => {
    const pending = auth?.afterLogin
    setAuth(null)
    setSavedRefresh((value) => value + 1)
    if (pending) pending()
  }, [auth])

  const navigate = useCallback((next: Page) => {
    setPage(next)
    if (next === 'kaydedilenler') setSavedRefresh((value) => value + 1)
  }, [])

  // --- Kıyaslama ----------------------------------------------------------
  const toggleCompare = useCallback((listing: ListingWithMeta) => {
    setCompareSelection((current) => {
      if (current.some((item) => item.id === listing.id)) {
        return current.filter((item) => item.id !== listing.id)
      }
      if (current.length >= COMPARE_LIMIT) return current
      return [...current, listing]
    })
  }, [])

  const removeFromCompare = useCallback((listingId: number) => {
    setCompareSelection((current) => current.filter((item) => item.id !== listingId))
  }, [])

  const clearCompare = useCallback(() => setCompareSelection([]), [])

  const compareIds = compareSelection.map((item) => item.id)

  // --- İlan ---------------------------------------------------------------
  const handleListingCreated = useCallback((listing: ListingWithMeta) => {
    setCreatedListing(listing)
    setAskingPrice('')
    setListingTitle('')
    setListingDescription('')
    setListingPhotoUrl('')
    setListingDraft(STARTER_DRAFT)
    setShowcaseRefresh((value) => value + 1)
  }, [])

  const clearCreated = useCallback(() => setCreatedListing(null), [])

  function renderPage() {
    switch (page) {
      case 'degerle':
        return (
          <ValuationPage
            draft={valuationDraft}
            onDraftChange={(patch) =>
              setValuationDraft((current) => ({ ...current, ...patch }))
            }
            vehiclePhotoUrl={valuationPhotoUrl}
            onVehiclePhotoUrlChange={setValuationPhotoUrl}
          />
        )
      case 'ilan-ver':
        return (
          <CreateListingPage
            draft={listingDraft}
            onDraftChange={(patch) => setListingDraft((current) => ({ ...current, ...patch }))}
            askingPrice={askingPrice}
            onAskingPriceChange={setAskingPrice}
            title={listingTitle}
            onTitleChange={setListingTitle}
            description={listingDescription}
            onDescriptionChange={setListingDescription}
            photoUrl={listingPhotoUrl}
            onPhotoUrlChange={setListingPhotoUrl}
            onRequireAuth={requestAuth}
            onCreated={handleListingCreated}
            created={createdListing}
            onClearCreated={clearCreated}
            onGoToShowcase={() => navigate('vitrin')}
          />
        )
      case 'kaydedilenler':
        return (
          <SavedPage
            refreshKey={savedRefresh}
            onChanged={() => {
              setSavedRefresh((value) => value + 1)
              setShowcaseRefresh((value) => value + 1)
            }}
            onBrowse={() => navigate('vitrin')}
            onRequireAuth={requestAuth}
          />
        )
      case 'karsilastir':
        return (
          <CompareScreen
            selected={compareSelection}
            onRemove={removeFromCompare}
            onClear={clearCompare}
            onNeedMore={() => navigate('vitrin')}
          />
        )
      case 'vitrin':
      default:
        return (
          <Showcase
            search={search}
            onRequireAuth={requestAuth}
            onSavedChange={(delta) => setSavedCount((value) => Math.max(0, value + delta))}
            compareIds={compareIds}
            onToggleCompare={toggleCompare}
            refreshKey={showcaseRefresh}
          />
        )
    }
  }

  return (
    <div className="page">
      <Header
        page={page}
        onNavigate={navigate}
        onOpenAuth={openAuth}
        savedCount={savedCount}
        search={search}
        onSearchChange={setSearch}
        compareCount={compareSelection.length}
      />

      <main className="main">{renderPage()}</main>

      <Footer
        onNavigate={(target) => navigate(target)}
        onOpenSaved={() => navigate('kaydedilenler')}
        onOpenAuth={openAuth}
        signedIn={Boolean(user)}
      />

      <CompareTray
        selected={compareSelection}
        onRemove={removeFromCompare}
        onClear={clearCompare}
        onCompare={() => navigate('karsilastir')}
      />

      <AuthPanel
        open={auth !== null}
        onClose={closeAuth}
        onSignedIn={handleSignedIn}
        initialMode={auth?.mode ?? 'login'}
        {...(auth?.reason ? { reason: auth.reason } : {})}
      />
    </div>
  )
}
