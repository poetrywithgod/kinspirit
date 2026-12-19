// Android app: choose where call sound comes out (loudspeaker, phone earpiece, wired headset, Bluetooth).
// Browsers cannot do this on phones, so the app asks Android directly (KinSpeakerPlugin).
import { registerPlugin } from '@capacitor/core'
import { isAndroid } from './native'

export type RouteId = 'speaker' | 'earpiece' | 'headset' | 'bluetooth'
export type Route = { id: RouteId; active: boolean }

type KinSpeakerApi = {
  routes(): Promise<{ routes: Route[] }>
  choose(o: { id: RouteId }): Promise<void>
  reset(): Promise<void>
}
const KinSpeaker = registerPlugin<KinSpeakerApi>('KinSpeaker')

export const ROUTE_LABEL: Record<RouteId, string> = {
  speaker: 'Loudspeaker',
  earpiece: 'Phone earpiece',
  headset: 'Wired headset',
  bluetooth: 'Bluetooth',
}
const ORDER: RouteId[] = ['speaker', 'earpiece', 'headset', 'bluetooth']

/** Keeps only the outputs we know, once each, in a steady order. */
export function cleanRoutes(raw: unknown): Route[] {
  if (!Array.isArray(raw)) return []
  const seen = new Map<RouteId, Route>()
  for (const r of raw) {
    const id = (r as { id?: unknown } | null)?.id
    if (typeof id === 'string' && (ORDER as string[]).includes(id) && !seen.has(id as RouteId)) {
      seen.set(id as RouteId, { id: id as RouteId, active: (r as { active?: unknown }).active === true })
    }
  }
  return ORDER.filter((id) => seen.has(id)).map((id) => seen.get(id)!)
}

/** What this phone can play the call through right now. Empty on the web. */
export async function listRoutes(): Promise<Route[]> {
  if (!isAndroid()) return []
  try {
    return cleanRoutes((await KinSpeaker.routes()).routes)
  } catch {
    return []
  }
}

/** True when Android accepted the change. */
export async function chooseRoute(id: RouteId): Promise<boolean> {
  if (!isAndroid()) return false
  try {
    await KinSpeaker.choose({ id })
    return true
  } catch {
    return false
  }
}

/** When the call ends: hands sound control back to Android. */
export async function resetRoutes(): Promise<void> {
  if (!isAndroid()) return
  await KinSpeaker.reset().catch(() => undefined)
}
