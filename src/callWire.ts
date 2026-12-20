// The small messages people in a call send each other (over Agora Signaling).
// Anything that is not exactly one of these shapes is ignored.

export type Wire =
  | { k: 'away'; v: boolean } // I switched to another app / came back
  | { k: 'rec'; on: boolean } // I started / stopped recording
  | { k: 'verse'; m: string } // a Bible passage to show (m is the verse message text, see bible/verses.ts)
  | { k: 'mute' } // host to one person: switch your microphone off
  | { k: 'mute_all' } // host to everyone
  | { k: 'lock'; on: boolean } // host: microphones locked / unlocked
  | { k: 'remove' } // host to one person: leave the call
  | { k: 'end' } // host: the call is over, everyone leave

/** Messages only a host may send. Receivers check the sender against the host list the server gave them. */
export const HOST_ONLY = new Set<Wire['k']>(['mute', 'mute_all', 'lock', 'remove', 'end'])

export const MAX_WIRE_CHARS = 20000

export const encodeWire = (m: Wire): string => JSON.stringify(m)

export function decodeWire(raw: string | Uint8Array): Wire | null {
  try {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
    if (text.length > MAX_WIRE_CHARS) return null
    const d = JSON.parse(text) as Record<string, unknown> | null
    if (!d || typeof d !== 'object') return null
    switch (d.k) {
      case 'away':
        return typeof d.v === 'boolean' ? { k: 'away', v: d.v } : null
      case 'rec':
        return typeof d.on === 'boolean' ? { k: 'rec', on: d.on } : null
      case 'verse':
        return typeof d.m === 'string' ? { k: 'verse', m: d.m } : null
      case 'lock':
        return typeof d.on === 'boolean' ? { k: 'lock', on: d.on } : null
      case 'mute':
      case 'mute_all':
      case 'remove':
      case 'end':
        return { k: d.k }
      default:
        return null
    }
  } catch {
    return null
  }
}
