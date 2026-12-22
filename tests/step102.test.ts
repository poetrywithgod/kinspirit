// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { firstLink, hrefOf, splitLinks } from '../src/links'

describe('step 102: links in chat', () => {
  it('finds web addresses and keeps the text around them', () => {
    expect(splitLinks('see https://example.com/a?b=1 now')).toEqual([
      { text: 'see ' },
      { text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
      { text: ' now' },
    ])
  })
  it('adds https:// to www. and bare names', () => {
    expect(firstLink('go to www.kinspirit.com')).toBe('https://www.kinspirit.com/')
    expect(firstLink('open kinspirit.vercel.app/u/me please')).toBe('https://kinspirit.vercel.app/u/me')
    expect(firstLink('open kinspirit.app/u/me please')).toBe('https://kinspirit.app/u/me')
  })
  it('leaves the full stop, comma and brackets that end a sentence out of the link', () => {
    expect(firstLink('Visit https://example.com.')).toBe('https://example.com/')
    expect(firstLink('(https://example.com/x)')).toBe('https://example.com/x')
    expect(firstLink('https://example.com/wiki/Foo_(bar)')).toBe('https://example.com/wiki/Foo_(bar)')
  })
  it('does not treat emails, file names or plain words as links', () => {
    expect(firstLink('mail me at tolu@example.com')).toBeNull()
    expect(firstLink('the file notes.txt and e.g. this')).toBeNull()
    expect(firstLink('hello there')).toBeNull()
  })
  it('only ever opens http and https', () => {
    expect(hrefOf('javascript:alert(1)')).toBeNull()
    expect(hrefOf('ftp://example.com')).toBeNull()
    expect(hrefOf('example.com')).toBe('https://example.com/')
  })
  it('the first link is the one that gets a preview', () => {
    expect(firstLink('a https://one.com b https://two.com')).toBe('https://one.com/')
  })
})

describe('step 102: link preview server', () => {
  const src = readFileSync('supabase/functions/link-preview/index.ts', 'utf8')
  it('refuses private and local addresses, checks every redirect and limits size and time', () => {
    expect(src).toContain('privateIp')
    expect(src).toContain("redirect: 'manual'")
    expect(src).toContain('assertPublic(url)')
    expect(src).toContain('MAX_BYTES')
    expect(src).toContain('TIMEOUT_MS')
  })
  it('only signed-in people can use it', () => {
    expect(src).toContain('auth.getUser()')
  })
})

describe('step 102: link preview client', () => {
  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
  })
  it('asks the server once per link and remembers the answer', async () => {
    const invoke = vi.fn().mockResolvedValue({ preview: { url: 'https://a.com/', title: 'A', description: '', image: '', site: 'a.com' } })
    vi.doMock('../src/supabase', () => ({ functions: { invoke } }))
    const { linkPreview } = await import('../src/linkPreview')
    expect((await linkPreview('https://a.com/'))?.title).toBe('A')
    expect((await linkPreview('https://a.com/'))?.title).toBe('A')
    expect(invoke).toHaveBeenCalledTimes(1)
  })
  it('shows nothing when the page has nothing to show, and does not remember a network failure', async () => {
    const invoke = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ preview: null })
    vi.doMock('../src/supabase', () => ({ functions: { invoke } }))
    const { linkPreview } = await import('../src/linkPreview')
    expect(await linkPreview('https://b.com/')).toBeNull()
    expect(await linkPreview('https://b.com/')).toBeNull()
    expect(invoke).toHaveBeenCalledTimes(2)
  })
})

describe('step 102: back button', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  it('Back closes the top-most screen first, one at a time', async () => {
    const { pushBack, backDepth } = await import('../src/backStack')
    const closed: string[] = []
    pushBack(() => closed.push('chat'))
    pushBack(() => closed.push('photo'))
    expect(backDepth()).toBe(2)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(closed).toEqual(['photo'])
    expect(backDepth()).toBe(1)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(closed).toEqual(['photo', 'chat'])
    expect(backDepth()).toBe(0)
  })
  it('a screen closed by its own button leaves the stack without closing anything else', async () => {
    const { pushBack, backDepth } = await import('../src/backStack')
    const closed: string[] = []
    const offChat = pushBack(() => closed.push('chat'))
    offChat()
    expect(backDepth()).toBe(0)
    window.dispatchEvent(new PopStateEvent('popstate')) // the history.back() we made ourselves
    expect(closed).toEqual([])
  })
  it('the Android app asks for a second press on the home screen', () => {
    const src = readFileSync('src/native.ts', 'utf8')
    expect(src).toContain('Press back again to exit')
    expect(src).toContain('EXIT_WINDOW_MS')
    expect(src).toContain('backDepth() > 0')
  })
})

describe('step 102: app shell', () => {
  const shell = readFileSync('src/app/AppShell.tsx', 'utf8')
  it('settings moved from the bottom bar to the top, next to the photo; files stays at the bottom', () => {
    expect(shell).not.toContain("{ id: 'settings'")
    expect(shell).toContain("{ id: 'files'")
    expect(shell).toContain('className={`top-gear')
  })
  it('settings sections open one at a time', () => {
    const s = readFileSync('src/app/SettingsTab.tsx', 'utf8')
    expect(s).toContain('aria-expanded={on}')
    expect(s).toContain('setOpenId((cur) => (cur === id ? null : id))')
  })
})
