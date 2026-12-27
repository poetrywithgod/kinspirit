import { useCallback, useEffect, useMemo } from 'react'
import {
  loadPos,
  loadVoices,
  nextParagraph,
  prevParagraph,
  setReadingRate,
  setReadingVoice,
  startReading,
  stopReading,
  toggleReading,
  useListening,
  type ListenSource,
} from './listenStore'
import type { Pos, ReaderState } from './reader'
import { pickVoice, savedRate, savedVoiceId, type Voice } from './tts'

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

/** The reading controls for the open PDF. Reading carries on after this screen is closed (see listenStore.ts). */
export function useListen({ source, enabled }: { source: ListenSource | null; enabled: boolean }): Listen {
  const s = useListening()
  const key = source?.key
  const mine = !!key && s.doc?.key === key
  const rs: ReaderState = mine ? s.rs : { status: 'idle', pos: null, rate: savedRate(), voice: pickVoice(s.voices, savedVoiceId()), error: '' }

  useEffect(() => {
    if (enabled) loadVoices()
  }, [enabled])

  const playFrom = useCallback((p: Pos) => source && startReading(source, p), [source])
  const toggle = useCallback(
    (currentPage: number) => {
      if (!source) return
      if (mine && (s.rs.status === 'playing' || s.rs.status === 'loading' || s.rs.status === 'paused')) toggleReading()
      else startReading(source, loadPos(source.key) ?? { page: currentPage, i: 0 })
    },
    [source, mine, s.rs.status],
  )

  const resumeFrom = useMemo(() => (enabled ? loadPos(key) : null), [enabled, key])

  return {
    rs,
    voices: s.voices,
    playFrom,
    toggle,
    next: () => mine && nextParagraph(),
    prev: () => mine && prevParagraph(),
    stop: () => mine && stopReading(),
    setRate: setReadingRate,
    setVoice: setReadingVoice,
    resumeFrom,
  }
}
