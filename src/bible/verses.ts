// Pure helpers for verses: reading API.Bible text, picking a range of verses, the message shown to the call,
// and the text that gets pasted into a chat.
import { bookById, formatReference } from './books'

export type Verse = { n: number; text: string }

/** A passage: one or more verses of a chapter, in one version. `v` is the version id ("KJV" or "api:<id>"). */
export type Passage = { v: string; book: string; chapter: number; from: number; to: number }

export const MAX_PRESENT_VERSES = 30
export const MAX_SHARE_VERSES = 30

/**
 * API.Bible returns a chapter as plain text with the verse numbers in square brackets, like "[1] In the beginning ... [2] And ...".
 * Headings, paragraph marks and extra spaces are dropped. If no numbers are found the whole text becomes one verse.
 */
export function parseChapterText(raw: string): Verse[] {
  const text = raw.replace(/\r/g, '')
  const marks = [...text.matchAll(/\[(\d+)(?:\s*-\s*\d+)?\]/g)]
  const clean = (s: string) => s.replace(/[¶ ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (marks.length === 0) {
    const whole = clean(text)
    return whole ? [{ n: 1, text: whole }] : []
  }
  const out: Verse[] = []
  marks.forEach((m, i) => {
    const start = (m.index ?? 0) + m[0].length
    const end = i + 1 < marks.length ? (marks[i + 1].index ?? text.length) : text.length
    const body = clean(text.slice(start, end))
    const n = Number(m[1])
    if (!body) return
    const last = out[out.length - 1]
    if (last && last.n === n) last.text = `${last.text} ${body}`
    else out.push({ n, text: body })
  })
  return out
}

type ApiItem = { name?: string; type?: string; text?: string; attrs?: { number?: string; verseId?: string }; items?: ApiItem[] }

/**
 * API.Bible's "json" chapter content: paragraphs made of items. Text items say which verse they belong to
 * (attrs.verseId like "JHN.3.16"); a "verse" tag marks where a new verse starts. Notes and headings are skipped.
 */
export function parseChapterJson(content: unknown): Verse[] {
  const out = new Map<number, string>()
  let current = 0
  const add = (n: number, t: string) => {
    if (n < 1) return
    out.set(n, out.has(n) ? `${out.get(n)} ${t}` : t)
  }
  const walk = (items: unknown) => {
    if (!Array.isArray(items)) return
    for (const raw of items as ApiItem[]) {
      if (!raw || typeof raw !== 'object') continue
      if (raw.type === 'tag' && raw.name === 'verse') {
        const n = Number(String(raw.attrs?.number ?? '').split('-')[0])
        if (Number.isInteger(n)) current = n
        continue
      }
      if (raw.type === 'tag' && (raw.name === 'note' || raw.name === 'ref' )) continue
      if (raw.type === 'text' && typeof raw.text === 'string') {
        const id = raw.attrs?.verseId
        const fromId = typeof id === 'string' ? Number(id.split('.').pop()?.split('-')[0]) : NaN
        const n = Number.isInteger(fromId) ? fromId : current
        if (Number.isInteger(fromId)) current = fromId
        add(n, raw.text)
        continue
      }
      if (raw.items) walk(raw.items)
    }
  }
  walk(content)
  return [...out.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, t]) => ({ n, text: t.replace(/[¶\u00a0]/g, ' ').replace(/\s+/g, ' ').trim() }))
    .filter((v) => v.text)
}

/** Tapping verses: the first tap picks one, the next tap on another verse picks everything between. Tapping again starts over. */
export type Selection = { anchor: number; end: number } | null

export function tapVerse(sel: Selection, n: number): Selection {
  if (!sel) return { anchor: n, end: n }
  if (sel.anchor !== sel.end) return { anchor: n, end: n } // a range is already picked: start a new one
  if (sel.anchor === n) return null // tapping the only picked verse un-picks it
  return { anchor: sel.anchor, end: n }
}

export const selectionRange = (sel: NonNullable<Selection>) => ({ from: Math.min(sel.anchor, sel.end), to: Math.max(sel.anchor, sel.end) })

// ---------- what is sent to everyone in the call ----------
// The person showing the verse sends the words too, so nobody else has to download them (saves data, and
// everyone sees exactly the version being read out).

export type Shown = { p: Passage; label: string; verses: Verse[]; cr?: string }
export type VerseMsg = ({ t: 'show' } & Shown) | { t: 'clear' }

const MAX_VERSE_CHARS = 1200
const MAX_TOTAL_CHARS = 9000

export const encodeVerseText = (m: VerseMsg) => JSON.stringify(m)
export const encodeVerseMsg = (m: VerseMsg) => new TextEncoder().encode(encodeVerseText(m))

/** Reads a message from the call. Anything that is not a sensible passage is ignored. */
export function decodeVerseMsg(data: Uint8Array | string): VerseMsg | null {
  try {
    const d = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)) as {
      t?: string
      p?: Partial<Passage>
      label?: unknown
      verses?: unknown
      cr?: unknown
    }
    if (d.t === 'clear') return { t: 'clear' }
    if (d.t !== 'show' || !d.p) return null
    const { v, book, chapter, from, to } = d.p
    const b = typeof book === 'string' ? bookById(book) : undefined
    if (!b || typeof v !== 'string' || v.length < 1 || v.length > 80) return null
    if (!Number.isInteger(chapter) || !Number.isInteger(from) || !Number.isInteger(to)) return null
    const c = chapter as number
    const f = from as number
    const e = to as number
    if (c < 1 || c > b.chapters || f < 1 || e < f || e - f + 1 > MAX_PRESENT_VERSES || e > 200) return null
    if (typeof d.label !== 'string' || d.label.length < 1 || d.label.length > 30) return null
    if (!Array.isArray(d.verses) || d.verses.length < 1 || d.verses.length > MAX_PRESENT_VERSES) return null
    let total = 0
    const verses: Verse[] = []
    for (const x of d.verses as { n?: unknown; text?: unknown }[]) {
      if (!x || !Number.isInteger(x.n) || typeof x.text !== 'string' || x.text.length < 1 || x.text.length > MAX_VERSE_CHARS) return null
      total += x.text.length
      if (total > MAX_TOTAL_CHARS) return null
      verses.push({ n: x.n as number, text: x.text })
    }
    const cr = typeof d.cr === 'string' && d.cr.length <= 400 ? d.cr : undefined
    return { t: 'show', p: { v, book: b.id, chapter: c, from: f, to: e }, label: d.label, verses, ...(cr ? { cr } : {}) }
  } catch {
    return null
  }
}

// ---------- text for a chat ----------

/** Cuts a verse list so the pasted message fits a chat's length limit. Whole verses only. */
function fit(lines: string[], head: string, max: number): string {
  let body = ''
  for (let i = 0; i < lines.length; i++) {
    const next = body ? `${body}\n${lines[i]}` : lines[i]
    if (head.length + 1 + next.length > max - 24 && i > 0) return `${head}\n${body}\n… (continues in the Bible)`
    body = next
  }
  return `${head}\n${body}`
}

/**
 * The message pasted into a chat. Starts with 📖 and the reference so chats can show it as scripture.
 * One verse reads as a plain quote; several verses carry their numbers.
 */
export function shareText(p: Passage, verses: Verse[], versionLabel: string, max = 3500): string {
  const head = `📖 ${formatReference(p.book, p.chapter, p.from, p.to)} (${versionLabel})`
  const picked = verses.filter((v) => v.n >= p.from && v.n <= p.to)
  if (picked.length === 0) return head
  if (picked.length === 1) return fit([picked[0].text], head, max)
  return fit(picked.map((v) => `${v.n} ${v.text}`), head, max)
}

/** Is this chat message a pasted scripture? (so the chat can draw it as a verse card) */
export function splitScripture(body: string): { head: string; text: string } | null {
  if (!body.startsWith('📖 ')) return null
  const at = body.indexOf('\n')
  if (at < 0) return null
  const head = body.slice(3, at).trim()
  if (!/\(.+\)$/.test(head)) return null
  return { head, text: body.slice(at + 1) }
}
