import { describe, expect, it } from 'vitest'
import { dotOf, presenceText } from '../src/presence'

const noon = new Date('2026-12-04T12:00:00')

describe('online status words', () => {
  it('says Online and Busy plainly', () => {
    expect(presenceText('online', '2026-12-04T11:59:30')).toBe('Online')
    expect(presenceText('busy', null)).toBe('Busy')
  })
  it('gives last seen for people who are offline', () => {
    expect(presenceText('offline', '2026-12-04T09:30:00', noon)).toMatch(/^last seen today at /)
    expect(presenceText('offline', '2026-12-03T20:10:00', noon)).toMatch(/^last seen yesterday at /)
    expect(presenceText('offline', '2026-11-20T20:10:00', noon)).toMatch(/^last seen (\d+ \w+|\w+ \d+)$/)
  })
  it('hides last seen for invisible people and new accounts', () => {
    expect(presenceText('offline', null, noon)).toBe('Offline')
    expect(presenceText(undefined, null, noon)).toBe('')
  })
  it('shows a dot only for online and busy', () => {
    expect(dotOf({ id: 'a', state: 'online', last_seen: null })).toBe('online')
    expect(dotOf({ id: 'a', state: 'busy', last_seen: null })).toBe('busy')
    expect(dotOf({ id: 'a', state: 'offline', last_seen: null })).toBeUndefined()
    expect(dotOf(undefined)).toBeUndefined()
  })
})
