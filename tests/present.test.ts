import { describe, expect, it } from 'vitest'
import { fitRect, stepIndex } from '../src/present'

describe('slides', () => {
  it('fits a wide picture without cropping', () => {
    expect(fitRect(2560, 1440)).toEqual({ x: 0, y: 0, w: 1280, h: 720 })
  })
  it('centres a tall phone photo with bars on the sides', () => {
    const r = fitRect(1080, 1920)
    expect(r.h).toBe(720)
    expect(r.w).toBe(405)
    expect(r.x).toBe(Math.round((1280 - 405) / 2))
  })
  it('ignores an empty picture', () => {
    expect(fitRect(0, 0)).toEqual({ x: 0, y: 0, w: 0, h: 0 })
  })
  it('stops at the first and last slide', () => {
    expect(stepIndex(0, -1, 3)).toBe(0)
    expect(stepIndex(1, 1, 3)).toBe(2)
    expect(stepIndex(2, 1, 3)).toBe(2)
  })
})
