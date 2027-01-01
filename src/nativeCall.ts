// Android app: a foreground service keeps the call's microphone and sound alive while the app is in the background.
import { registerPlugin } from '@capacitor/core'
import { isNative } from './native'

type KinCallApi = { start(o: { title: string }): Promise<{ started: boolean }>; stop(): Promise<void> }
const KinCall = registerPlugin<KinCallApi>('KinCall')

let running = false
let wanted = false // a call wants the service right now
let starting = false

/** Starts the service once the call is live and the microphone is allowed. Safe to call again and again. */
export async function callServiceOn(title: string): Promise<void> {
  if (!isNative()) return
  wanted = true
  if (running || starting) return
  starting = true
  try {
    running = (await KinCall.start({ title })).started
  } catch {
    running = false
  }
  starting = false
  // The call ended while the service was starting: stop it, or "Call in progress" stays on the phone.
  if (running && !wanted) {
    await new Promise((r) => setTimeout(r, 1000)) // Android must see it start before it may be stopped
    if (!wanted) await stop()
  }
}

async function stop() {
  running = false
  await KinCall.stop().catch(() => undefined)
}

export async function callServiceOff(): Promise<void> {
  wanted = false
  if (!isNative() || !running || starting) return
  await stop()
}

/** True while the service holds the microphone, so the app need not tell people it "went away". */
export const callServiceRunning = () => running
