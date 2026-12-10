import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callCodeFrom, callLink, captureCall, clearPendingCall, pendingCall, shareCallLink } from '../src/invite'

const CODE = '0123456789abcdef01234567'

function stubBrowser(path: string) {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
  vi.stubGlobal('location', { pathname: path, origin: 'https://kinspirit.vercel.app', search: '' })
  const replace = vi.fn()
  vi.stubGlobal('history', { replaceState: replace })
  return { store, replace }
}

beforeEach(() => stubBrowser('/'))
afterEach(() => vi.unstubAllGlobals())

describe('call links', () => {
  it('builds the link and reads the code back', () => {
    expect(callLink(CODE)).toBe(`https://kinspirit.vercel.app/c/${CODE}`)
    expect(callCodeFrom(`/c/${CODE}`)).toBe(CODE)
    expect(callCodeFrom(`/c/${CODE.toUpperCase()}/`)).toBe(CODE)
  })

  it('ignores anything that is not a call code', () => {
    expect(callCodeFrom('/c/short')).toBeNull()
    expect(callCodeFrom(`/g/${CODE}`)).toBeNull()
    expect(callCodeFrom(`/c/${CODE}x`)).toBeNull()
    expect(callCodeFrom(`/c/../${CODE}`)).toBeNull()
  })

  it('remembers the code from the address, tidies the address, and forgets it when told', () => {
    const { replace } = stubBrowser(`/c/${CODE}`)
    captureCall()
    expect(pendingCall()).toBe(CODE)
    expect(replace).toHaveBeenCalledWith(null, '', '/')
    clearPendingCall()
    expect(pendingCall()).toBeNull()
  })

  it('does not trust a bad value left in storage', () => {
    const { store } = stubBrowser('/')
    store.set('kinspirit.calllink', '<script>')
    expect(pendingCall()).toBeNull()
  })

  it('copies just the link, or shares a sentence with it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText }, share })
    expect(await shareCallLink('Team', CODE, 'copy')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith(callLink(CODE))
    expect(await shareCallLink('Team', CODE, 'share')).toBe('shared')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: callLink(CODE), text: expect.stringContaining(callLink(CODE)) }))
  })

  it('copies when there is no share menu, and says so when nothing works', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await shareCallLink('', CODE, 'share')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(callLink(CODE)))
    vi.stubGlobal('navigator', {})
    expect(await shareCallLink('', CODE, 'copy')).toBe('failed')
  })

  it('does not copy when the share menu is closed on purpose', async () => {
    const writeText = vi.fn()
    vi.stubGlobal('navigator', { clipboard: { writeText }, share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' })) })
    expect(await shareCallLink('', CODE, 'share')).toBe('failed')
    expect(writeText).not.toHaveBeenCalled()
  })
})
