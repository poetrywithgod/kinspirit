// Phones cannot play .amr voice recordings (the format many Android call and voice recorders use),
// so we turn them into a WAV file on the phone. The converter is a separate download, fetched only
// the first time someone plays an .amr file.

const HEAD = '#!AMR'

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

/** Turns an AMR-NB recording into a WAV the phone can play. null when it cannot be converted. */
export async function amrToWav(blob: Blob): Promise<Blob | null> {
  if (!(await looksLikeAmr(blob)) || (await isWideBand(blob))) return null
  try {
    const { default: AMR } = await import('./vendor/amrnb.js')
    const wav = AMR.toWAV(new Uint8Array(await blob.arrayBuffer()))
    return wav && wav.length > 44 ? new Blob([wav.slice().buffer as ArrayBuffer], { type: 'audio/wav' }) : null
  } catch {
    return null
  }
}
