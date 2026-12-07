// Uygulama kabuğu.
//
// Sayfa tek akış: üst çubuk -> değerleme -> ilan oluşturma -> fırsat panosu.
// Karşılaştırma ayrı bölüm olarak açılır; giriş paneli katman olarak durur.
// Fırsatlar için ayrı sekme yok.

import { useCallback, useEffect, useState } from 'react'

import { savedApi } from './api/endpoints'
import type { ListingWithMeta } from './api/types'
import { AuthPanel } from './components/AuthPanel'
import { CompareScreen } from './components/CompareScreen'
import { COMPARE_LIMIT, CompareTray } from './components/CompareTray'
import { DealsBoard } from './components/DealsBoard'
import { Header } from './components/Header'
import { ListingForm } from './components/ListingForm'
import { SavedPanel } from './components/SavedPanel'
import { SectionHead } from './components/ui'
import { ValuationScreen } from './components/ValuationScreen'
import { STARTER_DRAFT, type VehicleDraft } from './lib/vehicle'
import { useSession } from './state/session'

type Page = 'home' | 'compare'

interface AuthRequest {
  mode: 'login' | 'register'
  reason?: string
  afterLogin?: () => void
}

export function App() {
  const { user } = useSession()
  const [page, setPage] = useState<Page>('home')

  const [valuationDraft, setValuationDraft] = useState<VehicleDraft>(STARTER_DRAFT)
  const [listingDraft, setListingDraft] = useState<VehicleDraft>(STARTER_DRAFT)
  const [askingPrice, setAskingPrice] = useState('')
  const [listingTitle, setListingTitle] = useState('')
  const [listingDescription, setListingDescription] = useState('')
  const [createdListing, setCreatedListing] = useState<ListingWithMeta | null>(null)

  const [auth, setAuth] = useState<AuthRequest | null>(null)
  const [savedOpen, setSavedOpen] = useState(false)
  const [savedCount, setSavedCount] = useState(0)
  const [dealsRefresh, setDealsRefresh] = useState(0)
  const [savedRefresh, setSavedRefresh] = useState(0)

  const [compareSelection, setCompareSelection] = useState<ListingWithMeta[]>([])

  // Üst çubuktaki sayaç gerçek veriden gelir: oturum açan kullanıcının
  // kaydettiği ilanlar bir kez çekilir, sonra değişikliklerle güncellenir.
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
        // Sayaç yalnızca bilgilendirici; hata durumunda 0'da kalır.
      })

    return () => controller.abort()
  }, [user, savedRefresh])

  // --- Giriş isteği -------------------------------------------------------
  // Bir eylem giriş gerektiriyorsa iş bekletilir; giriş bitince kaldığı
  // yerden çalışır ve kullanıcı girdiği hiçbir bilgiyi kaybetmez.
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

  // --- Karşılaştırma seçimi ----------------------------------------------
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

  const isInCompare = useCallback(
    (listingId: number) => compareSelection.some((item) => item.id === listingId),
    [compareSelection],
  )

  // --- İlan oluşturma -----------------------------------------------------
  const handleListingCreated = useCallback((listing: ListingWithMeta) => {
    setCreatedListing(listing)
    setAskingPrice('')
    setListingTitle('')
    setListingDescription('')
    setListingDraft(STARTER_DRAFT)
    setDealsRefresh((value) => value + 1)
  }, [])

  const scrollToDeals = useCallback(() => {
    document.getElementById('deals-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  function goHome() {
    setPage('home')
  }

  return (
    <div className="page">
      <Header
        onOpenAuth={openAuth}
        onOpenSaved={() => {
          setSavedOpen(true)
          setSavedRefresh((value) => value + 1)
        }}
        savedCount={savedCount}
        onCreateListing={() => {
          setPage('home')
          document
            .getElementById('listing-create')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }}
      />

      <main className="main">
        <div className="shell">
          {page === 'compare' ? (
            <CompareScreen
              selected={compareSelection}
              onRemove={removeFromCompare}
              onClear={clearCompare}
              onNeedMore={goHome}
            />
          ) : (
            <>
              <ValuationScreen
                draft={valuationDraft}
                onDraftChange={(patch) => setValuationDraft((current) => ({ ...current, ...patch }))}
              />

              <section className="section" id="listing-create" aria-labelledby="create-title">
                <SectionHead
                  id="create-title"
                  title="İlan oluştur"
                  note="Araca ait bilgileri girin, istenen fiyatı yazın; fiyat koçu tahminle farkı anında gösterir."
                />

                {createdListing ? (
                  <div className="state stack-4">
                    <p className="state-title">İlan yayınlandı</p>
                    <p className="state-text">
                      {createdListing.brand} {createdListing.model} — istenen fiyat{' '}
                      {createdListing.asking_price.toLocaleString('tr-TR')} TL. Model tahmini{' '}
                      {createdListing.predicted_price.toLocaleString('tr-TR')} TL.
                      {createdListing.is_deal
                        ? ' Fiyat fırsat kuralına uyuyor ve fırsat panosunda görünür.'
                        : ''}
                    </p>
                    <div className="state-action">
                      <button type="button" className="btn btn-sm" onClick={scrollToDeals}>
                        Fırsat panosuna git
                      </button>
                    </div>
                  </div>
                ) : null}

                <ListingForm
                  draft={listingDraft}
                  onDraftChange={(patch) => setListingDraft((current) => ({ ...current, ...patch }))}
                  askingPrice={askingPrice}
                  onAskingPriceChange={setAskingPrice}
                  onRequireAuth={(afterLogin, reason) => requestAuth(afterLogin, reason)}
                  onCreated={handleListingCreated}
                  title={listingTitle}
                  onTitleChange={setListingTitle}
                  description={listingDescription}
                  onDescriptionChange={setListingDescription}
                />
              </section>

              <div id="deals-anchor">
                <DealsBoard
                  onRequireAuth={(afterLogin, reason) => requestAuth(afterLogin, reason)}
                  onRequestCompare={toggleCompare}
                  isInCompare={isInCompare}
                  refreshKey={dealsRefresh}
                  onSavedChange={(delta) => setSavedCount((value) => Math.max(0, value + delta))}
                />
              </div>
            </>
          )}
        </div>
      </main>

      <CompareTray
        selected={compareSelection}
        onRemove={removeFromCompare}
        onClear={clearCompare}
        onCompare={() => {
          setPage('compare')
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />

      <AuthPanel
        open={auth !== null}
        onClose={closeAuth}
        onSignedIn={handleSignedIn}
        initialMode={auth?.mode ?? 'login'}
        {...(auth?.reason ? { reason: auth.reason } : {})}
      />

      <SavedPanel
        open={savedOpen}
        onClose={() => setSavedOpen(false)}
        onBrowseDeals={() => {
          setSavedOpen(false)
          setPage('home')
          scrollToDeals()
        }}
        refreshKey={savedRefresh}
        onChanged={() => {
          setSavedRefresh((value) => value + 1)
          setDealsRefresh((value) => value + 1)
        }}
      />
    </div>
  )
}
