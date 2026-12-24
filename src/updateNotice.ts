// Web app: tell people when a newer version is ready, and let them get it with one tap.
// (The page you are looking at is still the old one until it reloads, so new screens look "missing" without this.)
// Two ways to find out, so a missed one cannot leave anyone stuck:
//  1. the browser's service worker downloads the new version in the background (controllerchange), and
//  2. every few minutes the open app reads /version.json and compares it with the version it is running.

/** Whether a message like this should be shown: only when an older version was already running the page. */
export const isUpdate = (hadController: boolean) => hadController

/** The version this copy of the app was built as (empty when unknown, e.g. in tests). */
export const runningVersion = () => (typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '')

/** Is the live version different from the one running here? Null when it cannot be found out. */
export async function newerVersionLive(fetchFn: typeof fetch = fetch, running = runningVersion()): Promise<boolean | null> {
  if (!running) return null
  try {
    const res = await fetchFn(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    const d = (await res.json()) as { v?: unknown }
    return typeof d.v === 'string' && d.v !== '' ? d.v !== running : null
  } catch {
    return null
  }
}

/** Gets the newest version for sure: removes the saved copy of the app (service worker and cache), then reloads. */
export async function refreshToLatest() {
  const tasks: Promise<unknown>[] = []
  try {
    if (navigator.serviceWorker?.getRegistrations) {
      tasks.push(navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))))
    }
  } catch {
    /* ignore */
  }
  try {
    if (typeof caches !== 'undefined') tasks.push(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== 'kinspirit-share').map((k) => caches.delete(k)))))
  } catch {
    /* ignore */
  }
  await Promise.race([Promise.all(tasks).catch(() => undefined), new Promise((r) => setTimeout(r, 3000))])
  location.reload()
}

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
  go.addEventListener('click', () => {
    go.disabled = true
    go.textContent = 'Updating…'
    void refreshToLatest()
  })
  const later = document.createElement('button')
  later.type = 'button'
  later.className = 'later'
  later.setAttribute('aria-label', 'Later')
  later.textContent = '×'
  later.addEventListener('click', () => el.remove())
  el.append(text, go, later)
  document.body.appendChild(el)
}

const CHECK_EVERY_MS = 10 * 60_000

export function watchForUpdate(show: () => void = showBanner) {
  if (typeof navigator === 'undefined') return
  const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null
  const had = !!sw?.controller
  sw?.addEventListener('controllerchange', () => {
    if (isUpdate(had)) show()
  })

  const check = async () => {
    void sw?.getRegistration().then((r) => r?.update()).catch(() => {}) // also ask the browser for the new version
    if ((await newerVersionLive()) === true) show()
  }
  // Look for a newer version each time the app comes back on screen (installed apps can stay open for days),
  // shortly after it opens, and every ten minutes while it is on screen.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check()
  })
  setTimeout(() => void check(), 4000)
  setInterval(() => {
    if (document.visibilityState === 'visible') void check()
  }, CHECK_EVERY_MS)
}
