import { useEffect, useState } from 'react'
import { BOOKS, bookById, formatReference, parseReference, type Book } from '../bible/books'
import { BibleError, KJV, getChapter, listVersions, shortCopyright, versionFromId, type Chapter, type Version } from '../bible/bible'
import { MAX_PRESENT_VERSES, MAX_SHARE_VERSES, selectionRange, shareText, tapVerse, type Passage, type Selection, type Shown } from '../bible/verses'
import { BackIcon, BookIcon, CloseIcon, CopyIcon } from './icons'

const SAVED = 'kinspirit.bible.version'

type View = 'books' | 'chapters' | 'read'

type Props = {
  start?: Passage | null // open straight at this passage
  canPresent: boolean // I may show a verse to the whole call
  showingMine: boolean // I am showing a verse to the call right now
  shareMax: number // longest message the chat accepts
  onShow: (s: Shown) => Promise<boolean>
  onStopShowing: () => void
  onShare?: (text: string) => Promise<void> // left out when this person cannot post in the chat (a guest of a call link)
  onClose: () => void
}

/** Where a chapter step leads, crossing from one book into the next. */
function step(book: Book, chapter: number, dir: 1 | -1): { book: Book; chapter: number } | null {
  const c = chapter + dir
  if (c >= 1 && c <= book.chapters) return { book, chapter: c }
  const i = BOOKS.findIndex((b) => b.id === book.id) + dir
  const nb = BOOKS[i]
  return nb ? { book: nb, chapter: dir === 1 ? 1 : nb.chapters } : null
}

async function copyText(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t)
    return true
  } catch {
    try {
      const a = document.createElement('textarea')
      a.value = t
      a.style.position = 'fixed'
      a.style.opacity = '0'
      document.body.appendChild(a)
      a.select()
      const ok = document.execCommand('copy')
      a.remove()
      return ok
    } catch {
      return false
    }
  }
}

export function BibleSheet({ start, canPresent, showingMine, shareMax, onShow, onStopShowing, onShare, onClose }: Props) {
  const [versions, setVersions] = useState<Version[]>([KJV])
  const [version, setVersion] = useState<Version>(() => {
    if (start) return versionFromId(start.v)
    try {
      const id = localStorage.getItem(SAVED)
      return id ? versionFromId(id) : KJV
    } catch {
      return KJV
    }
  })
  const [view, setView] = useState<View>(start ? 'read' : 'books')
  const [book, setBook] = useState<Book | null>(start ? (bookById(start.book) ?? null) : null)
  const [chapter, setChapter] = useState(start?.chapter ?? 1)
  const [sel, setSel] = useState<Selection>(start ? { anchor: start.from, end: start.to } : null)
  const [data, setData] = useState<Chapter | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [jump, setJump] = useState('')
  const [jumpErr, setJumpErr] = useState('')
  const [picker, setPicker] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    void listVersions().then((l) => live && setVersions(l))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 3500)
    return () => clearTimeout(t)
  }, [note])

  // Load the chapter being read.
  useEffect(() => {
    if (view !== 'read' || !book) return
    let live = true
    setLoading(true)
    setErr('')
    getChapter(version, book.id, chapter)
      .then((c) => {
        if (!live) return
        setData(c)
        setLoading(false)
      })
      .catch((e) => {
        if (!live) return
        setData(null)
        setLoading(false)
        setErr(e instanceof BibleError ? e.message : 'Could not load this chapter. Check your internet and try again.')
      })
    return () => {
      live = false
    }
  }, [view, book, chapter, version])

  // When a passage was jumped to, bring its first verse into view once the chapter is there.
  useEffect(() => {
    if (!data || !sel) return
    const first = Math.min(sel.anchor, sel.end)
    document.getElementById(`bv-${first}`)?.scrollIntoView({ block: 'center' })
    // only when a new chapter has just loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const open = (b: Book, c: number, s: Selection = null) => {
    setBook(b)
    setChapter(c)
    setSel(s)
    setView('read')
    setErr('')
  }

  const go = (text: string) => {
    const ref = parseReference(text)
    const b = ref ? bookById(ref.book) : undefined
    if (!ref || !b) {
      setJumpErr('Try something like John 3:16 or Psalm 23.')
      return
    }
    setJumpErr('')
    setJump('')
    if (!ref.chapter) {
      setBook(b)
      setView('chapters')
      return
    }
    open(b, ref.chapter, ref.from ? { anchor: ref.from, end: ref.to ?? ref.from } : null)
  }

  const pick = (v: Version) => {
    setVersion(v)
    setPicker(false)
    try {
      localStorage.setItem(SAVED, v.id)
    } catch {
      /* not remembered */
    }
  }

  const back = () => {
    if (view === 'read') {
      setSel(null)
      setView('chapters')
    } else setView('books')
  }

  const range = sel ? selectionRange(sel) : null
  const picked = data && range ? data.verses.filter((v) => v.n >= range.from && v.n <= range.to) : []
  const passage: Passage | null = book && range ? { v: version.id, book: book.id, chapter, from: range.from, to: range.to } : null
  const label = passage ? formatReference(passage.book, passage.chapter, passage.from, passage.to) : ''
  const tooMany = picked.length > MAX_PRESENT_VERSES

  const present = async () => {
    if (!passage || !data || picked.length === 0) return
    if (tooMany) return setNote(`Pick up to ${MAX_PRESENT_VERSES} verses to show.`)
    setBusy(true)
    const ok = await onShow({ p: passage, label: version.abbr, verses: picked, ...(shortCopyright(data.copyright) ? { cr: shortCopyright(data.copyright) } : {}) })
    setBusy(false)
    if (ok) setNote('Showing to everyone in the call.')
  }
  const share = async () => {
    if (!onShare || !passage || !data || picked.length === 0) return
    if (picked.length > MAX_SHARE_VERSES) return setNote(`Pick up to ${MAX_SHARE_VERSES} verses to share.`)
    setBusy(true)
    try {
      await onShare(shareText(passage, data.verses, version.abbr, shareMax))
      setNote('Shared to the chat.')
    } catch {
      setNote('Could not share. Check your internet.')
    }
    setBusy(false)
  }
  const copy = async () => {
    if (!passage || !data) return
    setNote((await copyText(shareText(passage, data.verses, version.abbr, 20000))) ? 'Copied.' : 'Could not copy on this phone.')
  }

  const title = view === 'books' ? 'Bible' : view === 'chapters' ? (book?.name ?? '') : `${book?.name ?? ''} ${chapter}`
  const prev = book ? step(book, chapter, -1) : null
  const next = book ? step(book, chapter, 1) : null

  return (
    <div className="sheet-wrap bible-wrap" onClick={onClose}>
      <div className="sheet tall bible" role="dialog" aria-label="Bible" onClick={(e) => e.stopPropagation()}>
        <div className="bible-head">
          {view !== 'books' && (
            <button type="button" className="icon-btn" aria-label="Back" onClick={back}>
              <BackIcon />
            </button>
          )}
          <p className="sheet-title">
            <BookIcon /> {title}
          </p>
          <button type="button" className="bible-version" aria-label={`Version: ${version.abbr}. Change version`} onClick={() => setPicker(true)}>
            {version.abbr} ▾
          </button>
          <button type="button" className="icon-btn" aria-label="Close Bible" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <form
          className="bible-jump"
          onSubmit={(e) => {
            e.preventDefault()
            go(jump)
          }}
        >
          <input className="sheet-input" placeholder="Go to… John 3:16" aria-label="Go to a verse" autoCapitalize="none" autoCorrect="off" value={jump} onChange={(e) => (setJump(e.target.value), setJumpErr(''))} />
        </form>
        {jumpErr && <p className="error bible-msg">{jumpErr}</p>}

        <div className="sheet-scroll bible-body">
          {view === 'books' &&
            [true, false].map((ot) => (
              <section key={String(ot)}>
                <p className="bible-section">{ot ? 'Old Testament' : 'New Testament'}</p>
                <div className="bible-books">
                  {BOOKS.filter((b) => b.ot === ot).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className="bible-book"
                      onClick={() => {
                        setBook(b)
                        setSel(null)
                        if (b.chapters === 1) open(b, 1)
                        else setView('chapters')
                      }}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
              </section>
            ))}

          {view === 'chapters' && book && (
            <div className="bible-chapters">
              {Array.from({ length: book.chapters }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" className="bible-ch" onClick={() => open(book, n)}>
                  {n}
                </button>
              ))}
            </div>
          )}

          {view === 'read' && (
            <>
              {loading && <p className="muted center bible-msg">Opening {book?.name} {chapter}…</p>}
              {err && (
                <div className="bible-msg">
                  <p className="error">{err}</p>
                  {version.source === 'api' && (
                    <button type="button" className="btn btn-quiet" onClick={() => pick(KJV)}>
                      Read in KJV instead
                    </button>
                  )}
                </div>
              )}
              {data && !loading && (
                <>
                  <p className="bible-text">
                    {data.verses.map((v) => {
                      const on = !!range && v.n >= range.from && v.n <= range.to
                      return (
                        <span
                          key={v.n}
                          id={`bv-${v.n}`}
                          role="button"
                          tabIndex={0}
                          aria-pressed={on}
                          className={`bible-verse${on ? ' on' : ''}`}
                          onClick={() => setSel((s) => tapVerse(s, v.n))}
                          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setSel((s) => tapVerse(s, v.n)))}
                        >
                          <sup>{v.n}</sup>
                          {v.text}{' '}
                        </span>
                      )
                    })}
                  </p>
                  {!sel && <p className="muted center bible-hint">Tap a verse to pick it. Tap another to pick everything in between.</p>}
                  {data.copyright && <p className="muted bible-cr">{data.copyright}</p>}
                  <div className="bible-steps">
                    <button type="button" className="btn btn-quiet" disabled={!prev} onClick={() => prev && open(prev.book, prev.chapter)}>
                      ‹ {prev ? formatReference(prev.book.id, prev.chapter) : 'Start'}
                    </button>
                    <button type="button" className="btn btn-quiet" disabled={!next} onClick={() => next && open(next.book, next.chapter)}>
                      {next ? formatReference(next.book.id, next.chapter) : 'End'} ›
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {note && (
          <p className="bible-note" role="status">
            {note}
          </p>
        )}

        {passage && picked.length > 0 && (
          <div className="bible-bar" role="group" aria-label="Picked verses">
            <p className="bible-bar-ref">
              {label} <span>· {version.abbr}</span>
            </p>
            <div className="bible-bar-actions">
              {canPresent ? (
                <button type="button" className="btn" disabled={busy} onClick={() => void present()}>
                  Show to call
                </button>
              ) : (
                <span className="muted bible-locked">Mics are locked, so only hosts can show verses.</span>
              )}
              {onShare && (
                <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void share()}>
                  Share to chat
                </button>
              )}
              <button type="button" className="btn btn-quiet icon-only" aria-label="Copy" onClick={() => void copy()}>
                <CopyIcon />
              </button>
              <button type="button" className="btn btn-quiet icon-only" aria-label="Clear picked verses" onClick={() => setSel(null)}>
                <CloseIcon />
              </button>
            </div>
          </div>
        )}
        {showingMine && (
          <button type="button" className="btn btn-quiet bible-stop" onClick={onStopShowing}>
            Stop showing to the call
          </button>
        )}

        {picker && (
          <div className="sheet-wrap bible-wrap" onClick={(e) => (e.stopPropagation(), setPicker(false))}>
            <div className="sheet tall" role="dialog" aria-label="Choose a Bible version" onClick={(e) => e.stopPropagation()}>
              <p className="sheet-title">Bible version</p>
              <div className="sheet-scroll">
                {versions.map((v) => (
                  <button key={v.id} type="button" className={`menu-item bible-ver${v.id === version.id ? ' on' : ''}`} onClick={() => pick(v)}>
                    <b>{v.abbr}</b>
                    <span>{v.name}</span>
                    {v.source === 'local' && <em>Works offline</em>}
                  </button>
                ))}
                {versions.length === 1 && <p className="muted bible-msg">More versions (NIV, NKJV, NLT and others) show up here once the Bible service is connected.</p>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
