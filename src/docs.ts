// Which files Kinspirit can open itself, so people can read them without leaving the app.
export type DocKind = 'pdf' | 'docx' | 'sheet' | 'slides' | 'text'

const ext = (name: string) => name.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() ?? ''

const BY_EXT: Record<string, DocKind> = {
  pdf: 'pdf',
  docx: 'docx',
  docm: 'docx',
  xlsx: 'sheet',
  xlsm: 'sheet',
  xls: 'sheet',
  ods: 'sheet',
  csv: 'sheet',
  tsv: 'sheet',
  pptx: 'slides',
  pptm: 'slides',
  txt: 'text',
  md: 'text',
  log: 'text',
}

const BY_TYPE: Record<string, DocKind> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'sheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheet',
  'application/vnd.oasis.opendocument.spreadsheet': 'sheet',
  'text/csv': 'sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'slides',
  'text/plain': 'text',
}

/** What the in-app reader would use for this file, or null when it can only be saved (old .doc and .ppt, zips, and so on). */
export function docKind(name: string, type = ''): DocKind | null {
  const byExt = BY_EXT[ext(name)]
  if (byExt) return byExt
  return BY_TYPE[type.toLowerCase().split(';')[0].trim()] ?? null
}

/** Biggest file we try to read on a phone. PDFs are drawn one page at a time so they can be larger. */
export const MAX_BYTES: Record<DocKind, number> = {
  pdf: 80 * 1024 * 1024,
  docx: 25 * 1024 * 1024,
  sheet: 25 * 1024 * 1024,
  slides: 40 * 1024 * 1024,
  text: 5 * 1024 * 1024,
}

export const tooBig = (kind: DocKind, bytes: number) => bytes > MAX_BYTES[kind]

export const KIND_LABEL: Record<DocKind, string> = {
  pdf: 'PDF',
  docx: 'Word document',
  sheet: 'Spreadsheet',
  slides: 'Presentation',
  text: 'Text file',
}

/** Why an old format cannot be opened, shown instead of a blank screen. */
export function unsupportedReason(name: string): string {
  const e = ext(name)
  if (e === 'doc' || e === 'rtf' || e === 'odt') return 'This older Word format cannot be shown in the app. Save it to open in another app.'
  if (e === 'ppt' || e === 'odp') return 'This older slide format cannot be shown in the app. Save it to open in another app.'
  return 'This kind of file cannot be shown in the app. Save it to open in another app.'
}

/** Zoom steps in the reader. 1 is "fit the screen" for PDFs and normal size for everything else. */
export const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 3]

const LEGACY = /\.(doc|dot|ppt|pps|rtf|odt|odp|pages|key|numbers)$/i

/** Files that belong in the Files tab: the ones the app can read, plus old Word and slide files that can only be saved. */
export const isDocument = (name: string, type = ''): boolean => docKind(name, type) !== null || LEGACY.test(name)

export type DocGroup = 'pdf' | 'word' | 'excel' | 'slides' | 'other'
export const GROUP_LABEL: Record<DocGroup, string> = { pdf: 'PDF', word: 'Word', excel: 'Excel', slides: 'Slides', other: 'Other' }

export function docGroup(name: string, type = ''): DocGroup {
  const k = docKind(name, type)
  if (k === 'pdf') return 'pdf'
  if (k === 'docx' || /\.(doc|dot|rtf|odt|pages)$/i.test(name)) return 'word'
  if (k === 'sheet' || /\.numbers$/i.test(name)) return 'excel'
  if (k === 'slides' || /\.(ppt|pps|odp|key)$/i.test(name)) return 'slides'
  return 'other'
}
