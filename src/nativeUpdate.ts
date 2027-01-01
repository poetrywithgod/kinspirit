// Android app: downloads a new APK and hands it to Android's installer (the native side is KinUpdatePlugin).
import { registerPlugin } from '@capacitor/core'

type Listener = { remove(): Promise<void> }
type KinUpdateApi = {
  download(o: { url: string }): Promise<void>
  install(): Promise<void>
  latest(): Promise<{ tag: string }>
  addListener(ev: 'progress', cb: (e: { percent: number }) => void): Promise<Listener>
}

const KinUpdate = registerPlugin<KinUpdateApi>('KinUpdate')

/** 'started' when Android's installer opened; 'permission' when the phone first needs "allow installs from Kinspirit". */
export type InstallResult = 'started' | 'permission'

/** The build number of the newest release, asked without GitHub's limited API. 0 when it cannot be found out. */
export async function latestBuild(): Promise<number> {
  try {
    return Number(/^v(\d+)$/.exec((await KinUpdate.latest()).tag)?.[1] ?? 0)
  } catch {
    return 0
  }
}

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
