import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpc, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }))
vi.mock('../src/supabase', async () => {
  const actual = await vi.importActual<typeof import('../src/supabase')>('../src/supabase')
  return { ...actual, db: { ...actual.db, rpc }, functions: { ...actual.functions, invoke } }
})

import { ApiError } from '../src/supabase'
import { actionsFor, adminAct, adminRole, myStatus, untilText } from '../src/admin'

beforeEach(() => {
  rpc.mockReset()
  invoke.mockReset()
})

describe('actionsFor', () => {
  it('lets a moderator warn and suspend, but never ban or lift', () => {
    expect(actionsFor('moderator', 'ok', true)).toEqual(['dismiss', 'warn', 'suspend'])
    expect(actionsFor('moderator', 'suspended', false)).toEqual(['warn', 'suspend'])
    expect(actionsFor('moderator', 'banned', false)).toEqual([])
  })
  it('lets an owner ban, and lift only when there is something to lift', () => {
    expect(actionsFor('owner', 'ok', false)).toEqual(['warn', 'suspend', 'ban'])
    expect(actionsFor('owner', 'suspended', false)).toEqual(['warn', 'suspend', 'ban', 'lift'])
    expect(actionsFor('owner', 'banned', false)).toEqual(['lift'])
  })
})

describe('untilText', () => {
  it('is empty for missing or broken dates', () => {
    expect(untilText(null)).toBe('')
    expect(untilText('not a date')).toBe('')
  })
  it('gives text for a real date', () => {
    expect(untilText('2030-01-05T10:00:00Z').length).toBeGreaterThan(3)
  })
})

describe('adminRole', () => {
  it('returns the role for admins', async () => {
    rpc.mockResolvedValue('owner')
    expect(await adminRole()).toBe('owner')
    rpc.mockResolvedValue('moderator')
    expect(await adminRole()).toBe('moderator')
  })
  it('is null for everyone else, and when the call fails', async () => {
    rpc.mockResolvedValue(null)
    expect(await adminRole()).toBeNull()
    rpc.mockResolvedValue('hacker')
    expect(await adminRole()).toBeNull()
    rpc.mockRejectedValue(new Error('offline'))
    expect(await adminRole()).toBeNull()
  })
})

describe('myStatus', () => {
  it('passes the state through', async () => {
    rpc.mockResolvedValue({ state: 'suspended', reason: 'spam', until: '2030-01-01T00:00:00Z' })
    expect((await myStatus()).state).toBe('suspended')
  })
  it('never locks anyone out on a failed or odd answer', async () => {
    rpc.mockRejectedValue(new Error('offline'))
    expect(await myStatus()).toEqual({ state: 'ok' })
    rpc.mockResolvedValue({ state: 'weird' })
    expect(await myStatus()).toEqual({ state: 'ok' })
    rpc.mockResolvedValue(null)
    expect(await myStatus()).toEqual({ state: 'ok' })
  })
})

describe('adminAct', () => {
  it('sends the action to the admin function and returns any warning', async () => {
    invoke.mockResolvedValue({ ok: true, warning: 'login not blocked' })
    const r = await adminAct({ act: 'suspend', target: 'u1', reason: 'spam', hours: 24, rid: 'r1' })
    expect(invoke).toHaveBeenCalledWith('admin-action', { act: 'suspend', target: 'u1', reason: 'spam', hours: 24, rid: 'r1' })
    expect(r.warning).toBe('login not blocked')
  })
  it('explains a missing function in plain words', async () => {
    invoke.mockRejectedValue(new ApiError('calls_not_ready', 'x'))
    await expect(adminAct({ act: 'ban', target: 'u1', reason: 'abuse' })).rejects.toMatchObject({ code: 'admin_not_ready' })
  })
  it('passes other errors (like "owner only") through', async () => {
    invoke.mockRejectedValue(new ApiError('bad', 'Only the owner can ban someone or lift a ban.'))
    await expect(adminAct({ act: 'ban', target: 'u1', reason: 'abuse' })).rejects.toThrow(/owner/)
  })
})
