// Runs in the background so a long recording never freezes the screen.
import { decodeAmr } from './amrCore'

type Req = { bytes: Uint8Array }

self.onmessage = async (e: MessageEvent<Req>) => {
  try {
    ;(globalThis as unknown as { window?: unknown }).window ??= globalThis // the decoder looks for a browser or a worker
    const { default: AMR } = await import('./vendor/amrnb.js')
    const pcm = await decodeAmr(e.data.bytes, AMR, (done) => self.postMessage({ type: 'progress', done }))
    self.postMessage({ type: 'done', pcm }, { transfer: pcm.map((p) => p.buffer) })
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) })
  }
}
