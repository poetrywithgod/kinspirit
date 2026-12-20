import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { readerServiceOff, readerServiceOn } from './nativeReader'
import type { PageText } from './pdfText'
import { createReader, type Pos, type Reader, type ReaderState } from './reader'
import { bestLocalVoice, deviceEngine, pickVoice, saveRate, saveVoiceId, savedRate, savedVoiceId, type TtsEngine, type Voice } from './tts'

const idle = (): ReaderState => ({ status: 'idle', pos: null, rate: savedRate(), voice: undefined, error: '' })

const posKey = (k: string) => `kin-read-pos:${k}`
function loadPos(key?: string): Pos | null {
  if (!key) return null
  try {
    const p = JSON.parse(localStorage.getItem(posKey(key)) ?? 'null') as Pos | null
    return p && Number.isInteger(p.page) && Number.isInteger(p.i) ? p : null
  } catch {
    return null
  }
}
function savePos(key: string | undefined, p: Pos) {
  if (!key) return
  try {
    localStorage.setItem(posKey(key), JSON.stringify(p))
  } catch {
    // progress is not remembered
  }
}

export type Listen = {
  rs: ReaderState
  voices: Voice[]
  /** Starts reading at a paragraph the person touched. */
  playFrom: (p: Pos) => void
  /** Play button: carry on if paused, otherwise start where it was left off, or at the page on screen. */
  toggle: (currentPage: number) => void
  next: () => void
  prev: () => void
  stop: () => void
  setRate: (r: number) => void
  setVoice: (v: Voice) => void
  resumeFrom: Pos | null
}

/** Reading aloud for the open PDF. Does nothing until `enabled` is true. */
export function useListen({ text, pages, enabled, fileKey }: { text: PageText | null; pages: number; enabled: boolean; fileKey?: string }): Listen {
  const [rs, setRs] = useState<ReaderState>(idle)
  const [voices, setVoices] = useState<Voice[]>([])
  const reader = useRef<Reader | null>(null)
  const engine = useRef<TtsEngine | null>(null)
  const voicesRef = useRef<Voice[]>([])

  useEffect(() => {
    if (!enabled || !text) return
    let dead = false
    const eng = deviceEngine()
    engine.current = eng
    const r = createReader({ engine: eng, pages, paras: (n) => text.paras(n), onState: (s) => setRs(s), rate: savedRate(), voice: undefined, fallbackVoice: (cur) => bestLocalVoice(voicesRef.current, cur) })
    reader.current = r
    void eng.voices().then((vs) => {
      if (dead) return
      voicesRef.current = vs
      setVoices(vs)
      r.setVoice(pickVoice(vs, savedVoiceId()))
    })
    return () => {
      dead = true
      r.destroy()
      reader.current = null
      engine.current = null
      setRs(idle())
    }
  }, [enabled, text, pages, fileKey])

  // Keep going when the screen goes off: only while actually reading.
  const busy = rs.status === 'playing' || rs.status === 'loading'
  useEffect(() => {
    if (busy) void readerServiceOn('Kinspirit is reading aloud')
    else void readerServiceOff()
  }, [busy])
  useEffect(() => () => void readerServiceOff(), [])

  // Remember where the reading got to.
  useEffect(() => {
    if (rs.status === 'playing' && rs.pos) savePos(fileKey, rs.pos)
  }, [rs.status, rs.pos, fileKey])

  const playFrom = useCallback((p: Pos) => void reader.current?.playFrom(p), [])
  const toggle = useCallback(
    (currentPage: number) => {
      const r = reader.current
      if (!r) return
      const s = r.state()
      if (s.status === 'playing' || s.status === 'loading') void r.pause()
      else if (s.status === 'paused') void r.resume()
      else void r.playFrom(loadPos(fileKey) ?? { page: currentPage, i: 0 })
    },
    [fileKey],
  )

  const resumeFrom = useMemo(() => (enabled ? loadPos(fileKey) : null), [enabled, fileKey])

  return {
    rs,
    voices,
    playFrom,
    toggle,
    next: () => void reader.current?.next(),
    prev: () => void reader.current?.prev(),
    stop: () => void reader.current?.stop(),
    setRate: (r) => {
      saveRate(r)
      reader.current?.setRate(r)
    },
    setVoice: (v) => {
      saveVoiceId(v.id)
      reader.current?.setVoice(v)
    },
    resumeFrom,
  }
}

