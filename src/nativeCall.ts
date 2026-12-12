// Android app: a foreground service keeps the call's microphone and sound alive while the app is in the background.
import { registerPlugin } from '@capacitor/core'
import { isNative } from './native'

type KinCallApi = { start(o: { title: string }): Promise<{ started: boolean }>; stop(): Promise<void> }
const KinCall = registerPlugin<KinCallApi>('KinCall')

let running = false

/** Starts the service once the call is live and the microphone is allowed. Safe to call again and again. */
export async function callServiceOn(title: string): Promise<void> {
  if (!isNative() || running) return
  try {
    running = (await KinCall.start({ title })).started
  } catch {
    running = false
  }
}

export async function callServiceOff(): Promise<void> {
  if (!isNative() || !running) return
  running = false
  await KinCall.stop().catch(() => undefined)
}

/** True while the service holds the microphone, so the app need not tell people it "went away". */
export const callServiceRunning = () => running
