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

import { buildWav, decodeAmr, splitAmr, wavHeader } from '../src/amrCore'

describe('long recordings are handled in pieces', () => {
  const seconds = 130
  const long = new Float32Array(8000 * seconds).map((_, i) => Math.sin((2 * Math.PI * 330 * i) / 8000) * 0.4)
  const bytes = AMR.encode(long, 8000, 7)

  it('splits on whole frames, and every piece is a small AMR file of its own', async () => {
    const parts = splitAmr(bytes)
    expect(parts.length).toBe(3) // 130 s = 6,500 frames, 3,000 per piece
    for (const p of parts) expect(await looksLikeAmr(new Blob([p as BlobPart]))).toBe(true)
    const framesBytes = parts.reduce((n, p) => n + p.length - 6, 0)
    expect(framesBytes).toBe(bytes.length - 6)
  })

  it('writes a correct WAV header', () => {
    const h = wavHeader(32000)
    const v = new DataView(h.buffer)
    expect(String.fromCharCode(...h.slice(0, 4))).toBe('RIFF')
    expect(v.getUint32(4, true)).toBe(36 + 32000)
    expect(v.getUint32(24, true)).toBe(8000)
    expect(v.getUint16(34, true)).toBe(16)
    expect(v.getUint32(40, true)).toBe(32000)
  })

  it('decodes piece by piece, reports progress, and keeps the whole length', async () => {
    const seen: number[] = []
    const pcm = await decodeAmr(bytes, AMR, (d) => seen.push(d))
    expect(seen).toHaveLength(3)
    expect(seen.at(-1)).toBe(1)
    const wav = buildWav(pcm)
    expect(wavSeconds(wav)).toBeGreaterThan(seconds - 1)
    expect(wavSeconds(wav)).toBeLessThan(seconds + 1)
  })

  it('amrToWav on the page reports progress and returns the full recording', async () => {
    const seen: number[] = []
    const wav = await amrToWav(new Blob([bytes.slice().buffer as ArrayBuffer]), (d) => seen.push(d))
    expect(wav).not.toBeNull()
    expect(seen.length).toBe(3)
    expect(wavSeconds(wav!)).toBeGreaterThan(seconds - 1)
  })
})
