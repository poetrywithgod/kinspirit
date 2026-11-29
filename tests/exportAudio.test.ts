import { afterEach, describe, expect, it, vi } from 'vitest'
import { audioAsMessage, canShareAudio, safeName } from '../src/exportAudio'
import { previewOf } from '../src/forwardMedia'

const meta = { id: 'rec-1', name: 'Call recording – Team.mp3', from: 'you', conversation_id: 'c1', size: 10, duration: 61, added_at: 1_700_000_000_000 }

afterEach(() => vi.unstubAllGlobals())

describe('exporting saved audio', () => {
  it('cleans file names for Windows and phones', () => {
    expect(safeName('a/b:c*?.mp3')).toBe('a-b-c--.mp3')
    expect(safeName('  ')).toBe('recording')
    expect(safeName('Call recording – Team.mp3')).toBe('Call recording - Team.mp3')
  })
  it('lets a saved recording be forwarded like an audio message', () => {
    const m = audioAsMessage(meta)
    expect(m.kind).toBe('audio')
    expect(m.id).toBe('rec-1')
    expect(m.file_name).toBe(meta.name)
    expect(previewOf(m)).toContain('Call recording')
  })
  it('knows when the phone cannot share to other apps', () => {
    vi.stubGlobal('navigator', {})
    expect(canShareAudio()).toBe(false)
  })
  it('asks the phone whether it can share this file', () => {
    const f = new File(['x'], 'a.mp3', { type: 'audio/mpeg' })
    vi.stubGlobal('navigator', { share: () => Promise.resolve(), canShare: () => false })
    expect(canShareAudio(f)).toBe(false)
    vi.stubGlobal('navigator', { share: () => Promise.resolve(), canShare: () => true })
    expect(canShareAudio(f)).toBe(true)
  })
})
