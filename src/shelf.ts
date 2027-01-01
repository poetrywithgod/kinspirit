// The Library: documents people keep on their profile and in their chats.
// ("library.ts" is the audio list kept on this phone; this one lives on the server.)
import { isDocument } from './docs'
import { deleteMediaRecord, listMediaMeta, saveMediaRecord } from './localdb'
import { ApiError, currentSession, db, storage } from './supabase'

export type ShelfItem = {
  id: string
  owner: string
  name: string
  mime: string
  size: number
  path: string
  is_public: boolean
  conversation_id: string | null
  message_id: string | null
  created_at: string
  removed_at?: string | null
}

export const MAX_SHELF_BYTES = 25 * 1024 * 1024
export const SHELF_QUOTA = 100 * 1024 * 1024
export const ACCEPT = '.pdf,.doc,.docx,.docm,.rtf,.odt,.xls,.xlsx,.xlsm,.ods,.csv,.tsv,.ppt,.pptx,.pptm,.odp,.pps,.txt,.md,.pages,.numbers,.key'

const me = () => {
  const s = currentSession()
  if (!s) throw new ApiError('no_session', 'Please log in again.')
  return s.user.id
}
const COLS = 'select=id,owner,name,mime,size,path,is_public,conversation_id,message_id,created_at'
const list = (where: string) => db.select<ShelfItem>(`library_items?${where}&removed_at=is.null&order=created_at.desc&limit=500&${COLS}`)

// "Only me" documents never leave the phone: nobody else can read them, so there is nothing to upload.
const LOCAL = 'own-'
export const onPhoneOnly = (i: { id: string }) => i.id.startsWith(LOCAL)

async function listPhone(): Promise<ShelfItem[]> {
  const uid = me()
  const all = await listMediaMeta().catch(() => [])
  return all
    .filter((m) => m.id.startsWith(LOCAL))
    .map((m) => ({ id: m.id, owner: uid, name: m.name, mime: m.type, size: m.size, path: '', is_public: false, conversation_id: null, message_id: null, created_at: new Date(m.added_at).toISOString() }))
}

export async function listMine(): Promise<ShelfItem[]> {
  const phone = await listPhone()
  let server: ShelfItem[] = []
  try {
    server = await list(`owner=eq.${me()}`)
  } catch (e) {
    if (!phone.length) throw e // offline: still show what is on the phone
  }
  return [...phone, ...server].sort((a, b) => b.created_at.localeCompare(a.created_at))
}
export const listPerson = (uid: string) => list(`owner=eq.${encodeURIComponent(uid)}&is_public=is.true`)
export const listChat = (cid: string) => list(`conversation_id=eq.${encodeURIComponent(cid)}`)

/** Why a file cannot go in the library, or null when it can. */
export function refuse(name: string, type: string, size: number): string | null {
  if (!isDocument(name, type)) return `${name}: only documents (PDF, Word, Excel, slides, text) go in the library.`
  if (!size) return `${name}: this file is empty.`
  if (size > MAX_SHELF_BYTES) return `${name}: too big. The limit is 25 MB.`
  return null
}

const ext = (name: string) => (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? 'file').toLowerCase()

const friendly = (e: unknown): never => {
  if (e instanceof ApiError && /library full/i.test(e.raw)) throw new ApiError('full', 'Your library is full (100 MB). Remove something first.')
  throw e
}

async function post(row: Record<string, unknown> & { path: string }) {
  try {
    await db.insert('library_items', row)
  } catch (e) {
    await storage.remove('library', [row.path]).catch(() => undefined) // no row, so no file
    friendly(e)
  }
}

export async function addFile(file: File, o: { isPublic: boolean; conversationId?: string }): Promise<void> {
  const why = refuse(file.name, file.type, file.size)
  if (why) throw new ApiError('not_allowed', why)
  const uid = me()
  const mime = file.type || 'application/octet-stream'
  if (!o.isPublic && !o.conversationId) {
    await saveMediaRecord({ id: `${LOCAL}${crypto.randomUUID()}`, name: file.name.slice(0, 200), type: mime, size: file.size, added_at: Date.now(), blob: file })
    return
  }
  const path = `${uid}/${crypto.randomUUID()}.${ext(file.name)}`
  await storage.uploadLibrary(path, file, mime)
  await post({ owner: uid, name: file.name.slice(0, 200), mime, size: file.size, path, is_public: o.isPublic, conversation_id: o.conversationId ?? null })
}

type Posted = { id: string; conversation_id: string; file_path: string | null; file_name: string | null; file_size: number | null; file_type: string | null }

/** Keeps a document I posted in a chat in that chat's library (private to the chat until I say otherwise). */
export async function keepPosted(m: Posted): Promise<void> {
  const name = (m.file_name ?? 'File').slice(0, 200)
  const size = m.file_size ?? 0
  if (!m.file_path || refuse(name, m.file_type ?? '', size)) return
  const uid = me()
  const path = `${uid}/m-${m.id}.${ext(name)}`
  try {
    await storage.copyToLibrary(m.file_path, path)
  } catch (e) {
    if (!(e instanceof ApiError && /exists|duplicate/i.test(e.raw))) throw e
  }
  try {
    await post({ owner: uid, name, mime: m.file_type ?? '', size, path, is_public: false, conversation_id: m.conversation_id, message_id: m.id })
  } catch (e) {
    if (!(e instanceof ApiError && e.code === '23505')) throw e
  }
}

/** Adds any of my earlier documents in this chat that are not in its library yet (and were never removed from it). */
export async function syncChat(cid: string): Promise<void> {
  const uid = me()
  const [posted, have] = await Promise.all([
    db.select<Posted>(
      `messages?conversation_id=eq.${encodeURIComponent(cid)}&sender_id=eq.${uid}&kind=eq.file&file_path=not.is.null&deleted_at=is.null&order=created_at.desc&limit=100&select=id,conversation_id,file_path,file_name,file_size,file_type`,
    ),
    // removed ones are included on purpose, so they do not come back
    db.select<{ message_id: string | null }>(`library_items?owner=eq.${uid}&message_id=not.is.null&select=message_id`),
  ])
  const done = new Set(have.map((h) => h.message_id))
  for (const m of posted.filter((p) => !done.has(p.id))) await keepPosted(m).catch(() => undefined)
}

/** Puts a phone-only document on my profile for everyone: this is the moment it is uploaded. */
export async function publish(item: ShelfItem, blob: Blob): Promise<void> {
  await addFile(new File([blob], item.name, { type: item.mime }), { isPublic: true })
  await deleteMediaRecord(item.id)
}

export const setPublic = (id: string, isPublic: boolean) => db.update('library_items', id, { is_public: isPublic })

/** Takes a document out of the library and deletes the stored file. The row is kept as a "removed" marker. */
export async function removeItem(item: ShelfItem): Promise<void> {
  if (onPhoneOnly(item)) return deleteMediaRecord(item.id)
  await db.update('library_items', item.id, { removed_at: new Date().toISOString(), is_public: false })
  await storage.remove('library', [item.path]).catch(() => undefined)
}

export const fetchItem = (item: ShelfItem) => storage.downloadLibrary(item.path)

/** Every stored library file of mine, for deleting the account. */
export async function myShelfPaths(): Promise<string[]> {
  const rows = await db.select<{ path: string }>(`library_items?owner=eq.${me()}&select=path`)
  return Array.isArray(rows) ? rows.map((r) => r.path).filter(Boolean) : []
}
