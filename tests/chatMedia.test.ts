import { describe, expect, it } from 'vitest'
import type { Message } from '../src/api'
import { byMonth, extractLinks, hostOf, linksOf, monthLabel } from '../src/chatMedia'

describe('extractLinks', () => {
  it('finds http, https and www links and trims punctuation', () => {
    expect(extractLinks('see https://kinspirit.vercel.app/x, and (www.example.com/page).')).toEqual(['https://kinspirit.vercel.app/x', 'https://www.example.com/page'])
  })
  it('ignores other schemes, bare words and repeats', () => {
    expect(extractLinks('javascript:alert(1) http hello.world https://a.com https://a.com')).toEqual(['https://a.com'])
    expect(extractLinks('nothing here')).toEqual([])
  })
  it('needs a real host name', () => {
    expect(extractLinks('http://localhost:3000')).toEqual([])
  })
})

describe('linksOf and hostOf', () => {
  it('makes one item per link', () => {
    const m = { id: 'm1', conversation_id: 'c', sender_id: 'u', body: 'a https://x.org b https://y.org', created_at: '2026-12-01T10:00:00Z' } as Message
    expect(linksOf([m]).map((l) => l.url)).toEqual(['https://x.org', 'https://y.org'])
    expect(hostOf('https://www.x.org/a')).toBe('x.org')
  })
})

describe('months', () => {
  const now = new Date(2026, 11, 9)
  it('labels this month and older months', () => {
    expect(monthLabel(new Date(2026, 11, 2).toISOString(), now)).toBe('This month')
    expect(monthLabel(new Date(2026, 9, 20).toISOString(), now)).toMatch(/2026/)
  })
  it('starts a new section when the month changes', () => {
    const items = [
      { created_at: new Date(2026, 11, 5).toISOString() },
      { created_at: new Date(2026, 11, 1).toISOString() },
      { created_at: new Date(2026, 10, 28).toISOString() },
    ]
    const s = byMonth(items, now)
    expect(s.map((x) => x.items.length)).toEqual([2, 1])
  })
})
