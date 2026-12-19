// @vitest-environment jsdom
import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { LOGO_SHARE, qrFileName, qrLayout, qrModules, underLogo, type QrLayout } from '../src/qr'
import { ROUTE_LABEL, cleanRoutes } from '../src/nativeSpeaker'

const hex = (n: number) => 'a1b2c3d4e5f60718293a4b5c6d7e8f90'.repeat(2).slice(0, n)
const LINKS = {
  profile: 'https://kinspirit.vercel.app/u/abcdefghij_klmnopqrst',
  shortProfile: 'https://kinspirit.vercel.app/u/tom',
  group: `https://kinspirit.vercel.app/g/${hex(24)}`,
  meeting: 'https://kinspirit.vercel.app/m/123e4567-e89b-12d3-a456-426614174000',
  call: `https://kinspirit.vercel.app/c/${hex(24)}`,
}

/** Paints the code the way the card does (white page, dark squares, a disc in the middle) so a real QR reader can try it. */
function paint(l: QrLayout, disc: 'white' | 'photo') {
  const px = l.px
  const data = new Uint8ClampedArray(px * px * 4).fill(255)
  const dot = (x: number, y: number, v: number) => {
    const i = (y * px + x) * 4
    data[i] = data[i + 1] = data[i + 2] = v
  }
  for (let r = 0; r < l.count; r++) {
    for (let c = 0; c < l.count; c++) {
      if (!l.modules[r][c]) continue
      const x0 = (l.quiet + c) * l.cell
      const y0 = (l.quiet + r) * l.cell
      for (let y = 0; y < l.cell; y++) for (let x = 0; x < l.cell; x++) dot(x0 + x, y0 + y, 20)
    }
  }
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const d = Math.hypot(x + 0.5 - l.logo.cx, y + 0.5 - l.logo.cy)
      if (d <= l.logo.r) dot(x, y, 255)
      // a dark, busy "photo" inside the ring: the worst case for a reader
      if (disc === 'photo' && d <= l.logo.r * 0.86) dot(x, y, (Math.floor(x / 5) + Math.floor(y / 5)) % 2 ? 30 : 200)
    }
  }
  return { data, px }
}

describe('QR codes with a picture in the middle', () => {
  for (const [name, link] of Object.entries(LINKS)) {
    it(`${name} link: a phone camera still reads it`, () => {
      const l = qrLayout(link)
      for (const disc of ['white', 'photo'] as const) {
        const { data, px } = paint(l, disc)
        const got = jsQR(data, px, px)
        expect(got?.data).toBe(link)
      }
    })
  }

  it('hides only a small part of the code, well inside what level H can repair', () => {
    for (const link of Object.values(LINKS)) {
      const l = qrLayout(link)
      let hidden = 0
      for (let r = 0; r < l.count; r++) for (let c = 0; c < l.count; c++) if (underLogo(l, r, c)) hidden++
      expect(hidden / (l.count * l.count)).toBeLessThan(0.08)
    }
    expect(LOGO_SHARE).toBeLessThanOrEqual(0.25)
  })

  it('keeps the three corner markers clear of the middle picture', () => {
    for (const link of Object.values(LINKS)) {
      const l = qrLayout(link)
      for (const [r0, c0] of [[0, 0], [0, l.count - 7], [l.count - 7, 0]]) {
        for (let r = r0; r < r0 + 7; r++) for (let c = c0; c < c0 + 7; c++) expect(underLogo(l, r, c)).toBe(false)
      }
    }
  })

  it('uses whole-pixel squares, a 4-square border and a centred disc', () => {
    const l = qrLayout(LINKS.group)
    expect(l.px).toBe(l.cell * (l.count + 8))
    expect(l.px).toBeGreaterThanOrEqual(720)
    expect(l.logo.cx).toBe(l.px / 2)
    expect(l.logo.cy).toBe(l.px / 2)
    expect(qrModules(LINKS.group)).toEqual(l.modules)
  })

  it('names the saved picture with safe characters only', () => {
    expect(qrFileName('@victor_agi')).toBe('Kinspirit QR victor_agi.png')
    expect(qrFileName('Grace/Joy: "Youth" <group>?')).toBe('Kinspirit QR GraceJoy Youth group.png')
    expect(qrFileName('😀')).toBe('Kinspirit QR.png')
  })
})

describe('speaker chooser list', () => {
  it('keeps known outputs, once each, in a steady order', () => {
    const got = cleanRoutes([
      { id: 'bluetooth', active: false },
      { id: 'earpiece', active: true },
      { id: 'speaker' },
      { id: 'speaker', active: true },
      { id: 'satellite', active: true },
      null,
      'x',
    ])
    expect(got).toEqual([
      { id: 'speaker', active: false },
      { id: 'earpiece', active: true },
      { id: 'bluetooth', active: false },
    ])
  })
  it('copes with anything else', () => {
    expect(cleanRoutes(undefined)).toEqual([])
    expect(cleanRoutes({})).toEqual([])
  })
  it('has a label for every output', () => {
    expect(Object.keys(ROUTE_LABEL).sort()).toEqual(['bluetooth', 'earpiece', 'headset', 'speaker'])
  })
})
