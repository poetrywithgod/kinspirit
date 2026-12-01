import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('Android package readiness', () => {
  it('serves a valid assetlinks.json (empty until the signing fingerprint is added)', () => {
    const links = JSON.parse(readFileSync('public/.well-known/assetlinks.json', 'utf8'))
    expect(Array.isArray(links)).toBe(true)
    for (const l of links) {
      expect(l.relation).toContain('delegate_permission/common.handle_all_urls')
      expect(l.target.namespace).toBe('android_app')
      expect(l.target.sha256_cert_fingerprints.length).toBeGreaterThan(0)
    }
  })
  it('sends assetlinks.json as JSON on Vercel', () => {
    const v = JSON.parse(readFileSync('vercel.json', 'utf8'))
    expect(JSON.stringify(v.headers)).toContain('application/json')
  })
  it('has the manifest fields the Play Store package needs', () => {
    const cfg = readFileSync('vite.config.ts', 'utf8')
    for (const k of ["id: '/'", "scope: '/'", "orientation: 'portrait'", "display: 'standalone'", "purpose: 'maskable'"]) expect(cfg).toContain(k)
  })
})
