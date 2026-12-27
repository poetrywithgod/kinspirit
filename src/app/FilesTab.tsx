import { useEffect, useMemo, useState } from 'react'
import { GROUP_LABEL, docGroup, isDocument, type DocGroup } from '../docs'
import { listMediaMeta, type MediaMeta } from '../localdb'
import { downloadToDevice, forgetMedia, getMediaBlob, useMediaIds } from '../mediaStore'
import { fmtSize, shortWhen } from '../time'
import { DocViewer } from './DocViewer'
import { DotsIcon, FileIcon, LibraryIcon, SearchIcon } from './icons'
import { LibraryView } from './LibraryView'
import '../files.css'

type Sheet = { kind: 'menu' | 'delete'; item: MediaMeta } | null

const ORDER: DocGroup[] = ['pdf', 'word', 'excel', 'slides', 'other']

/** Documents saved on this phone from chats: tap one to read it, or listen to a PDF. */
export function FilesTab() {
  const ids = useMediaIds() // changes whenever a file is saved or removed, so the list stays current
  const [items, setItems] = useState<MediaMeta[] | null>(null)
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<DocGroup | 'all'>('all')
  const [open, setOpen] = useState<MediaMeta | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [note, setNote] = useState('')
  const [shelf, setShelf] = useState(false)

  useEffect(() => {
    let dead = false
    listMediaMeta().then(
      (l) => !dead && setItems(l.filter((m) => isDocument(m.name, m.type)).sort((a, b) => b.added_at - a.added_at)),
      () => !dead && setItems([]),
    )
    return () => {
      dead = true
    }
  }, [ids])

  const present = useMemo(() => ORDER.filter((g) => (items ?? []).some((m) => docGroup(m.name, m.type) === g)), [items])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (items ?? []).filter((m) => (group === 'all' || docGroup(m.name, m.type) === group) && (!needle || m.name.toLowerCase().includes(needle)))
  }, [items, q, group])

  const save = async (m: MediaMeta) => {
    const b = await getMediaBlob(m.id)
    if (b) downloadToDevice(b, m.name)
    else setNote('That file is no longer on this phone.')
  }
  const share = async (m: MediaMeta) => {
    const b = await getMediaBlob(m.id)
    if (!b) return setNote('That file is no longer on this phone.')
    const file = new File([b], m.name, { type: m.type || b.type })
    try {
      await navigator.share({ files: [file], title: m.name })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Could not open the share menu. Save it to your phone instead.')
    }
  }
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <section className="tab files-tab">
      <h1 className="tab-title">Files</h1>
      <button type="button" className="shelf-entry" onClick={() => setShelf(true)}>
        <LibraryIcon />
        <span>
          My library
          <small>Your documents, private or public</small>
        </span>
      </button>
      {shelf && <LibraryView scope={{ type: 'mine' }} onClose={() => setShelf(false)} />}
      <label className="search">
        <SearchIcon />
        <input type="search" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Search your files" aria-label="Search your files" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {present.length > 1 && (
        <div className="chips" role="tablist" aria-label="File type">
          {(['all', ...present] as const).map((g) => (
            <button key={g} type="button" role="tab" aria-selected={group === g} className={`chip${group === g ? ' on' : ''}`} onClick={() => setGroup(g)}>
              {g === 'all' ? 'All' : GROUP_LABEL[g]}
            </button>
          ))}
        </div>
      )}

      {items === null && <p className="muted center">Loading…</p>}
      {items !== null && items.length === 0 && (
        <div className="empty-card">
          <span className="empty-mark" aria-hidden="true" />
          <h1>No files yet</h1>
          <p>PDFs, Word, Excel and PowerPoint files you save from a chat will be kept here. Tap one to read it. For a PDF you can also tap the speaker to have it read aloud.</p>
        </div>
      )}
      {items !== null && items.length > 0 && shown.length === 0 && <p className="muted center">Nothing matches.</p>}

      <ul className="rows">
        {shown.map((m) => {
          const g = docGroup(m.name, m.type)
          return (
            <li key={m.id} className="row person">
              <button type="button" className="row-hit" onClick={() => setOpen(m)}>
                <span className={`file-art ${g}`} aria-hidden="true">
                  <FileIcon />
                  <b>{GROUP_LABEL[g]}</b>
                </span>
                <span className="row-main">
                  <span className="row-name">{m.name}</span>
                  <span className="row-preview">
                    {fmtSize(m.size)} · {shortWhen(new Date(m.added_at).toISOString())}
                  </span>
                </span>
              </button>
              <button type="button" className="icon-btn" aria-label={`More for ${m.name}`} onClick={() => setSheet({ kind: 'menu', item: m })}>
                <DotsIcon />
              </button>
            </li>
          )
        })}
      </ul>

      {note && (
        <p className="notice" role="status" onClick={() => setNote('')}>
          {note}
        </p>
      )}

      {open && <DocViewer name={open.name} type={open.type} fileKey={open.id} getBlob={() => getMediaBlob(open.id)} onSave={() => void save(open)} onClose={() => setOpen(null)} />}

      {sheet && (
        <div className="sheet-wrap" onClick={() => setSheet(null)}>
          <div className="sheet" role="dialog" aria-label="File options" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">{sheet.item.name}</p>
            {sheet.kind === 'menu' && (
              <>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpen(sheet.item)
                    setSheet(null)
                  }}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    void save(sheet.item)
                    setSheet(null)
                  }}
                >
                  Save to my phone
                </button>
                {canShare && (
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      void share(sheet.item)
                      setSheet(null)
                    }}
                  >
                    Share to another app…
                  </button>
                )}
                <button type="button" className="menu-item danger" onClick={() => setSheet({ kind: 'delete', item: sheet.item })}>
                  Delete from this device
                </button>
              </>
            )}
            {sheet.kind === 'delete' && (
              <>
                <p className="muted">This removes the file from your phone. It cannot be downloaded again, so save a copy first if you still need it.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" onClick={() => void forgetMedia(sheet.item.id).then(() => setSheet(null))}>
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
