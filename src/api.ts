import { disablePush } from './push'
// The app talks to the server only through this file.
// Email sign-up, log-in, username and profile are REAL (Supabase).
// Phone verification is still a DEV STUB: it needs a WhatsApp webhook on the server.
import { WHATSAPP_NUMBER } from './config'
import { audioType } from './mime'
import { EMAIL_OTP_LENGTH } from './config'
import type { Pass, ScreenPass } from './callRoom'
import { ApiError, auth, consumeAuthRedirect, currentSession, db, functions, onSessionFromOtherTab, storage } from './supabase'

export { ApiError, EMAIL_OTP_LENGTH, WHATSAPP_NUMBER, consumeAuthRedirect, onSessionFromOtherTab }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Code the phone-verification stub accepts until the WhatsApp webhook exists. */
export const DEV_CODE = '123456'

/* ---------- Email sign-up and log-in (real) ---------- */

export type SignUpResult = 'code_sent' | 'confirmed'

export async function signUp(email: string, password: string, phone: string): Promise<SignUpResult> {
  const session = await auth.signUp(email, password, { phone })
  return session ? 'confirmed' : 'code_sent'
}

export { currentSession }

export const signOut = async () => {
  cacheProfile(null)
  await disablePush().catch(() => undefined)
  await auth.signOut()
}

export const sendEmailCode = (email: string) => auth.resendSignupCode(email)

export async function verifyEmailCode(email: string, code: string): Promise<boolean> {
  try {
    await auth.verifySignupCode(email, code)
    return true
  } catch (e) {
    if (e instanceof ApiError && e.code !== 'network' && e.status < 500) return false
    throw e
  }
}

export type Profile = { username: string; avatar_url: string | null }

export type LoginResult =
  | { kind: 'verify-email'; email: string }
  | { kind: 'onboard'; email: string; phone: string }
  | { kind: 'home'; username: string; avatar: string | null }

export async function signIn(email: string, password: string): Promise<LoginResult> {
  let session
  try {
    session = await auth.signIn(email, password)
  } catch (e) {
    if (e instanceof ApiError && e.code === 'email_not_confirmed') {
      await auth.resendSignupCode(email).catch(() => undefined)
      return { kind: 'verify-email', email }
    }
    throw e
  }
  return afterLogin(session, email)
}

async function afterLogin(session: { user: { user_metadata?: Record<string, unknown> } }, email: string): Promise<LoginResult> {
  const profile = await getMyProfile()
  if (profile) return { kind: 'home', username: profile.username, avatar: profile.avatar_url }
  const phone = String(session.user.user_metadata?.phone ?? '')
  return { kind: 'onboard', email, phone }
}

/* ---------- Forgot / change password, change username ---------- */

export const requestPasswordReset = (email: string) => auth.requestRecovery(email)

/** Code from the email + a new password. Logs the person in and says where to go next. */
export async function resetPassword(email: string, code: string, password: string): Promise<LoginResult> {
  const session = await auth.resetPassword(email, code, password)
  return afterLogin(session, email)
}

export const changePassword = (current: string, password: string) => auth.changePassword(current, password)

/** Every file I ever sent that is still on the server (all of them, a page at a time). */
async function myFilePaths(uid: string): Promise<string[]> {
  const seen = new Set<string>()
  let before = ''
  for (let page = 0; page < 100; page++) {
    const rows = await db.select<{ file_path: string; created_at: string }>(
      `messages?sender_id=eq.${uid}&file_path=not.is.null${before}&order=created_at.desc&select=file_path,created_at&limit=500`,
    )
    const size = seen.size
    rows.forEach((r) => seen.add(r.file_path))
    if (rows.length < 500 || seen.size === size) break
    before = `&created_at=lte.${encodeURIComponent(rows[rows.length - 1].created_at)}`
  }
  return [...seen]
}

/**
 * Deletes my account for good. Asks for the password again, removes my files from the server,
 * then the server removes the login and everything tied to it. My copies on this phone are wiped too.
 */
export async function deleteAccount(password: string): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  await auth.verifyPassword(password)
  // My files must go BEFORE the account: once I am gone I am no longer a member, so the server would refuse,
  // and nothing else would ever clean them up. If this fails, the account is left untouched so it can be retried.
  try {
    const paths = await myFilePaths(s.user.id)
    for (let i = 0; i < paths.length; i += 100) await storage.remove('chat-files', paths.slice(i, i + 100))
    await storage.remove('avatars', [`${s.user.id}/avatar.jpg`]) // my public photo must not outlive me
    // library files (if step-107.sql has not been run yet there is no library, and nothing to remove)
    const shelf = await (await import('./shelf')).myShelfPaths().catch((e: unknown) => {
      if (e instanceof ApiError && e.code === 'setup_missing') return []
      throw e
    })
    for (let i = 0; i < shelf.length; i += 100) await storage.remove('library', shelf.slice(i, i + 100))
  } catch {
    throw new ApiError('files_not_removed', 'We could not remove your files from the server, so your account was not deleted. Check your internet and try again.')
  }
  await disablePush().catch(() => undefined)
  await db.rpc<unknown>('delete_my_account', {})
  try {
    indexedDB.deleteDatabase(`kinspirit-${s.user.id}`)
  } catch {
    /* nothing to wipe */
  }
  cacheProfile(null)
}

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/

/** Changes my username (once every 30 days, enforced by the server). Returns the saved name. */
/** When I may change my username again (null = right now). */
export async function usernameLockedUntil(): Promise<Date | null> {
  const v = await db.rpc<string | null>('username_locked_until', {})
  return v ? new Date(v) : null
}

export async function changeUsername(raw: string): Promise<string> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  const name = raw.trim().toLowerCase()
  if (!USERNAME_RE.test(name)) throw new ApiError('bad_username', 'Use 3 to 20 letters, numbers or underscores.')
  if (!(await isUsernameAvailable(name))) throw new ApiError('username_taken', 'That username is taken. Try another.', 409)
  try {
    await db.update('profiles', s.user.id, { username: name })
  } catch (e) {
    if (e instanceof ApiError) {
      if (/username_recently_changed/.test(e.raw)) {
        throw new ApiError('username_recent', 'You can change your username once every 30 days. Try again later.', e.status)
      }
      if (e.code === '23505') throw new ApiError('username_taken', 'That username was just taken. Try another.', 409)
    }
    throw e
  }
  return name
}

export async function getMyProfile(): Promise<Profile | null> {
  const s = currentSession()
  if (!s) return null
  const rows = await db.select<Profile>(`profiles?id=eq.${s.user.id}&select=username,avatar_url`)
  return rows[0] ?? null
}

/** Phone saved at sign-up, for people who verified their email but did not finish. */
export function signupPhone(): string {
  return String(currentSession()?.user.user_metadata?.phone ?? '')
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  return db.rpc<boolean>('username_available', { u: username })
}

export async function saveProfile(p: { username: string; phone: string; photo: string | null }): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  let avatar_url: string | null = null
  if (p.photo) {
    const blob = await (await fetch(p.photo)).blob()
    avatar_url = await storage.uploadAvatar(s.user.id, blob)
  }
  await db.save('profiles', {
    id: s.user.id,
    username: p.username,
    phone: p.phone || null,
    ...(avatar_url ? { avatar_url } : {}),
  })
}

/** Corrects my phone number (for example when it was saved under the wrong country). */
export async function changePhone(phone: string): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  await db.update('profiles', s.user.id, { phone })
  await auth.updateMetadata({ phone })
}

/** Replaces my profile photo (a cropped picture from the cropper). Returns the new public address. */
export async function updateAvatar(photo: string): Promise<string> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  const blob = await (await fetch(photo)).blob()
  const url = await storage.uploadAvatar(s.user.id, blob)
  await db.update('profiles', s.user.id, { avatar_url: url })
  return url
}

/* A copy of my username and photo address, so the app opens straight to the chats
   even when the connection is slow or the server is busy. */
const PROFILE_KEY = 'kinspirit.profile'

export function cachedProfile(): Profile | null {
  const s = currentSession()
  if (!s) return null
  try {
    const c = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as (Profile & { id: string }) | null
    return c && c.id === s.user.id && c.username ? { username: c.username, avatar_url: c.avatar_url } : null
  } catch {
    return null
  }
}

export function cacheProfile(p: Profile | null): void {
  try {
    const s = currentSession()
    if (!p || !s) localStorage.removeItem(PROFILE_KEY)
    else
      localStorage.setItem(
        PROFILE_KEY,
        JSON.stringify({ id: s.user.id, username: p.username, avatar_url: p.avatar_url?.startsWith('http') ? p.avatar_url : null }),
      )
  } catch {
    // storage blocked: the app just asks the server each time
  }
}

/* ---------- Phone verification (DEV STUB) ---------- */

/** Creates the short code the user sends to Kinspirit's WhatsApp number. */
export async function createPhoneChallenge(_phone: string): Promise<string> {
  await wait(300)
  return `KIN-${Math.floor(1000 + Math.random() * 9000)}`
}

/** Asks the server whether the WhatsApp message with the code has arrived. */
export async function checkPhoneVerified(_phone: string): Promise<boolean> {
  await wait(600)
  return true
}

export async function sendSmsCode(_phone: string): Promise<void> {
  await wait(400)
}

export async function verifySmsCode(_phone: string, code: string): Promise<boolean> {
  await wait(500)
  return code === DEV_CODE
}

/* ---------- Contacts and chat (real) ---------- */

export type Person = { id: string; username: string; avatar_url: string | null }

export type Conversation = {
  id: string
  kind: 'direct' | 'group'
  title: string | null
  last_message_at: string
  other_id: string | null
  other_username: string | null
  other_avatar: string | null
  last_body: string | null
  last_sender: string | null
  last_sender_name: string | null
  unread: number
  mentioned?: boolean // someone wrote @me in an unread message
  pinned?: boolean // I pinned this chat to the top
}

export type Message = {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  created_at: string
  kind?: 'text' | 'audio' | 'voice' | 'call' | 'image' | 'video' | 'file' | 'sticker' | 'system'
  duration?: number | null
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
  reply_to?: string | null
  edited_at?: string | null
  deleted_at?: string | null
  updated_at?: string
  file_type?: string | null
  media_w?: number | null
  media_h?: number | null
  call_status?: 'ringing' | 'answered' | 'declined' | 'missed' | 'ended' | 'cancelled' | null
  call_ringing_at?: string | null
  call_answered_at?: string | null
  call_ended_at?: string | null
  status?: 'sending' | 'failed'
}

export const myId = (): string => currentSession()?.user.id ?? ''

export const searchPeople = (q: string) => db.rpc<Person[]>('search_profiles', { q })
export const listContacts = () => db.rpc<Person[]>('my_contacts', {})
export const addContact = async (other: string) => void (await db.rpc<unknown>('add_contact', { other }))
export const removeContact = async (other: string) => void (await db.rpc<unknown>('remove_contact', { other }))
export const startChat = (other: string) => db.rpc<string>('start_direct_chat', { other })
export const listConversations = () => db.rpc<Conversation[]>('my_conversations', {})
export const markRead = async (cid: string) => void (await db.rpc<unknown>('mark_read', { cid }))

const MESSAGE_COLUMNS =
  'id,conversation_id,sender_id,body,created_at,kind,file_path,file_name,file_size,duration,reply_to,edited_at,deleted_at,updated_at,file_type,media_w,media_h,call_status,call_ringing_at,call_answered_at,call_ended_at'

/** First call: the latest 200 messages. With `after`: only messages changed since that time (200 at a time). */
export async function fetchMessages(cid: string, after?: string): Promise<Message[]> {
  if (after) {
    return db.select<Message>(
      `messages?conversation_id=eq.${cid}&updated_at=gte.${encodeURIComponent(after)}&order=updated_at.asc&limit=200&select=${MESSAGE_COLUMNS}`,
    )
  }
  const rows = await db.select<Message>(
    `messages?conversation_id=eq.${cid}&order=created_at.desc&limit=200&select=${MESSAGE_COLUMNS}`,
  )
  return rows.reverse()
}

/** Older history: the `limit` messages just before a moment, oldest first. */
export async function fetchBefore(cid: string, iso: string, limit = 100): Promise<Message[]> {
  const rows = await db.select<Message>(
    `messages?conversation_id=eq.${cid}&created_at=lt.${encodeURIComponent(iso)}&order=created_at.desc&limit=${limit}&select=${MESSAGE_COLUMNS}`,
  )
  return rows.reverse()
}

/** Finds messages in one chat whose text or file name contains `q` (newest first, up to 50). */
export async function searchMessages(cid: string, q: string): Promise<Message[]> {
  // characters that mean something inside a PostgREST filter are dropped from the search word
  const word = q.trim().replace(/[*%,()\\]/g, ' ').replace(/\s+/g, ' ').trim()
  if (word.length < 2) return []
  const pat = encodeURIComponent(`*${word}*`)
  return db.select<Message>(
    `messages?conversation_id=eq.${cid}&deleted_at=is.null&kind=in.(text,audio,file,image,video)&or=(body.ilike.${pat},file_name.ilike.${pat})&order=created_at.desc&limit=50&select=${MESSAGE_COLUMNS}`,
  )
}

/** Everything from one moment onwards (oldest first, up to 500): used to open the history around a search result. */
export const fetchFrom = (cid: string, iso: string) =>
  db.select<Message>(
    `messages?conversation_id=eq.${cid}&created_at=gte.${encodeURIComponent(iso)}&order=created_at.asc&limit=500&select=${MESSAGE_COLUMNS}`,
  )

/** Sending the same message id twice is safe, so retrying never makes duplicates. */
export async function sendMessage(m: { id: string; conversation_id: string; body: string; kind?: 'text' | 'call' | 'sticker'; reply_to?: string | null }): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  try {
    await db.insert('messages', { id: m.id, conversation_id: m.conversation_id, sender_id: s.user.id, body: m.body, ...(m.kind ? { kind: m.kind } : {}), ...(m.reply_to ? { reply_to: m.reply_to } : {}) })
  } catch (e) {
    if (e instanceof ApiError && e.code === '23505') return
    throw e
  }
}


export const MAX_AUDIO_BYTES = 50 * 1024 * 1024
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024

export const audioPath = (cid: string, id: string, name: string) => {
  const ext = (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? 'audio').toLowerCase()
  return `${cid}/${id}.${ext}`
}

/** Uploads the file, then posts the message. Safe to retry: same id, same path. */
export async function sendAudio(m: { id: string; conversation_id: string; file: File }): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  const path = audioPath(m.conversation_id, m.id, m.file.name)
  // Phones often leave the type empty, so it is worked out from the file's name.
  const type = audioType(m.file.name, m.file.type) || 'audio/mpeg'
  await storage.uploadFile(path, m.file, type)
  try {
    await db.insert('messages', {
      id: m.id,
      conversation_id: m.conversation_id,
      sender_id: s.user.id,
      body: m.file.name.slice(0, 200) || 'Audio',
      kind: 'audio',
      file_path: path,
      file_name: m.file.name.slice(0, 200) || 'Audio',
      file_size: m.file.size,
      file_type: type,
    })
  } catch (e) {
    if (e instanceof ApiError && e.code === '23505') return
    throw e
  }
}

/** Uploads a photo, video or any file with its own name and format, then posts the message. Safe to retry. */
export async function sendMedia(m: {
  id: string
  conversation_id: string
  kind: 'image' | 'video' | 'file'
  file: Blob
  name: string
  type: string
  width?: number
  height?: number
  duration?: number
  onProgress?: (f: number) => void
}): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  const path = audioPath(m.conversation_id, m.id, m.name)
  const type = m.type || 'application/octet-stream'
  if (m.onProgress) await storage.uploadFileWithProgress(path, m.file, type, m.onProgress)
  else await storage.uploadFile(path, m.file, type)
  try {
    await db.insert('messages', {
      id: m.id,
      conversation_id: m.conversation_id,
      sender_id: s.user.id,
      body: m.name.slice(0, 200) || 'File',
      kind: m.kind,
      file_path: path,
      file_name: m.name.slice(0, 200) || 'File',
      file_size: m.file.size,
      file_type: type,
      ...(m.width ? { media_w: m.width, media_h: m.height } : {}),
      ...(m.duration ? { duration: Math.round(m.duration) } : {}),
    })
  } catch (e) {
    if (e instanceof ApiError && e.code === '23505') return
    throw e
  }
  // A document also goes into the chat's library. The message is already sent, so this never fails it;
  // anything missed is picked up when the library is next opened.
  if (m.kind === 'file') {
    void import('./shelf')
      .then((s) => s.keepPosted({ id: m.id, conversation_id: m.conversation_id, file_path: path, file_name: m.name, file_size: m.file.size, file_type: type }))
      .catch(() => undefined)
  }
}

export type AudioMessage = Message & { from: string }

/** Audio that friends sent me, newest first, with the sender's username. */
export async function listReceivedAudio(): Promise<AudioMessage[]> {
  const me = myId()
  const rows = await db.select<Message>(
    `messages?kind=eq.audio&deleted_at=is.null&sender_id=neq.${me}&order=created_at.desc&limit=100&select=${MESSAGE_COLUMNS}`,
  )
  const ids = [...new Set(rows.map((r) => r.sender_id))]
  const names = new Map<string, string>()
  if (ids.length) {
    const ps = await db.select<{ id: string; username: string }>(`profiles?id=in.(${ids.join(',')})&select=id,username`)
    ps.forEach((p) => names.set(p.id, p.username))
  }
  return rows.map((r) => ({ ...r, from: names.get(r.sender_id) ?? 'a friend' }))
}

export const downloadAudioFile = (path: string) => storage.downloadFile(path)

// ---- bio: a short write-up about yourself, shown on your profile ----
export const BIO_MAX = 300

/** Tidies a bio before saving: plain text, no odd characters, at most two blank-line breaks in a row, 300 characters. */
export function cleanBio(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, BIO_MAX)
    .trim()
}

/** Saves my bio (an empty one removes it). */
export async function setMyBio(text: string): Promise<string> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  const bio = cleanBio(text)
  try {
    await db.update('profiles', s.user.id, { bio: bio || null })
  } catch (e) {
    if (e instanceof ApiError && /bio|column|schema/i.test(e.message)) throw new ApiError('bio_not_ready', 'Bio is not switched on yet. The latest database update is needed.')
    throw e
  }
  return bio
}

/** When someone joined and what they wrote about themselves. Works even before the bio database update is run. */
export async function profileDetails(id: string): Promise<{ since: string | null; bio: string | null }> {
  try {
    const rows = await db.select<{ created_at: string; bio: string | null }>(`profiles?id=eq.${id}&select=created_at,bio`)
    return { since: rows[0]?.created_at ?? null, bio: rows[0]?.bio?.trim() || null }
  } catch {
    return { since: await profileSince(id).catch(() => null), bio: null }
  }
}

/** When a person joined Kinspirit (month and year are shown on their profile). */
export async function profileSince(id: string): Promise<string | null> {
  const rows = await db.select<{ created_at: string }>(`profiles?id=eq.${id}&select=created_at`)
  return rows[0]?.created_at ?? null
}

/** Usernames for some people, by id. */
export async function usernames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!ids.length) return out
  const ps = await db.select<{ id: string; username: string }>(`profiles?id=in.(${ids.join(',')})&select=id,username`)
  ps.forEach((p) => out.set(p.id, p.username))
  return out
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Profile photos for some people, by id (people without a photo map to null). */
export async function avatarsFor(ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const clean = [...new Set(ids)].filter((i) => UUID_RE.test(i))
  if (!clean.length) return out
  const ps = await db.select<{ id: string; avatar_url: string | null }>(`profiles?id=in.(${clean.join(',')})&select=id,avatar_url`)
  ps.forEach((p) => out.set(p.id, p.avatar_url))
  clean.forEach((i) => !out.has(i) && out.set(i, null))
  return out
}

/** Usernames for some people, by id (also people who have since left a group). */
export async function usernamesFor(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const clean = [...new Set(ids)].filter((i) => UUID_RE.test(i))
  if (!clean.length) return out
  const ps = await db.select<{ id: string; username: string }>(`profiles?id=in.(${clean.join(',')})&select=id,username`)
  ps.forEach((p) => out.set(p.id, p.username))
  return out
}

/** The group's history: who added, removed, promoted or renamed, and who left (newest first). */
export async function groupHistory(cid: string): Promise<Message[]> {
  if (!UUID_RE.test(cid)) return []
  return db.select<Message>(`messages?conversation_id=eq.${cid}&kind=eq.system&order=created_at.desc&limit=100&select=${MESSAGE_COLUMNS}`)
}

/** Voice notes and audio files that others sent me recently, in any of my chats. */
export async function listIncomingMedia(days = 30): Promise<Message[]> {
  const me = myId()
  const since = encodeURIComponent(new Date(Date.now() - days * 86400000).toISOString())
  return db.select<Message>(
    `messages?kind=in.(audio,voice,image,video,file)&deleted_at=is.null&sender_id=neq.${me}&created_at=gte.${since}&file_path=not.is.null&order=created_at.desc&limit=80&select=${MESSAGE_COLUMNS}`,
  )
}
export const deleteServerFile = (path: string) => storage.deleteFile(path)

/** What a chat's "Media, links and docs" screen lists. */
export type MediaGroup = 'media' | 'docs' | 'links'

/**
 * One page (60) of a chat's photos and videos, documents and audio files, or messages that may hold links, newest first.
 * Pass the `created_at` of the last row you have as `before` to get the next page. Links are checked again on the phone.
 */
export async function listChatMedia(cid: string, group: MediaGroup, before?: string, limit = 60): Promise<Message[]> {
  if (!UUID_RE.test(cid)) return []
  const kinds = group === 'media' ? 'kind=in.(image,video)' : group === 'docs' ? 'kind=in.(file,audio)' : 'kind=eq.text&or=(body.ilike.*http*,body.ilike.*www.*)'
  const page = before ? `&created_at=lt.${encodeURIComponent(before)}` : ''
  return db.select<Message>(`messages?conversation_id=eq.${cid}&deleted_at=is.null&${kinds}${page}&order=created_at.desc&limit=${limit}&select=${MESSAGE_COLUMNS}`)
}


// ---- groups ----
export type GroupMember = { id: string; username: string; avatar_url: string | null; role: 'admin' | 'member' }

export const createGroup = (title: string, memberIds: string[]) =>
  db.rpc<string>('create_group', { group_title: title, member_ids: memberIds })
export const groupMembers = (cid: string) => db.rpc<GroupMember[]>('group_members', { cid })
export const addGroupMembers = async (cid: string, memberIds: string[]) =>
  void (await db.rpc<unknown>('add_group_members', { cid, member_ids: memberIds }))
export const removeGroupMember = async (cid: string, who: string) =>
  void (await db.rpc<unknown>('remove_group_member', { cid, who }))
export const setGroupAdmin = async (cid: string, who: string, makeAdmin: boolean) =>
  void (await db.rpc<unknown>('set_group_admin', { cid, who, make_admin: makeAdmin }))
export const renameGroup = async (cid: string, newTitle: string) =>
  void (await db.rpc<unknown>('rename_group', { cid, new_title: newTitle }))
export type GroupRules = { only_admins_send: boolean; only_admins_add: boolean; my_role: 'admin' | 'member' }
export const groupRules = async (cid: string): Promise<GroupRules | null> =>
  (await db.rpc<GroupRules[]>('group_rules', { cid }))[0] ?? null
export const setGroupRules = async (cid: string, adminsSend: boolean, adminsAdd: boolean) =>
  void (await db.rpc<unknown>('set_group_rules', { cid, admins_send: adminsSend, admins_add: adminsAdd }))
export const leaveGroup = async (cid: string) => void (await db.rpc<unknown>('leave_group', { cid }))
/** True when everyone who should receive the file has now saved it. */
export const audioSaved = (mid: string) => db.rpc<boolean>('audio_saved', { mid })


/** Uploads a recorded voice note, then posts the message. Safe to retry. */
export async function sendVoice(m: { id: string; conversation_id: string; blob: Blob; seconds: number; wave?: string }): Promise<void> {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  const type = (m.blob.type || 'audio/webm').split(';')[0]
  const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
  const path = `${m.conversation_id}/${m.id}.${ext}`
  await storage.uploadFile(path, m.blob, type)
  try {
    await db.insert('messages', {
      id: m.id,
      conversation_id: m.conversation_id,
      sender_id: s.user.id,
      body: m.wave ? `Voice note${m.wave}` : 'Voice note',
      kind: 'voice',
      file_path: path,
      file_name: `voice.${ext}`,
      file_size: m.blob.size,
      duration: Math.max(1, Math.round(m.seconds)),
    })
  } catch (e) {
    if (e instanceof ApiError && e.code === '23505') return
    throw e
  }
}


// ---- ringing ----
export type IncomingCall = {
  id: string
  conversation_id: string
  kind: 'direct' | 'group'
  title: string | null
  caller_id: string
  caller_username: string
  caller_avatar: string | null
  video?: boolean
  created_at: string
}
export const startCallRpc = async (cid: string) => (await db.rpc<{ id: string; mine: boolean }[]>('start_call', { cid }))[0]
export const inviteToCall = (cid: string, uid: string) => db.rpc<string>('invite_to_call', { cid, uid })
export const incomingCalls = () => db.rpc<IncomingCall[]>('incoming_calls', {})
export const answerCall = (mid: string) => db.rpc<string | null>('answer_call', { mid })
export const declineCall = async (mid: string) => void (await db.rpc<unknown>('decline_call', { mid }))
export const endCall = async (mid: string, failed = false) => void (await db.rpc<unknown>('end_call', { mid, failed }))
export const callRow = async (mid: string) =>
  (await db.select<Message>(`messages?id=eq.${mid}&select=id,call_status,call_ringing_at,call_answered_at`))[0] ?? null

// ---- calls ----
export type CallPass = Pass
export const callPass = (cid: string) => functions.invoke<CallPass>('agora-token', { action: 'join', cid })
/** A second pass, for the separate connection that carries my screen share. */
export const screenPass = (cid: string) => functions.invoke<ScreenPass>('agora-token', { action: 'screen', cid })
// ---- who is in the call (step 105) ----
export const callBeat = (cid: string) => db.rpc<number>('call_beat', { cid })
export const callLeave = async (cid: string) => void (await db.rpc<unknown>('call_leave', { cid }))
export const callOngoing = async (cid: string) => (await db.rpc<{ call_id: string | null; count: number }[] | null>('call_ongoing', { cid }))?.[0] ?? null
export type RosterPerson = { user_id: string; username: string; avatar_url: string | null }
/** Host: marks a group call or meeting as over for everyone (step 111). */
export const callEndAll = async (cid: string) => void (await db.rpc<unknown>('call_end_all', { cid }))
export const callRoster = (cid: string) => db.rpc<RosterPerson[]>('call_roster', { cid })
export type CallAttendee = RosterPerson & { joined_at: string; seconds: number }
export const callSummary = (mid: string) => db.rpc<CallAttendee[]>('call_summary', { mid })
export const callSetVideo = (mid: string) => db.rpc<unknown>('call_set_video', { mid })
/** Was this call started as a video call? False if unknown (offline, or the database is not updated yet). */
export async function callIsVideo(mid: string): Promise<boolean> {
  try {
    return !!(await db.select<{ call_video?: boolean }>(`messages?id=eq.${mid}&select=call_video`))?.[0]?.call_video
  } catch {
    return false
  }
}
export const callPresent = (cid: string) => db.rpc<RosterPerson[]>('call_present', { cid })
export const callStatus = (cid: string) =>
  functions.invoke<{ active: boolean; count: number }>('agora-token', { action: 'status', cid })
export const callHost = (cid: string, action: 'mute_all' | 'lock_all' | 'unlock_all' | 'remove' | 'mute' | 'end', identity?: string) =>
  functions.invoke<{ ok: boolean }>('agora-token', { action, cid, identity })

// ---- host commands through the database (step 110), so they arrive even when call messaging is down ----
export const callCommand = async (cid: string, kind: 'mute' | 'mute_all' | 'lock' | 'unlock', target?: string) =>
  void (await db.rpc<unknown>('call_command', { cid, kind, target: target ?? null }))
export const callCommandsSince = (cid: string, after_id: number) => db.rpc<{ id: number; kind: string }[] | null>('call_commands_since', { cid, after_id })

// ---- edit and delete ----
export const editMessage = async (mid: string, body: string) =>
  void (await db.rpc<unknown>('edit_message', { mid, new_body: body }))

/** Deletes for everyone. Also removes the file from storage when there was one. */
export async function deleteMessage(mid: string): Promise<void> {
  const path = await db.rpc<string | null>('delete_message', { mid })
  if (path) await storage.deleteFile(path).catch(() => undefined)
}

// ---- Block & report ----
export const blockUserRpc = async (who: string) => void (await db.rpc<unknown>('block_user', { who }))
export const unblockUserRpc = async (who: string) => void (await db.rpc<unknown>('unblock_user', { who }))
export const myBlocks = () => db.rpc<Person[]>('my_blocks', {})
export const reportUserRpc = async (who: string, reason: string, mid?: string, cid?: string) =>
  void (await db.rpc<unknown>('report_user', { who, reason, mid: mid ?? null, cid: cid ?? null }))

// ---- Reactions and the general group ----
export type Reaction = { message_id: string; user_id: string; emoji: string }
export const listReactions = (cid: string) => db.rpc<Reaction[]>('conversation_reactions', { cid })
export const reactTo = async (mid: string, emoji: string | null) => void (await db.rpc<unknown>('react', { mid, new_emoji: emoji }))
export type GeneralStatus = 'member' | 'pending' | 'declined' | 'none'
export const generalStatus = () => db.rpc<GeneralStatus>('general_status', {})
export const requestGeneral = () => db.rpc<GeneralStatus>('request_general', {})
export type JoinRequest = { user_id: string; username: string; avatar_url: string | null; created_at: string }
export const joinRequestsFor = (cid: string) => db.rpc<JoinRequest[]>('join_requests_for', { cid })
export const reviewJoinRequest = async (cid: string, uid: string, approve: boolean) =>
  void (await db.rpc<unknown>('review_join_request', { cid, uid, approve }))

// ---- Find friends by phone number ----
export const matchPhones = (nums: string[]) => db.rpc<Person[]>('match_phones', { nums })
export const setDiscoverable = async (on_off: boolean) => void (await db.rpc<unknown>('set_discoverable', { on_off }))
export const myDiscoverable = () => db.rpc<boolean>('my_discoverable', {})

// ---- Ticks and profile links ----
export type Receipts = { delivered_at: string | null; read_at: string | null }
export const chatReceipts = async (cid: string): Promise<Receipts> =>
  (await db.rpc<Receipts[]>('chat_receipts', { cid }))[0] ?? { delivered_at: null, read_at: null }
export const setTypingRpc = async (cid: string, on: boolean) => void (await db.rpc<unknown>('set_typing', { cid, is_on: on }))
export const whoTyping = async (cid: string) => (await db.rpc<{ username: string }[]>('who_typing', { cid })).map((r) => r.username)
export const markDelivered = async () => void (await db.rpc<unknown>('mark_delivered', {}))
export const profileByUsername = async (u: string): Promise<Person | null> =>
  (await db.rpc<Person[]>('profile_by_username', { u }))[0] ?? null

// ---- scheduled meetings ----
export type MeetingState = 'cancelled' | 'upcoming' | 'open' | 'ended'
export type Meeting = {
  id: string
  title: string
  starts_at: string
  duration_min: number
  host_id: string
  host_username: string
  is_host: boolean
  invited?: number
  state: MeetingState
}

const MEETING_ERRORS: Record<string, string> = {
  meeting_title: 'Give the meeting a name (up to 80 letters).',
  meeting_length: 'A meeting can last from 5 minutes to 8 hours.',
  meeting_time: 'Pick a time that has not passed yet, within the next year.',
  meeting_too_many: 'You have too many meetings scheduled. Cancel one first.',
  meeting_too_big: 'A meeting can invite up to 149 people.',
}

export async function createMeeting(m: { title: string; startsAt: Date; minutes: number; invitees: string[] }): Promise<string> {
  try {
    return await db.rpc<string>('create_meeting', { t: m.title, starts: m.startsAt.toISOString(), mins: m.minutes, invitees: m.invitees })
  } catch (e) {
    if (e instanceof ApiError) {
      const hit = Object.keys(MEETING_ERRORS).find((k) => e.raw.includes(k))
      if (hit) throw new ApiError(hit, MEETING_ERRORS[hit], e.status)
    }
    throw e
  }
}
export const myMeetings = () => db.rpc<Meeting[]>('my_meetings', {})
export const meetingDetails = async (mid: string): Promise<Meeting | null> =>
  (await db.rpc<Meeting[]>('meeting_details', { mid }))[0] ?? null
export const cancelMeeting = async (mid: string) => void (await db.rpc<unknown>('cancel_meeting', { mid }))

// ---- meeting chat ----
export type MeetingMessage = { id: string; sender_id: string; username: string; avatar_url: string | null; body: string; created_at: string }

const CHAT_ERRORS: Record<string, string> = {
  meeting_chat_closed: 'The meeting chat is closed.',
  meeting_chat_empty: 'Type a message first (up to 1000 letters).',
  meeting_chat_slow: 'You are sending too fast. Wait a moment.',
}
export async function sendMeetingMessage(mid: string, msg: string): Promise<void> {
  try {
    await db.rpc<string>('send_meeting_message', { mid, msg })
  } catch (e) {
    if (e instanceof ApiError) {
      const hit = Object.keys(CHAT_ERRORS).find((k) => e.raw.includes(k))
      if (hit) throw new ApiError(hit, CHAT_ERRORS[hit], e.status)
    }
    throw e
  }
}
export const meetingMessagesSince = (mid: string, since?: string) =>
  db.rpc<MeetingMessage[]>('meeting_messages_since', { mid, since: since ?? null })


// ---- workspaces (organisations with their own people, roles and channels) ----
export type WorkspaceRow = { id: string; name: string; my_role: 'owner' | 'admin' | 'member'; members: number }
export type WorkspaceMember = { id: string; username: string; avatar_url: string | null; role: 'owner' | 'admin' | 'member' }
export type WorkspaceChannel = { id: string; title: string; kind: 'announcements' | 'general' | 'channel' }
export type WorkspaceInfo = { id: string; name: string; my_role: 'owner' | 'admin' | 'member'; members: WorkspaceMember[]; channels: WorkspaceChannel[] }

const WORKSPACE_ERRORS: [string, string][] = [
  ['workspace name must', 'Give the workspace a name (up to 40 letters).'],
  ['too many workspaces', 'You can create up to 5 workspaces.'],
  ['workspace is full', 'This workspace is full (2,000 people).'],
  ['owner cannot leave', 'The owner cannot leave. Delete the workspace instead.'],
  ['channel name must', 'Give the channel a name (up to 30 letters).'],
  ['too many channels', 'A workspace can have up to 20 channels.'],
  ['not allowed', 'Only workspace admins can do that.'],
]

async function ws<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await db.rpc<T>(fn, args)
  } catch (e) {
    if (e instanceof ApiError) {
      const hit = WORKSPACE_ERRORS.find(([k]) => e.raw.includes(k))
      if (hit) throw new ApiError('workspace', hit[1], e.status, e.raw)
    }
    throw e
  }
}

export const createWorkspace = (wname: string) => ws<string>('create_workspace', { wname })
export const myWorkspaces = () => ws<WorkspaceRow[]>('my_workspaces', {})
export const workspaceDetails = (wid: string) => ws<WorkspaceInfo>('workspace_details', { wid })
export const addWorkspaceMembers = async (wid: string, member_ids: string[]) => void (await ws<unknown>('add_workspace_members', { wid, member_ids }))
export const removeWorkspaceMember = async (wid: string, who: string) => void (await ws<unknown>('remove_workspace_member', { wid, who }))
export const setWorkspaceRole = async (wid: string, who: string, make_admin: boolean) =>
  void (await ws<unknown>('set_workspace_role', { wid, who, make_admin }))
export const leaveWorkspace = async (wid: string) => void (await ws<unknown>('leave_workspace', { wid }))
export const deleteWorkspace = async (wid: string) => void (await ws<unknown>('delete_workspace', { wid }))
export const createWorkspaceChannel = (wid: string, cname: string) => ws<string>('create_workspace_channel', { wid, cname })


// ---- group invite links ----
export type GroupPreview = { conversation_id: string; title: string; members: number; already: boolean }

const LINK_ERRORS: [string, string][] = [
  ['link_expired', 'This call link has expired. Ask the person for a new one.'],
  ['link_members_only', 'Only people in this chat can make a call link.'],
  ['no_link_general', 'This group cannot have an invite link. People ask to join it instead.'],
  ['invalid_link', 'This invite link is not valid any more. Ask for a new one.'],
  ['group is full', 'This group is full (2,000 people).'],
  ['too many pinned chats', 'You can pin up to 3 chats. Unpin one first.'],
  ['description too long', 'The description can be up to 500 letters.'],
  ['bad photo address', 'That photo could not be used.'],
  ['cannot pin that', 'That message cannot be pinned.'],
  ['not allowed', 'Only group admins can do that.'],
]

async function linkCall<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await db.rpc<T>(fn, args)
  } catch (e) {
    if (e instanceof ApiError) {
      const hit = LINK_ERRORS.find(([k]) => e.raw.includes(k))
      if (hit) throw new ApiError('invite', hit[1], e.status, e.raw)
    }
    throw e
  }
}

export const groupInviteGet = (cid: string) => linkCall<string | null>('group_invite_get', { cid })
export const groupInviteMake = (cid: string, fresh = false) => linkCall<string>('group_invite_make', { cid, fresh })
export const groupInviteOff = async (cid: string) => void (await linkCall<unknown>('group_invite_off', { cid }))
export const groupInvitePreview = async (link_code: string): Promise<GroupPreview | null> =>
  (await linkCall<GroupPreview[]>('group_invite_preview', { link_code }))[0] ?? null
// ---- call links ----
export type CallLinkPreview = { title: string; by: string | null; kind: 'direct' | 'group' }
export type CallLinkJoin = { conversation_id: string; title: string; kind: 'direct' | 'group'; guest: boolean }

/** The link code for this call (made on first use, kept for 12 hours). `fresh` stops the old link and makes a new one. */
export const callLinkMake = (cid: string, fresh = false) => linkCall<string>('call_link_make', { cid, fresh })
export const callLinkPreview = async (link_code: string): Promise<CallLinkPreview | null> =>
  (await linkCall<CallLinkPreview[]>('call_link_preview', { link_code }))[0] ?? null
export const joinCallByLink = async (link_code: string): Promise<CallLinkJoin> => {
  const r = (await linkCall<CallLinkJoin[]>('join_call_by_link', { link_code }))[0]
  if (!r) throw new ApiError('invite', 'This call link has expired. Ask the person for a new one.')
  return r
}
export const joinGroupByCode = (link_code: string) => linkCall<string>('join_group_by_code', { link_code })


// ---- group description and photo, pinned messages, pinned chats ----
export type GroupDetails = { description: string | null; cover_url: string | null; created_at: string }

export const groupInfo = async (cid: string): Promise<GroupDetails | null> => (await linkCall<GroupDetails[]>('group_info', { cid }))[0] ?? null
export const setGroupDescription = async (cid: string, new_description: string) =>
  void (await linkCall<unknown>('set_group_description', { cid, new_description }))

/** Sets (or, with null, removes) the group's cover photo. `photo` is a cropped picture from the cropper. */
export async function setGroupCover(cid: string, photo: string | null): Promise<string | null> {
  let url: string | null = null
  if (photo) {
    const s = currentSession()
    if (!s) throw new ApiError('no_session', 'Please log in again.')
    url = await storage.uploadGroupCover(s.user.id, cid, await (await fetch(photo)).blob())
  }
  await linkCall<unknown>('set_group_cover', { cid, new_url: url })
  return url
}

export const pinChat = async (cid: string, pin: boolean) => void (await linkCall<unknown>('pin_chat', { cid, pin }))
export const pinMessage = async (mid: string, pin: boolean) => void (await linkCall<unknown>('pin_message', { mid, pin }))
export const pinnedMessages = (cid: string) => linkCall<Message[]>('pinned_messages_for', { cid })

// ---- communities and their sub-groups ----
export type CommunityRow = { id: string; name: string; description: string | null; my_role: 'owner' | 'admin' | 'member'; members: number; groups: number }
export type CommunityGroup = { id: string; title: string; kind: 'announcements' | 'group'; cover_url: string | null; members: number; joined: boolean }
export type CommunityInfo = {
  id: string
  name: string
  description: string | null
  my_role: 'owner' | 'admin' | 'member'
  members: WorkspaceMember[]
  groups: CommunityGroup[]
}

const COMMUNITY_ERRORS: [string, string][] = [
  ['community name must', 'Give the community a name (up to 60 letters).'],
  ['description too long', 'The description can be up to 500 letters.'],
  ['too many communities', 'You can create up to 5 communities.'],
  ['community is full', 'This community is full (2,000 people).'],
  ['the owner cannot leave', 'The owner cannot leave. Delete the community instead.'],
  ['group name must', 'Give the group a name (up to 30 letters).'],
  ['too many groups', 'A community can have up to 30 groups.'],
  ['group is full', 'That group is full.'],
  ['not allowed', 'Only community admins can do that.'],
]

async function comm<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await db.rpc<T>(fn, args)
  } catch (e) {
    if (e instanceof ApiError) {
      const hit = COMMUNITY_ERRORS.find(([k]) => e.raw.includes(k))
      if (hit) throw new ApiError('community', hit[1], e.status, e.raw)
    }
    throw e
  }
}

export const createCommunity = (cname: string, cdesc: string) => comm<string>('create_community', { cname, cdesc })
export const myCommunities = () => comm<CommunityRow[]>('my_communities', {})
export const communityDetails = (cid: string) => comm<CommunityInfo>('community_details', { cid })
export const addCommunityMembers = async (cid: string, member_ids: string[]) => void (await comm<unknown>('add_community_members', { cid, member_ids }))
export const removeCommunityMember = async (cid: string, who: string) => void (await comm<unknown>('remove_community_member', { cid, who }))
export const setCommunityRole = async (cid: string, who: string, make_admin: boolean) => void (await comm<unknown>('set_community_role', { cid, who, make_admin }))
export const leaveCommunity = async (cid: string) => void (await comm<unknown>('leave_community', { cid }))
export const deleteCommunity = async (cid: string) => void (await comm<unknown>('delete_community', { cid }))
export const createCommunityGroup = (cid: string, gname: string) => comm<string>('create_community_group', { cid, gname })
export const joinCommunityGroup = async (cid: string, gid: string) => void (await comm<unknown>('join_community_group', { cid, gid }))

/** A community group's title without the community's name in front ("Grace · Youth" shows as "Youth"). */
export const groupShortName = (title: string): string => (title.includes(' · ') ? title.split(' · ').slice(1).join(' · ') : title)

// ---- "added you" notices ----
export type AddedMe = Person & { added_at: string; seen: boolean }
export const addedMe = () => db.rpc<AddedMe[]>('added_me', {})
export const markAddedSeen = async () => void (await db.rpc<unknown>('mark_added_seen', {}))

// ---- who is online ----
export type PresenceChoice = 'available' | 'busy' | 'invisible'
export type PresenceState = 'online' | 'busy' | 'offline'
export type PresenceRow = { id: string; state: PresenceState; last_seen: string | null }
export const pingPresence = async () => void (await db.rpc<unknown>('ping_presence', {}))
export const setPresence = async (new_state: PresenceChoice) => void (await db.rpc<unknown>('set_presence', { new_state }))
export const myPresence = () => db.rpc<PresenceChoice>('my_presence', {})
export const presenceOf = (ids: string[]) => db.rpc<PresenceRow[]>('presence_of', { ids })
export const groupOnline = async (cid: string) => (await db.rpc<{ online: number; total: number }[]>('group_online_count', { cid }))[0] ?? { online: 0, total: 0 }
