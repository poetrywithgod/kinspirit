import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { groupOnline, pingPresence, presenceOf, type PresenceRow, type PresenceState } from './api'
import { usePolling } from './usePolling'

// Who is online. Every open app says "I am here" every 45 seconds; the server counts someone as online for
// 90 seconds after that. Others' status is looked up for the people on screen, every 30 seconds.

const known = new Map<string, PresenceRow>()
const subs = new Set<() => void>()
let version = 0
const publish = () => {
  version++
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

/** Tells the server this person has the app open. Run it from the always-on part of the app. */
export function usePresenceHeartbeat() {
  usePolling(async () => {
    try {
      await pingPresence()
    } catch {
      // offline or not set up: try again at the next beat
    }
  }, 45000, true, true)
}

/** The status of these people, kept fresh while the screen shows them. */
export function usePresence(ids: string[]): Map<string, PresenceRow> {
  const key = [...new Set(ids)].sort().join(',')
  useSyncExternalStore(subscribe, () => version)
  usePolling(
    async () => {
      const want = key ? key.split(',') : []
      if (!want.length) return
      try {
        for (let i = 0; i < want.length; i += 500) {
          for (const r of await presenceOf(want.slice(i, i + 500))) known.set(r.id, r)
        }
        publish()
      } catch {
        // keep what we knew
      }
    },
    30000,
    key.length > 0,
  )
  return known
}

/** "4 online" for a group chat. */
export function useGroupOnline(cid: string | undefined): { online: number; total: number } | null {
  const [v, setV] = useState<{ online: number; total: number } | null>(null)
  useEffect(() => setV(null), [cid])
  usePolling(
    async () => {
      if (!cid) return
      try {
        setV(await groupOnline(cid))
      } catch {
        // not set up yet
      }
    },
    30000,
    !!cid,
  )
  return v
}

/** The words under someone's name: "Online", "Busy", "last seen today at 14:05"... */
export function presenceText(state: PresenceState | undefined, lastSeen: string | null | undefined, now = new Date()): string {
  if (state === 'online') return 'Online'
  if (state === 'busy') return 'Busy'
  if (!lastSeen) return state === 'offline' ? 'Offline' : ''
  const d = new Date(lastSeen)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  if (sameDay(d, now)) return `last seen today at ${time}`
  if (sameDay(d, yesterday)) return `last seen yesterday at ${time}`
  return `last seen ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`
}

/** The small dot on a photo: green for online, red for busy, none when offline. */
export const dotOf = (r: PresenceRow | undefined): 'online' | 'busy' | undefined => (r?.state === 'online' || r?.state === 'busy' ? r.state : undefined)

export const useMemoIds = (ids: (string | null | undefined)[]): string[] => useMemo(() => ids.filter((x): x is string => !!x), [ids.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
