import { siteOrigin } from './native'
// Profile links: https://kinspirit.vercel.app/u/<username>
const KEY = 'kinspirit.invite'
const NAME = /^[a-z0-9_]{3,20}$/

export const profileLink = (username: string) => `${siteOrigin()}/u/${username}`

/** Called once at start: remembers who the link was for, so it survives signing up or logging in. */
export function captureInvite(path: string = location.pathname): void {
  try {
    const m = path.match(/^\/u\/([A-Za-z0-9_]+)\/?$/)
    const name = (m?.[1] ?? new URLSearchParams(location.search).get('u') ?? '').toLowerCase()
    if (NAME.test(name)) {
      localStorage.setItem(KEY, name)
      history.replaceState(null, '', '/')
    }
  } catch {
    /* storage blocked: the link just opens the app */
  }
}

export function pendingInvite(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function clearInvite(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

export async function shareProfile(username: string): Promise<'shared' | 'copied' | 'failed'> {
  const url = profileLink(username)
  const text = `Chat with me on Kinspirit: ${url}`
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Kinspirit', text, url })
      return 'shared'
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return 'failed'
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return 'failed'
  }
}

// ---- meeting links: https://kinspirit.vercel.app/m/<meeting id> ----
const MKEY = 'kinspirit.meeting'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const meetingLink = (id: string) => `${siteOrigin()}/m/${id}`

/** Called once at start: remembers which meeting the link was for, so it survives signing up or logging in. */
export function captureMeeting(path: string = location.pathname): void {
  try {
    const m = path.match(/^\/m\/([0-9a-fA-F-]{36})\/?$/)
    if (m && UUID.test(m[1])) {
      localStorage.setItem(MKEY, m[1].toLowerCase())
      history.replaceState(null, '', '/')
    }
  } catch {
    /* storage blocked: the link just opens the app */
  }
}
export function pendingMeeting(): string | null {
  try {
    return localStorage.getItem(MKEY)
  } catch {
    return null
  }
}
export function clearPendingMeeting(): void {
  try {
    localStorage.removeItem(MKEY)
  } catch {
    /* ignore */
  }
}

export async function shareMeeting(title: string, whenText: string, id: string): Promise<'shared' | 'copied' | 'failed'> {
  const url = meetingLink(id)
  const text = `Join my Kinspirit meeting "${title}" (${whenText}): ${url}`
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url })
      return 'shared'
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return 'failed'
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}

// ---- group links: https://kinspirit.vercel.app/g/<code> ----
const GKEY = 'kinspirit.group'
const GCODE = /^[0-9a-f]{24}$/i

export const groupLink = (code: string) => `${siteOrigin()}/g/${code}`

/** Pulls the code out of a pathname like /g/<code>, or returns null. */
export const groupCodeFrom = (pathname: string): string | null => {
  const m = pathname.match(/^\/g\/([0-9a-fA-F]{24})\/?$/)
  return m && GCODE.test(m[1]) ? m[1].toLowerCase() : null
}

/** Called once at start: remembers which group the link was for, so it survives signing up or logging in. */
export function captureGroup(path: string = location.pathname): void {
  try {
    const code = groupCodeFrom(path)
    if (code) {
      localStorage.setItem(GKEY, code)
      history.replaceState(null, '', '/')
    }
  } catch {
    /* storage blocked: the link just opens the app */
  }
}
export function pendingGroup(): string | null {
  try {
    return localStorage.getItem(GKEY)
  } catch {
    return null
  }
}
export function clearPendingGroup(): void {
  try {
    localStorage.removeItem(GKEY)
  } catch {
    /* ignore */
  }
}

/** Opens the phone's Share menu (or copies the link) with a short invitation. */
export async function shareGroup(name: string, code: string): Promise<'shared' | 'copied' | 'failed'> {
  const url = groupLink(code)
  const text = `Join "${name}" on Kinspirit: ${url}`
  try {
    if (navigator.share) {
      await navigator.share({ title: name, text, url })
      return 'shared'
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return 'failed'
  }
  return (await copyGroupLink(code)) ? 'copied' : 'failed'
}

export async function copyGroupLink(code: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(groupLink(code))
    return true
  } catch {
    return false
  }
}

// ---- call links: https://kinspirit.vercel.app/c/<code> ----
const CKEY = 'kinspirit.calllink'
const CCODE = /^[0-9a-f]{24}$/i

export const callLink = (code: string) => `${siteOrigin()}/c/${code}`

export const callCodeFrom = (pathname: string): string | null => {
  const m = pathname.match(/^\/c\/([0-9a-fA-F]{24})\/?$/)
  return m && CCODE.test(m[1]) ? m[1].toLowerCase() : null
}

/** Called once at start: remembers which call the link was for, so it survives signing up or logging in. */
export function captureCall(path: string = location.pathname): void {
  try {
    const code = callCodeFrom(path)
    if (code) {
      localStorage.setItem(CKEY, code)
      history.replaceState(null, '', '/')
    }
  } catch {
    /* storage blocked: the link just opens the app */
  }
}
export function pendingCall(): string | null {
  try {
    const c = localStorage.getItem(CKEY)
    return c && CCODE.test(c) ? c : null
  } catch {
    return null
  }
}
export function clearPendingCall(): void {
  try {
    localStorage.removeItem(CKEY)
  } catch {
    /* ignore */
  }
}

/** Copies the call link ('copy') or opens the phone's share sheet ('share', falling back to copying). */
export async function shareCallLink(title: string, code: string, how: 'copy' | 'share'): Promise<'shared' | 'copied' | 'failed'> {
  const url = callLink(code)
  const text = `Join my call on Kinspirit${title ? ` (${title})` : ''}: ${url}`
  if (how === 'share') {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Kinspirit call', text, url })
        return 'shared'
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'failed'
    }
  }
  try {
    await navigator.clipboard.writeText(how === 'copy' ? url : text)
    return 'copied'
  } catch {
    return 'failed'
  }
}
