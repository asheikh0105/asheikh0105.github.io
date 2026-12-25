import { useEffect, useRef, useState } from 'react'
import Arm from './arm/Arm.v2.jsx'
import { hasSmallVideo, homeBubbles, sections, terminals } from './ui/content.v2.js'
import { BACK_SLOT, MORE_SLOT, NAV_SCALE, RECT_H, RECT_W, RING_ITEMS_PER_PAGE, nominalPx, ringLayout } from './ui/layout.v2.js'
import { Bubble, ImagePanel, TextPanel } from './ui/Bubbles.v2.jsx'
import { startPreload } from './ui/preload.v2.js'

// Navigation is a small state machine. The arm is always mounted and always
// live; only the bubble arrangement (and the flanking panels) change.
//   { name: 'home' }
//   { name: 'ring',   section, page }            a ring of project/design bubbles
//   { name: 'detail', item, side, returnTo }     text + images flanking the arm
const HOME = { name: 'home' }

// Two fixed compositions, each scaled as ONE picture to fit the window, so the
// tiles can never drift relative to the arm. Positions are px on the stage.
const WIDE = {
  w: 1440, h: 900, zoom: 0.85, margin: 48,
  home: {
    projects: { x: 218, y: 320, w: 340, h: 230 },
    designs: { x: 218, y: 645, w: 340, h: 230 },
    about: { x: 1190, y: 335, w: 210, h: 260 },
    dance: { x: 1190, y: 650, w: 150, h: 76 },
  },
}
const TALL = {
  w: 390, h: 700, zoom: 0.47, margin: 34,
  home: {
    projects: { x: 101, y: 175, w: 174, h: 150 },
    designs: { x: 289, y: 175, w: 174, h: 150 },
    about: { x: 58, y: 585, w: 92, h: 112 },
    dance: { x: 334, y: 610, w: 92, h: 66 },
  },
  // menus: 2 x 3 above the arm, Back / More beside its base
  items: [0, 1, 2, 3, 4, 5].map((i) => ({ x: i % 2 ? 289 : 101, y: 122 + Math.floor(i / 2) * 130, w: 160, h: 74 })),
  back: { x: 50, y: 640, w: 76, h: 52 },
  more: { x: 340, y: 640, w: 76, h: 52 },
}

// Where a box sits: `slot` is in % of the stage (what Bubble expects), `box` in px.
const place = (stage, r) => ({ slot: { x: (r.x / stage.w) * 100, y: (r.y / stage.h) * 100 }, boxPx: { w: r.w, h: r.h } })

// The same idea for the wide menu ring, computed once for the fixed stage.
const RING = ringLayout(WIDE.w, WIDE.h)
const sized = (scale) => {
  const n = nominalPx(scale, WIDE.w, WIDE.h)
  return { w: n * RECT_W, h: n * RECT_H }
}
const wideRing = {
  items: RING.slots.slice(1, 7).map((slot) => ({ slot, boxPx: sized(RING.scale) })),
  back: { slot: BACK_SLOT, boxPx: sized(NAV_SCALE) },
  more: { slot: MORE_SLOT, boxPx: sized(NAV_SCALE) },
}
const tallRing = {
  items: TALL.items.map((r) => place(TALL, r)),
  back: place(TALL, TALL.back),
  more: place(TALL, TALL.more),
}

// Back in a ring: previous page, or home from the first page.
const ringBack = (v) => (v.page > 0 ? { ...v, page: v.page - 1 } : HOME)

function App() {
  // Lock browser zoom (ctrl/cmd +, -, 0 and ctrl+wheel, plus Safari pinch) so
  // the fixed-position bubbles keep their layout. Zoom from the browser menu
  // can't be intercepted by a web page.
  useEffect(() => {
    const blockKeys = (event) => {
      if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '_', '0'].includes(event.key)) {
        event.preventDefault()
      }
    }
    const blockWheel = (event) => {
      if (event.ctrlKey) event.preventDefault()
    }
    const blockGesture = (event) => event.preventDefault()
    window.addEventListener('keydown', blockKeys)
    window.addEventListener('wheel', blockWheel, { passive: false })
    window.addEventListener('gesturestart', blockGesture)
    return () => {
      window.removeEventListener('keydown', blockKeys)
      window.removeEventListener('wheel', blockWheel)
      window.removeEventListener('gesturestart', blockGesture)
    }
  }, [])

  // After the home page is up, warm the image cache: projects, then designs, then the rest.
  useEffect(() => {
    startPreload()
  }, [])

  const [view, setView] = useState(HOME)

  // Dance mode (button on the home page): the arm dances, a disco ball drops and a
  // soft colour wash plays. fullReach drops the cursor offset while hovering the button.
  const [dancing, setDancing] = useState(false)
  const [overDance, setOverDance] = useState(false)
  // Leaving the home page (via a bubble) stops the dance.
  const leaveHome = () => {
    setDancing(false)
    setOverDance(false)
  }

  // Bubble sizes and positions are fitted to the window (see layout.v2.js).
  const [win, setWin] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const onResize = () => setWin({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Escape = the Back bubble.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setView((v) => (v.name === 'detail' ? v.returnTo : v.name === 'ring' ? ringBack(v) : v))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Which side of the screen a bubble sits on decides where the text goes.
  const sideOf = (slot) => (slot.x < 50 ? 'left' : 'right')
  const openDetail = (item, slot, returnTo) => {
    leaveHome()
    setView({ name: 'detail', item, side: sideOf(slot), returnTo })
  }

  // In-text links ([[slug|Label]]) open another project or design; Back returns here.
  const openLinked = (slug) => {
    const target = [...sections.projects, ...sections.designs].find((it) => it.slug === slug)
    if (target) setView((v) => ({ name: 'detail', item: target, side: v.side, returnTo: v }))
  }

  const tall = win.w < win.h
  const stage = tall ? TALL : WIDE
  const fit = Math.min(win.w / stage.w, win.h / stage.h)
  const ring = tall ? tallRing : wideRing

  // Touch screens can't hover, so a tap on Dance mode makes the arm lunge first.
  const [lunge, setLunge] = useState(false)
  const lungeTimer = useRef(null)
  const toggleDance = () => {
    clearTimeout(lungeTimer.current)
    if (dancing || !window.matchMedia('(hover: none)').matches) {
      setLunge(false)
      setDancing((d) => !d)
      return
    }
    setLunge(true)
    lungeTimer.current = setTimeout(() => {
      setLunge(false)
      setDancing(true)
    }, 800)
  }
  const openRing = (section) => {
    leaveHome()
    setView({ name: 'ring', section, page: 0 })
  }

  let bubbles
  let panels = null

  if (view.name === 'home') {
    bubbles = homeBubbles.map((bubble, i) => {
      const { slot, boxPx } = place(stage, stage.home[bubble.key])
      return (
        <Bubble
          key={bubble.key}
          large={!tall}
          dark={dancing}
          boxPx={boxPx}
          index={i}
          slot={slot}
          label={bubble.label}
          thumb={bubble.thumb}
          thumbZoom={bubble.thumbZoom}
          onClick={() => (bubble.kind === 'ring' ? openRing(bubble.key) : openDetail(terminals[bubble.key], slot, HOME))}
        />
      )
    })
  } else if (view.name === 'ring') {
    const items = sections[view.section]
    const pages = Math.max(1, Math.ceil(items.length / RING_ITEMS_PER_PAGE))
    const pageItems = items.slice(view.page * RING_ITEMS_PER_PAGE, (view.page + 1) * RING_ITEMS_PER_PAGE)
    bubbles = (
      <>
        <Bubble key="back" index={0} {...ring.back} label="Back" icon="back" tone="action" onClick={() => setView(ringBack(view))} />
        {pageItems.map((item, i) => (
          <Bubble
            key={item.slug}
            index={i + 1}
            {...ring.items[i]}
            small={tall}
            label={item.title}
            thumb={item.thumb ?? item.images[0]}
            thumbZoom={item.thumbZoom}
            thumbScale={item.thumbScale}
            onClick={() => openDetail(item, ring.items[i].slot, view)}
          />
        ))}
        {view.page < pages - 1 && (
          <Bubble key="more" index={7} {...ring.more} label="More" icon="more" tone="action" onClick={() => setView({ ...view, page: view.page + 1 })} />
        )}
      </>
    )
  } else {
    const imageSide = view.side === 'left' ? 'right' : 'left'
    const backSlot = hasSmallVideo(view.item) && imageSide === 'left' ? MORE_SLOT : BACK_SLOT
    const back = tall ? tallRing.back : { slot: backSlot, boxPx: wideRing.back.boxPx }
    bubbles = <Bubble key="back" index={0} {...back} label="Back" icon="back" tone="action" onClick={() => setView(view.returnTo)} />
    panels = tall ? (
      <div className="stack pointer-events-auto absolute inset-x-3 bottom-[215px] top-[78px] overflow-y-auto bg-paper">
        <TextPanel item={view.item} side="left" onNavigate={openLinked} />
        <ImagePanel item={view.item} side="right" />
      </div>
    ) : (
      <>
        <TextPanel item={view.item} side={view.side} onNavigate={openLinked} />
        <ImagePanel item={view.item} side={imageSide} />
      </>
    )
  }

  // Remount (and so re-animate) the bubbles whenever the arrangement changes.
  const viewKey = `${view.name}-${view.section ?? ''}-${view.page ?? ''}-${view.item?.slug ?? ''}`
  const dance = stage.home.dance

  return (
    <div className={`fixed inset-0 overflow-hidden transition-colors duration-1000 ${dancing ? 'bg-[#1a1e2a]' : 'bg-paper'}`}>
      {!dancing && <div className="grid-paper pointer-events-none absolute inset-0" />}
      {dancing && <div className="disco-wash pointer-events-none absolute inset-0 z-[1]" />}

      <div
        className="absolute left-1/2 top-1/2"
        style={{ width: stage.w, height: stage.h, transform: `translate(-50%, -50%) scale(${fit})` }}
      >
        <div className="absolute inset-0 z-0">
          <Arm key={tall ? 'tall' : 'wide'} zoom={stage.zoom} margin={stage.margin} dancing={dancing} fullReach={(overDance || lunge) && view.name === 'home'} />
        </div>

        <div className="pointer-events-none absolute inset-0 z-10">
          <header className={`pointer-events-auto absolute ${tall ? 'left-4 top-4' : 'left-12 top-12'}`}>
            <h1 className={`font-mono font-medium tracking-tight transition-colors duration-1000 ${tall ? 'text-2xl' : 'text-3xl'} ${dancing ? 'text-slate-100' : 'text-ink'}`}>Aamir Sheikh</h1>
            <p className={`mt-1 transition-colors duration-1000 ${tall ? 'text-xs' : 'text-base'} ${dancing ? 'text-slate-300' : 'text-slate-600'}`}>Mechanical engineering and robotics, Boston University</p>
          </header>

          <div key={viewKey} className="absolute inset-0">
            {bubbles}
            {panels}
          </div>

          {view.name === 'home' && (
            <button
              type="button"
              onClick={toggleDance}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setOverDance(true)}
              onPointerLeave={() => setOverDance(false)}
              aria-pressed={dancing}
              style={{ left: dance.x - dance.w / 2, top: dance.y - dance.h / 2, width: dance.w, height: dance.h }}
              className={`pointer-events-auto absolute flex flex-col items-center justify-center gap-1 rounded-md border text-center font-mono text-sm transition duration-500 ${
                dancing ? 'border-white/40 bg-white/10 text-white hover:bg-white/20' : 'border-ink/40 bg-white text-ink hover:border-blue'
              }`}
            >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="13" r="8" />
              <path d="M12 2v3M4.5 10h15M4.5 16h15M12 5v16M8 6.5c-1.5 3.5-1.5 8.5 0 13M16 6.5c1.5 3.5 1.5 8.5 0 13" />
            </svg>
              {dancing ? 'Stop' : 'Dance mode'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default App
