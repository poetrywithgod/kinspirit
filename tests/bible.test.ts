import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOOKS, bookById, formatReference, parseReference } from '../src/bible/books'
import {
  decodeVerseMsg,
  encodeVerseMsg,
  parseChapterJson,
  parseChapterText,
  selectionRange,
  shareText,
  splitScripture,
  tapVerse,
  type Passage,
} from '../src/bible/verses'

const kjv = JSON.parse(readFileSync(new URL('../public/bible/kjv.json', import.meta.url), 'utf8')) as { b: string[][][] }

describe('the bundled KJV', () => {
  it('has all 66 books and the right number of chapters in each', () => {
    expect(BOOKS).toHaveLength(66)
    expect(kjv.b).toHaveLength(66)
    BOOKS.forEach((b, i) => expect(kjv.b[i].length, b.name).toBe(b.chapters))
  })
  it('has 31,102 verses', () => {
    expect(kjv.b.flat().reduce((n, ch) => n + ch.length, 0)).toBe(31102)
  })
  it('reads the verses people look up most', () => {
    const at = (id: string, c: number, v: number) => kjv.b[BOOKS.findIndex((b) => b.id === id)][c - 1][v - 1]
    expect(at('JHN', 3, 16)).toContain('For God so loved the world')
    expect(at('PSA', 23, 1)).toBe('The LORD is my shepherd; I shall not want.')
    expect(kjv.b[BOOKS.findIndex((b) => b.id === 'PSA')][118]).toHaveLength(176)
  })
})

describe('typed references', () => {
  it('reads common spellings', () => {
    expect(parseReference('John 3:16')).toEqual({ book: 'JHN', chapter: 3, from: 16, to: 16 })
    expect(parseReference('jn 3:16-18')).toEqual({ book: 'JHN', chapter: 3, from: 16, to: 18 })
    expect(parseReference('2 Tim 3:16–17')).toEqual({ book: '2TI', chapter: 3, from: 16, to: 17 })
    expect(parseReference('1 cor 13')).toEqual({ book: '1CO', chapter: 13 })
    expect(parseReference('Psalm 23')).toEqual({ book: 'PSA', chapter: 23 })
    expect(parseReference('ps. 119:105')).toEqual({ book: 'PSA', chapter: 119, from: 105, to: 105 })
    expect(parseReference('Song of Solomon 2:1')).toEqual({ book: 'SNG', chapter: 2, from: 1, to: 1 })
    expect(parseReference('first john 4:8')).toEqual({ book: '1JN', chapter: 4, from: 8, to: 8 })
    expect(parseReference('john 3 16')).toEqual({ book: 'JHN', chapter: 3, from: 16, to: 16 })
    expect(parseReference('rev 22:21')).toEqual({ book: 'REV', chapter: 22, from: 21, to: 21 })
  })
  it('opens a whole book when no chapter is typed', () => {
    expect(parseReference('Genesis')).toEqual({ book: 'GEN' })
    expect(parseReference('1 john')).toEqual({ book: '1JN' })
  })
  it('refuses what is not a reference', () => {
    expect(parseReference('')).toBeNull()
    expect(parseReference('hello 3')).toBeNull()
    expect(parseReference('John 22')).toBeNull() // John has 21 chapters
    expect(parseReference('jo 3')).toBeNull() // Job, Joel, John, Jonah, Joshua
    expect(parseReference('John 3:9-2')).toBeNull()
  })
  it('writes a reference back out', () => {
    expect(formatReference('JHN', 3, 16, 16)).toBe('John 3:16')
    expect(formatReference('JHN', 3, 16, 18)).toBe('John 3:16–18')
    expect(formatReference('JHN', 3)).toBe('John 3')
    expect(bookById('SNG')?.name).toBe('Song of Solomon')
  })
})

describe('picking verses', () => {
  it('first tap picks one, second tap picks the range, third starts over', () => {
    let s = tapVerse(null, 5)
    expect(s).toEqual({ anchor: 5, end: 5 })
    s = tapVerse(s, 9)
    expect(selectionRange(s!)).toEqual({ from: 5, to: 9 })
    s = tapVerse(s, 2)
    expect(s).toEqual({ anchor: 2, end: 2 })
  })
  it('tapping the only picked verse again un-picks it, and a backwards range still works', () => {
    expect(tapVerse({ anchor: 5, end: 5 }, 5)).toBeNull()
    expect(selectionRange(tapVerse({ anchor: 9, end: 9 }, 4)!)).toEqual({ from: 4, to: 9 })
  })
})

describe('reading API.Bible chapters', () => {
  it('splits text with bracketed verse numbers', () => {
    const v = parseChapterText('¶ [1] In the beginning was the Word,\n and the Word was with God. [2] He was in the beginning with God.')
    expect(v).toEqual([
      { n: 1, text: 'In the beginning was the Word, and the Word was with God.' },
      { n: 2, text: 'He was in the beginning with God.' },
    ])
  })
  it('keeps a merged verse range under its first number, and never loses plain text', () => {
    expect(parseChapterText('[3-4] Blessed are the poor.')).toEqual([{ n: 3, text: 'Blessed are the poor.' }])
    expect(parseChapterText('Just words')).toEqual([{ n: 1, text: 'Just words' }])
    expect(parseChapterText('   ')).toEqual([])
  })
  it('reads the json content: verses, poetry lines and words in a nested tag', () => {
    const content = [
      {
        name: 'para', type: 'tag', attrs: { style: 'p' },
        items: [
          { name: 'verse', type: 'tag', attrs: { number: '1', style: 'v' } },
          { type: 'text', text: 'Jesus said ', attrs: { verseId: 'JHN.3.1' } },
          { name: 'char', type: 'tag', attrs: { style: 'wj' }, items: [{ type: 'text', text: 'Follow me.', attrs: { verseId: 'JHN.3.1' } }] },
          { name: 'verse', type: 'tag', attrs: { number: '2', style: 'v' } },
          { type: 'text', text: 'And they did.', attrs: { verseId: 'JHN.3.2' } },
        ],
      },
      { name: 'para', type: 'tag', attrs: { style: 'q' }, items: [{ type: 'text', text: 'A poem line', attrs: { verseId: 'JHN.3.2' } }] },
      { name: 'para', type: 'tag', items: [{ name: 'note', type: 'tag', items: [{ type: 'text', text: 'a footnote', attrs: { verseId: 'JHN.3.2' } }] }] },
    ]
    expect(parseChapterJson(content)).toEqual([
      { n: 1, text: 'Jesus said Follow me.' },
      { n: 2, text: 'And they did. A poem line' },
    ])
  })
  it('falls back to the last verse tag when a text piece has no verse id', () => {
    const content = [{ name: 'para', type: 'tag', items: [{ name: 'verse', type: 'tag', attrs: { number: '7' } }, { type: 'text', text: 'Seven.' }] }]
    expect(parseChapterJson(content)).toEqual([{ n: 7, text: 'Seven.' }])
  })
  it('returns nothing for content it cannot read', () => {
    expect(parseChapterJson(null)).toEqual([])
    expect(parseChapterJson({})).toEqual([])
  })
})

const john316: Passage = { v: 'KJV', book: 'JHN', chapter: 3, from: 16, to: 17 }
const verses = [
  { n: 16, text: 'For God so loved the world.' },
  { n: 17, text: 'For God sent not his Son to condemn.' },
  { n: 18, text: 'He that believeth is not condemned.' },
]

describe('showing a verse to the call', () => {
  const show = { t: 'show' as const, p: john316, label: 'KJV', verses: verses.slice(0, 2) }
  it('survives the trip', () => {
    expect(decodeVerseMsg(encodeVerseMsg(show))).toEqual(show)
    expect(decodeVerseMsg(encodeVerseMsg({ t: 'clear' }))).toEqual({ t: 'clear' })
  })
  it('ignores messages that are not a sensible passage', () => {
    const bad = (m: unknown) => decodeVerseMsg(JSON.stringify(m))
    expect(bad({ ...show, p: { ...john316, book: 'XXX' } })).toBeNull()
    expect(bad({ ...show, p: { ...john316, chapter: 99 } })).toBeNull()
    expect(bad({ ...show, p: { ...john316, from: 5, to: 2 } })).toBeNull()
    expect(bad({ ...show, p: { ...john316, from: 1, to: 60 } })).toBeNull()
    expect(bad({ ...show, label: '' })).toBeNull()
    expect(bad({ ...show, verses: [] })).toBeNull()
    expect(bad({ ...show, verses: [{ n: 16, text: 'x'.repeat(5000) }] })).toBeNull()
    expect(bad({ t: 'other' })).toBeNull()
    expect(decodeVerseMsg('not json')).toBeNull()
  })
})

describe('pasting a verse into a chat', () => {
  it('one verse reads as a plain quote', () => {
    expect(shareText({ ...john316, to: 16 }, verses, 'KJV')).toBe('📖 John 3:16 (KJV)\nFor God so loved the world.')
  })
  it('several verses carry their numbers', () => {
    expect(shareText(john316, verses, 'NIV')).toBe('📖 John 3:16–17 (NIV)\n16 For God so loved the world.\n17 For God sent not his Son to condemn.')
  })
  it('cuts to whole verses when the chat limit is small', () => {
    const t = shareText({ ...john316, to: 18 }, verses, 'KJV', 110)
    expect(t.length).toBeLessThanOrEqual(110)
    expect(t).toContain('16 For God so loved')
    expect(t).not.toContain('18 He that')
    expect(t).toContain('continues')
  })
  it('is recognised again as scripture, and ordinary text is not', () => {
    const body = shareText(john316, verses, 'KJV')
    expect(splitScripture(body)).toEqual({ head: 'John 3:16–17 (KJV)', text: '16 For God so loved the world.\n17 For God sent not his Son to condemn.' })
    expect(splitScripture('📖 just an emoji')).toBeNull()
    expect(splitScripture('hello\nworld')).toBeNull()
  })
})
