// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const spoken: string[] = []
vi.mock('@capacitor-community/text-to-speech', () => ({
  QueueStrategy: { Flush: 0 },
  TextToSpeech: {
    getSupportedVoices: async () => ({ voices: [{ voiceURI: 'v', lang: 'en-US', localService: true }] }),
    speak: ({ text }: { text: string }) => (spoken.push(text), new Promise(() => undefined)), // keeps "talking"
    stop: async () => undefined,
  },
}))

import { hideMedia, mediaAction, registerMedia, showMedia } from '../src/mediaControls'
import { listenSnapshot, startReading, stopReading, type ListenSource } from '../src/listenStore'
import { refuse } from '../src/shelf'

const tick = () => new Promise((r) => setTimeout(r, 20))
const handlers = () => ({ play: vi.fn(), pause: vi.fn(), next: vi.fn(), prev: vi.fn(), stop: vi.fn() })

describe('reading aloud outside the reader screen', () => {
  const released = vi.fn()
  const source = (key: string): ListenSource => ({
    key,
    name: `${key}.pdf`,
    type: 'application/pdf',
    getBlob: async () => null,
    save: () => undefined,
    pages: 1,
    retain: () => () => released(key),
    text: { paras: async () => [{ i: 0, text: 'One.', box: { x: 0, y: 0, w: 1, h: 0.1 } }, { i: 1, text: 'Two.', box: { x: 0, y: 0.2, w: 1, h: 0.1 } }] } as unknown as ListenSource['text'],
  })
  beforeEach(() => {
    spoken.length = 0
    released.mockClear()
    HTMLMediaElement.prototype.play = async () => undefined
    HTMLMediaElement.prototype.pause = () => undefined
  })

  it('keeps reading, answers the notification buttons, and lets the file go only when stopped', async () => {
    startReading(source('a'), { page: 1, i: 0 })
    await tick()
    expect(spoken.at(-1)).toBe('One.')
    expect(released).not.toHaveBeenCalled()
    mediaAction('next')
    await tick()
    expect(spoken.at(-1)).toBe('Two.')
    mediaAction('pause')
    await tick()
    expect(listenSnapshot().rs.status).toBe('paused')
    mediaAction('stop')
    expect(listenSnapshot().doc).toBeNull()
    expect(released).toHaveBeenCalledWith('a')
  })

  it('starting another file lets the first one go', async () => {
    startReading(source('a'), { page: 1, i: 0 })
    startReading(source('b'), { page: 1, i: 0 })
    expect(released).toHaveBeenCalledWith('a')
    expect(listenSnapshot().doc?.key).toBe('b')
    stopReading()
  })
})

describe('media controls', () => {
  it('the thing that starts playing takes the buttons and pauses the other', () => {
    const audio = handlers()
    const read = handlers()
    registerMedia('audio', audio)
    registerMedia('read', read)
    showMedia('audio', { title: 'song', subtitle: '', playing: true })
    mediaAction('next')
    expect(audio.next).toHaveBeenCalled()
    showMedia('read', { title: 'book', subtitle: '', playing: true })
    expect(audio.pause).toHaveBeenCalled()
    showMedia('audio', { title: 'song', subtitle: '', playing: false }) // paused: does not take over
    mediaAction('prev')
    expect(read.prev).toHaveBeenCalled()
    expect(audio.prev).not.toHaveBeenCalled()
    hideMedia('read')
  })
})

describe('library', () => {
  it('takes documents up to 25 MB only', () => {
    expect(refuse('a.pdf', 'application/pdf', 10)).toBeNull()
    expect(refuse('a.xls', '', 10)).toBeNull()
    expect(refuse('a.mp4', 'video/mp4', 10)).toMatch(/only documents/)
    expect(refuse('a.pdf', '', 26 * 1024 * 1024)).toMatch(/too big/)
  })
})

describe('moving the reading bar', () => {
  it('stays on screen, and tucks into a bubble when pushed past an edge', async () => {
    const { settle } = await import('../src/useDrag')
    expect(settle(8, 2000, 344, 60, 360, 740)).toEqual({ x: 8, y: 672, side: null })
    expect(settle(20, -50, 344, 60, 360, 740)).toEqual({ x: 8, y: 8, side: null })
    expect(settle(-100, 300, 344, 60, 360, 740).side).toBe('left')
    expect(settle(120, 300, 344, 60, 360, 740)).toEqual({ x: 294, y: 300, side: 'right' })
    expect(settle(20, 200, 58, 58, 360, 740)).toEqual({ x: 8, y: 200, side: 'left' })
  })
})
