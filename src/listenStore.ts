// Reading a PDF aloud. It lives outside React (like the music player), so closing the reader, changing tabs or
// opening a chat never stops the voice. The reader screen and the small floating player both look at this.
import { useSyncExternalStore } from 'react'
import { hideMedia, registerMedia, showMedia } from './mediaControls'
import { isAndroid } from './native'
import type { PageText } from './pdfText'
import { createReader, type Pos, type Reader, type ReaderState } from './reader'
import { bestLocalVoice, deviceEngine, pickVoice, saveRate, saveVoiceId, savedRate, savedVoiceId, type Voice } from './tts'

/** What is needed to show the file again after its screen was closed. */
export type DocRef = { key: string; name: string; type: string; getBlob: () => Promise<Blob | null | undefined>; save: () => void }
export type ListenSource = DocRef & {
  text: PageText
  pages: number
  /** Keeps the opened PDF alive while it is being read. Returns the function that lets it go. */
  retain: () => () => void
}

export type ListenSnapshot = {
  doc: (DocRef & { pages: number }) | null
  rs: ReaderState
  voices: Voice[]
}

const idle = (): ReaderState => ({ status: 'idle', pos: null, rate: savedRate(), voice: undefined, error: '' })

let snap: ListenSnapshot = { doc: null, rs: idle(), voices: [] }
const subs = new Set<() => void>()
function set(p: Partial<ListenSnapshot>) {
  snap = { ...snap, ...p }
  subs.forEach((f) => f())
}

let reader: Reader | null = null
let release: (() => void) | null = null
let loadingVoices = false

const posKey = (k: string) => `kin-read-pos:${k}`
export function loadPos(key?: string): Pos | null {
  if (!key) return null
  try {
    const p = JSON.parse(localStorage.getItem(posKey(key)) ?? 'null') as Pos | null
    return p && Number.isInteger(p.page) && Number.isInteger(p.i) ? p : null
  } catch {
    return null
  }
}
function savePos(key: string, p: Pos) {
  try {
    localStorage.setItem(posKey(key), JSON.stringify(p))
  } catch {
    // progress is not remembered
  }
}

/* A silent sound on repeat. Browsers only give a page media controls while it is playing audio, and the phone's
   voices do not count. The Android app has its own notification and does not need this. */
let quiet: HTMLAudioElement | null = null
function silentWav(seconds = 10): string {
  const rate = 8000
  const n = rate * seconds
  const b = new Uint8Array(44 + n).fill(128)
  const v = new DataView(b.buffer)
  const tag = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  tag(0, 'RIFF')
  v.setUint32(4, 36 + n, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate, true)
  v.setUint16(32, 1, true)
  v.setUint16(34, 8, true)
  tag(36, 'data')
  v.setUint32(40, n, true)
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))
}
function keepAlive(on: boolean) {
  if (isAndroid() || typeof Audio === 'undefined' || typeof URL.createObjectURL !== 'function') return
  try {
    if (!on) return void quiet?.pause()
    if (!quiet) {
      quiet = new Audio(silentWav())
      quiet.loop = true
    }
    if (quiet.paused) void quiet.play()?.catch(() => undefined)
  } catch {
    // no media controls, reading still works
  }
}

function publish() {
  const { doc, rs } = snap
  if (!doc || rs.status === 'idle' || rs.status === 'ended' || rs.status === 'error') {
    keepAlive(false)
    hideMedia('read')
    return
  }
  const playing = rs.status === 'playing' || rs.status === 'loading'
  keepAlive(playing)
  const where = rs.pos ? `Page ${rs.pos.page} of ${doc.pages} · paragraph ${rs.pos.i + 1}` : 'Reading aloud'
  showMedia('read', { title: doc.name, subtitle: where, playing })
}

function onState(rs: ReaderState) {
  set({ rs })
  if (snap.doc && rs.status === 'playing' && rs.pos) savePos(snap.doc.key, rs.pos)
  publish()
}

/** Reads the phone's voice list once. Safe to call often. */
export function loadVoices() {
  if (loadingVoices || snap.voices.length) return
  loadingVoices = true
  void deviceEngine()
    .voices()
    .then((voices) => {
      set({ voices })
      if (reader && !reader.state().voice) reader.setVoice(pickVoice(voices, savedVoiceId()))
    })
    .finally(() => (loadingVoices = false))
}

function dispose() {
  reader?.destroy()
  reader = null
  release?.()
  release = null
}

function ensure(src: ListenSource): Reader {
  if (reader && snap.doc?.key === src.key) return reader
  dispose()
  const { text, retain, pages, ...ref } = src
  release = retain()
  set({ doc: { ...ref, pages }, rs: idle() })
  reader = createReader({
    engine: deviceEngine(),
    pages,
    paras: (n) => text.paras(n),
    onState,
    rate: savedRate(),
    voice: pickVoice(snap.voices, savedVoiceId()),
    fallbackVoice: (cur) => bestLocalVoice(snap.voices, cur),
  })
  loadVoices()
  return reader
}

/** Starts reading this file at a paragraph. Whatever else was being read stops. */
export function startReading(src: ListenSource, pos: Pos) {
  keepAlive(true) // has to happen inside the tap
  void ensure(src).playFrom(pos)
}

export function pauseReading() {
  void reader?.pause()
}
export function resumeReading() {
  if (!reader) return
  keepAlive(true)
  void reader.resume()
}
export const toggleReading = () => (snap.rs.status === 'playing' || snap.rs.status === 'loading' ? pauseReading() : resumeReading())
export const nextParagraph = () => void reader?.next()
export const prevParagraph = () => void reader?.prev()

/** Stops the voice, removes the notification and forgets the file. */
export function stopReading() {
  if (!snap.doc) return
  dispose()
  set({ doc: null, rs: idle() })
  publish()
}

export function setReadingRate(r: number) {
  saveRate(r)
  if (reader) reader.setRate(r)
  else set({ rs: { ...snap.rs, rate: r } })
}
export function setReadingVoice(v: Voice) {
  saveVoiceId(v.id)
  if (reader) reader.setVoice(v)
  else set({ rs: { ...snap.rs, voice: v } })
}

registerMedia('read', { play: resumeReading, pause: pauseReading, next: nextParagraph, prev: prevParagraph, stop: stopReading })

export const listenSnapshot = () => snap
export function useListening(): ListenSnapshot {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => void subs.delete(f)
    },
    () => snap,
  )
}
