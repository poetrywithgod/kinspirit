import { describe, expect, it } from 'vitest'
import { amrToWav, isWideBand, looksLikeAmr, wavSeconds } from '../src/amr'
import AMR from '../src/vendor/amrnb.js'

// One second of a 440 Hz tone, encoded as a real AMR-NB file by the same library we decode with.
const tone = new Float32Array(8000).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / 8000) * 0.5)
const amrBytes = AMR.encode(tone, 8000, 7)
const amrBlob = new Blob([amrBytes.slice().buffer as ArrayBuffer], { type: 'audio/amr' })

const readBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())

describe('amr voice recordings', () => {
  it('recognises AMR files by their first bytes, not their name', async () => {
    expect(await looksLikeAmr(amrBlob)).toBe(true)
    expect(await looksLikeAmr(new Blob(['ID3 not amr']))).toBe(false)
    expect(await looksLikeAmr(new Blob([]))).toBe(false)
  })

  it('spots wide-band AMR, which we cannot convert', async () => {
    const wb = new Blob(['#!AMR-WB\n', new Uint8Array(40)])
    expect(await isWideBand(wb)).toBe(true)
    expect(await isWideBand(amrBlob)).toBe(false)
    expect(await amrToWav(wb)).toBeNull()
  })

  it('turns AMR into a WAV that is about the same length and not silent', async () => {
    const wav = await amrToWav(amrBlob)
    expect(wav).not.toBeNull()
    expect(wav!.type).toBe('audio/wav')
    const bytes = await readBytes(wav!)
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE')
    expect(wavSeconds(wav!)).toBeGreaterThan(0.9)
    expect(wavSeconds(wav!)).toBeLessThan(1.2)
    const samples = new Int16Array(bytes.buffer, 44, Math.floor((bytes.length - 44) / 2))
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(peak).toBeGreaterThan(3000)
  })

  it('returns null for files that are not AMR', async () => {
    expect(await amrToWav(new Blob(['hello world']))).toBeNull()
  })
})
