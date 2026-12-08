// The 66 books of the Bible: ids follow the standard USFM codes (the same ones API.Bible uses),
// plus reading a typed reference like "Jn 3:16-18" or "1 cor 13".

export type Book = { id: string; name: string; chapters: number; ot: boolean }

const OT: [string, string, number][] = [
  ['GEN', 'Genesis', 50], ['EXO', 'Exodus', 40], ['LEV', 'Leviticus', 27], ['NUM', 'Numbers', 36], ['DEU', 'Deuteronomy', 34],
  ['JOS', 'Joshua', 24], ['JDG', 'Judges', 21], ['RUT', 'Ruth', 4], ['1SA', '1 Samuel', 31], ['2SA', '2 Samuel', 24],
  ['1KI', '1 Kings', 22], ['2KI', '2 Kings', 25], ['1CH', '1 Chronicles', 29], ['2CH', '2 Chronicles', 36], ['EZR', 'Ezra', 10],
  ['NEH', 'Nehemiah', 13], ['EST', 'Esther', 10], ['JOB', 'Job', 42], ['PSA', 'Psalms', 150], ['PRO', 'Proverbs', 31],
  ['ECC', 'Ecclesiastes', 12], ['SNG', 'Song of Solomon', 8], ['ISA', 'Isaiah', 66], ['JER', 'Jeremiah', 52], ['LAM', 'Lamentations', 5],
  ['EZK', 'Ezekiel', 48], ['DAN', 'Daniel', 12], ['HOS', 'Hosea', 14], ['JOL', 'Joel', 3], ['AMO', 'Amos', 9],
  ['OBA', 'Obadiah', 1], ['JON', 'Jonah', 4], ['MIC', 'Micah', 7], ['NAM', 'Nahum', 3], ['HAB', 'Habakkuk', 3],
  ['ZEP', 'Zephaniah', 3], ['HAG', 'Haggai', 2], ['ZEC', 'Zechariah', 14], ['MAL', 'Malachi', 4],
]
const NT: [string, string, number][] = [
  ['MAT', 'Matthew', 28], ['MRK', 'Mark', 16], ['LUK', 'Luke', 24], ['JHN', 'John', 21], ['ACT', 'Acts', 28],
  ['ROM', 'Romans', 16], ['1CO', '1 Corinthians', 16], ['2CO', '2 Corinthians', 13], ['GAL', 'Galatians', 6], ['EPH', 'Ephesians', 6],
  ['PHP', 'Philippians', 4], ['COL', 'Colossians', 4], ['1TH', '1 Thessalonians', 5], ['2TH', '2 Thessalonians', 3], ['1TI', '1 Timothy', 6],
  ['2TI', '2 Timothy', 4], ['TIT', 'Titus', 3], ['PHM', 'Philemon', 1], ['HEB', 'Hebrews', 13], ['JAS', 'James', 5],
  ['1PE', '1 Peter', 5], ['2PE', '2 Peter', 3], ['1JN', '1 John', 5], ['2JN', '2 John', 1], ['3JN', '3 John', 1],
  ['JUD', 'Jude', 1], ['REV', 'Revelation', 22],
]

export const BOOKS: Book[] = [...OT.map(([id, name, chapters]) => ({ id, name, chapters, ot: true })), ...NT.map(([id, name, chapters]) => ({ id, name, chapters, ot: false }))]

const byId = new Map(BOOKS.map((b) => [b.id, b]))
export const bookById = (id: string): Book | undefined => byId.get(id)
export const bookIndex = (id: string): number => BOOKS.findIndex((b) => b.id === id)

/** Short spellings people really type. Everything else is matched as the start of the book's name. */
const ALIASES: Record<string, string> = {
  gen: 'GEN', ge: 'GEN', gn: 'GEN', ex: 'EXO', exo: 'EXO', exod: 'EXO', lev: 'LEV', lv: 'LEV', num: 'NUM', nm: 'NUM', nu: 'NUM',
  deut: 'DEU', dt: 'DEU', de: 'DEU', josh: 'JOS', jos: 'JOS', judg: 'JDG', jdg: 'JDG', jg: 'JDG', ru: 'RUT',
  '1sam': '1SA', '1sa': '1SA', '1sm': '1SA', '2sam': '2SA', '2sa': '2SA', '2sm': '2SA',
  '1kgs': '1KI', '1ki': '1KI', '1kin': '1KI', '2kgs': '2KI', '2ki': '2KI', '2kin': '2KI',
  '1chr': '1CH', '1ch': '1CH', '2chr': '2CH', '2ch': '2CH', neh: 'NEH', est: 'EST', es: 'EST', jb: 'JOB',
  ps: 'PSA', psa: 'PSA', psalm: 'PSA', pss: 'PSA', psm: 'PSA', pr: 'PRO', prov: 'PRO', prv: 'PRO', pro: 'PRO',
  ecc: 'ECC', eccl: 'ECC', qoh: 'ECC', song: 'SNG', sos: 'SNG', sng: 'SNG', songs: 'SNG', canticles: 'SNG', ss: 'SNG',
  isa: 'ISA', is: 'ISA', jer: 'JER', jr: 'JER', lam: 'LAM', la: 'LAM', eze: 'EZK', ezek: 'EZK', ezk: 'EZK',
  dan: 'DAN', dn: 'DAN', da: 'DAN', hos: 'HOS', ho: 'HOS', joe: 'JOL', jl: 'JOL', joel: 'JOL', am: 'AMO', amo: 'AMO',
  ob: 'OBA', obad: 'OBA', jnh: 'JON', jon: 'JON', mic: 'MIC', mc: 'MIC', nah: 'NAM', na: 'NAM', hab: 'HAB', hb: 'HAB',
  zep: 'ZEP', zeph: 'ZEP', zp: 'ZEP', hag: 'HAG', hg: 'HAG', zec: 'ZEC', zech: 'ZEC', zc: 'ZEC', mal: 'MAL', ml: 'MAL',
  mt: 'MAT', matt: 'MAT', mat: 'MAT', mk: 'MRK', mar: 'MRK', mrk: 'MRK', mr: 'MRK', lk: 'LUK', luk: 'LUK', lu: 'LUK',
  jn: 'JHN', jhn: 'JHN', joh: 'JHN', john: 'JHN', ac: 'ACT', act: 'ACT', rom: 'ROM', ro: 'ROM', rm: 'ROM',
  '1cor': '1CO', '1co': '1CO', '2cor': '2CO', '2co': '2CO', gal: 'GAL', ga: 'GAL', eph: 'EPH', ep: 'EPH',
  phil: 'PHP', php: 'PHP', pp: 'PHP', col: 'COL', '1thess': '1TH', '1th': '1TH', '1thes': '1TH', '2thess': '2TH', '2th': '2TH', '2thes': '2TH',
  '1tim': '1TI', '1ti': '1TI', '1tm': '1TI', '2tim': '2TI', '2ti': '2TI', '2tm': '2TI', tit: 'TIT', ti: 'TIT',
  philem: 'PHM', phm: 'PHM', pm: 'PHM', heb: 'HEB', he: 'HEB', jas: 'JAS', jam: 'JAS', jm: 'JAS',
  '1pet': '1PE', '1pe': '1PE', '1pt': '1PE', '2pet': '2PE', '2pe': '2PE', '2pt': '2PE',
  '1jn': '1JN', '1jhn': '1JN', '1joh': '1JN', '1john': '1JN', '2jn': '2JN', '2jhn': '2JN', '2joh': '2JN', '2john': '2JN',
  '3jn': '3JN', '3jhn': '3JN', '3joh': '3JN', '3john': '3JN', jude: 'JUD', jd: 'JUD', jud: 'JUD', rev: 'REV', re: 'REV', rv: 'REV', revelations: 'REV',
}

const squash = (s: string) => s.replace(/[^a-z0-9]/g, '')

/** Finds a book from what someone typed ("jn", "1 cor", "song of songs"). Undefined if it is unclear. */
export function findBook(typed: string): Book | undefined {
  let t = typed.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim()
  t = t.replace(/^(first|1st|i) /, '1 ').replace(/^(second|2nd|ii) /, '2 ').replace(/^(third|3rd|iii) /, '3 ')
  const key = squash(t)
  if (!key) return undefined
  if (key === 'songofsongs') return byId.get('SNG')
  const alias = ALIASES[key]
  if (alias) return byId.get(alias)
  const exact = BOOKS.filter((b) => squash(b.name.toLowerCase()) === key)
  if (exact.length === 1) return exact[0]
  const starts = BOOKS.filter((b) => squash(b.name.toLowerCase()).startsWith(key))
  return starts.length === 1 ? starts[0] : undefined
}

export type Ref = { book: string; chapter?: number; from?: number; to?: number }

/** "John 3:16", "Jn 3:16-18", "1 cor 13", "psalm 23", "john 3 16". Returns null when it is not a reference. */
export function parseReference(text: string): Ref | null {
  const t = text.toLowerCase().replace(/[–—]/g, '-').replace(/\./g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return null
  const m = /^(.+?)\s*(\d+)(?:\s*[: ]\s*(\d+)(?:\s*-\s*(\d+))?)?$/.exec(t)
  const bookText = m ? m[1] : t
  const book = findBook(bookText)
  if (!book) return null
  if (!m) return { book: book.id }
  const chapter = Number(m[2])
  if (chapter < 1 || chapter > book.chapters) return null
  if (m[3] === undefined) return { book: book.id, chapter }
  const from = Number(m[3])
  const to = m[4] === undefined ? from : Number(m[4])
  if (from < 1 || to < from) return null
  return { book: book.id, chapter, from, to }
}

/** "John 3:16", "John 3:16–18" or "John 3". */
export function formatReference(book: string, chapter: number, from?: number, to?: number): string {
  const name = byId.get(book)?.name ?? book
  if (!from) return `${name} ${chapter}`
  return !to || to === from ? `${name} ${chapter}:${from}` : `${name} ${chapter}:${from}–${to}`
}
