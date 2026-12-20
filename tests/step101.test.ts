import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('step 101: no more silent white page', () => {
  const html = readFileSync('index.html', 'utf8')
  it('start-up page can clear the saved app and catches failed script loads', () => {
    expect(html).toContain('__kinClear')
    expect(html).toContain('Clear and reload')
    expect(html).toContain("}, true);") // capture-phase error listener
    expect(html).toContain('unhandledrejection')
  })
  it('gives up waiting after 12 seconds, not 45', () => {
    expect(html).toContain('}, 12000);')
    expect(html).not.toContain('45000')
  })
  it('missing /assets files are not answered with the app page', () => {
    const v = JSON.parse(readFileSync('vercel.json', 'utf8'))
    const re = new RegExp('^' + v.rewrites[0].source + '$')
    expect(re.test('/assets/index-abc.js')).toBe(false)
    expect(re.test('/chat/123')).toBe(true)
  })
  it('the app is wrapped in an error boundary', () => {
    expect(readFileSync('src/main.tsx', 'utf8')).toContain('<ErrorBoundary>')
  })
})
