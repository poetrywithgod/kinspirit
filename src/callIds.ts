// How a Kinspirit person is known inside an Agora call.
// Agora wants a number for each connection (the "uid"). We work it out from the person's account id, so the same
// person always gets the same number and everyone else can work it out too, without asking the server.
//   even number = the person (microphone and camera)
//   odd number  = the same person's screen share (a second connection, because Agora allows one video per connection)
// The server (supabase/functions/agora-token) has a copy of rtcUidOf. tests/callIds.test.ts checks the two are identical.

/** 32-bit FNV-1a hash of a text. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Agora uid of a person: even, between 2 and 2,147,483,646. */
export const rtcUidOf = (id: string): number => ((fnv1a(id.toLowerCase()) % 1073741823) + 1) * 2

/** Agora uid of the same person's screen share connection: always the person's uid plus one (odd). */
export const screenUidOf = (id: string): number => rtcUidOf(id) + 1

/** Odd numbers are screen shares. */
export const isScreenUid = (uid: number): boolean => uid % 2 === 1

/** The person a screen share connection belongs to (their own uid). */
export const ownerUid = (uid: number): number => (isScreenUid(uid) ? uid - 1 : uid)

/** The Agora channel (and Signaling channel) of a chat or meeting. */
export const channelOf = (cid: string): string => `kin-${cid}`
