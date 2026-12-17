// Android app: downloads a new APK and hands it to Android's installer (the native side is KinUpdatePlugin).
import { registerPlugin } from '@capacitor/core'

type Listener = { remove(): Promise<void> }
type KinUpdateApi = {
  download(o: { url: string }): Promise<void>
  install(): Promise<void>
  addListener(ev: 'progress', cb: (e: { percent: number }) => void): Promise<Listener>
}

const KinUpdate = registerPlugin<KinUpdateApi>('KinUpdate')

/** 'started' when Android's installer opened; 'permission' when the phone first needs "allow installs from Kinspirit". */
export type InstallResult = 'started' | 'permission'

/** Installs the APK that was downloaded earlier. */
export async function installDownloaded(): Promise<InstallResult> {
  try {
    await KinUpdate.install()
    return 'started'
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'permission') return 'permission'
    throw e
  }
}

/** Downloads the APK (reporting 0 to 100) and opens the installer. */
export async function downloadAndInstall(url: string, onProgress: (percent: number) => void): Promise<InstallResult> {
  const l = await KinUpdate.addListener('progress', (e) => onProgress(e.percent))
  try {
    await KinUpdate.download({ url })
  } finally {
    void l.remove()
  }
  return installDownloaded()
}
