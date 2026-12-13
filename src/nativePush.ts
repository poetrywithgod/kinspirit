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

/** A notification was tapped: open that chat (now if the app is ready, or as soon as it is). */
export function openChatFromNotification(cid: string) {
  pendingChat = cid
  window.dispatchEvent(new CustomEvent('kin-open-chat', { detail: cid }))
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
  await db.rpc<unknown>('save_push_subscription', { endpoint: `fcm:${token}`, p256dh: 'fcm2', auth: 'fcm' })
}

/** Android notification channels: a chime for messages, a long ring for calls. (A channel's sound cannot change once made, so these ids are fixed.) */
async function makeChannels() {
  await PushNotifications.createChannel({
    id: 'kin_messages', name: 'Messages', description: 'New messages', importance: 4, visibility: 0,
    sound: 'kin_message.wav', vibration: true, lights: true,
  }).catch(() => undefined)
  await PushNotifications.createChannel({
    id: 'kin_calls', name: 'Calls', description: 'Incoming calls', importance: 5, visibility: 1,
    sound: 'kin_ring.wav', vibration: true, lights: true,
  }).catch(() => undefined)
}

async function wire() {
  if (wired) return
  wired = true
  await makeChannels()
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
