// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GROUP_LABEL, docGroup, isDocument } from '../src/docs'
import { paragraphsFromItems, PageText, type Para, type RawItem } from '../src/pdfText'
import { NO_TEXT, NO_VOICE, createReader, type ReaderState } from '../src/reader'
import { bestLocalVoice, describeVoice, pickVoice, rankVoices, scoreVoice, splitForSpeech, toVoices, type SpeakOptions, type TtsEngine, type Voice } from '../src/tts'

vi.mock('../src/api', () => ({ myId: () => 'u-test' }))

/* ----------------------------------------------------------------- Page text */

const H = 800
const W = 600
const view = { width: W, height: H, transform: [1, 0, 0, -1, 0, H] }
/** A line of text as the PDF library reports it: y counts up from the bottom of the page. */
const line = (str: string, top: number, x = 50, size = 12, width = str.length * 6): RawItem => ({ str, transform: [size, 0, 0, size, x, H - top - size], width, height: size, hasEOL: true })

describe('splitting a page into paragraphs', () => {
  it('makes one paragraph from lines that sit close together and a new one after a gap', () => {
    const items = [line('The first line of the first paragraph', 100), line('and it carries on here.', 114), line('A second paragraph starts after a gap.', 150)]
    const p = paragraphsFromItems(items, view, 3)
    expect(p.map((x) => x.text)).toEqual(['The first line of the first paragraph and it carries on here.', 'A second paragraph starts after a gap.'])
    expect(p.map((x) => x.i)).toEqual([0, 1])
    expect(p[0].page).toBe(3)
  })
  it('joins a word that was split with a hyphen at the end of a line', () => {
    const p = paragraphsFromItems([line('This is an exam-', 100), line('ple of a split word.', 114)], view, 1)
    expect(p[0].text).toBe('This is an example of a split word.')
    const keep = paragraphsFromItems([line('A well-', 100), line('Known name.', 114)], view, 1)
    expect(keep[0].text).toBe('A well- Known name.')
  })
  it('starts a new paragraph at a bullet, at an indented line after a full stop, and at a bigger heading', () => {
    const bullets = paragraphsFromItems([line('Things to bring:', 100), line('• Bibles', 116), line('• Notebooks', 132)], view, 1)
    expect(bullets.map((x) => x.text)).toEqual(['Things to bring:', '• Bibles', '• Notebooks'])
    const indent = paragraphsFromItems([line('First paragraph ends here.', 100), line('Second one is indented in.', 114, 80)], view, 1)
    expect(indent).toHaveLength(2)
    const heading = paragraphsFromItems([line('Chapter One', 100, 50, 22), line('It was a quiet morning in the valley.', 130)], view, 1)
    expect(heading.map((x) => x.text)).toEqual(['Chapter One', 'It was a quiet morning in the valley.'])
  })
  it('puts pieces on the same line together, with a space where there is a gap', () => {
    const items: RawItem[] = [
      { str: 'Hello', transform: [12, 0, 0, 12, 50, 700], width: 30, height: 12 },
      { str: 'world', transform: [12, 0, 0, 12, 90, 700], width: 30, height: 12, hasEOL: true },
    ]
    expect(paragraphsFromItems(items, view, 1)[0].text).toBe('Hello world')
  })
  it('gives each paragraph a box as fractions of the page, measured from the top', () => {
    const [p] = paragraphsFromItems([line('Top left words', 80, 60, 12, 120)], view, 1)
    expect(p.box.x).toBeCloseTo(60 / W - 0.004, 3)
    expect(p.box.y).toBeCloseTo(80 / H - 0.004, 2)
    expect(p.box.w).toBeCloseTo(120 / W + 0.008, 3)
    expect(p.box.h).toBeGreaterThan(0.01)
    expect(p.box.x + p.box.w).toBeLessThanOrEqual(1)
  })
  it('does not read page numbers or decoration, and does not break on rotated pages', () => {
    const items = [line('Some real text on the page.', 100), line('42', 770, 290), line('••••••', 400)]
    expect(paragraphsFromItems(items, view, 1).map((x) => x.text)).toEqual(['Some real text on the page.'])
    // A page turned a quarter turn: the matrix swaps the axes.
    const turned = { width: H, height: W, transform: [0, 1, 1, 0, 0, 0] }
    const p = paragraphsFromItems([{ str: 'Sideways page text here', transform: [12, 0, 0, 12, 100, 300], width: 120, height: 12, hasEOL: true }], turned, 1)
    expect(p).toHaveLength(1)
    expect(p[0].box.x + p[0].box.w).toBeLessThanOrEqual(1)
    expect(p[0].box.y + p[0].box.h).toBeLessThanOrEqual(1)
  })
  it('gives nothing for a page with no text, such as a scan', () => {
    expect(paragraphsFromItems([], view, 1)).toEqual([])
    expect(paragraphsFromItems([{ str: '   ', transform: [12, 0, 0, 12, 50, 700], width: 10, height: 12 }], view, 1)).toEqual([])
  })
  it('cuts a very long run of text at a sentence end so a touch lands near where it was meant', () => {
    const items: RawItem[] = []
    for (let i = 0; i < 30; i++) items.push(line(`Sentence number ${i} fills this entire line of the page right up to the end.`, 60 + i * 14, 50, 12, 400))
    const p = paragraphsFromItems(items, view, 1)
    expect(p.length).toBeGreaterThan(1)
    expect(Math.max(...p.map((x) => x.text.length))).toBeLessThan(1100)
  })
  it('reads each page once and remembers it', async () => {
    const load = vi.fn(async () => ({ items: [line('Remembered text.', 100)], view }))
    const t = new PageText(load)
    const [a, b] = await Promise.all([t.paras(2), t.paras(2)])
    expect(a).toBe(b)
    await t.paras(2)
    expect(load).toHaveBeenCalledTimes(1)
    const broken = new PageText(async () => {
      throw new Error('bad page')
    })
    expect(await broken.paras(1)).toEqual([])
  })
})

/* ---------------------------------------------------------------- The voice */

describe('cutting text for the voice', () => {
  it('keeps a short paragraph whole and drops nothing', () => {
    expect(splitForSpeech('Hello there. How are you?')).toEqual(['Hello there. How are you?'])
    expect(splitForSpeech('   ')).toEqual([])
  })
  it('splits long text at sentence ends, never over the limit, losing no words', () => {
    const sentence = 'This is one fairly ordinary sentence of about sixty characters. '
    const text = sentence.repeat(20)
    const parts = splitForSpeech(text, 200)
    expect(parts.length).toBeGreaterThan(4)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(200)
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' ').trim())
    for (const p of parts) expect(p.endsWith('.')).toBe(true)
  })
  it('cuts a sentence with no stops, and a word with no spaces, instead of failing', () => {
    const long = 'word '.repeat(200)
    const parts = splitForSpeech(long, 100)
    expect(parts.every((p) => p.length <= 100)).toBe(true)
    expect(parts.join(' ')).toBe(long.trim())
    const blob = 'x'.repeat(450)
    const cut = splitForSpeech(blob, 100)
    expect(cut.every((p) => p.length <= 100)).toBe(true)
    expect(cut.join('')).toBe(blob)
  })
})

const raw = [
  { voiceURI: 'en-us-x-iol-local', name: 'English United States', lang: 'en-US', localService: true },
  { voiceURI: 'en-us-x-tpd-network', name: 'English United States', lang: 'en-US', localService: false },
  { voiceURI: 'fr-fr-x-vlf-local', name: 'French France', lang: 'fr-FR', localService: true },
  { voiceURI: 'en-gb-x-gba-local', name: 'English United Kingdom', lang: 'en-GB', localService: true },
]

describe('choosing a voice', () => {
  it('describes phone voice names in plain words', () => {
    expect(describeVoice('en-us-x-tpd-network', 'en-US', false)).toMatch(/English.*TPD.*online/)
    expect(describeVoice('en-gb-x-gba-local', 'en-GB', true)).toMatch(/English.*GBA/)
    expect(describeVoice('en-gb-x-gba-local', 'en-GB', true)).not.toMatch(/online/)
    expect(describeVoice('Samantha', 'en-US', true)).toMatch(/Samantha/)
  })
  it('puts the natural online voice first when there is internet, and a local voice first when there is not', () => {
    expect(toVoices(raw, 'en-US', true)[0].name).toBe('en-us-x-tpd-network')
    expect(toVoices(raw, 'en-US', false)[0].name).toBe('en-us-x-iol-local')
  })
  it("prefers the person's own language, then the same language family", () => {
    const fr = toVoices(raw, 'fr-FR', true)
    expect(fr[0].lang).toBe('fr-FR')
    const gb = toVoices(raw, 'en-GB', true)
    expect(gb[0].lang === 'en-GB' || gb[0].name === 'en-us-x-tpd-network').toBe(true)
    expect(scoreVoice({ name: 'x-compact', lang: 'en-US', local: true }, 'en-US')).toBeLessThan(scoreVoice({ name: 'x', lang: 'en-US', local: true }, 'en-US'))
  })
  it('keeps the voice the person chose, and falls back to the best one', () => {
    const vs = toVoices(raw, 'en-US', true)
    const fr = vs.find((v) => v.lang === 'fr-FR')!
    expect(pickVoice(vs, fr.id)?.id).toBe(fr.id)
    expect(pickVoice(vs, 'gone|xx')?.id).toBe(vs[0].id)
    expect(pickVoice([], null)).toBeUndefined()
    expect(rankVoices(vs)).toEqual(vs)
  })
  it('finds an offline voice in the same language to fall back on', () => {
    const vs = toVoices(raw, 'en-US', true)
    const online = vs.find((v) => !v.local)!
    expect(bestLocalVoice(vs, online)?.local).toBe(true)
    expect(bestLocalVoice(vs, online)?.lang.startsWith('en')).toBe(true)
    expect(bestLocalVoice([online], online)).toBeUndefined()
  })
})

/* ---------------------------------------------------------------- The reader */

const para = (page: number, i: number, text: string): Para => ({ page, i, text, box: { x: 0, y: 0, w: 1, h: 0.1 } })
const tick = () => new Promise((r) => setTimeout(r, 0))
const flush = async () => {
  for (let i = 0; i < 12; i++) await tick()
}

function setup(pages: Record<number, Para[]>, voice?: Voice, opts: { fail?: (o: SpeakOptions) => boolean; fallback?: Voice } = {}) {
  const said: { text: string; rate: number; voice?: string }[] = []
  let pending: (() => void) | null = null
  const engine: TtsEngine = {
    id: 'fake',
    label: 'fake',
    voices: async () => [],
    speak: (text, o) =>
      new Promise<void>((res, rej) => {
        said.push({ text, rate: o.rate, voice: o.voice?.id })
        if (opts.fail?.(o)) return rej(new Error('speech failed'))
        pending = res
      }),
    // like the phone: stopping ends the call in progress
    stop: async () => {
      const p = pending
      pending = null
      p?.()
    },
  }
  const states: ReaderState[] = []
  const reader = createReader({
    engine,
    pages: Math.max(...Object.keys(pages).map(Number)),
    paras: async (n) => pages[n] ?? [],
    onState: (s) => states.push(s),
    rate: 1,
    voice,
    fallbackVoice: () => opts.fallback,
  })
  const finish = async () => {
    const p = pending
    pending = null
    p?.()
    await flush()
  }
  return { reader, said, finish, states, texts: () => said.map((s) => s.text) }
}

const book = {
  1: [para(1, 0, 'Alpha.'), para(1, 1, 'Bravo.')],
  2: [para(2, 0, 'Charlie.')],
  3: [] as Para[],
  4: [para(4, 0, 'Delta.')],
}

describe('the reader', () => {
  it('reads on from the touched paragraph, across pages and over empty ones, then stops at the end', async () => {
    const t = setup(book)
    void t.reader.playFrom({ page: 1, i: 1 })
    await flush()
    expect(t.reader.state()).toMatchObject({ status: 'playing', pos: { page: 1, i: 1 } })
    await t.finish()
    expect(t.reader.state().pos).toEqual({ page: 2, i: 0 })
    await t.finish()
    expect(t.reader.state().pos).toEqual({ page: 4, i: 0 })
    await t.finish()
    expect(t.reader.state().status).toBe('ended')
    expect(t.texts()).toEqual(['Bravo.', 'Charlie.', 'Delta.'])
  })

  it('pauses without a sound and carries on from the same sentence', async () => {
    const long = ['First sentence is here and it is rather long to fill space. '.repeat(4), 'Second sentence is also here and also quite long for the test. '.repeat(4), 'Third sentence closes the paragraph with a few more words in it. '.repeat(4)].join('')
    const t = setup({ 1: [para(1, 0, long), para(1, 1, 'Next paragraph.')] })
    void t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    await t.finish() // chunk 0 done, now speaking chunk 1
    const spokenBefore = t.said.length
    const chunk1 = t.said[spokenBefore - 1].text
    expect(spokenBefore).toBeGreaterThanOrEqual(2)
    await t.reader.pause()
    await flush()
    expect(t.reader.state().status).toBe('paused')
    expect(t.said.length).toBe(spokenBefore) // nothing more was said
    void t.reader.resume()
    await flush()
    expect(t.said.at(-1)!.text).toBe(chunk1) // the same piece again, not the paragraph start
    expect(t.reader.state().status).toBe('playing')
  })

  it('goes to the next and previous paragraph, also across pages', async () => {
    const t = setup(book)
    void t.reader.playFrom({ page: 1, i: 1 })
    await flush()
    void t.reader.next()
    await flush()
    expect(t.reader.state().pos).toEqual({ page: 2, i: 0 })
    void t.reader.prev()
    await flush()
    expect(t.reader.state().pos).toEqual({ page: 1, i: 1 })
    void t.reader.prev()
    await flush()
    void t.reader.prev()
    await flush()
    expect(t.reader.state().pos).toEqual({ page: 1, i: 0 }) // the start of the book: stays put
    expect(t.texts().at(-1)).toBe('Alpha.')
  })

  it('says so when a PDF has no text to read', async () => {
    const t = setup({ 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 10: [], 11: [] })
    await t.reader.playFrom({ page: 1, i: 0 })
    expect(t.reader.state()).toMatchObject({ status: 'error', error: NO_TEXT })
    expect(t.said).toHaveLength(0)
  })

  it('starts on a page with no text by moving to the first page that has some', async () => {
    const t = setup({ 1: [], 2: [], 3: [para(3, 0, 'Finally text.')] })
    void t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    expect(t.texts()).toEqual(['Finally text.'])
    expect(t.reader.state().pos).toEqual({ page: 3, i: 0 })
  })

  it('reports a voice problem instead of staying silent', async () => {
    const t = setup(book, undefined, { fail: () => true })
    await t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    expect(t.reader.state()).toMatchObject({ status: 'error', error: NO_VOICE })
  })

  it('switches to an offline voice when the online one fails, and keeps reading', async () => {
    const online = toVoices(raw, 'en-US', true).find((v) => !v.local)!
    const local = toVoices(raw, 'en-US', true).find((v) => v.local)!
    const t = setup(book, online, { fail: (o) => o.voice?.local === false, fallback: local })
    void t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    expect(t.said.map((s) => s.voice)).toEqual([online.id, local.id])
    expect(t.said.map((s) => s.text)).toEqual(['Alpha.', 'Alpha.'])
    expect(t.reader.state()).toMatchObject({ status: 'playing', voice: { id: local.id } })
  })

  it('applies a new speed straight away, from the sentence being read', async () => {
    const t = setup(book)
    void t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    t.reader.setRate(1.5)
    await flush()
    expect(t.said.map((s) => [s.text, s.rate])).toEqual([
      ['Alpha.', 1],
      ['Alpha.', 1.5],
    ])
  })

  it('stop goes quiet and resets, and a closed reader ignores anything still in flight', async () => {
    const t = setup(book)
    void t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    await t.reader.stop()
    await flush()
    expect(t.reader.state()).toMatchObject({ status: 'idle', pos: null })
    const n = t.states.length
    void t.reader.playFrom({ page: 1, i: 0 })
    await flush()
    t.reader.destroy()
    await t.finish()
    await flush()
    expect(t.states.length).toBeLessThanOrEqual(n + 3)
    expect(t.texts().filter((x) => x === 'Bravo.')).toHaveLength(0)
  })
})

/* ---------------------------------------------------------- Files on the phone */

describe('the Files tab', () => {
  it('shows documents but not pictures, videos or audio', () => {
    for (const n of ['Hymns.pdf', 'minutes.docx', 'budget.xlsx', 'old.xls', 'talk.pptx', 'notes.txt', 'list.csv', 'old.doc', 'old.ppt']) expect(isDocument(n)).toBe(true)
    for (const n of ['photo.jpg', 'clip.mp4', 'song.mp3', 'voice.ogg', 'app.apk', 'bundle.zip']) expect(isDocument(n)).toBe(false)
    expect(isDocument('noext', 'application/pdf')).toBe(true)
  })
  it('sorts documents into PDF, Word, Excel, Slides and Other', () => {
    expect(docGroup('a.pdf')).toBe('pdf')
    expect(docGroup('a.docx')).toBe('word')
    expect(docGroup('a.doc')).toBe('word')
    expect(docGroup('a.xlsx')).toBe('excel')
    expect(docGroup('a.csv')).toBe('excel')
    expect(docGroup('a.pptx')).toBe('slides')
    expect(docGroup('a.ppt')).toBe('slides')
    expect(docGroup('a.txt')).toBe('other')
    expect(Object.keys(GROUP_LABEL)).toEqual(['pdf', 'word', 'excel', 'slides', 'other'])
  })
  it('lists saved files without their contents, and forgets one when asked', async () => {
    const { keepOwnMedia, forgetMedia } = await import('../src/mediaStore')
    const { listMediaMeta } = await import('../src/localdb')
    await keepOwnMedia('m1', new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' }), 'Hymns.pdf', 'application/pdf')
    await keepOwnMedia('m2', new Blob(['x'.repeat(2048)], { type: 'image/png' }), 'pic.png', 'image/png')
    const list = await listMediaMeta()
    expect(list.map((m) => m.id).sort()).toEqual(['m1', 'm2'])
    const first = list.find((m) => m.id === 'm1')!
    expect(first).toMatchObject({ name: 'Hymns.pdf', type: 'application/pdf', size: 13 })
    expect('blob' in first).toBe(false)
    expect(list.filter((m) => isDocument(m.name, m.type)).map((m) => m.id)).toEqual(['m1'])
    await forgetMedia('m1')
    expect((await listMediaMeta()).map((m) => m.id)).toEqual(['m2'])
  })
})

beforeEach(() => {
  try {
    localStorage.clear()
  } catch {
    // no storage in this environment
  }
})
