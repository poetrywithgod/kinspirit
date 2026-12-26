import { dropSavedWav } from './amr'
// On-device storage (IndexedDB). One database per account, so two people sharing a phone never mix files.
import { myId, type Message } from './api'

export type AudioMeta = {
  id: string // the chat message id
  name: string
  from: string
  conversation_id: string
  size: number
  duration: number
  added_at: number
}

let dbp: Promise<IDBDatabase> | null = null
let dbUser = ''

function open(): Promise<IDBDatabase> {
  const uid = myId()
  if (!dbp || dbUser !== uid) {
    dbUser = uid
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(`kinspirit-${uid}`, 4)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
        if (!db.objectStoreNames.contains('voice')) db.createObjectStore('voice')
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('msgs')) db.createObjectStore('msgs', { keyPath: 'id' }).createIndex('conv', ['conversation_id', 'created_at'])
        if (!db.objectStoreNames.contains('msgmeta')) db.createObjectStore('msgmeta')
      }
      req.onsuccess = () => {
        // A newer version of the app (another tab) wants to upgrade the storage: get out of its way.
        req.result.onversionchange = () => {
          req.result.close()
          dbp = null
        }
        resolve(req.result)
      }
      req.onerror = () => {
        dbp = null
        reject(req.error)
      }
    })
  }
  return dbp
}

function run<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest | null): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(stores, mode)
        const req = fn(tx)
        tx.oncomplete = () => resolve(req ? req.result : (undefined as T))
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

export const listAudio = async (): Promise<AudioMeta[]> =>
  (await run<AudioMeta[]>(['audio'], 'readonly', (tx) => tx.objectStore('audio').getAll())).sort(
    (a, b) => b.added_at - a.added_at,
  )

export const getAudioBlob = (id: string) =>
  run<Blob | undefined>(['blobs'], 'readonly', (tx) => tx.objectStore('blobs').get(id))

export const saveAudio = (meta: AudioMeta, blob: Blob) =>
  run<unknown>(['audio', 'blobs'], 'readwrite', (tx) => {
    tx.objectStore('blobs').put(blob, meta.id)
    return tx.objectStore('audio').put(meta)
  })

export const renameAudio = async (id: string, name: string) => {
  const all = await listAudio()
  const m = all.find((x) => x.id === id)
  if (m) await run<unknown>(['audio'], 'readwrite', (tx) => tx.objectStore('audio').put({ ...m, name }))
}

export const setAudioDuration = async (id: string, duration: number) => {
  const m = (await listAudio()).find((x) => x.id === id)
  if (m && m.duration !== duration) await run<unknown>(['audio'], 'readwrite', (tx) => tx.objectStore('audio').put({ ...m, duration }))
}

export const deleteAudio = (id: string) => {
  void dropSavedWav(id)
  return run<unknown>(['audio', 'blobs'], 'readwrite', (tx) => {
    tx.objectStore('blobs').delete(id)
    return tx.objectStore('audio').delete(id)
  })
}

// Voice notes: kept on this device so they can be replayed offline.
export const getVoice = (id: string) => run<Blob | undefined>(['voice'], 'readonly', (tx) => tx.objectStore('voice').get(id))
export const saveVoice = (id: string, blob: Blob) =>
  run<unknown>(['voice'], 'readwrite', (tx) => tx.objectStore('voice').put(blob, id))
export const listVoiceIds = () => run<IDBValidKey[]>(['voice'], 'readonly', (tx) => tx.objectStore('voice').getAllKeys())

// ---- photos, videos and files kept on the device ----
export type MediaRecord = { id: string; name: string; type: string; size: number; added_at: number; blob: Blob }

export const saveMediaRecord = (rec: MediaRecord) =>
  run<unknown>(['media'], 'readwrite', (tx) => tx.objectStore('media').put(rec)).then(() => undefined)

export const getMediaRecord = (id: string) =>
  run<MediaRecord | undefined>(['media'], 'readonly', (tx) => tx.objectStore('media').get(id))

export const listMediaIds = () =>
  run<IDBValidKey[]>(['media'], 'readonly', (tx) => tx.objectStore('media').getAllKeys()).then((k) => k.map(String))

export const deleteMediaRecord = (id: string) =>
  run<unknown>(['media'], 'readwrite', (tx) => tx.objectStore('media').delete(id)).then(() => undefined)

export type MediaMeta = Omit<MediaRecord, 'blob'>

/** Names, types and sizes of everything saved, without reading the files themselves. */
export const listMediaMeta = (): Promise<MediaMeta[]> =>
  open().then(
    (db) =>
      new Promise<MediaMeta[]>((resolve, reject) => {
        const out: MediaMeta[] = []
        const tx = db.transaction(['media'], 'readonly')
        const req = tx.objectStore('media').openCursor()
        req.onsuccess = () => {
          const c = req.result
          if (!c) return
          const { id, name, type, size, added_at } = c.value as MediaRecord
          out.push({ id, name, type, size, added_at })
          c.continue()
        }
        tx.oncomplete = () => resolve(out)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )

// ---- messages kept on this phone, so they are still here after an update, a restart or with no internet ----

/**
 * `floor`: every message of the chat from this moment on is stored ('' = the whole chat is).
 * `cursor`: the newest change received from the server, so only newer ones are asked for.
 */
export type ChatMeta = { floor: string; cursor: string }

export const chatMeta = (cid: string) => run<ChatMeta | undefined>(['msgmeta'], 'readonly', (tx) => tx.objectStore('msgmeta').get(cid))

/** Stores messages and where the stored history now starts and ends. Rows older than the floor are left out. */
export const keepMessages = (cid: string, rows: Message[], meta: ChatMeta) =>
  run<void>(['msgs', 'msgmeta'], 'readwrite', (tx) => {
    const store = tx.objectStore('msgs')
    for (const m of rows) {
      if (m.created_at < meta.floor) continue
      const copy = { ...m }
      delete copy.status
      store.put(copy)
    }
    tx.objectStore('msgmeta').put(meta, cid)
    return null
  })

/** Up to `limit` stored messages (newest of them, oldest first), optionally only those before `before`. */
export function storedMessages(cid: string, floor: string, limit: number, before?: string): Promise<Message[]> {
  if (before !== undefined && before <= floor) return Promise.resolve([])
  return open().then(
    (db) =>
      new Promise<Message[]>((resolve, reject) => {
        const out: Message[] = []
        const range = IDBKeyRange.bound([cid, floor], [cid, before ?? '\uffff'], false, before !== undefined)
        const tx = db.transaction(['msgs'], 'readonly')
        const req = tx.objectStore('msgs').index('conv').openCursor(range, 'prev')
        req.onsuccess = () => {
          const c = req.result
          if (!c || out.length >= limit) return
          out.push(c.value as Message)
          c.continue()
        }
        tx.oncomplete = () => resolve(out.reverse())
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}
