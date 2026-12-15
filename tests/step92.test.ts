// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { clock } from '../src/nativeFiles'
import { isUpdate, watchForUpdate } from '../src/updateNotice'

describe('audio length text', () => {
  it('shows minutes and seconds', () => {
    expect(clock(225_000)).toBe('3:45')
    expect(clock(61_400)).toBe('1:01')
    expect(clock(0)).toBe('0:00')
    expect(clock(-5)).toBe('0:00')
  })
})

describe('update notice', () => {
  it('only counts as an update when an older version was already running', () => {
    expect(isUpdate(true)).toBe(true)
    expect(isUpdate(false)).toBe(false)
  })
  it('does nothing when the browser has no service worker', () => {
    const show = vi.fn()
    expect(() => watchForUpdate(show)).not.toThrow()
    expect(show).not.toHaveBeenCalled()
  })
})
