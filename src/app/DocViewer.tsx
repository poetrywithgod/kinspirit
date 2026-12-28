import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { KIND_LABEL, ZOOMS, docKind, tooBig, unsupportedReason, type DocKind } from '../docs'
import { colName, docxPage, readDocx, readSheets, readSlides, type Sheet, type Slide } from '../docRender'
import { PageText, type Para, type RawItem } from '../pdfText'
import type { Pos } from '../reader'
import { pageScale } from '../pdfScale'
import { CloseIcon, DownloadIcon, SpeakerIcon } from './icons'
import { useListen } from '../useListen'
import { listenSnapshot, type ListenSource } from '../listenStore'
import { useBackClose } from '../backStack'
import { ListenBar } from './Listen'
import '../docviewer.css'

type Load<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; value: T }

function useLoad<T>(run: () => Promise<T>, key: unknown): Load<T> {
  const [s, setS] = useState<Load<T>>({ state: 'loading' })
  useEffect(() => {
    let dead = false
    setS({ state: 'loading' })
    run().then(
      (value) => !dead && setS({ state: 'ready', value }),
      () => !dead && setS({ state: 'error' }),
    )
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return s
}

/** The phone's Back button closes the reader instead of leaving the chat (shared back stack, see backStack.ts). */
function useDocBack(onClose: () => void) {
  useBackClose(true, onClose)
  return onClose
}

function Problem({ text, onSave, detail, onRetry, retryLabel = 'Try again' }: { text: string; onSave: () => void; detail?: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="docv-msg" role="alert">
      <p>{text}</p>
      {onRetry && (
        <button type="button" className="docv-save" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
      <button type="button" className="docv-save" onClick={onSave}>
        <DownloadIcon /> Save to your phone
      </button>
      {/* So a screenshot from a user tells us what actually went wrong. */}
      {detail && <small>{detail}</small>}
    </div>
  )
}

const Opening = () => (
  <div className="docv-msg" role="status">
    <span className="docv-spin" aria-hidden="true" />
    <p>Opening…</p>
  </div>
)

const FAILED = 'This file could not be opened here. It may be damaged or too complex. Save it to open in another app.'

/* ------------------------------------------------------------------ PDF */

function PdfPage({
  doc,
  n,
  width,
  ratio,
  root,
  onRatio,
  text,
  listen,
  active,
  onPick,
}: {
  doc: PDFDocumentProxy
  n: number
  width: number
  ratio: number
  root: HTMLElement | null
  onRatio: (n: number, r: number) => void
  text: PageText | null
  listen: boolean
  active: number | null
  onPick: (p: Pos) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(n <= 2)
  const [failed, setFailed] = useState(false)
  const [paras, setParas] = useState<Para[]>([])

  useEffect(() => {
    if (!listen || !near || !text) return
    let dead = false
    void text.paras(n).then((l) => !dead && setParas(l))
    return () => {
      dead = true
    }
  }, [listen, near, text, n])

  useEffect(() => {
    const el = box.current
    if (!el || !root || typeof IntersectionObserver === 'undefined') return setNear(true)
    const io = new IntersectionObserver((es) => setNear(es.some((e) => e.isIntersecting)), { root, rootMargin: '120% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [root])

  useEffect(() => {
    if (!near) return
    let dead = false
    let task: { cancel: () => void; promise: Promise<unknown> } | undefined
    void (async () => {
      const page = await doc.getPage(n)
      const base = page.getViewport({ scale: 1 })
      onRatio(n, base.height / base.width)
      const k = pageScale(width, base.width, window.devicePixelRatio || 1, base.height)
      const vp = page.getViewport({ scale: k })
      const c = canvas.current
      if (!c || dead) return
      c.width = Math.floor(vp.width)
      c.height = Math.floor(vp.height)
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('no canvas')
      task = page.render({ canvasContext: ctx, viewport: vp })
      await task.promise
    })().catch((e: unknown) => {
      if (!dead && (e as { name?: string })?.name !== 'RenderingCancelledException') setFailed(true)
    })
    const c = canvas.current
    return () => {
      dead = true
      task?.cancel()
      if (c) {
        c.width = 0
        c.height = 0
      }
    }
    // onRatio is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, width, doc, n])

  return (
    <div ref={box} className="docv-page" data-page={n} style={{ width, height: Math.round(width * ratio) }}>
      <canvas ref={canvas} aria-label={`Page ${n}`} />
      {failed && <span className="docv-page-fail">Page {n} could not be drawn</span>}
      {listen &&
        paras.map((p) => (
          <button
            key={p.i}
            type="button"
            className={`docv-para${active === p.i ? ' on' : ''}`}
            aria-label={`Read from paragraph ${p.i + 1}: ${p.text.slice(0, 60)}`}
            style={{ left: `${p.box.x * 100}%`, top: `${p.box.y * 100}%`, width: `${p.box.w * 100}%`, height: `${p.box.h * 100}%` }}
            onClick={() => onPick({ page: n, i: p.i })}
          />
        ))}
    </div>
  )
}

function PdfBody({
  blob,
  name,
  type,
  getBlob,
  zoom,
  onSave,
  listenOn,
  fileKey,
  onListenClose,
  onMinimize,
}: {
  blob: Blob
  name: string
  type: string
  getBlob: () => Promise<Blob | null | undefined>
  zoom: number
  onSave: () => void
  listenOn: boolean
  fileKey?: string
  onListenClose: () => void
  onMinimize: () => void
}) {
  // The opened PDF is shared with the voice: it is only thrown away when both are finished with it.
  const hold = useRef<() => () => void>(() => () => undefined)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [err, setErr] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [ask, setAsk] = useState<{ answer: (p: string) => void; wrong: boolean } | null>(null)
  const [pwText, setPwText] = useState('')
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [avail, setAvail] = useState(0)
  const [ratios, setRatios] = useState<Record<number, number>>({})
  const [cur, setCur] = useState(1)
  const [jump, setJump] = useState<string | null>(null)

  useEffect(() => {
    let dead = false
    let letGo: (() => void) | undefined
    void (async () => {
      const { openPdf } = await import('../pdf')
      const data = new Uint8Array(await blob.arrayBuffer())
      const h = await openPdf(data, (answer, wrong) => !dead && setAsk({ answer, wrong }))
      if (dead) return h.destroy()
      let users = 0
      const retain = () => {
        users++
        let done = false
        return () => {
          if (done) return
          done = true
          if (--users === 0) h.destroy()
        }
      }
      letGo = retain()
      hold.current = retain
      setAsk(null)
      setDoc(h.doc)
    })().catch((e: unknown) => {
      if (dead) return
      const { name: kind, message } = (e ?? {}) as { name?: string; message?: string }
      setErr(`${kind || 'Error'}: ${message || String(e)}`.slice(0, 160))
    })
    return () => {
      dead = true
      letGo?.()
    }
  }, [blob, attempt])

  useEffect(() => {
    if (!root) return
    const measure = () => setAvail(Math.max(200, root.clientWidth - 16))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    return () => ro.disconnect()
  }, [root])

  const text = useMemo(
    () =>
      doc
        ? new PageText(async (n) => {
            const page = await doc.getPage(n)
            const vp = page.getViewport({ scale: 1 })
            const tc = await page.getTextContent()
            const items = (tc.items as unknown as RawItem[]).filter((it) => typeof it.str === 'string')
            return { items, view: { width: vp.width, height: vp.height, transform: vp.transform } }
          })
        : null,
    [doc],
  )
  const source = useMemo<ListenSource | null>(
    () => (doc && text ? { key: fileKey ?? name, name, type, getBlob, save: onSave, text, pages: doc.numPages, retain: () => hold.current() } : null),
    // getBlob and onSave are stable for one file
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, text, fileKey, name],
  )
  const listen = useListen({ source, enabled: listenOn && !!doc })
  const here = listen.rs.pos

  // While reading, keep the paragraph being read in view.
  useEffect(() => {
    if (!here || !root || !text || listen.rs.status !== 'playing') return
    let dead = false
    void text.paras(here.page).then((l) => {
      const para = l[here.i]
      const pageEl = root.querySelector<HTMLElement>(`[data-page="${here.page}"]`)
      if (dead || !para || !pageEl) return
      const top = pageEl.offsetTop + para.box.y * pageEl.offsetHeight
      const bottom = top + para.box.h * pageEl.offsetHeight
      if (top < root.scrollTop + 20 || bottom > root.scrollTop + root.clientHeight - 170) root.scrollTo({ top: Math.max(0, top - root.clientHeight * 0.22), behavior: 'smooth' })
    })
    return () => {
      dead = true
    }
  }, [here, root, text, listen.rs.status])

  const onRatio = useCallback((n: number, r: number) => setRatios((m) => (m[n] === r ? m : { ...m, [n]: r })), [])

  const onScroll = useCallback(() => {
    if (!root) return
    const line = root.scrollTop + root.clientHeight * 0.35
    const pages = root.querySelectorAll<HTMLElement>('.docv-page')
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].offsetTop + pages[i].offsetHeight > line) return setCur(i + 1)
    }
  }, [root])

  const go = (n: number) => {
    if (!root || !doc) return
    const p = Math.min(Math.max(1, Math.round(n)), doc.numPages)
    root.querySelector<HTMLElement>(`[data-page="${p}"]`)?.scrollIntoView({ block: 'start' })
    setCur(p)
  }

  if (err) {
    const retry = () => {
      setErr('')
      setAttempt((n) => n + 1)
    }
    // The website was updated while this copy was open, so the reader's files are no longer there. Only a reload helps.
    if (/dynamically imported module|importing a module script failed/i.test(err))
      return <Problem text="Kinspirit was updated. Reload to read this file." onSave={onSave} detail={err} onRetry={() => window.location.reload()} retryLabel="Reload" />
    return <Problem text={FAILED} onSave={onSave} detail={err} onRetry={retry} />
  }
  if (ask) {
    return (
      <form
        className="docv-msg"
        onSubmit={(e) => {
          e.preventDefault()
          if (!pwText) return
          ask.answer(pwText)
          setPwText('')
        }}
      >
        <p>{ask.wrong ? 'That password is not right. Try again.' : 'This PDF is protected. Enter its password to read it.'}</p>
        <input className="docv-input" type="password" autoComplete="off" value={pwText} onChange={(e) => setPwText(e.target.value)} aria-label="PDF password" />
        <button type="submit" className="docv-save">
          Open
        </button>
      </form>
    )
  }
  if (!doc) return <Opening />

  const width = Math.round((avail || 300) * zoom)
  const first = ratios[1] ?? 1.414
  return (
    <>
      <div className={`docv-scroll docv-pdf${listenOn ? ' listening' : ''}`} ref={setRoot} onScroll={onScroll}>
        {root && Array.from({ length: doc.numPages }, (_, i) => (
          <PdfPage key={i + 1} doc={doc} n={i + 1} width={width} ratio={ratios[i + 1] ?? first} root={root} onRatio={onRatio} text={text} listen={listenOn} active={here && here.page === i + 1 && listen.rs.status !== 'idle' ? here.i : null} onPick={listen.playFrom} />
        ))}
      </div>
      {listenOn && <ListenBar listen={listen} currentPage={cur} pages={doc.numPages} onClose={onListenClose} onMinimize={onMinimize} />}
      {!listenOn && (
      <div className="docv-pager">
        {jump === null ? (
          <button type="button" onClick={() => setJump(String(cur))} aria-label="Go to a page">
            {cur} / {doc.numPages}
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              go(Number(jump) || cur)
              setJump(null)
            }}
          >
            <input className="docv-input small" autoFocus inputMode="numeric" value={jump} aria-label="Page number" onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))} onBlur={() => setJump(null)} />
            <span> / {doc.numPages}</span>
          </form>
        )}
      </div>
      )}
    </>
  )
}

/* ----------------------------------------------------------------- Word */

function DocxBody({ blob, zoom, name, onSave }: { blob: Blob; zoom: number; name: string; onSave: () => void }) {
  const r = useLoad(() => readDocx(blob), blob)
  if (r.state === 'loading') return <Opening />
  if (r.state === 'error') return <Problem text={FAILED} onSave={onSave} />
  // No scripts and no way to leave the page: sandbox is empty on purpose.
  return <iframe className="docv-frame" title={name} sandbox="" srcDoc={docxPage(r.value.html, zoom)} />
}

/* ---------------------------------------------------------- Spreadsheets */

const CHUNK = 200

function SheetBody({ blob, name, zoom, onSave }: { blob: Blob; name: string; zoom: number; onSave: () => void }) {
  const r = useLoad(() => readSheets(blob, name), blob)
  const [i, setI] = useState(0)
  const [shown, setShown] = useState(CHUNK)
  if (r.state === 'loading') return <Opening />
  if (r.state === 'error') return <Problem text={FAILED} onSave={onSave} />
  const sheets: Sheet[] = r.value
  if (!sheets.length) return <Problem text="This spreadsheet is empty." onSave={onSave} />
  const s = sheets[Math.min(i, sheets.length - 1)]
  return (
    <div className="docv-sheet">
      {sheets.length > 1 && (
        <div className="docv-tabs" role="tablist">
          {sheets.map((t, k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === i}
              className={k === i ? 'on' : ''}
              onClick={() => {
                setI(k)
                setShown(CHUNK)
              }}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}
      <div className="docv-scroll" style={{ fontSize: `${13 * zoom}px` }}>
        {s.rows.length === 0 ? (
          <p className="docv-empty">This sheet is empty.</p>
        ) : (
          <table className="docv-table">
            <thead>
              <tr>
                <th className="corner" />
                {Array.from({ length: s.cols }, (_, c) => (
                  <th key={c}>{colName(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.rows.slice(0, shown).map((row, rIdx) => (
                <tr key={rIdx}>
                  <th className="rownum">{rIdx + 1}</th>
                  {Array.from({ length: s.cols }, (_, c) => (
                    <td key={c} title={row[c] ?? ''}>
                      {row[c] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {shown < s.rows.length && (
          <button type="button" className="docv-more" onClick={() => setShown((n) => n + 300)}>
            Show more rows ({s.rows.length - shown} left)
          </button>
        )}
        {(s.cutRows || s.cutCols) && (
          <p className="docv-note">
            Only the first {s.cutRows ? `${s.rows.length} rows` : ''}
            {s.cutRows && s.cutCols ? ' and ' : ''}
            {s.cutCols ? `${s.cols} columns` : ''} are shown. Save the file to see all of it.
          </p>
        )}
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- Slides */

function SlideCard({ s, total }: { s: Slide; total: number }) {
  return (
    <section className="docv-slide" aria-label={`Slide ${s.n} of ${total}`}>
      <span className="docv-slide-n">
        {s.n} / {total}
      </span>
      {s.blocks.length === 0 && <p className="docv-empty">No text on this slide.</p>}
      {s.blocks.map((b, k) => {
        if (b.kind === 'title') return <h2 key={k}>{b.text}</h2>
        if (b.kind === 'sub') return <p key={k} className="sub">{b.text}</p>
        if (b.kind === 'img') return <img key={k} src={b.src} alt={b.alt} loading="lazy" />
        if (b.kind === 'table') {
          return (
            <div key={k} className="docv-slide-table">
              <table>
                <tbody>
                  {b.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((c, cI) => (
                        <td key={cI}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        if (b.kind !== 'p') return null
        return (
          <p key={k} className={b.bullet ? 'bul' : ''} style={b.level ? { marginLeft: `${b.level * 16}px` } : undefined}>
            {b.text}
          </p>
        )
      })}
    </section>
  )
}

function SlidesBody({ blob, zoom, onSave }: { blob: Blob; zoom: number; onSave: () => void }) {
  const r = useLoad(() => readSlides(blob), blob)
  if (r.state === 'loading') return <Opening />
  if (r.state === 'error') return <Problem text={FAILED} onSave={onSave} />
  return (
    <div className="docv-scroll docv-slides" style={{ fontSize: `${16 * zoom}px` }}>
      <p className="docv-note top">Simplified view: text, tables and pictures, one card per slide. Save the file to see the original design.</p>
      {r.value.map((s) => (
        <SlideCard key={s.n} s={s} total={r.value.length} />
      ))}
    </div>
  )
}

/* ----------------------------------------------------------------- Text */

function TextBody({ blob, zoom, onSave }: { blob: Blob; zoom: number; onSave: () => void }) {
  const r = useLoad(() => blob.text(), blob)
  if (r.state === 'loading') return <Opening />
  if (r.state === 'error') return <Problem text={FAILED} onSave={onSave} />
  return (
    <div className="docv-scroll">
      <pre className="docv-text" style={{ fontSize: `${14 * zoom}px` }}>
        {r.value}
      </pre>
    </div>
  )
}

/* --------------------------------------------------------------- Viewer */

export function DocViewer({
  name,
  type,
  getBlob,
  onSave,
  onClose,
  fileKey,
}: {
  name: string
  type: string
  getBlob: () => Promise<Blob | null | undefined>
  onSave: () => void
  onClose: () => void
  /** Lets reading aloud remember where the person got to in this file. */
  fileKey?: string
}) {
  const kind: DocKind | null = docKind(name, type)
  const [zoomI, setZoomI] = useState(1)
  // Coming back to the file that is being read shows the controls straight away.
  const [listenOn, setListenOn] = useState(() => listenSnapshot().doc?.key === (fileKey ?? name))
  const close = useDocBack(onClose)
  const blob = useLoad(async () => {
    const b = await getBlob()
    if (!b) throw new Error('missing')
    return b
    // getBlob is stable for one file
  }, name)

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close])

  const zoom = ZOOMS[zoomI]
  let body
  if (!kind) body = <Problem text={unsupportedReason(name)} onSave={onSave} />
  else if (blob.state === 'loading') body = <Opening />
  else if (blob.state === 'error') body = <Problem text="This file is not on your phone any more. Close this and tap it again to download it." onSave={onSave} />
  else if (tooBig(kind, blob.value.size)) body = <Problem text="This file is too big to read in the app. Save it to open in another app." onSave={onSave} />
  else if (kind === 'pdf') body = <PdfBody blob={blob.value} name={name} type={type} getBlob={getBlob} zoom={zoom} onSave={onSave} listenOn={listenOn} fileKey={fileKey} onListenClose={() => setListenOn(false)} onMinimize={close} />
  else if (kind === 'docx') body = <DocxBody blob={blob.value} zoom={zoom} name={name} onSave={onSave} />
  else if (kind === 'sheet') body = <SheetBody blob={blob.value} name={name} zoom={zoom} onSave={onSave} />
  else if (kind === 'slides') body = <SlidesBody blob={blob.value} zoom={zoom} onSave={onSave} />
  else body = <TextBody blob={blob.value} zoom={zoom} onSave={onSave} />

  return createPortal(
    <div className="docv" role="dialog" aria-label={name}>
      <header className="docv-top">
        <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        <span className="docv-title">
          <span className="docv-name">{name}</span>
          {kind && <span className="docv-kind">{KIND_LABEL[kind]}</span>}
        </span>
        {kind === 'pdf' && blob.state === 'ready' && (
          <button type="button" className={`icon-btn${listenOn ? ' lit' : ''}`} aria-label="Read aloud" aria-pressed={listenOn} onClick={() => setListenOn((v) => !v)}>
            <SpeakerIcon />
          </button>
        )}
        {kind && (
          <span className="docv-zoom">
            <button type="button" aria-label="Zoom out" disabled={zoomI <= 0} onClick={() => setZoomI((z) => z - 1)}>
              −
            </button>
            <button type="button" aria-label="Zoom in" disabled={zoomI >= ZOOMS.length - 1} onClick={() => setZoomI((z) => z + 1)}>
              +
            </button>
          </span>
        )}
        <button type="button" className="icon-btn" aria-label="Save to your phone" onClick={onSave}>
          <DownloadIcon />
        </button>
      </header>
      <div className="docv-stage">{body}</div>
    </div>,
    document.body,
  )
}
