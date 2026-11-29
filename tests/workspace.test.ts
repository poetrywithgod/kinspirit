import { describe, expect, it } from 'vitest'
import { canManage, canRemove, canSetRole } from '../src/workspace'

describe('workspace rules', () => {
  it('lets owners and admins manage, not members', () => {
    expect(canManage('owner')).toBe(true)
    expect(canManage('admin')).toBe(true)
    expect(canManage('member')).toBe(false)
    expect(canManage(null)).toBe(false)
  })
  it('lets admins remove members only', () => {
    expect(canRemove('admin', 'member')).toBe(true)
    expect(canRemove('admin', 'admin')).toBe(false)
    expect(canRemove('admin', 'owner')).toBe(false)
  })
  it('lets the owner remove anyone but themself', () => {
    expect(canRemove('owner', 'admin')).toBe(true)
    expect(canRemove('owner', 'member')).toBe(true)
    expect(canRemove('owner', 'owner')).toBe(false)
  })
  it('lets only the owner change roles', () => {
    expect(canSetRole('owner', 'member')).toBe(true)
    expect(canSetRole('admin', 'member')).toBe(false)
    expect(canSetRole('owner', 'owner')).toBe(false)
  })
})
