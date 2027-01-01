// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.resetModules()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function load(latest: number) {
  vi.doMock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true }, registerPlugin: () => ({}) }))
  vi.doMock('@capacitor/app', () => ({ App: { getInfo: async () => ({ build: '50', version: '1.50' }) } }))
  vi.doMock('../src/nativeUpdate', () => ({ latestBuild: async () => latest }))
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false }))) // GitHub refuses: too many requests
  return await import('../src/appUpdate')
}

describe('checking for updates when GitHub refuses the list', () => {
  it('still finds a newer build', async () => {
    const u = await load(51)
    const r = await u.checkForUpdate(true)
    expect(r.ok).toBe(true)
    expect(r.decision.kind).toBe('soft')
  })
  it('does not claim to be up to date from an old saved list', async () => {
    localStorage.setItem('kinspirit.releases', JSON.stringify({ at: 0, releases: [] }))
    const u = await load(0)
    expect((await u.checkForUpdate(true)).ok).toBe(false)
  })
})
