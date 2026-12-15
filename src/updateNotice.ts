// Web app: when a newer version has been downloaded in the background, offer a one-tap refresh.
// (The page you are looking at is still the old one until it reloads, so new screens look "missing" without this.)

/** Whether a message like this should be shown: only when an older version was already running the page. */
export const isUpdate = (hadController: boolean) => hadController

function showBanner() {
  if (document.querySelector('.update-banner')) return
  const el = document.createElement('div')
  el.className = 'update-banner'
  el.setAttribute('role', 'status')
  const text = document.createElement('span')
  text.textContent = 'A new version of Kinspirit is ready.'
  const go = document.createElement('button')
  go.type = 'button'
  go.textContent = 'Refresh'
  go.addEventListener('click', () => location.reload())
  const later = document.createElement('button')
  later.type = 'button'
  later.className = 'later'
  later.setAttribute('aria-label', 'Later')
  later.textContent = '×'
  later.addEventListener('click', () => el.remove())
  el.append(text, go, later)
  document.body.appendChild(el)
}

export function watchForUpdate(show: () => void = showBanner) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  const had = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (isUpdate(had)) show()
  })
  // Look for a newer version each time the app comes back on screen (installed apps can stay open for days).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
  })
}
