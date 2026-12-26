// Kinspirit links (/u/ /m/ /g/ /c/): open them inside the app, without reloading it (a reload would cut a running call).
import { Capacitor } from '@capacitor/core'
import { captureCall, captureGroup, captureInvite, captureMeeting } from './invite'
import { PUBLIC_ORIGIN } from './native'

const PATH = /^\/(u\/[A-Za-z0-9_]+|m\/[0-9a-fA-F-]{36}|g\/[0-9a-fA-F]{24}|c\/[0-9a-fA-F]{24})\/?$/

export const isLinkPath = (path: string) => PATH.test(path)

/** The path of a Kinspirit link, or null when the address is something else. */
export function ownLinkPath(href: string, origins: string[] = [PUBLIC_ORIGIN, location.origin]): string | null {
  try {
    const u = new URL(href, location.href)
    return origins.includes(u.origin) && PATH.test(u.pathname) ? u.pathname : null
  } catch {
    return null
  }
}

/** Remembers what the link points to and tells the open app to show it. */
export function openLinkPath(path: string): void {
  captureInvite(path)
  captureMeeting(path)
  captureGroup(path)
  captureCall(path)
  window.dispatchEvent(new CustomEvent('kin-link'))
}

/** Tapping a Kinspirit link inside Kinspirit (a chat message, a preview card) stays in Kinspirit. */
export function watchOwnLinks(): void {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    const path = a && ownLinkPath(a.href)
    if (!path) return
    e.preventDefault()
    openLinkPath(path)
  })
}

// ---------- the website on an Android phone: hand the link to the installed app ----------

/** An address Android understands as "open this in the Kinspirit app; if it is not there, go to the fallback". */
export const intentUrl = (path: string, origin: string = PUBLIC_ORIGIN) =>
  `intent://${new URL(PUBLIC_ORIGIN).host}${path}#Intent;scheme=https;package=com.kinspirit.app;S.browser_fallback_url=${encodeURIComponent(`${origin}${path}?web=1`)};end`

export function shouldOfferApp(path: string, search: string, userAgent: string): boolean {
  if (Capacitor.isNativePlatform()) return false
  if (!/Android/i.test(userAgent) || !PATH.test(path)) return false
  return !new URLSearchParams(search).has('web')
}
