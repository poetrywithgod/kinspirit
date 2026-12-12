import { Capacitor } from '@capacitor/core'

/** The address people share and the app is reached at. Inside the Android app the page itself lives at https://localhost, which is useless to share. */
export const PUBLIC_ORIGIN = 'https://kinspirit.vercel.app'
export const siteOrigin = () => (Capacitor.isNativePlatform() ? PUBLIC_ORIGIN : location.origin)

/** True when running inside the Android app (not the browser or installed PWA). */
export const isNative = () => Capacitor.isNativePlatform()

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
  await StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
  await StatusBar.setBackgroundColor({ color: '#2C0107' }).catch(() => {})
  // Back button: go back in the app, and only leave the app from the first screen.
  await App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back()
    else void App.minimizeApp()
  })
  await SplashScreen.hide().catch(() => {})
}
