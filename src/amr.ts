// Phones cannot play .amr voice recordings (the format many Android call and voice recorders use),
// so we turn them into a WAV file on the phone. The converter is a separate download, fetched only
// the first time someone plays an .amr file, and it works in the background. The finished WAV is kept
// so the next play starts at once.
import { buildWav, decodeAmr } from './amrCore'

const HEAD = '#!AMR'
const CACHE = 'kinspirit-amr'
const keyOf = (id: string) => `/amr-wav/${encodeURIComponent(id)}`

/** True when the file starts with the AMR marker ("#!AMR\n" for AMR-NB, "#!AMR-WB\n" for wide band). */
export async function looksLikeAmr(blob: Blob): Promise<boolean> {
  try {
    const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer())
    return head.length === 5 && String.fromCharCode(...head) === HEAD
  } catch {
    return false
  }
}

/** Wide-band AMR ("#!AMR-WB") needs a different decoder that we do not ship. */
export async function isWideBand(blob: Blob): Promise<boolean> {
  try {
    const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer())
    return String.fromCharCode(...head) === '#!AMR-WB'
  } catch {
    return false
  }
}

/** Seconds of sound in a WAV made by amrToWav (8 kHz, mono, 16-bit: 16,000 bytes a second, 44-byte header). */
export const wavSeconds = (wav: Blob): number => Math.max(0, (wav.size - 44) / 16000)

function inWorker(bytes: Uint8Array, onProgress?: (done: number) => void): Promise<Uint8Array[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./amrWorker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ type: string; done?: number; pcm?: Uint8Array[]; message?: string }>) => {
      if (e.data.type === 'progress') onProgress?.(e.data.done ?? 0)
      else if (e.data.type === 'done') {
        w.terminate()
        resolve(e.data.pcm ?? [])
      } else {
        w.terminate()
        reject(new Error(e.data.message))
      }
    }
    w.onerror = (e) => {
      w.terminate()
      reject(new Error(e.message))
    }
    w.postMessage({ bytes }, [bytes.buffer])
  })
}

async function onThePage(bytes: Uint8Array, onProgress?: (done: number) => void): Promise<Uint8Array[]> {
  const { default: AMR } = await import('./vendor/amrnb.js')
  // a breath between minutes so taps and scrolling still work
  return decodeAmr(bytes, AMR, onProgress, () => new Promise((r) => setTimeout(r, 0)))
}

/**
 * Turns an AMR-NB recording into a WAV the phone can play. null when it cannot be converted.
 * `id` names the saved copy, so the work is done once. `onProgress` gets 0 to 1.
 */
export async function amrToWav(blob: Blob, onProgress?: (done: number) => void, id?: string): Promise<Blob | null> {
  if (!(await looksLikeAmr(blob)) || (await isWideBand(blob))) return null
  const saved = id ? await readSaved(id) : null
  if (saved) return saved
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let pcm: Uint8Array[]
    if (typeof Worker !== 'undefined') {
      try {
        pcm = await inWorker(bytes.slice(), onProgress)
      } catch {
        pcm = await onThePage(bytes, onProgress) // a phone that cannot run the worker
      }
    } else pcm = await onThePage(bytes, onProgress)
    if (!pcm.length) return null
    const wav = buildWav(pcm)
    if (id) void writeSaved(id, wav)
    return wav
  } catch {
    return null
  }
}

async function readSaved(id: string): Promise<Blob | null> {
  try {
    if (typeof caches === 'undefined') return null
    const hit = await (await caches.open(CACHE)).match(keyOf(id))
    return hit ? await hit.blob() : null
  } catch {
    return null
  }
}

async function writeSaved(id: string, wav: Blob): Promise<void> {
  try {
    if (typeof caches === 'undefined') return
    await (await caches.open(CACHE)).put(keyOf(id), new Response(wav, { headers: { 'Content-Type': 'audio/wav' } }))
  } catch {
    // out of room: it will just be converted again next time
  }
}

/** The recording was deleted: forget its converted copy too. */
export async function dropSavedWav(id: string): Promise<void> {
  try {
    if (typeof caches !== 'undefined') await (await caches.open(CACHE)).delete(keyOf(id))
  } catch {
    // nothing to forget
  }
}
