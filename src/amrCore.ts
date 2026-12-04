// The AMR-to-WAV work, kept free of the browser so it runs the same in a background worker, on the page
// (older phones without workers) and in tests.

const HEADER = new Uint8Array([0x23, 0x21, 0x41, 0x4d, 0x52, 0x0a]) // "#!AMR\n"
// AMR-NB frame sizes (bytes after the 1-byte frame header) for frame types 0-15.
const PAYLOAD = [12, 13, 15, 17, 19, 20, 26, 31, 5, 0, 0, 0, 0, 0, 0, 0]
/** One minute of sound is 3,000 frames of 20 ms. */
export const FRAMES_PER_CHUNK = 3000

export type AmrDecoder = { toWAV(amr: Uint8Array): Uint8Array | null }

/** Cuts an AMR file into pieces of whole frames, each a complete little AMR file of its own. */
export function splitAmr(bytes: Uint8Array, framesPerChunk = FRAMES_PER_CHUNK): Uint8Array[] {
  const out: Uint8Array[] = []
  let pos = HEADER.length
  let start = pos
  let frames = 0
  const flush = (end: number) => {
    if (end <= start) return
    const piece = new Uint8Array(HEADER.length + (end - start))
    piece.set(HEADER, 0)
    piece.set(bytes.subarray(start, end), HEADER.length)
    out.push(piece)
  }
  while (pos < bytes.length) {
    const size = 1 + PAYLOAD[(bytes[pos] >> 3) & 0x0f]
    if (pos + size > bytes.length) break // a cut-off last frame
    pos += size
    if (++frames === framesPerChunk) {
      flush(pos)
      start = pos
      frames = 0
    }
  }
  flush(pos)
  return out
}

/** The 44-byte WAV header for 8 kHz, mono, 16-bit sound. */
export function wavHeader(pcmBytes: number): Uint8Array {
  const b = new Uint8Array(44)
  const v = new DataView(b.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF')
  v.setUint32(4, 36 + pcmBytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // plain PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, 8000, true)
  v.setUint32(28, 16000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  text(36, 'data')
  v.setUint32(40, pcmBytes, true)
  return b
}

/**
 * Decodes the file a minute at a time and returns the sound pieces (16-bit, 8 kHz, mono).
 * `pause` lets the page breathe between minutes when this runs on the page instead of in a worker.
 */
export async function decodeAmr(
  bytes: Uint8Array,
  amr: AmrDecoder,
  onProgress?: (done: number) => void,
  pause?: () => Promise<void>,
): Promise<Uint8Array[]> {
  const chunks = splitAmr(bytes)
  const pcm: Uint8Array[] = []
  for (let i = 0; i < chunks.length; i++) {
    const wav = amr.toWAV(chunks[i])
    if (wav && wav.length > 44) pcm.push(wav.subarray(44).slice())
    onProgress?.((i + 1) / chunks.length)
    if (pause) await pause()
  }
  return pcm
}

/** The finished WAV file, put together without copying the sound a second time. */
export function buildWav(pcm: Uint8Array[]): Blob {
  const total = pcm.reduce((n, p) => n + p.length, 0)
  return new Blob([wavHeader(total) as BlobPart, ...(pcm as BlobPart[])], { type: 'audio/wav' })
}
