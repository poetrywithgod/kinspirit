// The phone's own media controls (notification shade, lock screen, headset buttons) for whatever is playing:
// the audio player or a PDF being read aloud. Browsers use the Media Session API; the Android app uses the
// KinMedia plugin, because its web view cannot show a media notification by itself.
import { registerPlugin } from '@capacitor/core'
import { isAndroid } from './native'

export type MediaOwner = 'audio' | 'read'
export type MediaInfo = { title: string; subtitle: string; playing: boolean; duration?: number; position?: number }
export type MediaHandlers = {
  play: () => void
  pause: () => void
  next: () => void
  prev: () => void
  stop: () => void
  seek?: (seconds: number) => void
  /** Seconds played, for jump buttons on headsets. */
  position?: () => number
}

type KinMediaApi = {
  show(o: { title: string; subtitle: string; playing: boolean; duration: number; position: number }): Promise<void>
  hide(): Promise<void>
  addListener(event: 'action', f: (e: { action: string; position?: number }) => void): Promise<unknown>
}
const KinMedia = registerPlugin<KinMediaApi>('KinMedia')

const handlers: Partial<Record<MediaOwner, MediaHandlers>> = {}
let owner: MediaOwner | null = null
let listening = false

const current = () => (owner ? handlers[owner] : undefined)

/** Runs a button press from the notification against whoever owns the controls. */
export function mediaAction(action: string, position?: number) {
  const h = current()
  if (!h) return
  if (action === 'play') h.play()
  else if (action === 'pause') h.pause()
  else if (action === 'next') h.next()
  else if (action === 'prev') h.prev()
  else if (action === 'stop') h.stop()
  else if (action === 'seek' && position !== undefined) h.seek?.(position)
}

export function registerMedia(who: MediaOwner, h: MediaHandlers) {
  handlers[who] = h
}

function webSetHandlers() {
  const ms = navigator.mediaSession
  const h = current()
  const on = (a: MediaSessionAction, f: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(a, f)
    } catch {
      // not supported here
    }
  }
  on('play', h ? () => mediaAction('play') : null)
  on('pause', h ? () => mediaAction('pause') : null)
  on('stop', h ? () => mediaAction('stop') : null)
  on('previoustrack', h ? () => mediaAction('prev') : null)
  on('nexttrack', h ? () => mediaAction('next') : null)
  const seek = h?.seek
  on('seekto', seek ? (d) => d.seekTime !== undefined && seek(d.seekTime) : null)
  on('seekbackward', seek ? (d) => seek((h.position?.() ?? 0) - (d.seekOffset ?? 10)) : null)
  on('seekforward', seek ? (d) => seek((h.position?.() ?? 0) + (d.seekOffset ?? 10)) : null)
}

/** Shows (or refreshes) the controls. Starting to play takes them over and pauses the other one. */
export function showMedia(who: MediaOwner, info: MediaInfo) {
  if (owner !== who) {
    // something paused must not push aside what is already shown
    if (owner && !info.playing) return
    const before = current()
    owner = who
    before?.pause()
  }
  if (isAndroid()) {
    if (!listening) {
      listening = true
      void KinMedia.addListener('action', (e) => mediaAction(e.action, e.position)).catch(() => (listening = false))
    }
    void KinMedia.show({
      title: info.title,
      subtitle: info.subtitle,
      playing: info.playing,
      duration: Math.round((info.duration ?? 0) * 1000),
      position: Math.round((info.position ?? 0) * 1000),
    }).catch(() => undefined)
    return
  }
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: info.title,
    artist: info.subtitle,
    album: 'Kinspirit',
    artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  })
  navigator.mediaSession.playbackState = info.playing ? 'playing' : 'paused'
  webSetHandlers()
  mediaPosition(who, info.duration, info.position)
}

/** Keeps the browser's progress bar in step. (Android moves its own.) */
export function mediaPosition(who: MediaOwner, duration?: number, position?: number) {
  if (owner !== who || isAndroid() || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  try {
    if (duration && Number.isFinite(duration)) navigator.mediaSession.setPositionState({ duration, position: Math.min(position ?? 0, duration), playbackRate: 1 })
    else navigator.mediaSession.setPositionState()
  } catch {
    // some browsers reject odd values
  }
}

export function hideMedia(who: MediaOwner) {
  if (owner !== who) return
  owner = null
  if (isAndroid()) return void KinMedia.hide().catch(() => undefined)
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = null
  navigator.mediaSession.playbackState = 'none'
  webSetHandlers()
}
