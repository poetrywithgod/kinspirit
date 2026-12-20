// Reads a document aloud, paragraph by paragraph, and keeps going to the next page until it is stopped.
import type { Para } from './pdfText'
import { splitForSpeech, type TtsEngine, type Voice } from './tts'

export type Pos = { page: number; i: number }
export type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'
export type ReaderState = { status: Status; pos: Pos | null; rate: number; voice: Voice | undefined; error: string }

export type ReaderDeps = {
  engine: TtsEngine
  pages: number
  paras: (page: number) => Promise<Para[]>
  onState: (s: ReaderState) => void
  rate: number
  voice: Voice | undefined
  /** A voice that works offline, tried once if the chosen (online) voice fails. */
  fallbackVoice?: (current: Voice | undefined) => Voice | undefined
}

/** Pages in a row with no text before we give up (scanned pages hold only pictures). */
const MAX_EMPTY = 8

export const NO_TEXT = 'This PDF has no text that can be read aloud. It may be scanned pages, which are only pictures.'
export const NO_VOICE = 'The phone could not speak this. Check that it has a text-to-speech voice installed (Settings, then Text-to-speech) and that the volume is up.'

export function createReader(deps: ReaderDeps) {
  let token = 0
  let state: ReaderState = { status: 'idle', pos: null, rate: deps.rate, voice: deps.voice, error: '' }
  let chunk = 0
  let dead = false

  const set = (patch: Partial<ReaderState>) => {
    if (dead) return
    state = { ...state, ...patch }
    deps.onState(state)
  }

  /** Finds the paragraph at or after `from`, moving on across pages (and over pages with no text). */
  async function locate(from: Pos, my: number, direction: 1 | -1 = 1): Promise<{ pos: Pos; para: Para } | 'none' | 'stale'> {
    let page = from.page
    let i = from.i
    let empty = 0
    while (page >= 1 && page <= deps.pages) {
      const list = await deps.paras(page)
      if (my !== token) return 'stale'
      if (list.length === 0) {
        if (++empty > MAX_EMPTY) return 'none'
        page += direction
        i = direction === 1 ? 0 : Number.MAX_SAFE_INTEGER
        continue
      }
      const at = direction === 1 ? i : Math.min(i, list.length - 1)
      if (at >= 0 && at < list.length) return { pos: { page, i: at }, para: list[at] }
      page += direction
      i = direction === 1 ? 0 : Number.MAX_SAFE_INTEGER
    }
    return 'none'
  }

  async function run(from: Pos, startChunk = 0) {
    const my = ++token
    await deps.engine.stop()
    if (my !== token) return
    set({ status: 'loading', error: '' })
    let at = from
    let first = true
    let readAny = false
    while (my === token) {
      const found = await locate(at, my)
      if (found === 'stale') return
      if (found === 'none') {
        if (!readAny && first) return set({ status: 'error', error: NO_TEXT })
        return set({ status: 'ended' })
      }
      readAny = true
      const chunks = splitForSpeech(found.para.text)
      set({ status: 'playing', pos: found.pos })
      for (let c = first ? Math.min(startChunk, Math.max(0, chunks.length - 1)) : 0; c < chunks.length; c++) {
        if (my !== token) return
        chunk = c
        try {
          await deps.engine.speak(chunks[c], { rate: state.rate, voice: state.voice })
        } catch {
          if (my !== token) return
          const fb = state.voice && !state.voice.local ? deps.fallbackVoice?.(state.voice) : undefined
          if (fb) {
            // The online voice did not work (no internet?): carry on in an offline voice instead.
            set({ voice: fb })
            c--
            continue
          }
          set({ status: 'error', error: NO_VOICE })
          return
        }
      }
      first = false
      chunk = 0
      at = { page: found.pos.page, i: found.pos.i + 1 }
    }
  }

  return {
    state: () => state,
    /** Starts reading at this paragraph. */
    playFrom(pos: Pos) {
      chunk = 0
      return run(pos)
    },
    /** Stops the voice but remembers the exact sentence, so Play carries on from there. */
    async pause() {
      if (state.status !== 'playing' && state.status !== 'loading') return
      token++
      set({ status: 'paused' })
      await deps.engine.stop()
    },
    resume() {
      if (state.pos) return run(state.pos, chunk)
    },
    async next() {
      if (!state.pos) return
      const my = ++token
      void deps.engine.stop()
      const found = await locate({ page: state.pos.page, i: state.pos.i + 1 }, my)
      if (found === 'stale') return
      if (found === 'none') return this.stop()
      return run(found.pos)
    },
    async prev() {
      if (!state.pos) return
      const my = ++token
      void deps.engine.stop()
      const found = await locate({ page: state.pos.page, i: state.pos.i - 1 }, my, -1)
      if (found === 'stale') return
      if (found === 'none') return run(state.pos)
      return run(found.pos)
    },
    async stop() {
      token++
      await deps.engine.stop()
      set({ status: 'idle', pos: null, error: '' })
    },
    setRate(rate: number) {
      state = { ...state, rate }
      if (state.status === 'playing' && state.pos) void run(state.pos, chunk)
      else deps.onState(state)
    },
    setVoice(voice: Voice | undefined) {
      state = { ...state, voice }
      if (state.status === 'playing' && state.pos) void run(state.pos, chunk)
      else deps.onState(state)
    },
    /** Silences everything and ignores anything still in flight. Use when the reader is closed. */
    destroy() {
      dead = true
      token++
      void deps.engine.stop()
    },
  }
}

export type Reader = ReturnType<typeof createReader>
