// Açılış animasyonu: koyu perde → iki logoyu parça ("Araç" + turuncu "Değer")
// ortada birleşir → okuma duraklaması → Navbar'daki yerine süzülme.
//
// Oturum başına yalnızca bir kez oynatılır (`sessionStorage`, anahtar
// `introPlayed`). `prefers-reduced-motion: reduce` açıksa hiç oynatılmaz;
// `IntroGate` kararı ilk render'da verir, böylece perde bir kare bile boyanmaz.
//
// Zaman çizelgesi:
//   0.00 – 0.90 sn  sol parça ("Araç") soldan, sağ parça (turuncu "Değer" pill'i)
//                   sağdan süzülür; tam ortada boşluksuz birleşir
//   0.90 – 1.60 sn  duraklama: birleşmiş logo net biçimde ortada bekler (~0.7 sn)
//   1.60 – 2.50 sn  perde saydamlaşır; kapsayıcı küçülüp Navbar'daki yerine süzülür
//
// Logo kaynağı: `logo-dark.png` — beyaz "Araç" + turuncu "Değer". Tek görsel
// CSS `clip-path` ile ikiye bölünür (aynı görselin iki kopyası); böylece logo
// fontu ve turuncu pill birebir korunur. Bölme çizgisi "Araç" ile "Değer"
// arasındaki (görselde 640px genişliğin 277. pikselindeki) boşluğa denk gelir.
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

/** Bölme çizgisi: "Araç" ile turuncu "Değer" pill'i arasındaki boşluk (277 / 640). */
const SPLIT_RATIO = 277 / 640

/** Sol parça: 0 → %43,3 görünür. Sağ parça: %43,3 → %100 görünür. */
const CLIP_LEFT = `inset(0 ${((1 - SPLIT_RATIO) * 100).toFixed(3)}% 0 0)`
const CLIP_RIGHT = `inset(0 0 0 ${(SPLIT_RATIO * 100).toFixed(3)}%)`

/** Parçaların yaklaşma mesafesi (px). */
const APPROACH_X = 48

/** Cubic-bezier(0.22, 1, 0.36, 1) — sakin çıkış eğrisi. */
const EASE_SOFT: [number, number, number, number] = [0.22, 1, 0.36, 1]

// Zaman çizelgesi (saniye).
const T_MERGE = 0.9 // parçalar birleşti, logo net ve hareketsiz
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
  const wrapRef = useRef<HTMLDivElement>(null)
  const leftRef = useRef<HTMLImageElement>(null)
  const rightRef = useRef<HTMLImageElement>(null)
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
    const wrap = wrapRef.current
    const left = leftRef.current
    const right = rightRef.current
    const curtain = curtainRef.current
    if (!wrap || !left || !right || !curtain) {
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

    // 1) Yaklaşma & birleşme (0.0 → 0.9 sn): sol parça soldan, sağ parça
    //    sağdan süzülür; tam ortada boşluksuz birleşir (yaylanma yok).
    track(
      animateFx(
        left,
        { opacity: [0, 1], x: [-APPROACH_X, 0] },
        { duration: T_MERGE, ease: EASE_SOFT },
      ),
    )
    track(
      animateFx(
        right,
        { opacity: [0, 1], x: [APPROACH_X, 0] },
        { duration: T_MERGE, ease: EASE_SOFT },
      ),
    )

    // 2) Navbar geçişi (1.6 → 2.5 sn): ~0.7 sn'lik duraklamadan sonra kapsayıcı,
    //    kutu merkezleri çakışacak şekilde kayar ve Navbar ölçüsüne küçülür;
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
            wrap,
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

      {/* Kapsayıcı: ekranın ortasında iki parçayı taşır, sonra Navbar'a süzülür. */}
      <div
        ref={wrapRef}
        className="intro-logo-wrap"
        style={{
          left: startBox.left,
          top: startBox.top,
          width: startBox.width,
          height: startBox.height,
          willChange: 'transform',
        }}
      >
        {/* Sol parça: "Araç" — soldan merkeze süzülür. */}
        <img
          ref={leftRef}
          className="intro-logo"
          src={logoDarkUrl}
          alt=""
          draggable={false}
          style={{
            clipPath: CLIP_LEFT,
            // İlk kare: animasyon başlayana dek görünmez ve sol dışarıda.
            opacity: 0,
            transform: `translateX(-${APPROACH_X}px)`,
          }}
        />
        {/* Sağ parça: turuncu "Değer" pill'i — sağdan merkeze süzülür. */}
        <img
          ref={rightRef}
          className="intro-logo"
          src={logoDarkUrl}
          alt=""
          draggable={false}
          style={{
            clipPath: CLIP_RIGHT,
            opacity: 0,
            transform: `translateX(${APPROACH_X}px)`,
          }}
        />
      </div>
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
