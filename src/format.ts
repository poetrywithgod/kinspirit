// Message formatting, typed the WhatsApp way:
//   *bold*   _italic_   __underline__   ~strike through~   and a line starting with "> " is a quote.
// A mark only counts when it hugs the text and is not inside a word, so file_name_here and 2*3*4 stay as typed.
// Web addresses are never changed.
import { splitLinks } from './links'

export type Mark = 'b' | 'i' | 'u' | 's'
export type Node = { text: string } | { href: string; text: string } | { mark: Mark; children: Node[] }
export type Block = { quote: boolean; children: Node[] }

const MARKS: [string, Mark][] = [
  ['__', 'u'],
  ['*', 'b'],
  ['_', 'i'],
  ['~', 's'],
]
export const MARKER: Record<Mark, string> = { b: '*', i: '_', u: '__', s: '~' }

const WORD = /[\p{L}\p{N}]/u
const isWord = (c: string | undefined) => !!c && WORD.test(c)
const isSpace = (c: string | undefined) => !c || /\s/.test(c)

/** Each web address is swapped for one private-use character, so its _ and * are never read as formatting. */
const HOLD = 0xe000

function parseInline(s: string, links: { href: string; text: string }[]): Node[] {
  const out: Node[] = []
  let plain = ''
  const flush = () => {
    if (plain) out.push({ text: plain })
    plain = ''
  }
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i) - HOLD
    if (code >= 0 && code < links.length) {
      flush()
      out.push(links[code])
      continue
    }
    const hit = MARKS.find(([m]) => s.startsWith(m, i))
    if (hit) {
      const [m, mark] = hit
      const end = closing(s, i, m)
      if (end > 0) {
        flush()
        out.push({ mark, children: parseInline(s.slice(i + m.length, end), links) })
        i = end + m.length - 1
        continue
      }
      plain += m
      i += m.length - 1
      continue
    }
    plain += s[i]
  }
  flush()
  return out
}

/** Where the mark opened at `at` closes, or -1 when it is just a character. */
function closing(s: string, at: number, m: string): number {
  if (isWord(s[at - 1]) || isSpace(s[at + m.length]) || s[at + m.length] === m[0]) return -1
  for (let j = s.indexOf(m, at + m.length + 1); j > 0; j = s.indexOf(m, j + 1)) {
    if (!isSpace(s[j - 1]) && !isWord(s[j + m.length]) && s[j - 1] !== m[0] && s[j + m.length] !== m[0]) return j
  }
  return -1
}

/** Splits a message into ordinary and quoted blocks of formatted pieces. */
export function parseMessage(body: string): Block[] {
  const links: { href: string; text: string }[] = []
  const held = splitLinks(body)
    .map((p) => ('href' in p ? String.fromCharCode(HOLD + links.push(p) - 1) : p.text))
    .join('')
  const groups: { quote: boolean; lines: string[] }[] = []
  for (const line of held.split('\n')) {
    const q = /^>\s?/.exec(line)
    const quote = !!q && line.length > q[0].length
    const text = quote ? line.slice(q![0].length) : line
    const last = groups[groups.length - 1]
    if (last && last.quote === quote) last.lines.push(text)
    else groups.push({ quote, lines: [text] })
  }
  return groups.map((g) => ({ quote: g.quote, children: parseInline(g.lines.join('\n'), links) }))
}

/** The message without its marks, for the chat list, reply boxes and notifications. */
export function plainText(body: string): string {
  const flat = (ns: Node[]): string => ns.map((n) => ('mark' in n ? flat(n.children) : n.text)).join('')
  return parseMessage(body)
    .map((b) => flat(b.children))
    .join('\n')
}

/** Adds (or takes off) a format around the selected text. Returns the new text and what to select. */
export function applyFormat(text: string, from: number, to: number, what: Mark | 'quote'): { text: string; from: number; to: number } {
  if (what === 'quote') {
    const start = text.lastIndexOf('\n', from - 1) + 1
    const nl = text.indexOf('\n', Math.max(to - 1, from))
    const end = nl < 0 ? text.length : nl
    const lines = text.slice(start, end).split('\n')
    const off = lines.every((l) => l.startsWith('> '))
    const next = lines.map((l) => (off ? l.slice(2) : `> ${l}`)).join('\n')
    return { text: text.slice(0, start) + next + text.slice(end), from: start, to: start + next.length }
  }
  // spaces at the edges stay outside the marks
  while (from < to && /\s/.test(text[from])) from++
  while (to > from && /\s/.test(text[to - 1])) to--
  const m = MARKER[what]
  if (text.slice(from - m.length, from) === m && text.slice(to, to + m.length) === m) {
    return { text: text.slice(0, from - m.length) + text.slice(from, to) + text.slice(to + m.length), from: from - m.length, to: to - m.length }
  }
  // each line is wrapped by itself
  const inner = text
    .slice(from, to)
    .split('\n')
    .map((l) => (l.trim() ? `${m}${l.trim()}${m}` : l))
    .join('\n')
  const single = !text.slice(from, to).includes('\n')
  return { text: text.slice(0, from) + inner + text.slice(to), from: single ? from + m.length : from, to: single ? from + inner.length - m.length : from + inner.length }
}
