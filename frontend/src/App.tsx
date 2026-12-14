// Uygulama kabuğu ve adım yönlendirmesi.
//
// Akış dört sayfadır ve seçimler sayfalar arasında korunur:
//
//   anasayfa → açılış ve piyasa nabzı
//   secim    → Marka → Model → Yıl → Paket kolonları
//   kmy      → Kilometre ve ağır hasar
//   rapor    → Sonuç ve analiz raporu
//
// Adres çubuğu hash ile yönetilir (#/secim, #/kmy, #/rapor). Böylece tarayıcı
// geri/ileri tuşları sorunsuz çalışır ve sayfa yenilendiğinde seçim durur.
//
// Üst çubuktaki logoya veya ana sayfadaki "Aracını Değerle" düğmesine basmak
// **her zaman yeni bir değerleme** başlatır: akış EMPTY_FLOW'a sıfırlanır ve
// araç seçimi (Marka kolonu) boş açılır; önceki aracın seçimi hatırlanmaz.

import { useCallback, useEffect, useState } from 'react'

import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { HomePage } from './components/HomePage'
import { KmDamagePage } from './components/KmDamagePage'
import { ReportPage } from './components/ReportPage'
import { SelectPage } from './components/SelectPage'
import type { CatalogSpecs } from './api/types'
import { EMPTY_FLOW, hashForStep, hasVehicle, stepFromHash } from './lib/flow'
import type { FlowState, Step } from './lib/flow'

export function App() {
  // Başlangıç adımı doğrudan adres çubuğundan okunur.
  const [flow, setFlow] = useState<FlowState>(() => ({
    ...EMPTY_FLOW,
    step: stepFromHash(window.location.hash),
  }))

  // Rapor hesaplama durumu (Sayfa 3 → 4 geçişinde).
  const [calculating, setCalculating] = useState(false)
  const [calculationError, setCalculationError] = useState<string | null>(null)

  // --- Yönlendirme -------------------------------------------------------
  // Adres çubuğundaki değişiklikleri (geri/ileri tuşu) izler.
  useEffect(() => {
    const onHashChange = () => {
      setFlow((current) => ({ ...current, step: stepFromHash(window.location.hash) }))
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

  const setDamage = useCallback((agirHasar: boolean) => {
    setFlow((current) => ({ ...current, agirHasar }))
  }, [])

  // --- Adım geçişleri ----------------------------------------------------
  /**
   * Yeni değerleme: akış tamamen sıfırlanır ve araç seçimi boş açılır.
   * Ana sayfadaki "Aracını Değerle" ve üst çubuktaki logo bu yolu kullanır,
   * böylece önceki değerlemeden kalan seçim asla hatırlanmaz.
   */
  const restartFlow = useCallback(() => {
    setCalculationError(null)
    setCalculating(false)
    goTo('secim', EMPTY_FLOW)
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
    // Kısa bir bekleme, geçişin "hesaplanıyor" hissini korur ve düğmenin
    // çift tıklanmasını engeller.
    window.setTimeout(() => {
      setCalculating(false)
      goTo('rapor')
    }, 120)
  }, [flow, goTo])

  const editInformation = useCallback(() => goTo('secim'), [goTo])

  // Üst çubuktaki adım izleyicisi için gezinme: ileri adıma geçiş yalnızca
  // gereken veriler tamamsa yapılır.
  const navigateStep = useCallback(
    (step: Step) => {
      if (step === 'anasayfa') return goTo('anasayfa')
      if (step === 'secim') return goTo('secim')
      if (step === 'kmy') {
        if (!hasVehicle(flow)) return goTo('secim')
        return goTo('kmy')
      }
      if (!hasVehicle(flow)) return goTo('secim')
      return goTo('rapor')
    },
    [flow, goTo],
  )

  // --- Sayfa --------------------------------------------------------------
  function renderPage() {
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
            onDamageChange={setDamage}
            onBack={backToSelection}
            onCalculate={calculate}
            calculating={calculating}
            error={calculationError}
          />
        )
      case 'rapor':
        return <ReportPage flow={flow} onEdit={editInformation} />
      case 'anasayfa':
      default:
        return <HomePage onStart={restartFlow} />
    }
  }

  return (
    <div className="page">
      <Header step={flow.step} onNavigate={navigateStep} onRestart={restartFlow} />
      <main className="main">{renderPage()}</main>
      <Footer
        onNavigate={(step) => {
          if (step === 'secim') navigateStep('secim')
          else goTo('anasayfa')
        }}
      />
    </div>
  )
}
