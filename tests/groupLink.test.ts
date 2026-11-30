import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureGroup, clearPendingGroup, groupCodeFrom, groupLink, pendingGroup, shareGroup } from '../src/invite'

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

describe('group links', () => {
  it('builds and reads the link', () => {
    expect(groupLink(CODE)).toBe(`https://kinspirit.vercel.app/g/${CODE}`)
    expect(groupCodeFrom(`/g/${CODE}`)).toBe(CODE)
    expect(groupCodeFrom(`/g/${CODE}/`)).toBe(CODE)
    expect(groupCodeFrom(`/g/${CODE.toUpperCase()}`)).toBe(CODE)
  })
  it('ignores anything that is not a group link', () => {
    expect(groupCodeFrom('/g/short')).toBeNull()
    expect(groupCodeFrom(`/x/${CODE}`)).toBeNull()
    expect(groupCodeFrom(`/g/${CODE}zz`)).toBeNull()
    expect(groupCodeFrom('/')).toBeNull()
  })
  it('remembers the group until it is used, so signing up does not lose it', () => {
    const { replace } = stubBrowser(`/g/${CODE}`)
    captureGroup()
    expect(pendingGroup()).toBe(CODE)
    expect(replace).toHaveBeenCalledWith(null, '', '/')
    clearPendingGroup()
    expect(pendingGroup()).toBeNull()
  })
  it('does nothing on other pages', () => {
    stubBrowser('/')
    captureGroup()
    expect(pendingGroup()).toBeNull()
  })
  it('shares with the phone menu, or copies the link when there is none', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share })
    expect(await shareGroup('Team', CODE)).toBe('shared')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: groupLink(CODE) }))
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await shareGroup('Team', CODE)).toBe('copied')
    expect(writeText).toHaveBeenCalledWith(groupLink(CODE))
  })
})
