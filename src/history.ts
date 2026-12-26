// The history of a chat: what is kept on this phone, plus what is still only on the server.
import { fetchBefore, fetchMessages, type Message } from './api'
import { chatMeta, keepMessages, storedMessages, type ChatMeta } from './localdb'

/** How much is shown when a chat opens, and how much each scroll back to the top adds. */
export const FIRST_PAGE = 200
export const OLDER_PAGE = 100
const SYNC_PAGE = 200

export const newestChange = (rows: Message[], from = '') =>
  rows.reduce((t, r) => ((r.updated_at ?? r.created_at) > t ? (r.updated_at ?? r.created_at) : t), from)

/** What is stored on this phone for a chat. Null if nothing (or this browser cannot store). */
export async function openHistory(cid: string): Promise<(ChatMeta & { rows: Message[] }) | null> {
  try {
    void navigator.storage?.persist?.().catch(() => undefined) // ask the phone not to clear it when space runs low
    const meta = await chatMeta(cid)
    if (!meta) return null
    const rows = await storedMessages(cid, meta.floor, FIRST_PAGE)
    return rows.length ? { ...meta, rows } : null
  } catch {
    return null
  }
}

const keep = (cid: string, rows: Message[], meta: ChatMeta) => keepMessages(cid, rows, meta).catch(() => undefined) // no room, or private browsing

/**
 * Asks the server for news. With nothing yet (`meta` null) it gets the latest page; otherwise everything that changed
 * since last time, however long ago that was. Returns the new rows and the updated `meta`.
 */
export async function syncHistory(cid: string, meta: ChatMeta | null): Promise<{ rows: Message[]; meta: ChatMeta }> {
  if (!meta || !meta.cursor) {
    const rows = await fetchMessages(cid)
    const next = { floor: rows.length >= FIRST_PAGE ? rows[0].created_at : '', cursor: newestChange(rows) }
    await keep(cid, rows, next)
    return { rows, meta: next }
  }
  const all: Message[] = []
  let cursor = meta.cursor
  // The server's own timestamps decide what to fetch next (a wrong phone clock can never hide messages), with a short look-back.
  let after = new Date(new Date(cursor).getTime() - 120000).toISOString()
  for (let i = 0; i < 25; i++) {
    const rows = await fetchMessages(cid, after)
    all.push(...rows)
    cursor = newestChange(rows, cursor)
    if (rows.length < SYNC_PAGE) break
    const last = newestChange(rows)
    if (last === after) break
    after = last
  }
  const next = { floor: meta.floor, cursor }
  if (all.length) await keep(cid, all, next)
  return { rows: all, meta: next }
}

/** The page of messages before `before`: from this phone first, then from the server (and kept from then on). */
export async function olderHistory(cid: string, meta: ChatMeta, before: string): Promise<{ rows: Message[]; meta: ChatMeta; done: boolean }> {
  const stored = await storedMessages(cid, meta.floor, OLDER_PAGE, before).catch(() => [] as Message[])
  if (stored.length >= OLDER_PAGE) return { rows: stored, meta, done: false }
  if (!meta.floor) return { rows: stored, meta, done: true }
  if (stored.length) return { rows: stored, meta, done: false } // the next call continues from the server
  const edge = before < meta.floor ? before : meta.floor
  const rows = await fetchBefore(cid, edge, OLDER_PAGE)
  const next = { floor: rows.length < OLDER_PAGE ? '' : rows[0].created_at, cursor: meta.cursor }
  await keep(cid, rows, next)
  return { rows, meta: next, done: !next.floor }
}
