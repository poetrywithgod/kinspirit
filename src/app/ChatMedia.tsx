import { useCallback, useEffect, useRef, useState } from 'react'
import { listChatMedia, myId, usernamesFor, type MediaGroup, type Message } from '../api'
import { byMonth, hostOf, linksOf, type LinkItem } from '../chatMedia'
import { downloadToDevice, getMediaBlob, saveReceivedMedia, useMediaIds } from '../mediaStore'
import { PatternLayer } from '../PatternLayer'
import { shortWhen, fmtSize } from '../time'
import { Lightbox } from './Lightbox'
import { BackIcon, CloseIcon, DownloadIcon, DownIcon, PlayIcon } from './icons'
import { MediaBubble, useBlobUrl } from './MediaBubble'

const TABS: { id: MediaGroup; label: string }[] = [
  { id: 'media', label: 'Media' },
  { id: 'docs', label: 'Docs' },
  { id: 'links', label: 'Links' },
]
const PAGE = 60

type Page = { rows: Message[]; more: boolean; loading: boolean; err: string }
const empty: Page = { rows: [], more: false, loading: false, err: '' }

type View = { kind: 'image' | 'video'; url: string; name: string; save: () => void }

/** A square in the photo grid: the picture if it is on this phone, otherwise a tap-to-download box. */
function Tile({ m, busy, onOpen }: { m: Message; busy: boolean; onOpen: (m: Message) => void }) {
  const have = useMediaIds().has(m.id)
  const url = useBlobUrl(m.id, have)
  const name = m.file_name ?? m.body
  return (
    <button type="button" className="mg-tile" aria-label={`${m.kind === 'video' ? 'Open video' : 'Open photo'} ${name}`} disabled={busy} onClick={() => onOpen(m)}>
      {url && m.kind === 'image' && <img src={url} alt="" loading="lazy" />}
      {url && m.kind === 'video' && <video src={`${url}#t=0.1`} preload="metadata" muted playsInline />}
      {!url && (
        <span className="mg-empty">
          {busy ? '…' : <DownloadIcon />}
          <small>{m.file_size ? fmtSize(m.file_size) : m.kind === 'video' ? 'Video' : 'Photo'}</small>
        </span>
      )}
      {m.kind === 'video' && (
        <span className="mg-play" aria-hidden="true">
          <PlayIcon />
        </span>
      )}
    </button>
  )
}

/** Everything shared in one chat: photos and videos, documents, and links. Opened from Group info. */
export function ChatMedia({ chatId, title, onBack }: { chatId: string; title: string; onBack: () => void }) {
  const me = myId()
  const [tab, setTab] = useState<MediaGroup>('media')
  const [pages, setPages] = useState<Record<MediaGroup, Page>>({ media: empty, docs: empty, links: empty })
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [view, setView] = useState<View | null>(null)
  const [opening, setOpening] = useState('')
  const [note, setNote] = useState('')
  const started = useRef(new Set<MediaGroup>())
  const made = useRef('')

  const patch = (g: MediaGroup, p: Partial<Page>) => setPages((cur) => ({ ...cur, [g]: { ...cur[g], ...p } }))

  const load = useCallback(
    async (g: MediaGroup, before?: string) => {
      patch(g, { loading: true, err: '' })
      try {
        const rows = await listChatMedia(chatId, g, before, PAGE)
        const ids = [...new Set(rows.map((r) => r.sender_id))].filter((i) => i !== me)
        if (ids.length) {
          const got = await usernamesFor(ids).catch(() => new Map<string, string>())
          setNames((cur) => new Map([...cur, ...got]))
        }
        setPages((cur) => ({ ...cur, [g]: { rows: [...(before ? cur[g].rows : []), ...rows], more: rows.length === PAGE, loading: false, err: '' } }))
      } catch {
        patch(g, { loading: false, err: 'Could not load. Check your internet and try again.' })
      }
    },
    [chatId, me],
  )

  useEffect(() => {
    if (started.current.has(tab)) return
    started.current.add(tab)
    void load(tab)
  }, [tab, load])

  useEffect(() => () => void (made.current && URL.revokeObjectURL(made.current)), [])

  const who = (id: string) => (id === me ? 'You' : `@${names.get(id) ?? 'someone'}`)

  const open = async (m: Message) => {
    if (opening) return
    setOpening(m.id)
    setNote('')
    try {
      const blob = (await getMediaBlob(m.id)) ?? (await saveReceivedMedia(m))
      if (made.current) URL.revokeObjectURL(made.current)
      made.current = URL.createObjectURL(blob)
      const name = m.file_name ?? m.body
      setView({ kind: m.kind === 'video' ? 'video' : 'image', url: made.current, name, save: () => downloadToDevice(blob, name) })
    } catch {
      setNote('No longer available. It was removed from the server after everyone saved it.')
    }
    setOpening('')
  }

  const cur = pages[tab]
  const links: LinkItem[] = tab === 'links' ? linksOf(cur.rows) : []
  const count = tab === 'links' ? links.length : cur.rows.length
  const sections = tab === 'links' ? byMonth(links) : byMonth(cur.rows)

  return (
    <div className="chat page">
      <PatternLayer />
      <header className="chat-top">
        <button type="button" className="icon-btn" aria-label="Back to group info" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="chat-name">Media, links and docs</span>
      </header>
      <div className="mg-tabs" role="tablist" aria-label={`Shared in ${title}`}>
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`mg-tab${tab === t.id ? ' on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="page-body">
        <div className="tab">
          {note && (
            <p className="notice" role="status">
              {note}
            </p>
          )}
          {count === 0 && cur.loading && <p className="muted center">Loading…</p>}
          {count === 0 && !cur.loading && !cur.err && (
            <p className="muted center">
              {tab === 'media' ? 'No photos or videos yet.' : tab === 'docs' ? 'No documents or audio files yet.' : 'No links yet.'}
            </p>
          )}
          {cur.err && <p className="error center">{cur.err}</p>}

          {sections.map((s) => (
            <section key={s.label} className="mg-section">
              <h2 className="section-title">{s.label}</h2>
              {tab === 'media' && (
                <div className="mg-grid">
                  {(s.items as Message[]).map((m) => (
                    <Tile key={m.id} m={m} busy={opening === m.id} onOpen={(x) => void open(x)} />
                  ))}
                </div>
              )}
              {tab === 'docs' && (
                <ul className="mg-list">
                  {(s.items as Message[]).map((m) => (
                    <li key={m.id} className="mg-doc">
                      <MediaBubble m={m} onView={() => undefined} />
                      <span className="mg-meta">
                        {who(m.sender_id)} · {shortWhen(m.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {tab === 'links' && (
                <ul className="mg-list">
                  {(s.items as LinkItem[]).map((l) => (
                    <li key={l.id} className="mg-link">
                      <a href={l.url} target="_blank" rel="noopener noreferrer">
                        <strong>{hostOf(l.url)}</strong>
                        <span className="mg-url">{l.url}</span>
                      </a>
                      <span className="mg-meta">
                        {who(l.sender_id)} · {shortWhen(l.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          {cur.more && (
            <button type="button" className="btn btn-quiet mg-more" disabled={cur.loading} onClick={() => void load(tab, cur.rows[cur.rows.length - 1]?.created_at)}>
              <DownIcon /> {cur.loading ? 'Loading…' : 'Show older'}
            </button>
          )}
        </div>
      </div>

      {view?.kind === 'image' && <Lightbox src={view.url} name={view.name} onSave={view.save} onClose={() => setView(null)} />}
      {view?.kind === 'video' && (
        <div className="lightbox" role="dialog" aria-label={view.name}>
          <header className="lightbox-top">
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setView(null)}>
              <CloseIcon />
            </button>
            <span className="lightbox-name">{view.name}</span>
            <button type="button" className="icon-btn" aria-label="Save to your phone" onClick={view.save}>
              <DownloadIcon />
            </button>
          </header>
          <div className="lightbox-stage">
            <video src={view.url} controls autoPlay playsInline />
          </div>
        </div>
      )}
    </div>
  )
}
