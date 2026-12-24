// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { newerVersionLive } from '../src/updateNotice'

const reply = (body: unknown, ok = true) => vi.fn().mockResolvedValue({ ok, json: async () => body }) as unknown as typeof fetch

describe('step 104: the website finds out about new versions', () => {
  it('says a newer version is live when /version.json differs from the running one', async () => {
    expect(await newerVersionLive(reply({ v: '2026-12-23T01:00:00.000Z' }), '2026-12-22T10:00:00.000Z')).toBe(true)
  })
  it('says nothing is new when the versions match', async () => {
    expect(await newerVersionLive(reply({ v: 'same' }), 'same')).toBe(false)
  })
  it('stays quiet when it cannot find out (offline, missing file, odd answer, unknown running version)', async () => {
    expect(await newerVersionLive(vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch, 'a')).toBeNull()
    expect(await newerVersionLive(reply({}, false), 'a')).toBeNull()
    expect(await newerVersionLive(reply({ nope: 1 }), 'a')).toBeNull()
    expect(await newerVersionLive(reply({ v: 'b' }), '')).toBeNull()
  })
  it('reads the file fresh each time, never from the browser cache', async () => {
    const f = reply({ v: 'a' })
    await newerVersionLive(f, 'a')
    expect(vi.mocked(f).mock.calls[0]![1]).toEqual({ cache: 'no-store' })
  })
})

describe('step 104: the build and the host', () => {
  it('every build writes /version.json from the same time stamp the app is built with', () => {
    const cfg = readFileSync('vite.config.ts', 'utf8')
    expect(cfg).toContain("fileName: 'version.json'")
    expect(cfg).toContain('__BUILD_TIME__: JSON.stringify(BUILD_TIME)')
  })
  it('the files that announce a new version are never cached', () => {
    const v = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { value: string }[] }[] }
    const h = v.headers.find((x) => x.source.includes('sw.js') && x.source.includes('version.json'))
    expect(h?.headers[0]!.value).toContain('no-cache')
  })
  it('Settings on the website has a button that gets the latest version', () => {
    const s = readFileSync('src/app/SettingsTab.tsx', 'utf8')
    expect(s).toContain('Get the latest version')
    expect(s).toContain('refreshToLatest')
  })
})
