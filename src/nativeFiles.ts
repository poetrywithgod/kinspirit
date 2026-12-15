// Android app: files that arrive from other apps' Share menu, and the phone's own audio library.
// The native side copies each file into the app's cache; here the page turns those copies into ordinary File objects.
import { Capacitor, registerPlugin } from '@capacitor/core'
import { isAndroid } from './native'

export type NativeFile = { path: string; name: string; type: string; size: number }
export type AudioItem = { uri: string; name: string; size: number; duration: number; added: number; type: string }

type Listener = { remove(): Promise<void> }
type KinShareApi = { take(): Promise<{ files: NativeFile[] }>; addListener(ev: 'shared', cb: () => void): Promise<Listener> }
type KinAudioApi = { list(): Promise<{ granted: boolean; items: AudioItem[] }>; copy(o: { uris: string[] }): Promise<{ files: NativeFile[] }> }

const KinShare = registerPlugin<KinShareApi>('KinShare')
const KinAudio = registerPlugin<KinAudioApi>('KinAudio')

/** A copy in the app's cache, read back as a File that keeps its own name and type. */
export async function nativeToFile(nf: NativeFile): Promise<File> {
  const res = await fetch(Capacitor.convertFileSrc('file://' + nf.path))
  if (!res.ok) throw new Error('read failed')
  const blob = await res.blob()
  return new File([blob], nf.name, { type: nf.type || blob.type || 'application/octet-stream', lastModified: Date.now() })
}

async function toFiles(list: NativeFile[]): Promise<File[]> {
  const out: File[] = []
  for (const nf of list) {
    try {
      out.push(await nativeToFile(nf))
    } catch {
      /* skip a file that cannot be read */
    }
  }
  return out
}

/** Files other apps shared to Kinspirit since last asked. */
export async function takeNativeShared(): Promise<File[]> {
  if (!isAndroid()) return []
  try {
    return await toFiles((await KinShare.take()).files)
  } catch {
    return []
  }
}

/** Calls back whenever files are shared to Kinspirit (also when the app was closed and has just been opened by the share). */
export function watchNativeShared(cb: (files: File[]) => void): () => void {
  if (!isAndroid()) return () => undefined
  let busy = false
  const check = async () => {
    if (busy) return
    busy = true
    const f = await takeNativeShared()
    busy = false
    if (f.length > 0) cb(f)
  }
  let handle: Listener | null = null
  let gone = false
  void KinShare.addListener('shared', () => void check()).then((h) => {
    if (gone) void h.remove()
    else handle = h
  })
  const onVisible = () => document.visibilityState === 'visible' && void check()
  document.addEventListener('visibilitychange', onVisible)
  void check()
  return () => {
    gone = true
    document.removeEventListener('visibilitychange', onVisible)
    void handle?.remove()
  }
}

/** The audio on this phone (newest first). `granted: false` means the person said no to the permission. */
export async function listPhoneAudio(): Promise<{ granted: boolean; items: AudioItem[] }> {
  return KinAudio.list()
}

export async function copyPhoneAudio(uris: string[]): Promise<File[]> {
  return toFiles((await KinAudio.copy({ uris })).files)
}

/** "3:45" from milliseconds. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
