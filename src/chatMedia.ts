// Small helpers for the "Media, links and docs" screen of a chat.
import type { Message } from './api'

/** Web links in a message (http, https or www.), without trailing punctuation. Anything else, like javascript:, is ignored. */
export function extractLinks(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi)) {
    let u = m[0].replace(/[.,;:!?)\]}]+$/, '')
    if (/^www\./i.test(u)) u = `https://${u}`
    try {
      const parsed = new URL(u)
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.includes('.') && !out.includes(u)) out.push(u)
    } catch {
      /* not a link */
    }
  }
  return out
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export type LinkItem = { id: string; url: string; sender_id: string; created_at: string; text: string }

/** One entry per link, newest first, keeping the message's words for context. */
export function linksOf(rows: Message[]): LinkItem[] {
  return rows.flatMap((m) => extractLinks(m.body ?? '').map((url, i) => ({ id: `${m.id}:${i}`, url, sender_id: m.sender_id, created_at: m.created_at, text: m.body })))
}

/** "December 2026" (or "This month"), used to split a long list into sections. */
export function monthLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return 'This month'
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

/** Keeps the order given and starts a new section whenever the month changes. */
export function byMonth<T extends { created_at: string }>(items: T[], now = new Date()): { label: string; items: T[] }[] {
  const out: { label: string; items: T[] }[] = []
  for (const it of items) {
    const label = monthLabel(it.created_at, now)
    const last = out[out.length - 1]
    if (last && last.label === label) last.items.push(it)
    else out.push({ label, items: [it] })
  }
  return out
}
