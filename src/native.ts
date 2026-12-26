import { Capacitor } from '@capacitor/core'
import { backDepth } from './backStack'

/** The address people share and the app is reached at. Inside the Android app the page itself lives at https://localhost, which is useless to share. */
export const PUBLIC_ORIGIN = 'https://kinspirit.vercel.app'
export const siteOrigin = () => (Capacitor.isNativePlatform() ? PUBLIC_ORIGIN : location.origin)

/** True inside the Android app only (iPhone push is set up separately). */
export const isAndroid = () => Capacitor.getPlatform() === 'android'

/** True when running inside the Android app (not the browser or installed PWA). */
export const isNative = () => Capacitor.isNativePlatform()

/** A second Back press inside this window leaves the app. */
export const EXIT_WINDOW_MS = 2000

/** A small message at the bottom of the screen: "Press back again to exit". */
function showExitHint() {
  document.getElementById('kin-exit-hint')?.remove()
  const el = document.createElement('div')
  el.id = 'kin-exit-hint'
  el.setAttribute('role', 'status')
  el.textContent = 'Press back again to exit'
  document.body.appendChild(el)
  window.setTimeout(() => el.remove(), EXIT_WINDOW_MS)
}

/** Native-only setup: status bar colour, Android back button, no stale service worker. Safe no-op on the web. */
export async function initNative() {
  if (!isNative()) return
  document.documentElement.classList.add('native-app')
  try {
    // The app files ship inside the APK, so an old web service worker must never serve stale copies.
    const regs = await navigator.serviceWorker?.getRegistrations?.()
    await Promise.all((regs ?? []).map((r) => r.unregister()))
  } catch {
    /* ignore */
  }
  const [{ StatusBar, Style }, { App }, { SplashScreen }] = await Promise.all([
    import('@capacitor/status-bar'),
    import('@capacitor/app'),
    import('@capacitor/splash-screen'),
  ])
  // Tapping a notification (or a Kinspirit link) arrives as an address: open the chat, meeting, profile or group.
  const handleUrl = (raw: string) => {
    try {
      const u = new URL(raw)
      const chat = u.searchParams.get('chat')
      if (chat) return void import('./nativePush').then((m) => m.openChatFromNotification(chat))
      if (/^\/(u|m|g|c)\//.test(u.pathname)) void import('./appLinks').then((m) => m.openLinkPath(u.pathname))
    } catch {
      /* not an address we know */
    }
  }
  await App.addListener('appUrlOpen', (e) => handleUrl(e.url))
  const launch = await App.getLaunchUrl().catch(() => undefined)
  // Android keeps reporting the same launch address for as long as the app runs: act on it once only.
  if (launch?.url && sessionStorage.getItem('kinspirit.launch') !== launch.url) {
    sessionStorage.setItem('kinspirit.launch', launch.url)
    handleUrl(launch.url)
  }
  await StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
  await StatusBar.setBackgroundColor({ color: '#2C0107' }).catch(() => {})
  // Back button: close the top-most screen first (see backStack.ts). On the home screen the first press shows
  // "Press back again to exit" and a second press within two seconds leaves the app, like TikTok.
  let lastBack = 0
  await App.addListener('backButton', () => {
    if (backDepth() > 0) return window.history.back()
    const now = Date.now()
    if (now - lastBack < EXIT_WINDOW_MS) return void App.minimizeApp()
    lastBack = now
    showExitHint()
  })
  await SplashScreen.hide().catch(() => {})
}
