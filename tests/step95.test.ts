// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  FORCE_BEHIND,
  INVITE_QUIET_DAYS,
  NAG_DAYS,
  WHATS_NEW,
  decide,
  fetchReleases,
  hideInvite,
  inviteHidden,
  parseReleases,
  parseWhatsNew,
  shouldShowWhatsNew,
  wantsApkInvite,
  type Release,
} from '../src/appUpdate'

const DAY = 86_400_000
const rel = (code: number): Release => ({ code, name: `Update ${code}`, items: [], apkUrl: `https://github.com/poetrywithgod/kinspirit/releases/download/v${code}/kinspirit.apk` })
const gh = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  body: JSON.stringify({ title: 'Step X', items: ['One', ' ', 'Two'] }),
  assets: [{ name: 'kinspirit.apk', browser_download_url: `https://github.com/poetrywithgod/kinspirit/releases/download/${tag}/kinspirit.apk` }],
  ...extra,
})

beforeEach(() => localStorage.clear())

describe('reading the release list', () => {
  it('keeps our APK releases, newest first, with their notes', () => {
    const out = parseReleases([gh('v7'), gh('v9'), gh('v8')])
    expect(out.map((r) => r.code)).toEqual([9, 8, 7])
    expect(out[0].name).toBe('Step X')
    expect(out[0].items).toEqual(['One', 'Two'])
  })
  it('skips drafts, other tags, missing APKs and downloads from other places', () => {
    const noApk = { ...gh('v5'), assets: [] }
    const elsewhere = gh('v6', { assets: [{ name: 'kinspirit.apk', browser_download_url: 'https://evil.example/kinspirit.apk' }] })
    expect(parseReleases([gh('v1', { draft: true }), gh('v2', { prerelease: true }), gh('beta'), noApk, elsewhere])).toEqual([])
    expect(parseReleases('nope')).toEqual([])
  })
  it('still lists a release whose notes are not JSON', () => {
    const out = parseReleases([gh('v4', { body: 'plain text' })])
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual([])
  })
})

describe('what to show', () => {
  const now = 1_000_000_000_000
  it('shows nothing when the app is up to date, or nothing is known', () => {
    expect(decide(5, [rel(5), rel(4)], null, now).decision.kind).toBe('none')
    expect(decide(0, [rel(5)], null, now).decision.kind).toBe('none')
    expect(decide(5, [], null, now).decision.kind).toBe('none')
  })
  it('offers the update and remembers the day it was first seen', () => {
    const r = decide(5, [rel(6), rel(5)], null, now)
    expect(r.decision).toMatchObject({ kind: 'soft', behind: 1 })
    expect(r.state).toEqual({ code: 6, firstSeen: now })
  })
  it('keeps offering it at every login for 14 days, then stops', () => {
    const state = { code: 6, firstSeen: now }
    expect(decide(5, [rel(6)], state, now + 1 * DAY).decision.kind).toBe('soft')
    expect(decide(5, [rel(6)], state, now + NAG_DAYS * DAY).decision.kind).toBe('soft')
    expect(decide(5, [rel(6)], state, now + NAG_DAYS * DAY + 1).decision.kind).toBe('none')
  })
  it('starts a fresh 14 days when a newer update comes out', () => {
    const state = { code: 6, firstSeen: now }
    const r = decide(5, [rel(7), rel(6)], state, now + 20 * DAY)
    expect(r.decision.kind).toBe('soft')
    expect(r.state).toEqual({ code: 7, firstSeen: now + 20 * DAY })
  })
  it('"Check for updates" always offers it, even after the 14 days', () => {
    const state = { code: 6, firstSeen: now }
    expect(decide(5, [rel(6)], state, now + 40 * DAY, true).decision.kind).toBe('soft')
  })
  it('switches the old version off when it is 3 updates behind', () => {
    expect(FORCE_BEHIND).toBe(3)
    expect(decide(5, [rel(7), rel(6), rel(5)], null, now).decision.kind).toBe('soft')
    const r = decide(5, [rel(8), rel(7), rel(6), rel(5)], null, now)
    expect(r.decision).toMatchObject({ kind: 'force', behind: 3 })
    // being forced does not depend on the 14 days
    expect(decide(5, [rel(9), rel(8), rel(7), rel(6)], { code: 9, firstSeen: now - 99 * DAY }, now).decision.kind).toBe('force')
  })
  it('forgets the reminder once the app is up to date', () => {
    expect(decide(6, [rel(6)], { code: 6, firstSeen: now }, now).state).toBeNull()
  })
})

describe('release list download', () => {
  const ok = (body: unknown) => (() => Promise.resolve({ ok: true, json: () => Promise.resolve(body) })) as unknown as typeof fetch
  it('reads it, and reuses the saved copy for 30 minutes', async () => {
    const first = await fetchReleases(ok([gh('v3')]), 1000)
    expect(first?.map((r) => r.code)).toEqual([3])
    const boom = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch
    expect((await fetchReleases(boom, 1000 + 10 * 60_000))?.map((r) => r.code)).toEqual([3])
  })
  it('falls back to the old copy when offline, and to null when there is none', async () => {
    const boom = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch
    expect(await fetchReleases(boom, 5000)).toBeNull()
    await fetchReleases(ok([gh('v3')]), 1000)
    expect((await fetchReleases(boom, 1000 + 5 * 3600_000))?.map((r) => r.code)).toEqual([3])
  })
  it('does not trust an error answer from GitHub', async () => {
    const limited = (() => Promise.resolve({ ok: false, json: () => Promise.resolve({}) })) as unknown as typeof fetch
    expect(await fetchReleases(limited, 1000)).toBeNull()
  })
})

describe("what's new list", () => {
  it('reads the notes packed into this app', () => {
    expect(WHATS_NEW?.id).toBeTruthy()
    expect(WHATS_NEW?.items.length).toBeGreaterThan(0)
  })
  it('is shown once per update', () => {
    const w = parseWhatsNew('{"id":"96","items":["A"]}')
    expect(w?.title).toBe("What's new")
    expect(shouldShowWhatsNew(w, null)).toBe(true)
    expect(shouldShowWhatsNew(w, '95')).toBe(true)
    expect(shouldShowWhatsNew(w, '96')).toBe(false)
  })
  it('shows nothing for empty or broken notes', () => {
    expect(parseWhatsNew('{"id":"96","items":[]}')).toBeNull()
    expect(parseWhatsNew('oops')).toBeNull()
    expect(shouldShowWhatsNew(null, null)).toBe(false)
  })
})

describe('inviting Android web visitors to the app', () => {
  it('only asks Android phones that are not already in the app', () => {
    expect(wantsApkInvite('Mozilla/5.0 (Linux; Android 13) Chrome/120', false)).toBe(true)
    expect(wantsApkInvite('Mozilla/5.0 (Linux; Android 13) Chrome/120', true)).toBe(false)
    expect(wantsApkInvite('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', false)).toBe(false)
    expect(wantsApkInvite('Mozilla/5.0 (Windows NT 10.0)', false)).toBe(false)
  })
  it('stays quiet for a week after "not now"', () => {
    expect(inviteHidden(1000)).toBe(false)
    hideInvite(1000)
    expect(inviteHidden(1000 + (INVITE_QUIET_DAYS - 1) * DAY)).toBe(true)
    expect(inviteHidden(1000 + (INVITE_QUIET_DAYS + 1) * DAY)).toBe(false)
  })
})
