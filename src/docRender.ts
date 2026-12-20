// Turns Word, Excel and PowerPoint files into something the in-app reader can draw. Every library here is loaded
// only when someone opens a file, so the rest of the app does not get any heavier.

/* ------------------------------------------------------------------ Word */

const BAD_TAGS = 'script,iframe,frame,frameset,object,embed,link,meta,base,form,input,button,textarea,select,audio,video,source,style,noscript,template'
const SAFE_IMG = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i

/** Removes anything that could run or load from the internet. The page is also sandboxed and has a strict content policy. */
export function cleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.body.querySelectorAll(BAD_TAGS).forEach((n) => n.remove())
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      const n = a.name.toLowerCase()
      if (n.startsWith('on') || n === 'href' || n === 'srcset' || n === 'style' || n === 'formaction' || n === 'xlink:href') el.removeAttribute(a.name)
    }
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') ?? ''
      if (!SAFE_IMG.test(src)) el.remove()
    } else if (el.hasAttribute('src')) el.removeAttribute('src')
  })
  return doc.body.innerHTML
}

/** The page the Word text is shown in: white paper, readable type, no scripts, no outside loading. */
export function docxPage(body: string, zoom = 1): string {
  const size = Math.round(16 * zoom * 10) / 10
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
html{-webkit-text-size-adjust:100%}
body{margin:0;padding:18px 16px 40px;background:#fff;color:#1b1b1b;font:${size}px/1.55 Georgia,'Times New Roman',serif;overflow-wrap:anywhere;word-break:break-word}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.1em 0 .4em;font-family:system-ui,-apple-system,Roboto,sans-serif}
h1{font-size:1.6em}h2{font-size:1.35em}h3{font-size:1.15em}
p{margin:.6em 0}
img{max-width:100%;height:auto}
table{border-collapse:collapse;max-width:100%;display:block;overflow-x:auto;margin:.8em 0}
td,th{border:1px solid #c9c9c9;padding:4px 8px;vertical-align:top;font-size:.95em}
th{background:#f1f1f1}
ul,ol{padding-left:1.4em}
blockquote{margin:.8em 0;padding-left:12px;border-left:3px solid #ccc;color:#444}
.empty{color:#777;font-family:system-ui,sans-serif}
</style></head><body>${body || '<p class="empty">This document has no text.</p>'}</body></html>`
}

export type DocxResult = { html: string; notes: number }

export async function readDocx(blob: Blob): Promise<DocxResult> {
  const mammoth = (await import('mammoth/mammoth.browser.min.js')).default
  const out = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() }, { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"] })
  if (out.value.length > 40_000_000) throw new Error('too large')
  return { html: cleanHtml(out.value), notes: out.messages.length }
}

/* ------------------------------------------------------------ Spreadsheets */

export const MAX_ROWS = 5000
export const MAX_COLS = 40

export type Sheet = { name: string; rows: string[][]; cols: number; cutRows: boolean; cutCols: boolean }

/** A, B, C … Z, AA, AB for column headings. */
export function colName(i: number): string {
  let n = i
  let s = ''
  do {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return s
}

export async function readSheets(blob: Blob, name: string): Promise<Sheet[]> {
  const X = await import('@e965/xlsx')
  const buf = await blob.arrayBuffer()
  const csv = /\.(csv|tsv)$/i.test(name)
  const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, 512))
  const zipOrOle = (head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0)
  // Some "spreadsheets" are really text or web pages saved with an Excel name; anything else binary is not a spreadsheet.
  if (!zipOrOle && head.includes(0)) throw new Error('not a spreadsheet')
  const wb = csv
    ? X.read(new TextDecoder('utf-8').decode(buf), { type: 'string', raw: true, sheetRows: MAX_ROWS + 1 })
    : X.read(new Uint8Array(buf), { type: 'array', cellDates: true, sheetRows: MAX_ROWS + 1 })
  const out: Sheet[] = []
  wb.SheetNames.forEach((sheetName, i) => {
    if (wb.Workbook?.Sheets?.[i]?.Hidden) return
    const ws = wb.Sheets[sheetName]
    const ref = ws?.['!ref']
    if (!ws || !ref) return void out.push({ name: sheetName, rows: [], cols: 0, cutRows: false, cutCols: false })
    const r = X.utils.decode_range(ref)
    const full = ws['!fullref'] ? X.utils.decode_range(ws['!fullref']) : r
    const cutRows = full.e.r + 1 > MAX_ROWS
    const cutCols = r.e.c + 1 > MAX_COLS
    const range = { s: { r: 0, c: 0 }, e: { r: Math.min(r.e.r, MAX_ROWS - 1), c: Math.min(r.e.c, MAX_COLS - 1) } }
    const rows = X.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '', blankrows: true, range: X.utils.encode_range(range) })
    const text = rows.map((row) => row.map((c) => (c == null ? '' : String(c))))
    while (text.length && text[text.length - 1].every((c) => c === '')) text.pop()
    const cols = text.reduce((m, row) => {
      let last = row.length
      while (last > 0 && row[last - 1] === '') last--
      return Math.max(m, last)
    }, 0)
    out.push({ name: sheetName, rows: text.map((row) => row.slice(0, cols)), cols, cutRows, cutCols })
  })
  return out
}

/* ------------------------------------------------------------------ Slides */

export type SlideBlock =
  | { kind: 'title' | 'sub'; text: string }
  | { kind: 'p'; text: string; level: number; bullet: boolean }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'img'; src: string; alt: string }
export type Slide = { n: number; title: string; blocks: SlideBlock[] }

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const SKIP_PLACEHOLDERS = new Set(['ftr', 'dt', 'sldNum', 'hdr'])
const IMG_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }
export const MAX_SLIDES = 300
const MAX_IMAGE_B64 = 4_000_000
const MAX_TOTAL_B64 = 25_000_000
const MAX_XML = 6_000_000

const parseXml = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
const kids = (el: Element, ns: string, local: string) => Array.from(el.children).filter((c) => c.namespaceURI === ns && c.localName === local)
const desc = (el: Element, ns: string, local: string) => Array.from(el.getElementsByTagNameNS(ns, local))

/** Turns a link inside the file ("../media/image1.png") into the file's real path. */
export function resolvePath(fromFile: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = fromFile.split('/').slice(0, -1)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

function paragraphText(p: Element): string {
  let s = ''
  for (const c of Array.from(p.children)) {
    if (c.namespaceURI !== NS_A) continue
    if (c.localName === 'r' || c.localName === 'fld') s += kids(c, NS_A, 't').map((t) => t.textContent ?? '').join('')
    else if (c.localName === 'br') s += '\n'
  }
  return s
}

type Zip = { file(path: string): { async(kind: 'string' | 'base64'): Promise<string>; _data?: { uncompressedSize?: number } } | null }

async function readXml(zip: Zip, path: string): Promise<Document | null> {
  const f = zip.file(path)
  if (!f) return null
  if ((f._data?.uncompressedSize ?? 0) > MAX_XML) throw new Error('too large')
  return parseXml(await f.async('string'))
}

async function readRels(zip: Zip, forFile: string): Promise<Map<string, string>> {
  const dir = forFile.split('/').slice(0, -1).join('/')
  const base = forFile.split('/').pop()
  const doc = await readXml(zip, `${dir}/_rels/${base}.rels`)
  const map = new Map<string, string>()
  if (!doc) return map
  for (const r of Array.from(doc.getElementsByTagName('Relationship'))) {
    const id = r.getAttribute('Id')
    const target = r.getAttribute('Target')
    if (id && target && r.getAttribute('TargetMode') !== 'External') map.set(id, resolvePath(forFile, target))
  }
  return map
}

export async function readSlides(blob: Blob): Promise<Slide[]> {
  const JSZip = (await import('jszip')).default
  const zip = (await JSZip.loadAsync(await blob.arrayBuffer())) as unknown as Zip
  const pres = await readXml(zip, 'ppt/presentation.xml')
  if (!pres) throw new Error('not a presentation')
  const rels = await readRels(zip, 'ppt/presentation.xml')
  const ids = desc(pres.documentElement, NS_P, 'sldId')
    .map((s) => rels.get(s.getAttributeNS(NS_R, 'id') ?? ''))
    .filter((p): p is string => !!p)
  let budget = MAX_TOTAL_B64
  const slides: Slide[] = []
  for (const path of ids.slice(0, MAX_SLIDES)) {
    const doc = await readXml(zip, path)
    if (!doc) continue
    const srels = await readRels(zip, path)
    const blocks: SlideBlock[] = []
    const tree = desc(doc.documentElement, NS_P, 'spTree')[0]

    const picture = async (pic: Element) => {
      const blip = desc(pic, NS_A, 'blip')[0]
      const target = srels.get(blip?.getAttributeNS(NS_R, 'embed') ?? '')
      const type = IMG_TYPES[target?.split('.').pop()?.toLowerCase() ?? '']
      if (!target || !type) return
      const f = zip.file(target)
      if (!f) return
      const b64 = await f.async('base64')
      if (b64.length > MAX_IMAGE_B64 || b64.length > budget) return
      budget -= b64.length
      const alt = desc(pic, NS_P, 'cNvPr')[0]?.getAttribute('descr') ?? ''
      blocks.push({ kind: 'img', src: `data:${type};base64,${b64}`, alt })
    }

    const table = (frame: Element) => {
      for (const tbl of desc(frame, NS_A, 'tbl')) {
        const rows = kids(tbl, NS_A, 'tr').map((tr) =>
          kids(tr, NS_A, 'tc').map((tc) =>
            desc(tc, NS_A, 'p')
              .map(paragraphText)
              .filter(Boolean)
              .join(' '),
          ),
        )
        if (rows.some((r) => r.some(Boolean))) blocks.push({ kind: 'table', rows })
      }
    }

    const shape = (sp: Element) => {
      const ph = desc(sp, NS_P, 'ph')[0]
      const type = ph?.getAttribute('type') ?? ''
      if (SKIP_PLACEHOLDERS.has(type)) return
      const body = kids(sp, NS_P, 'txBody')[0]
      if (!body) return
      for (const p of kids(body, NS_A, 'p')) {
        const text = paragraphText(p).split('\u000b').join('\n').trim()
        if (!text) continue
        if (type === 'title' || type === 'ctrTitle') {
          blocks.push({ kind: 'title', text })
          continue
        }
        if (type === 'subTitle') {
          blocks.push({ kind: 'sub', text })
          continue
        }
        const ppr = kids(p, NS_A, 'pPr')[0]
        const none = !!ppr && kids(ppr, NS_A, 'buNone').length > 0
        const explicit = !!ppr && (kids(ppr, NS_A, 'buChar').length > 0 || kids(ppr, NS_A, 'buAutoNum').length > 0)
        const isBody = !!ph && (type === 'body' || type === '' || type === 'obj')
        blocks.push({ kind: 'p', text, level: Math.min(4, Number(ppr?.getAttribute('lvl') ?? 0) || 0), bullet: !none && (explicit || isBody) })
      }
    }

    const walk = async (node: Element): Promise<void> => {
      for (const c of Array.from(node.children)) {
        if (c.namespaceURI !== NS_P) continue
        if (c.localName === 'sp') shape(c)
        else if (c.localName === 'pic') await picture(c)
        else if (c.localName === 'graphicFrame') table(c)
        else if (c.localName === 'grpSp') await walk(c)
      }
    }
    if (tree) await walk(tree)

    const first = blocks.find((b) => b.kind === 'title')
    slides.push({ n: slides.length + 1, title: first && 'text' in first ? first.text : '', blocks })
  }
  if (!slides.length) throw new Error('no slides')
  return slides
}
