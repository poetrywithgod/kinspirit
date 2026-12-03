declare const AMR: {
  /** AMR-NB bytes in, a playable WAV file (8 kHz, mono, 16-bit) out. null when the data is not AMR-NB. */
  toWAV(amr: Uint8Array): Uint8Array | null
  decode(amr: Uint8Array): Float32Array | null
  encode(samples: Float32Array, sampleRate: number, mode: number): Uint8Array
}
export default AMR
