// Where the Bible text comes from.
//  - KJV is a file that ships with the app (public/bible/kjv.json): works offline, costs nothing per chapter.
//  - Every other version (NIV, NKJV, NLT, NASB, Amplified, GNT, WEB ...) comes from API.Bible through the
//    "bible-proxy" Edge Function, so the API key stays on the server. A chapter is kept on the phone after the
//    first time, so reading it again uses no data.
import { ApiError, functions } from '../supabase'
import { BOOKS, bookIndex } from './books'
import { parseChapterJson, parseChapterText, type Verse } from './verses'

export type Version = { id: string; abbr: string; name: string; source: 'local' | 'api'; apiId?: string }

export const KJV: Version = { id: 'KJV', abbr: 'KJV', name: 'King James Version', source: 'local' }

/** Versions people asked for first, in the order they are listed. */
const PREFERRED = ['NIV', 'NKJV', 'NLT', 'NASB', 'AMP', 'AMPC', 'GNT', 'GNB', 'CSB', 'MSG', 'WEB', 'ESV']

export type Chapter = { verses: Verse[]; copyright?: string }

// ---------- device cache (Cache API: survives restarts, works offline) ----------

const CACHE = 'kinspirit-bible-v1'
const keyUrl = (k: string) => `${location.origin}/__bible/${encodeURIComponent(k)}`

async function cacheGet<T>(k: string): Promise<T | null> {
  try {
    if (typeof caches === 'undefined') return null
    const hit = await (await caches.open(CACHE)).match(keyUrl(k))
    return hit ? ((await hit.json()) as T) : null
  } catch {
    return null
  }
}
async function cachePut(k: string, v: unknown) {
  try {
    if (typeof caches === 'undefined') return
    await (await caches.open(CACHE)).put(keyUrl(k), new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } }))
  } catch {
    /* storage full or blocked: it is simply fetched again next time */
  }
}

// ---------- KJV (bundled) ----------

let kjv: Promise<string[][][]> | null = null
function loadKjv(): Promise<string[][][]> {
  if (!kjv) {
    kjv = (async () => {
      const hit = await cacheGet<{ b: string[][][] }>('file:kjv')
      if (hit) return hit.b
      const r = await fetch('/bible/kjv.json')
      if (!r.ok) throw new Error('kjv')
      const d = (await r.json()) as { b: string[][][] }
      if (!Array.isArray(d.b) || d.b.length !== 66) throw new Error('kjv')
      void cachePut('file:kjv', d)
      return d.b
    })().catch((e) => {
      kjv = null // try again next time
      throw e
    })
  }
  return kjv
}

// ---------- versions ----------

const VERSIONS_KEY = 'kinspirit.bible.versions'
const WEEK = 7 * 24 * 3600_000

type ApiVersion = { id: string; abbr: string; name: string }

const rank = (abbr: string) => {
  const i = PREFERRED.indexOf(abbr.toUpperCase())
  return i < 0 ? 999 : i
}

export const asVersion = (v: ApiVersion): Version => ({ id: `api:${v.id}`, abbr: v.abbr, name: v.name, source: 'api', apiId: v.id })

/** KJV plus every version the server's API.Bible account can use. If the server cannot be reached, just KJV (and what was saved before). */
export async function listVersions(): Promise<Version[]> {
  let api: ApiVersion[] = []
  try {
    const saved = JSON.parse(localStorage.getItem(VERSIONS_KEY) ?? 'null') as { at: number; list: ApiVersion[] } | null
    if (saved && Date.now() - saved.at < WEEK) api = saved.list
  } catch {
    /* nothing saved */
  }
  if (!api.length) {
    try {
      const r = await functions.invoke<{ versions: ApiVersion[] }>('bible-proxy', { action: 'versions', lang: 'eng' })
      api = (r.versions ?? []).filter((v) => v.id && v.abbr)
      if (api.length) localStorage.setItem(VERSIONS_KEY, JSON.stringify({ at: Date.now(), list: api }))
    } catch {
      /* the server part is not set up, or no internet: KJV still works */
    }
  }
  const seen = new Set<string>(['KJV'])
  const list = api
    .filter((v) => (seen.has(v.abbr.toUpperCase()) ? false : (seen.add(v.abbr.toUpperCase()), true)))
    .sort((a, b) => rank(a.abbr) - rank(b.abbr) || a.abbr.localeCompare(b.abbr))
    .map(asVersion)
  return [KJV, ...list]
}

/** A version from the id that travels in a call message (we may not have the list loaded). */
export function versionFromId(id: string, known: Version[] = []): Version {
  const hit = known.find((v) => v.id === id)
  if (hit) return hit
  if (id.startsWith('api:')) return { id, abbr: id.slice(4, 12), name: 'Bible', source: 'api', apiId: id.slice(4) }
  return KJV
}

// ---------- chapters ----------

export class BibleError extends Error {}

export async function getChapter(version: Version, book: string, chapter: number): Promise<Chapter> {
  const bi = bookIndex(book)
  if (bi < 0) throw new BibleError('That book was not found.')
  if (version.source === 'local') {
    const all = await loadKjv().catch(() => {
      throw new BibleError('Could not load the Bible on this phone. Check your internet and try again.')
    })
    const verses = all[bi]?.[chapter - 1]
    if (!verses) throw new BibleError('That chapter was not found.')
    return { verses: verses.map((text, i) => ({ n: i + 1, text })) }
  }
  const chapterId = `${BOOKS[bi].id}.${chapter}`
  const key = `${version.apiId}/${chapterId}`
  const have = await cacheGet<Chapter>(key)
  if (have?.verses?.length) return have
  let r: { content?: unknown; copyright?: string }
  try {
    r = await functions.invoke<{ content?: unknown; copyright?: string }>('bible-proxy', { action: 'chapter', bibleId: version.apiId, chapterId })
  } catch (e) {
    const offline = e instanceof ApiError && (e.code === 'calls_not_ready' || e.code === 'calls_unreachable' || e.code === 'network')
    throw new BibleError(
      offline || !(e instanceof Error) || !e.message
        ? `${version.abbr} needs an internet connection the first time you read a chapter. Try again, or use KJV, which works offline.`
        : e.message,
    )
  }
  const verses = typeof r.content === 'string' ? parseChapterText(r.content) : parseChapterJson(r.content)
  if (!verses.length) throw new BibleError(`Could not read this chapter in ${version.abbr}. Try another version.`)
  const out: Chapter = { verses, ...(r.copyright ? { copyright: r.copyright } : {}) }
  void cachePut(key, out)
  return out
}

/** The first line of the copyright notice, kept short enough to sit under a verse. */
export const shortCopyright = (c?: string): string | undefined => {
  if (!c) return undefined
  const t = c.replace(/\s+/g, ' ').trim()
  return t.length > 380 ? `${t.slice(0, 377)}…` : t
}
