// Turns the text of a PDF page into paragraphs: what to read aloud, and where each paragraph sits on the page
// (so a touch on the page can pick the paragraph to start from).

/** A rectangle as fractions of the page (0 to 1), measured from the top-left corner. */
export type Box = { x: number; y: number; w: number; h: number }
export type Para = { page: number; i: number; text: string; box: Box }
/** One piece of text as the PDF library reports it. */
export type RawItem = { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }
/** The page at scale 1: its size, and the matrix that turns PDF coordinates into screen coordinates (rotation included). */
export type PageView = { width: number; height: number; transform: number[] }

type Rect = { x0: number; y0: number; x1: number; y1: number }
type Line = Rect & { text: string; h: number }

function itemRect(it: RawItem, t: number[]): Rect {
  const [a, b, , , e, f] = it.transform
  const len = Math.hypot(a, b) || 1
  const dx = a / len
  const dy = b / len
  const w = it.width
  const h = it.height || len
  const pts: [number, number][] = [
    [e, f],
    [e + dx * w, f + dy * w],
    [e - dy * h, f + dx * h],
    [e + dx * w - dy * h, f + dy * w + dx * h],
  ]
  const xs: number[] = []
  const ys: number[] = []
  for (const [x, y] of pts) {
    xs.push(t[0] * x + t[2] * y + t[4])
    ys.push(t[1] * x + t[3] * y + t[5])
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

const END = /[.!?:;"”’)\]]$/
const BULLET = /^([•◦▪■□●○–—·*-]|\(?\d{1,3}[.)]|\(?[a-z][.)]|[ivxlc]+[.)])\s/i
/** Longest a paragraph may get before it is cut at the next sentence end, so a touch lands close to where it was meant. */
const LONG = 900

function toLines(items: RawItem[], t: number[]): Line[] {
  const lines: Line[] = []
  let cur: Line | null = null
  for (const it of items) {
    if (!it.str && !it.hasEOL) continue
    const r = itemRect(it, t)
    const h = Math.max(r.y1 - r.y0, 1)
    if (it.str) {
      const same = cur && Math.abs((r.y0 + r.y1) / 2 - (cur.y0 + cur.y1) / 2) <= 0.6 * Math.max(h, cur.h) && r.x0 >= cur.x1 - 2 * h
      if (cur && same) {
        const gap = r.x0 - cur.x1
        const space = gap > 0.15 * h && !/\s$/.test(cur.text) && !/^\s/.test(it.str)
        cur.text += (space ? ' ' : '') + it.str
        cur.x1 = Math.max(cur.x1, r.x1)
        cur.y0 = Math.min(cur.y0, r.y0)
        cur.y1 = Math.max(cur.y1, r.y1)
        cur.h = Math.max(cur.h, h)
      } else {
        cur = { text: it.str, x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, h }
        lines.push(cur)
      }
    }
    if (it.hasEOL) cur = null
  }
  return lines.filter((l) => l.text.trim() !== '')
}

type Open = { lines: Line[]; x0: number; maxW: number; chars: number }

function startsNew(prev: Line, line: Line, p: Open): boolean {
  const h = Math.max(prev.h, line.h)
  const ended = END.test(prev.text.trim())
  if (line.y0 < prev.y0 - h) return true // jumped back up: a new column or block
  if (line.y0 - prev.y1 > 0.65 * h) return true // a blank gap
  if (Math.abs(line.x0 - prev.x0) > 6 * h && line.y0 < prev.y1 + h) return true // another column
  if (Math.abs(line.h - prev.h) > 0.22 * Math.min(line.h, prev.h)) return true // different type size: a heading
  if (BULLET.test(line.text.trim() + ' ')) return true
  if (prev.x1 - prev.x0 < 0.7 * p.maxW && ended) return true // a short last line
  if (line.x0 - p.x0 > 1.1 * h && ended) return true // indented first line
  if (p.chars > LONG && ended) return true
  return false
}

const join = (a: string, b: string) => (/[A-Za-z\u00C0-\u024F]-$/.test(a) && /^[a-z]/.test(b) ? a.slice(0, -1) + b : `${a} ${b}`)

export const cleanText = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/\u00AD/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Page numbers and the like at the very top or bottom are not read aloud. */
const FURNITURE = /^\s*(page\s*)?[\divxlcdm]{1,6}\s*$/i

export function paragraphsFromItems(items: RawItem[], view: PageView, page: number): Para[] {
  const lines = toLines(items, view.transform)
  const groups: Open[] = []
  let prev: Line | null = null
  for (const line of lines) {
    let g: Open | undefined = groups[groups.length - 1]
    if (!g || !prev || startsNew(prev, line, g)) {
      g = { lines: [], x0: line.x0, maxW: 0, chars: 0 }
      groups.push(g)
    }
    g.lines.push(line)
    g.maxW = Math.max(g.maxW, line.x1 - line.x0)
    g.chars += line.text.length
    prev = line
  }
  const out: Para[] = []
  for (const g of groups) {
    let text = ''
    for (const l of g.lines) text = text ? join(text, l.text.trim()) : l.text.trim()
    text = cleanText(text)
    if (!/[\p{L}\p{N}]/u.test(text)) continue
    const x0 = Math.min(...g.lines.map((l) => l.x0))
    const y0 = Math.min(...g.lines.map((l) => l.y0))
    const x1 = Math.max(...g.lines.map((l) => l.x1))
    const y1 = Math.max(...g.lines.map((l) => l.y1))
    const pad = 0.004
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    const box: Box = {
      x: clamp(x0 / view.width - pad),
      y: clamp(y0 / view.height - pad),
      w: clamp((x1 - x0) / view.width + pad * 2),
      h: clamp((y1 - y0) / view.height + pad * 2),
    }
    if (FURNITURE.test(text) && (box.y < 0.1 || box.y + box.h > 0.9)) continue
    out.push({ page, i: out.length, text, box })
  }
  return out
}

/** Reads the paragraphs of each page once, when first asked, and remembers them. */
export class PageText {
  private cache = new Map<number, Promise<Para[]>>()
  private load: (n: number) => Promise<{ items: RawItem[]; view: PageView }>

  constructor(load: (n: number) => Promise<{ items: RawItem[]; view: PageView }>) {
    this.load = load
  }

  paras(n: number): Promise<Para[]> {
    let p = this.cache.get(n)
    if (!p) {
      p = this.load(n)
        .then(({ items, view }) => paragraphsFromItems(items, view, n))
        .catch(() => [])
      this.cache.set(n, p)
    }
    return p
  }
}
