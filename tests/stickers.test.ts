import { describe, expect, it } from 'vitest'
import { COUNTRY_CODES, STICKERS, STICKER_GROUPS, flagOf } from '../src/stickers'
import { hueOf } from '../src/hue'

describe('emojis', () => {
  it('builds flags from country codes', () => {
    expect(flagOf('NG')).toBe('🇳🇬')
    expect(flagOf('gb')).toBe('🇬🇧')
    expect(flagOf('US')).toBe('🇺🇸')
  })
  it('has flags for many countries, with no repeats', () => {
    expect(COUNTRY_CODES.length).toBeGreaterThan(100)
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length)
    expect(COUNTRY_CODES).toEqual(expect.arrayContaining(['NG', 'GH', 'KE', 'ZA', 'GB', 'US', 'CA', 'IN', 'BR', 'AU']))
  })
  it('has groups with unique ids and content', () => {
    expect(new Set(STICKER_GROUPS.map((g) => g.id)).size).toBe(STICKER_GROUPS.length)
    for (const g of STICKER_GROUPS) expect(g.items.length).toBeGreaterThan(10)
    expect(STICKERS.length).toBeGreaterThan(500)
    expect(new Set(STICKERS).size).toBe(STICKERS.length)
  })
})

describe('call cards', () => {
  it('gives each person a steady colour', () => {
    expect(hueOf('grace')).toBe(hueOf('grace'))
    expect(hueOf('grace')).toBeGreaterThanOrEqual(0)
    expect(hueOf('grace')).toBeLessThan(360)
    expect(hueOf('grace')).not.toBe(hueOf('david'))
  })
})
