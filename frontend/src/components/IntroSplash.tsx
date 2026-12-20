// Açılış animasyonu: koyu perde → ortada bulanık logo → Navbar'daki yerine süzülme.
//
// Oturum başına yalnızca bir kez oynatılır (`sessionStorage`, anahtar
// `introPlayed`). `prefers-reduced-motion: reduce` açıksa hiç oynatılmaz;
// `IntroGate` kararı ilk render'da verir, böylece perde bir kare bile boyanmaz.
//
// Zaman çizelgesi:
//   0.00 – 0.90 sn  logo odakta: saydam + blur(14px) + scale 1.12 → net, scale 1
//   0.90 – 1.60 sn  duraklama: logo okunaklı biçimde ortada bekler (~0.7 sn)
//   1.60 – 2.50 sn  perde saydamlaşır; logo küçülüp Navbar'daki yerine süzülür
//
// Logo kaynağı: `logo-dark.png` — beyaz "Araç" + turuncu "Değer". Koyu lacivert
// perde üzerinde yalnızca bu varyant okunur (aydınlık temadaki `logo.png`'nin
// koyu "Araç" harfleri perdede kaybolur). Görsel **hiç bölünmeden** tek parça
// kullanılır; perde kalkıp logo Navbar'a oturunca splash sökülür ve Navbar
// kendi temasına uygun logosunu gösterir.
//
// Ölçü: iki logo da 640×213'tür ve aynı saydam kenar payına sahiptir; bu yüzden
// aynı oranla ölçeklenen iki kutunun **kutu merkezleri** çakıştığında görünen
// içerik de birebir çakışır. Süzülme hedefi Navbar'daki <img>'in kutu merkezidir.

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { animate as animateFx } from 'framer-motion'
import type { AnimationPlaybackControls } from 'framer-motion'

import logoDarkUrl from '../assets/logo-dark.png'

/** Oturum anahtarı: açılış animasyonu bu oturumda oynatıldı mı. */
export const INTRO_STORAGE_KEY = 'introPlayed'

/** Perde rengi — koyu lacivert (mevcut gece teması header zeminiyle aynı). */
const CURTAIN_COLOR = '#0B1220'

/** Logo dosyasının en-boy oranı (640×213). */
const LOGO_RATIO = 640 / 213

/** Cubic-bezier(0.22, 1, 0.36, 1) — sakin çıkış eğrisi. */
const EASE_SOFT: [number, number, number, number] = [0.22, 1, 0.36, 1]

// Zaman çizelgesi (saniye).
const T_FOCUS = 0.9 // logo netleşir ve normal boyutuna oturur
const T_FLY = 1.6 // duraklama biter (~0.7 sn); süzülme + perde fade-out başlar
const T_END = 2.5 // logo yerinde, perde tamamen saydam

/** Devir payı: Navbar logosu bir kare önce görünür, sonra splash sökülür. */
const FRAME_MS = 16

/** Navbar'daki logo görünürken kök öğeye yazılan işaret (CSS logoyu gizler). */
const PLAYING_ATTR = 'data-intro'

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * Animasyon bu oturumda oynatılmalı mı?
 *
 * `sessionStorage` erişilemiyorsa (gizli sekme, kapalı depolama) animasyon
 * atlanmaz; yalnızca hareket azaltma tercihi onu kapatır.
 */
export function shouldPlayIntro(): boolean {
  if (prefersReducedMotion()) return false
  try {
    return window.sessionStorage.getItem(INTRO_STORAGE_KEY) !== '1'
  } catch {
    return true
  }
}

function markIntroPlayed(): void {
  try {
    window.sessionStorage.setItem(INTRO_STORAGE_KEY, '1')
  } catch {
    // Depolama yazılamıyorsa sessizce geçilir.
  }
}

interface Box {
  left: number
  top: number
  width: number
  height: number
  cx: number
  cy: number
}

/** Navbar'daki logo <img>'inin kutusu; ölçülemezse null. */
function headerLogoBox(): Box | null {
  const img = document.querySelector<HTMLImageElement>('[data-intro-logo]')
  if (!img) return null
  const rect = img.getBoundingClientRect()
  if (rect.height === 0) return null
  // Genişlik henüz çözülmemiş olabilir (görsel yükleniyor): orandan türetilir.
  const width = rect.width > 0 ? rect.width : rect.height * LOGO_RATIO
  const left = rect.left
  return {
    left,
    top: rect.top,
    width,
    height: rect.height,
    cx: left + width / 2,
    cy: rect.top + rect.height / 2,
  }
}

interface IntroSplashProps {
  /** Animasyon bitince (veya atlanınca) bir kez çağrılır. */
  onDone: () => void
}

function IntroSplash({ onDone }: IntroSplashProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const curtainRef = useRef<HTMLDivElement>(null)

  // Logo, ekranın tam ortasında başlar: genişlik ekranın %62'si (en fazla 360px).
  const startBox = useMemo<Box>(() => {
    const width = Math.min(360, window.innerWidth * 0.62)
    const height = width / LOGO_RATIO
    const left = window.innerWidth / 2 - width / 2
    const top = window.innerHeight / 2 - height / 2
    return { left, top, width, height, cx: left + width / 2, cy: top + height / 2 }
  }, [])

  useLayoutEffect(() => {
    const img = imgRef.current
    const curtain = curtainRef.current
    if (!img || !curtain) {
      onDone()
      return undefined
    }

    const root = document.documentElement
    root.setAttribute(PLAYING_ATTR, 'playing')
    markIntroPlayed()

    // Hedef ölçülemezse (beklenmedik bir düzen) animasyon sessizce atlanır;
    // kullanıcı asla beklemez.
    const target = headerLogoBox()
    if (!target) {
      onDone()
      return () => root.removeAttribute(PLAYING_ATTR)
    }

    let cancelled = false
    const controls: AnimationPlaybackControls[] = []
    const timers: number[] = []
    let doneTimer = 0
    const track = (control: AnimationPlaybackControls) => {
      controls.push(control)
      return control
    }

    // 1) Logo odağı (0.0 → 0.9 sn): bulanık ve saydam başlar, yumuşakça
    //    netleşir; hafif büyük (1.12) hâlinden normal boyutuna oturur.
    track(
      animateFx(
        img,
        {
          opacity: [0, 1],
          filter: ['blur(14px)', 'blur(0px)'],
          scale: [1.12, 1],
        },
        { duration: T_FOCUS, ease: EASE_SOFT },
      ),
    )

    // 2) Navbar geçişi (1.6 → 2.5 sn): ~0.7 sn'lik duraklamadan sonra logo, kutu
    //    merkezleri çakışacak şekilde kayar ve Navbar ölçüsüne küçülür;
    //    aynı anda perde saydamlaşır. İkisi de aynı sakin eğriyle hedefe
    //    oturur (yaylanma yok).
    timers.push(
      window.setTimeout(() => {
        if (cancelled) return
        const dx = target.cx - startBox.cx
        const dy = target.cy - startBox.cy
        const targetScale = target.height / startBox.height
        track(
          animateFx(
            img,
            { x: [0, dx], y: [0, dy], scale: [1, targetScale] },
            { duration: T_END - T_FLY, ease: EASE_SOFT },
          ),
        )
        track(animateFx(curtain, { opacity: 0 }, { duration: T_END - T_FLY, ease: EASE_SOFT }))
      }, T_FLY * 1000),
    )

    // Bitiş (bir kare payla): önce Navbar logosu ortaya çıkar ve süzülen
    // logonun son karesiyle çakışır, hemen ardından splash sökülür — arada
    // boşluk kalmaz. StrictMode'un deneme temizliğinde splash sökülmediği
    // için bu ayrım önemlidir.
    const endTimer = window.setTimeout(() => {
      if (cancelled) return
      root.removeAttribute(PLAYING_ATTR)
      doneTimer = window.setTimeout(() => onDone(), FRAME_MS)
    }, T_END * 1000)
    timers.push(endTimer)

    return () => {
      cancelled = true
      timers.forEach((id) => window.clearTimeout(id))
      window.clearTimeout(doneTimer)
      controls.forEach((control) => control.stop())
      root.removeAttribute(PLAYING_ATTR)
    }
  }, [onDone, startBox])

  return (
    <div className="intro-splash" aria-hidden="true">
      {/* Perde: koyu lacivert düz zemin; süzülme sırasında saydamlaşır. */}
      <div ref={curtainRef} className="intro-curtain" style={{ background: CURTAIN_COLOR }} />

      {/* Logo: ekranın ortasında hafif büyük ve bulanık başlar. */}
      <img
        ref={imgRef}
        className="intro-logo"
        src={logoDarkUrl}
        alt=""
        draggable={false}
        style={{
          left: startBox.left,
          top: startBox.top,
          width: startBox.width,
          height: startBox.height,
          // İlk kare: animasyon başlayana dek görünmez, bulanık ve hafif büyük.
          opacity: 0,
          filter: 'blur(14px)',
          transform: 'scale(1.12)',
        }}
      />
    </div>
  )
}

/**
 * Açılış animasyonunu oturum başına bir kez gösteren sarmalayıcı.
 *
 * Karar ilk render'da verilir (`useState(() => shouldPlayIntro())`); atlanacak
 * durumlarda (hareket azaltma açık veya bu oturumda oynatılmış) `IntroSplash`
 * hiç oluşturulmaz, dolayısıyla perde bir an bile görünmez.
 */
export function IntroGate({ children }: { children: ReactNode }) {
  const [playing, setPlaying] = useState<boolean>(() => shouldPlayIntro())
  const finish = useCallback(() => setPlaying(false), [])

  return (
    <>
      {children}
      {playing ? <IntroSplash onDone={finish} /> : null}
    </>
  )
}
