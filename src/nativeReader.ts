// Android app: a foreground service keeps reading aloud going while the screen is off or another app is open.
import { registerPlugin } from '@capacitor/core'
import { isNative } from './native'

type KinReaderApi = { start(o: { title: string }): Promise<{ started: boolean }>; stop(): Promise<void> }
const KinReader = registerPlugin<KinReaderApi>('KinReader')

let running = false

export async function readerServiceOn(title: string): Promise<void> {
  if (!isNative() || running) return
  try {
    running = (await KinReader.start({ title })).started
  } catch {
    running = false
  }
}

export async function readerServiceOff(): Promise<void> {
  if (!isNative() || !running) return
  running = false
  await KinReader.stop().catch(() => undefined)
}
