// Uygulama kabuğu.
//
// Akış: giriş bölümü (başlık + değerleme formu) -> değerleme raporu ->
// ilan oluşturma -> fırsat kartları. Kıyaslama ayrı görünüm; giriş paneli ve
// kaydedilenler katman olarak açılır.

import { useCallback, useEffect, useRef, useState } from 'react'

import { savedApi } from './api/endpoints'
import type { ListingWithMeta, Valuation } from './api/types'
import { AuthPanel } from './components/AuthPanel'
import { CompareScreen } from './components/CompareScreen'
import { COMPARE_LIMIT, CompareTray } from './components/CompareTray'
import { DealsBoard } from './components/DealsBoard'
import { Header } from './components/Header'
import { Hero } from './components/Hero'
import { ListingForm } from './components/ListingForm'
import { SavedPanel } from './components/SavedPanel'
import { ValuationScreen } from './components/ValuationScreen'
import { STARTER_DRAFT, type VehicleDraft } from './lib/vehicle'
import { useSession } from './state/session'

type Page = 'home' | 'compare'

interface AuthRequest {
  mode: 'login' | 'register'
  reason?: string
  afterLogin?: () => void
}

interface LatestResult {
  vehicleTitle: string
  valuation: Valuation
}

export function App() {
  const { user } = useSession()
  const [page, setPage] = useState<Page>('home')

  const [valuationDraft, setValuationDraft] = useState<VehicleDraft>(STARTER_DRAFT)
  const [valuationError, setValuationError] = useState<string | null>(null)
  const [valuationErrorField, setValuationErrorField] = useState<keyof VehicleDraft | null>(null)
  const [requestToken, setRequestToken] = useState(0)
  const [latest, setLatest] = useState<LatestResult | null>(null)
  const [valuating, setValuating] = useState(false)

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

  const reportRef = useRef<HTMLElement | null>(null)
  const listingRef = useRef<HTMLElement | null>(null)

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

  // --- Değerleme ----------------------------------------------------------
  const submitValuation = useCallback(() => {
    setValuating(true)
    shouldScroll.current = true
    setRequestToken((value) => value + 1)
  }, [])

  const handleValuationError = useCallback(
    (message: string | null, field: keyof VehicleDraft | null) => {
      setValuationError(message)
      setValuationErrorField(field)
      if (message) setValuating(false)
    },
    [],
  )

  const handleValuationResult = useCallback((result: LatestResult | null) => {
    setLatest(result)
    setValuating(false)
  }, [])

  // Rapora kaydırma yalnızca kullanıcı istediğinde yapılır; sayfa açılışta
  // kendi yerinde kalır.
  const scrollToReport = useCallback(() => {
    reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  // Kullanıcı "Fiyatı Hesapla"ya bastıysa sonuç geldiğinde rapora götür.
  const shouldScroll = useRef(false)
  useEffect(() => {
    if (!latest || !shouldScroll.current) return
    shouldScroll.current = false
    const timer = window.setTimeout(scrollToReport, 200)
    return () => window.clearTimeout(timer)
  }, [latest, scrollToReport])

  // --- Giriş --------------------------------------------------------------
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

  const isInCompare = useCallback(
    (listingId: number) => compareSelection.some((item) => item.id === listingId),
    [compareSelection],
  )

  // --- İlan ---------------------------------------------------------------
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

  const scrollToListing = useCallback(() => {
    listingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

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
          window.setTimeout(scrollToListing, 60)
        }}
      />

      <main className="main">
        {page === 'compare' ? (
          <div className="shell">
            <CompareScreen
              selected={compareSelection}
              onRemove={removeFromCompare}
              onClear={clearCompare}
              onNeedMore={() => setPage('home')}
            />
          </div>
        ) : (
          <>
            <Hero
              draft={valuationDraft}
              onDraftChange={(patch) =>
                setValuationDraft((current) => ({ ...current, ...patch }))
              }
              onSubmit={submitValuation}
              busy={valuating}
              error={valuationError}
              errorField={valuationErrorField}
              latest={latest}
              onShowReport={scrollToReport}
              listingCount={null}
              onStartListing={scrollToListing}
            />

            <ValuationScreen
              draft={valuationDraft}
              onDraftChange={(patch) =>
                setValuationDraft((current) => ({ ...current, ...patch }))
              }
              requestToken={requestToken}
              onError={handleValuationError}
              onResult={handleValuationResult}
              reportRef={reportRef}
            />

            <section className="section" ref={listingRef} aria-labelledby="create-title">
              <div className="shell">
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Satıcıysanız</p>
                    <h2 id="create-title">İlan oluştur</h2>
                    <p className="section-note">
                      Araca ait bilgileri girin, istenen fiyatı yazın; fiyat koçu tahminle farkı
                      anında gösterir.
                    </p>
                  </div>
                </div>

                {createdListing ? (
                  <div className="state stack-5">
                    <p className="state-title">İlan yayınlandı</p>
                    <p className="state-text">
                      {createdListing.brand} {createdListing.model} — istenen fiyat{' '}
                      {createdListing.asking_price.toLocaleString('tr-TR')} TL. Model tahmini{' '}
                      {createdListing.predicted_price.toLocaleString('tr-TR')} TL.
                      {createdListing.is_deal
                        ? ' Fiyat fırsat kuralına uyuyor ve fırsat listesinde görünür.'
                        : ''}
                    </p>
                    <div className="state-action">
                      <button type="button" className="btn btn-sm" onClick={scrollToDeals}>
                        Fırsat listesine git
                      </button>
                    </div>
                  </div>
                ) : null}

                <ListingForm
                  draft={listingDraft}
                  onDraftChange={(patch) =>
                    setListingDraft((current) => ({ ...current, ...patch }))
                  }
                  askingPrice={askingPrice}
                  onAskingPriceChange={setAskingPrice}
                  onRequireAuth={(afterLogin, reason) => requestAuth(afterLogin, reason)}
                  onCreated={handleListingCreated}
                  title={listingTitle}
                  onTitleChange={setListingTitle}
                  description={listingDescription}
                  onDescriptionChange={setListingDescription}
                />
              </div>
            </section>

            <div className="shell">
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
          window.setTimeout(scrollToDeals, 80)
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
