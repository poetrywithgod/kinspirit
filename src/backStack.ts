import { useEffect, useRef } from 'react'

/**
 * The phone's Back button / swipe-back, done like a normal app.
 *
 * Every screen, sheet or viewer that sits "on top" registers here while it is open. Back closes the top-most one.
 * Each one also adds a browser-history entry, so the system back gesture (Android button, swipe, browser back)
 * has something to go back to instead of leaving the app. Only when nothing is open is Back left to the native
 * handler (see native.ts), which asks you to press it again to exit.
 */
type Entry = { close: () => void }

const stack: Entry[] = []
/** history.back() calls we made ourselves (a screen closed by its own button): popstate must ignore them. */
let ignore = 0
let listening = false

function onPop() {
  if (ignore > 0) {
    ignore--
    return
  }
  stack.pop()?.close()
}

/** Register an open screen. Returns the function to call when it closes by itself (button, tab, etc.). */
export function pushBack(close: () => void): () => void {
  if (!listening) {
    listening = true
    window.addEventListener('popstate', onPop)
  }
  const entry: Entry = { close }
  stack.push(entry)
  history.pushState({ kinBack: stack.length }, '')
  return () => {
    const i = stack.indexOf(entry)
    if (i < 0) return // already closed by Back
    stack.splice(i, 1)
    ignore++
    history.back() // drop the entry it added
  }
}

/** How many screens are open on top of the home screen. */
export const backDepth = () => stack.length

/** While `open` is true, Back calls `close` (and the screen counts as "on top" of the one below it). */
export function useBackClose(open: boolean, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return
    return pushBack(() => latest.current())
  }, [open])
}
