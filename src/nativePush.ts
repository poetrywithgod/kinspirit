// Push notifications inside the Android app, through Firebase Cloud Messaging.
// The phone's FCM token is saved in the same push_subscriptions table as "fcm:<token>".
import { PushNotifications } from '@capacitor/push-notifications'
import { db } from './supabase'

const TOKEN = 'kinspirit.fcm'
let wired = false
let pendingChat: string | null = null

/** A chat the person tapped a notification for while the app was closed. */
export const takePendingChat = () => {
  const c = pendingChat
  pendingChat = null
  return c
}

export const savedToken = () => {
  try {
    return localStorage.getItem(TOKEN)
  } catch {
    return null
  }
}

const saveToken = async (token: string) => {
  try {
    localStorage.setItem(TOKEN, token)
  } catch {
    /* ignore */
  }
  await db.rpc<unknown>('save_push_subscription', { endpoint: `fcm:${token}`, p256dh: 'fcm', auth: 'fcm' })
}

async function wire() {
  if (wired) return
  wired = true
  await PushNotifications.addListener('registration', (t) => void saveToken(t.value).catch(() => undefined))
  await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
    const d = (a.notification.data ?? {}) as Record<string, string>
    if (d.cid) {
      pendingChat = d.cid
      window.dispatchEvent(new CustomEvent('kin-open-chat', { detail: d.cid }))
    }
  })
}

export async function nativeState(): Promise<'on' | 'off' | 'denied'> {
  const p = await PushNotifications.checkPermissions()
  return p.receive === 'granted' ? 'on' : p.receive === 'denied' ? 'denied' : 'off'
}

export async function nativeEnable(): Promise<'on' | 'off' | 'denied'> {
  await wire()
  let p = await PushNotifications.checkPermissions()
  if (p.receive !== 'granted') p = await PushNotifications.requestPermissions()
  if (p.receive !== 'granted') return p.receive === 'denied' ? 'denied' : 'off'
  await PushNotifications.register()
  return 'on'
}

/** On every start: make sure this phone's token is saved for whoever is logged in now. */
export async function nativeResync() {
  await wire()
  if ((await PushNotifications.checkPermissions()).receive === 'granted') await PushNotifications.register()
}

export async function nativeDisable() {
  const t = savedToken()
  if (t) await db.rpc<unknown>('remove_push_subscription', { endpoint: `fcm:${t}` }).catch(() => undefined)
  await PushNotifications.unregister().catch(() => undefined)
}
