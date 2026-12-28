// Lets a floating bar be moved with a finger. Pushing it past the left or right edge tucks it into a small bubble.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'

export type Spot = { x: number; y: number; side: 'left' | 'right' | null }
export const BUBBLE = 58
const EDGE = 8
const PAST = 56 // how far past the edge counts as "tuck it away"
const SLOP = 8 // smaller movements are taps

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

/** Where the bar ends up for a drop at (x, y). */
export function settle(x: number, y: number, w: number, h: number, vw: number, vh: number): Spot {
  const top = clamp(y, EDGE, vh - h - EDGE)
  // a bubble stays a bubble wherever it is dragged, resting against the nearer side (a tap opens it)
  if (w <= BUBBLE) return x + w / 2 < vw / 2 ? { x: EDGE, y: top, side: 'left' } : { x: vw - BUBBLE - EDGE, y: top, side: 'right' }
  if (x < -PAST) return { x: EDGE, y: top, side: 'left' }
  if (x + w > vw + PAST) return { x: vw - BUBBLE - EDGE, y: top, side: 'right' }
  return { x: clamp(x, EDGE, vw - w - EDGE), y: top, side: null }
}

function load(key: string): Spot | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? 'null') as Spot | null
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null
  } catch {
    return null
  }
}

export function useDrag(key: string, maxWidth = 520) {
  const [spot, setSpot] = useState<Spot | null>(() => load(key))
  const [live, setLive] = useState<{ x: number; y: number } | null>(null)
  const [, redraw] = useState(0)
  const start = useRef<{ id: number; px: number; py: number; x: number; y: number; w: number; h: number; moved: boolean } | null>(null)
  const dragged = useRef(false)

  // the screen turning or the keyboard opening must not leave it off screen
  useEffect(() => {
    const f = () => redraw((n) => n + 1)
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])

  const keep = useCallback(
    (s: Spot) => {
      setSpot(s)
      try {
        localStorage.setItem(key, JSON.stringify(s))
      } catch {
        // the place is not remembered
      }
    },
    [key],
  )

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    dragged.current = false
    start.current = { id: e.pointerId, px: e.clientX, py: e.clientY, x: r.left, y: r.top, w: r.width, h: r.height, moved: false }
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.px
    const dy = e.clientY - s.py
    if (!s.moved) {
      if (Math.hypot(dx, dy) < SLOP) return
      s.moved = true
      dragged.current = true
      e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    setLive({ x: s.x + dx, y: s.y + dy })
  }
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    start.current = null
    setLive(null)
    if (s.moved) keep(settle(s.x + e.clientX - s.px, s.y + e.clientY - s.py, s.w, s.h, window.innerWidth, window.innerHeight))
  }
  const onPointerCancel = () => {
    start.current = null
    setLive(null)
  }
  /** Letting go after a drag must not also press the button underneath the finger. */
  const onClickCapture = (e: MouseEvent) => {
    if (!dragged.current) return
    dragged.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  const docked = spot?.side ?? null
  let style: CSSProperties | undefined
  if (live) style = { left: live.x, top: live.y, right: 'auto', margin: 0 }
  else if (spot) {
    const vw = window.innerWidth
    const w = docked ? BUBBLE : Math.min(maxWidth, vw - EDGE * 2)
    const x = docked === 'left' ? EDGE : docked === 'right' ? vw - BUBBLE - EDGE : clamp(spot.x, EDGE, vw - w - EDGE)
    style = { left: x, top: clamp(spot.y, EDGE, window.innerHeight - 66 - EDGE), right: 'auto', margin: 0 }
  }

  return {
    docked,
    style,
    /** Opens the bubble back into the full bar, at the same height. */
    open: () => spot && keep({ x: EDGE, y: spot.y, side: null }),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture },
  }
}
