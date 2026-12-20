import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { channelOf, fnv1a, isScreenUid, ownerUid, rtcUidOf, screenUidOf } from '../src/callIds'

const ID = '3f2b8c1e-5a47-4d0b-9c36-1e7a2b4d8f90'

describe('call ids', () => {
  it('hashes like FNV-1a (known test values)', () => {
    expect(fnv1a('')).toBe(0x811c9dc5)
    expect(fnv1a('a')).toBe(0xe40c292c)
    expect(fnv1a('foobar')).toBe(0xbf9cf968)
  })
  it('gives a person the same even number every time, in any letter case', () => {
    const u = rtcUidOf(ID)
    expect(u).toBe(rtcUidOf(ID))
    expect(u).toBe(rtcUidOf(ID.toUpperCase()))
    expect(u % 2).toBe(0)
    expect(u).toBeGreaterThanOrEqual(2)
    expect(u).toBeLessThanOrEqual(2147483646)
  })
  it('keeps a fixed value (so a change to the formula cannot go unnoticed)', () => {
    // These two numbers were worked out separately (in Python), not copied from this code.
    expect(rtcUidOf(ID)).toBe(1176823282)
    expect(rtcUidOf('00000000-0000-0000-0000-000000000000')).toBe(2089754024)
  })
  it('puts the screen connection right next to the person, as an odd number', () => {
    expect(screenUidOf(ID)).toBe(rtcUidOf(ID) + 1)
    expect(isScreenUid(screenUidOf(ID))).toBe(true)
    expect(isScreenUid(rtcUidOf(ID))).toBe(false)
    expect(ownerUid(screenUidOf(ID))).toBe(rtcUidOf(ID))
    expect(ownerUid(rtcUidOf(ID))).toBe(rtcUidOf(ID))
    expect(screenUidOf(ID)).toBeLessThanOrEqual(2147483647)
  })
  it('does not give two people from a large sample the same number', () => {
    let seed = 12345
    const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0)
    const hex = (n: number, len: number) => n.toString(16).padStart(8, '0').slice(0, len)
    const seen = new Map<number, string>()
    for (let i = 0; i < 3000; i++) {
      const id = `${hex(next(), 8)}-${hex(next(), 4)}-4${hex(next(), 3)}-8${hex(next(), 3)}-${hex(next(), 8)}${hex(next(), 4)}`
      const uid = rtcUidOf(id)
      expect(seen.has(uid), `${id} and ${seen.get(uid)} collide`).toBe(false)
      seen.set(uid, id)
    }
  })
  it('names the channel after the chat', () => {
    expect(channelOf(ID)).toBe(`kin-${ID}`)
  })
  it('is the very same formula as the one in the server function', () => {
    const src = readFileSync('supabase/functions/agora-token/index.ts', 'utf8')
    const block = src.split('// ---- BEGIN uid')[1]?.split('// ---- END uid ----')[0]
    expect(block).toBeTruthy()
    const js = block!.slice(block!.indexOf('\n')).replace(/:\s*(string|number)\b/g, '')
    const server = new Function(`${js}; return { rtcUidOf, screenUidOf }`)() as { rtcUidOf: (s: string) => number; screenUidOf: (s: string) => number }
    for (const id of [ID, ID.toUpperCase(), '00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff', 'a1b2c3d4-0000-4000-8000-123456789abc']) {
      expect(server.rtcUidOf(id)).toBe(rtcUidOf(id))
      expect(server.screenUidOf(id)).toBe(screenUidOf(id))
    }
  })
})
