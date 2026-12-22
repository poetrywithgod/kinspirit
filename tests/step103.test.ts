import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LATEST_APK_URL } from '../src/appUpdate'

describe('step 103: install the Android app from the website', () => {
  const settings = readFileSync('src/app/SettingsTab.tsx', 'utf8')
  it('Settings has a download button that always points at the newest APK', () => {
    expect(LATEST_APK_URL).toBe('https://github.com/poetrywithgod/kinspirit/releases/latest/download/kinspirit.apk')
    expect(settings).toContain('href={LATEST_APK_URL}')
    expect(settings).toContain('Download the Android app')
  })
  it('only the website shows it, not the installed app', () => {
    expect(settings).toContain('{!isNative() && (')
  })
})
