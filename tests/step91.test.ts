import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpc, rpcPublic } = vi.hoisted(() => ({ rpc: vi.fn(), rpcPublic: vi.fn() }))
vi.mock('../src/supabase', async () => {
  const actual = await vi.importActual<typeof import('../src/supabase')>('../src/supabase')
  return { ...actual, db: { ...actual.db, rpc, rpcPublic } }
})

import { ApiError } from '../src/supabase'
import { adminListUsers, daysUntil, minutesText, percentUsed, USERS_PAGE } from '../src/admin'
import { isWaitlistPath, joinWaitlist, waitlistCount, waitlistProblem } from '../src/waitlist'

const form = { name: 'Ada Obi', email: ' Ada@Example.com ', phone: '', country: '', device: 'iphone' as const }

beforeEach(() => {
  rpc.mockReset()
  rpcPublic.mockReset()
})

describe('waitlist form', () => {
  it('asks for a name and a real-looking email', () => {
    expect(waitlistProblem({ ...form, name: ' ' })).toMatch(/name/i)
    expect(waitlistProblem({ ...form, email: 'nope' })).toMatch(/email/i)
    expect(waitlistProblem(form)).toBe('')
  })
  it('joins without a log-in, with a tidy lower-case email', async () => {
    rpcPublic.mockResolvedValue('ok')
    expect(await joinWaitlist(form, 'whatsapp')).toBe('ok')
    expect(rpcPublic).toHaveBeenCalledWith('join_waitlist', expect.objectContaining({ p_email: 'ada@example.com', p_device: 'iphone', p_phone: null, p_source: 'whatsapp' }))
    expect(rpc).not.toHaveBeenCalled()
  })
  it('says so when the email was already on the list', async () => {
    rpcPublic.mockResolvedValue('already')
    expect(await joinWaitlist(form)).toBe('already')
  })
  it('does not call the server for a bad form', async () => {
    await expect(joinWaitlist({ ...form, email: 'x' })).rejects.toBeInstanceOf(ApiError)
    expect(rpcPublic).not.toHaveBeenCalled()
  })
  it('only shows the head count once it is worth showing', async () => {
    rpcPublic.mockResolvedValueOnce(7)
    expect(await waitlistCount()).toBeNull()
    rpcPublic.mockResolvedValueOnce(120)
    expect(await waitlistCount()).toBe(120)
    rpcPublic.mockRejectedValueOnce(new Error('x'))
    expect(await waitlistCount()).toBeNull()
  })
  it('recognises the page address', () => {
    expect(isWaitlistPath('/waitlist')).toBe(true)
    expect(isWaitlistPath('/waitlist/')).toBe(true)
    expect(isWaitlistPath('/join')).toBe(true)
    expect(isWaitlistPath('/u/ada')).toBe(false)
    expect(isWaitlistPath('/')).toBe(false)
  })
})

describe('admin: everyone by default and the LiveKit meter', () => {
  it('lists all users with no search word, a page at a time', async () => {
    rpc.mockResolvedValue({ total: 0, rows: [] })
    await adminListUsers('  ', 0)
    expect(rpc).toHaveBeenCalledWith('admin_list_users', { p_q: null, p_limit: USERS_PAGE, p_offset: 0 })
    await adminListUsers('@ada', 50)
    expect(rpc).toHaveBeenLastCalledWith('admin_list_users', { p_q: '@ada', p_limit: USERS_PAGE, p_offset: 50 })
  })
  it('works out the share of the plan used', () => {
    expect(percentUsed({ used: 1250, limit: 5000 })).toBe(25)
    expect(percentUsed({ used: 9000, limit: 5000 })).toBe(100)
    expect(percentUsed({ used: 5, limit: 0 })).toBe(0)
    expect(minutesText(1234.4)).toBe('1,234 min')
  })
  it('counts the days until the plan resets', () => {
    expect(daysUntil('2027-01-01', new Date('2026-12-14T10:00:00Z'))).toBe(18)
    expect(daysUntil('2027-01-01', new Date('2027-01-05T00:00:00Z'))).toBe(0)
  })
})
