import { describe, expect, it } from 'vitest'
import { HOST_ONLY, MAX_WIRE_CHARS, decodeWire, encodeWire, type Wire } from '../src/callWire'

describe('call messages', () => {
  it('round-trips every kind', () => {
    const all: Wire[] = [
      { k: 'away', v: true },
      { k: 'away', v: false },
      { k: 'rec', on: true },
      { k: 'verse', m: '{"t":"clear"}' },
      { k: 'mute' },
      { k: 'mute_all' },
      { k: 'lock', on: false },
      { k: 'remove' },
      { k: 'end' },
    ]
    for (const m of all) expect(decodeWire(encodeWire(m))).toEqual(m)
  })
  it('also reads bytes', () => {
    expect(decodeWire(new TextEncoder().encode('{"k":"mute_all"}'))).toEqual({ k: 'mute_all' })
  })
  it('throws away anything that is not exactly a known message', () => {
    for (const bad of ['', 'nope', '[]', 'null', '1', '{}', '{"k":"away"}', '{"k":"away","v":"yes"}', '{"k":"rec","on":1}', '{"k":"verse","m":5}', '{"k":"lock"}', '{"k":"explode"}', '{"k":"__proto__"}']) {
      expect(decodeWire(bad), bad).toBeNull()
    }
  })
  it('drops extra fields instead of passing them on', () => {
    expect(decodeWire('{"k":"mute","admin":true}')).toEqual({ k: 'mute' })
  })
  it('refuses oversized messages', () => {
    expect(decodeWire(JSON.stringify({ k: 'verse', m: 'x'.repeat(MAX_WIRE_CHARS) }))).toBeNull()
  })
  it('lists the host-only messages', () => {
    expect([...HOST_ONLY].sort()).toEqual(['end', 'lock', 'mute', 'mute_all', 'remove'])
    expect(HOST_ONLY.has('away')).toBe(false)
    expect(HOST_ONLY.has('verse')).toBe(false)
  })
})
