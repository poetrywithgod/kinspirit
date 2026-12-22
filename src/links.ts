// Web addresses inside chat messages: find them, make them tappable, and pick the one to show a preview for.

export type Piece = { text: string } | { text: string; href: string }

const TLDS = 'com|org|net|io|co|ng|app|dev|me|tv|ly|info|biz|edu|gov|uk|ca|us|za|gh|ke|ai|xyz|online|site|church|org\\.ng|com\\.ng|co\\.uk|co\\.za'
// http(s)://anything, or www.anything, or a bare name.tld[/path]
const RE = new RegExp(
  `(?:https?:\\/\\/[^\\s<>"]+|www\\.[^\\s<>"]+|(?<![\\w@.\\/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})(?![\\w@-])(?:[\\/?#][^\\s<>"]*)?)`,
  'gi',
)
const TRAILING = /[.,;:!?)\]}'"…]+$/

/** Turn what was typed into an address that can be opened: adds https:// when it is missing. Null if it is not a web address. */
export function hrefOf(raw: string): string | null {
  const t = raw.trim()
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (!u.hostname.includes('.')) return null
    return u.href
  } catch {
    return null
  }
}

/** Splits a message into plain text and web addresses, in order. */
export function splitLinks(body: string): Piece[] {
  const out: Piece[] = []
  let last = 0
  for (const m of body.matchAll(RE)) {
    let text = m[0]
    // a closing bracket belongs to the address only when it has its own opening one
    let cut = text.match(TRAILING)?.[0] ?? ''
    if (cut.includes(')') && (text.match(/\(/g) ?? []).length > (text.match(/\)/g) ?? []).length - (cut.match(/\)/g) ?? []).length) {
      cut = cut.replace(/^\)/, '')
    }
    text = text.slice(0, text.length - cut.length)
    const href = text ? hrefOf(text) : null
    const start = m.index ?? 0
    if (!href) continue
    if (start > last) out.push({ text: body.slice(last, start) })
    out.push({ text, href })
    last = start + text.length
  }
  if (last < body.length) out.push({ text: body.slice(last) })
  return out
}

/** The first web address in a message (the one that gets a preview card), or null. */
export function firstLink(body: string): string | null {
  for (const p of splitLinks(body)) if ('href' in p) return p.href
  return null
}

export type Preview = { url: string; title: string; description: string; image: string; site: string }

export const hostOf = (href: string) => {
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href
  }
}
