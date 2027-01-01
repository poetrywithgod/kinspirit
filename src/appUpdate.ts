// Updates for people who installed Kinspirit from an APK (not the Play Store).
// Every Android build is published as a GitHub release (tag v<build number>, file kinspirit.apk, notes as JSON in the body).
// The app asks GitHub which releases exist, compares with its own build number and decides what to show.
import { Capacitor } from '@capacitor/core'
import { latestBuild } from './nativeUpdate'
import notesText from './whats-new.json?raw'

export const REPO = 'poetrywithgod/kinspirit'
export const RELEASES_URL = `https://api.github.com/repos/${REPO}/releases?per_page=20`
/** Always the newest APK. Used by the web banner. */
export const LATEST_APK_URL = `https://github.com/${REPO}/releases/latest/download/kinspirit.apk`
export const CHECK_UPDATE_EVENT = 'kinspirit:check-update'

/** A skipped update keeps coming back for this long. */
export const NAG_DAYS = 14
/** This many updates behind and the old version is switched off until it is updated. */
export const FORCE_BEHIND = 3
const DAY = 86_400_000
const CACHE_MS = 30 * 60_000

export type Release = { code: number; name: string; items: string[]; apkUrl: string }
export type UpdateState = { code: number; firstSeen: number }
export type Decision =
  | { kind: 'none' }
  | { kind: 'soft'; latest: Release; behind: number }
  | { kind: 'force'; latest: Release; behind: number }

// ---------- small storage helpers (storage can be blocked, so never throw) ----------
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}
function readJson<T>(key: string): T | null {
  const raw = read(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

// ---------- releases ----------
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [])

/** Turns GitHub's release list into our own shape. Anything that is not one of our APK releases is skipped. */
export function parseReleases(raw: unknown): Release[] {
  if (!Array.isArray(raw)) return []
  const out: Release[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    if (o.draft === true || o.prerelease === true) continue
    const m = /^v(\d+)$/.exec(String(o.tag_name ?? ''))
    if (!m) continue
    const assets = Array.isArray(o.assets) ? (o.assets as Record<string, unknown>[]) : []
    const apk = assets.find((a) => a && a.name === 'kinspirit.apk')
    const url = typeof apk?.browser_download_url === 'string' ? apk.browser_download_url : ''
    if (!url.startsWith(`https://github.com/${REPO}/releases/`)) continue
    let name = `Update ${m[1]}`
    let items: string[] = []
    try {
      const body = JSON.parse(String(o.body ?? '')) as { title?: unknown; items?: unknown }
      items = strList(body.items)
      if (typeof body.title === 'string' && body.title.trim()) name = body.title.trim()
    } catch {
      /* no notes on this release */
    }
    out.push({ code: Number(m[1]), name, items, apkUrl: url })
  }
  return out.sort((a, b) => b.code - a.code)
}

/**
 * What to show, given the build number installed and the releases that exist.
 * Also returns the "first seen" note to remember: each new update is offered for NAG_DAYS from the day it was first seen.
 */
export function decide(
  installed: number,
  releases: Release[],
  state: UpdateState | null,
  now: number,
  manual = false,
): { decision: Decision; state: UpdateState | null } {
  if (!installed || releases.length === 0) return { decision: { kind: 'none' }, state }
  const newer = releases.filter((r) => r.code > installed)
  if (newer.length === 0) return { decision: { kind: 'none' }, state: null }
  const latest = newer[0]
  const behind = newer.length
  const next: UpdateState = state && state.code === latest.code ? state : { code: latest.code, firstSeen: now }
  if (behind >= FORCE_BEHIND) return { decision: { kind: 'force', latest, behind }, state: next }
  if (manual || now - next.firstSeen <= NAG_DAYS * DAY) return { decision: { kind: 'soft', latest, behind }, state: next }
  return { decision: { kind: 'none' }, state: next }
}

type Cached = { at: number; releases: Release[] }

/**
 * The release list, from the last 30 minutes' copy when there is one. Null when it cannot be found out (offline, GitHub busy).
 * With maxAge 0 (the person asked) an old copy is never passed off as the answer.
 */
export async function fetchReleases(fetchFn: typeof fetch = fetch, now = Date.now(), maxAge = CACHE_MS): Promise<Release[] | null> {
  const cached = readJson<Cached>('kinspirit.releases')
  if (cached && Array.isArray(cached.releases) && now - cached.at < maxAge) return cached.releases
  try {
    const ctl = typeof AbortController === 'undefined' ? null : new AbortController()
    const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null
    const res = await fetchFn(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' }, signal: ctl?.signal })
    if (timer) clearTimeout(timer)
    if (!res.ok) throw new Error('bad status')
    const releases = parseReleases(await res.json())
    write('kinspirit.releases', JSON.stringify({ at: now, releases } satisfies Cached))
    return releases
  } catch {
    return maxAge > 0 && cached && Array.isArray(cached.releases) ? cached.releases : null
  }
}

/** The build number of the installed Android app (0 on the web). */
export async function installedBuild(): Promise<number> {
  if (Capacitor.getPlatform() !== 'android') return 0
  try {
    const { App } = await import('@capacitor/app')
    return parseInt((await App.getInfo()).build, 10) || 0
  } catch {
    return 0
  }
}

/** The installed app's version as people see it, like 1.57 ('' on the web). */
export async function installedVersion(): Promise<string> {
  if (Capacitor.getPlatform() !== 'android') return ''
  try {
    const { App } = await import('@capacitor/app')
    return (await App.getInfo()).version
  } catch {
    return ''
  }
}

/** Looks for an update. ok is false when it could not be checked; that never blocks anyone. */
export async function checkForUpdate(manual = false): Promise<{ ok: boolean; decision: Decision }> {
  const installed = await installedBuild()
  if (!installed) return { ok: false, decision: { kind: 'none' } }
  let releases = await fetchReleases(fetch, Date.now(), manual ? 0 : CACHE_MS)
  // GitHub's list is limited per network and may refuse. Ask the other way which build is the newest.
  if (!releases) {
    const code = await latestBuild()
    if (code) releases = [{ code, name: `Update ${code}`, items: [], apkUrl: `https://github.com/${REPO}/releases/download/v${code}/kinspirit.apk` }]
  }
  if (!releases) return { ok: false, decision: { kind: 'none' } }
  const r = decide(installed, releases, readJson<UpdateState>('kinspirit.update'), Date.now(), manual)
  write('kinspirit.update', r.state ? JSON.stringify(r.state) : null)
  return { ok: true, decision: r.decision }
}

// ---------- "A new version" prompt skipped for this visit ----------
const SKIP_KEY = 'kinspirit.update.skip'
export function skippedThisVisit(): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === '1'
  } catch {
    return false
  }
}
export function skipThisVisit() {
  try {
    sessionStorage.setItem(SKIP_KEY, '1')
  } catch {
    /* ignore */
  }
}

// ---------- "What's new" list shown once after each update ----------
export type WhatsNew = { id: string; title: string; items: string[] }

export function parseWhatsNew(text: string): WhatsNew | null {
  try {
    const o = JSON.parse(text) as { id?: unknown; title?: unknown; items?: unknown }
    const items = strList(o.items)
    if (typeof o.id !== 'string' || !o.id || items.length === 0) return null
    return { id: o.id, title: typeof o.title === 'string' && o.title ? o.title : "What's new", items }
  } catch {
    return null
  }
}

/** The notes that were packed into this copy of the app. */
export const WHATS_NEW = parseWhatsNew(notesText)

export const shouldShowWhatsNew = (w: WhatsNew | null, seen: string | null) => !!w && seen !== w.id
export const readWhatsNewSeen = () => read('kinspirit.whatsnew')
export const markWhatsNewSeen = (id: string) => write('kinspirit.whatsnew', id)

// ---------- web visitors on Android: invite them to the app ----------
const INVITE_KEY = 'kinspirit.apkinvite'
export const INVITE_QUIET_DAYS = 7

export const wantsApkInvite = (userAgent: string, native: boolean) => !native && /Android/i.test(userAgent)
export function inviteHidden(now = Date.now()): boolean {
  const at = Number(read(INVITE_KEY))
  return !!at && now - at < INVITE_QUIET_DAYS * DAY
}
export const hideInvite = (now = Date.now()) => write(INVITE_KEY, String(now))
