// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyFormat, parseMessage, plainText } from '../src/format'
import { intentUrl, ownLinkPath, shouldOfferApp } from '../src/appLinks'
import { captureCall, pendingCall } from '../src/invite'

const code = 'a'.repeat(24)

describe('message formatting', () => {
  it('reads bold, italic, underline, strike and quotes', () => {
    const [b] = parseMessage('*a* _b_ __c__ ~d~')
    expect(b.children.filter((n) => 'mark' in n).map((n) => ('mark' in n ? n.mark : ''))).toEqual(['b', 'i', 'u', 's'])
    expect(parseMessage('> amen\nyes').map((x) => x.quote)).toEqual([true, false])
    expect(plainText('> *amen*\n_yes_')).toBe('amen\nyes')
  })
  it('leaves ordinary text and web addresses alone', () => {
    for (const t of ['file_name_here', '2*3*4', 'a * b * c', '~', '** ', 'see https://x.com/a_b_c today']) expect(plainText(t)).toBe(t)
  })
  it('adds and removes a format on the selection', () => {
    const on = applyFormat('say amen now', 4, 8, 'b')
    expect(on.text).toBe('say *amen* now')
    expect(applyFormat(on.text, on.from, on.to, 'b').text).toBe('say amen now')
    expect(applyFormat('one\ntwo', 0, 7, 'quote').text).toBe('> one\n> two')
  })
})

describe('Kinspirit links', () => {
  it('knows its own links only', () => {
    expect(ownLinkPath(`https://kinspirit.vercel.app/c/${code}`)).toBe(`/c/${code}`)
    expect(ownLinkPath(`https://evil.example/c/${code}`)).toBeNull()
    expect(ownLinkPath('https://kinspirit.vercel.app/')).toBeNull()
  })
  it('hands a link to the app from an Android browser, but not twice', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 14)'
    expect(shouldOfferApp(`/c/${code}`, '', ua)).toBe(true)
    expect(shouldOfferApp(`/c/${code}`, '?web=1', ua)).toBe(false)
    expect(shouldOfferApp(`/c/${code}`, '', 'iPhone')).toBe(false)
    expect(intentUrl(`/c/${code}`)).toContain('package=com.kinspirit.app')
  })
  it('can capture a link without reloading the page', () => {
    captureCall(`/c/${code}`)
    expect(pendingCall()).toBe(code)
  })
  it('is declared to Android and to the website', () => {
    expect(readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8')).toContain('android:autoVerify="true"')
    expect(JSON.parse(readFileSync('public/.well-known/assetlinks.json', 'utf8'))[0].target.package_name).toBe('com.kinspirit.app')
  })
})
