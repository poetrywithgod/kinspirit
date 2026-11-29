// Getting a saved audio file (a call recording, a received song or voice note…) out of Kinspirit:
// to another app (the phone's own Share menu), to the phone's Downloads, or into another chat.
import { ApiError } from './api'
import { getAudioBlob, type AudioMeta } from './localdb'
import { audioType } from './mime'
import type { Message } from './api'

const NOT_HERE = 'That file is no longer saved on this phone.'

/** The saved file as a File with a proper name and type. */
export async function audioFile(meta: AudioMeta): Promise<File> {
  const blob = await getAudioBlob(meta.id).catch(() => undefined)
  if (!blob) throw new ApiError('gone', NOT_HERE)
  const type = audioType(meta.name, blob.type) || blob.type || 'audio/mpeg'
  return new File([blob], meta.name, { type })
}

/** A safe file name: no characters that Windows or phones refuse. */
export const safeName = (n: string) => n.replace(/[–—]/g, '-').replace(/[\\/:*?"<>|]/g, '-').trim() || 'recording'

/** Puts the file in the phone's Downloads (the browser's normal "save" for files). */
export async function saveToDevice(meta: AudioMeta): Promise<void> {
  const file = await audioFile(meta)
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = safeName(meta.name)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Can this phone hand the file to another app? */
export function canShareAudio(file?: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
  if (!file) return true
  return typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })
}

/** Opens the phone's Share menu with the file. Resolves false if the person closed the menu. */
export async function shareToApp(meta: AudioMeta): Promise<boolean> {
  const file = await audioFile(meta)
  if (!canShareAudio(file)) throw new ApiError('no_share', 'This phone cannot share that kind of file. Save it to your phone instead.')
  try {
    await navigator.share({ files: [file], title: meta.name })
    return true
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return false
    throw new ApiError('no_share', 'Could not open the share menu. Save it to your phone instead.')
  }
}

/** A saved audio file looks like an audio message, so the same "Forward to…" sheet can send it to a chat. */
export const audioAsMessage = (meta: AudioMeta): Message => ({
  id: meta.id,
  conversation_id: meta.conversation_id,
  sender_id: '',
  body: meta.name,
  created_at: new Date(meta.added_at).toISOString(),
  kind: 'audio',
  duration: meta.duration,
  file_name: meta.name,
})

