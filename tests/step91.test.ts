import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../src/supabase', async () => {
  const actual = await vi.importActual<typeof import('../src/supabase')>('../src/supabase')
  return { ...actual, db: { ...actual.db, rpc } }
})

import { adminListUsers, daysUntil, minutesText, percentUsed, USERS_PAGE } from '../src/admin'
import { WAITLIST_URL, isWaitlistPath } from '../src/waitlist'

beforeEach(() => {
  rpc.mockReset()
})

describe('waitlist address', () => {
  it('sends the old links on to the separate waitlist site', () => {
    expect(isWaitlistPath('/waitlist')).toBe(true)
    expect(isWaitlistPath('/waitlist/')).toBe(true)
    expect(isWaitlistPath('/join')).toBe(true)
    expect(isWaitlistPath('/u/ada')).toBe(false)
    expect(isWaitlistPath('/')).toBe(false)
  })
  it('points at a different address from the app', () => {
    expect(new URL(WAITLIST_URL).host).not.toBe('kinspirit.vercel.app')
  })
})

describe('admin: everyone by default and the call minutes meter', () => {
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
