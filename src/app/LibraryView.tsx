import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ApiError, myId, usernames, type Person } from '../api'
import { useBackClose } from '../backStack'
import { GROUP_LABEL, docGroup, docKind, type DocGroup } from '../docs'
import { saveMediaRecord } from '../localdb'
import { downloadToDevice, getMediaBlob } from '../mediaStore'
import { ACCEPT, addFile, fetchItem, listChat, listMine, listPerson, onPhoneOnly, publish, refuse, removeItem, setPublic, syncChat, type ShelfItem } from '../shelf'
import { fmtSize, shortWhen } from '../time'
import { DocViewer } from './DocViewer'
import { BackIcon, DotsIcon, DownloadIcon, FileIcon, GlobeIcon, LockIcon, SearchIcon } from './icons'
import { ReportSheet } from './ReportSheet'
import '../files.css'
import '../shelf.css'

export type Scope = { type: 'mine' } | { type: 'person'; person: Person } | { type: 'chat'; id: string; name: string; group: boolean }

const failText = (e: unknown) => (e instanceof ApiError ? e.message : 'That did not work. Check your connection and try again.')
const ORDER: DocGroup[] = ['pdf', 'word', 'excel', 'slides', 'other']

/** The saved copy if this phone has one, otherwise download it and keep it for next time. */
async function blobOf(item: ShelfItem): Promise<Blob> {
  const have = await getMediaBlob(item.id)
  if (have) return have
  const blob = await fetchItem(item)
  await saveMediaRecord({ id: item.id, name: item.name, type: item.mime, size: blob.size, added_at: Date.now(), blob }).catch(() => undefined)
  return blob
}

/** Who can read it, in the words for where it sits. */
const privateLabel = (i: ShelfItem, group: boolean) => (!i.conversation_id ? 'Only me' : group ? 'This group' : 'This chat')

export function LibraryView({ scope, onClose }: { scope: Scope; onClose: () => void }) {
  useBackClose(true, onClose)
  const me = myId()
  const [items, setItems] = useState<ShelfItem[] | null>(null)
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<DocGroup | 'all'>('all')
  const [open, setOpen] = useState<ShelfItem | null>(null)
  const [menu, setMenu] = useState<ShelfItem | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [picked, setPicked] = useState<File[] | null>(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [report, setReport] = useState<Person | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const chatId = scope.type === 'chat' ? scope.id : ''
  const personId = scope.type === 'person' ? scope.person.id : ''
  const isGroup = scope.type === 'chat' && scope.group

  const load = useCallback(async () => {
    try {
      const rows = await (scope.type === 'mine' ? listMine() : scope.type === 'person' ? listPerson(personId) : listChat(chatId))
      setItems(rows)
      if (scope.type === 'chat' && rows.length) {
        const found = await usernames([...new Set(rows.map((r) => r.owner))]).catch(() => null)
        if (found) setNames(found)
      }
    } catch (e) {
      setItems((cur) => cur ?? [])
      setNote(failText(e))
    }
  }, [scope.type, personId, chatId])

  useEffect(() => {
    let dead = false
    void (async () => {
      await load()
      if (!chatId) return
      // pick up documents I posted before the library existed, or while offline
      await syncChat(chatId).catch(() => undefined)
      if (!dead) await load()
    })()
    return () => {
      dead = true
    }
  }, [load, chatId])

  const present = useMemo(() => ORDER.filter((g) => (items ?? []).some((i) => docGroup(i.name, i.mime) === g)), [items])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (items ?? []).filter((i) => (group === 'all' || docGroup(i.name, i.mime) === group) && (!needle || i.name.toLowerCase().includes(needle)))
  }, [items, q, group])

  const save = async (i: ShelfItem) => {
    try {
      downloadToDevice(await blobOf(i), i.name)
    } catch (e) {
      setNote(failText(e))
    }
  }

  const tap = (i: ShelfItem) => (docKind(i.name, i.mime) ? setOpen(i) : void save(i))

  const flip = async (i: ShelfItem) => {
    const next = !i.is_public
    setMenu(null)
    try {
      if (onPhoneOnly(i)) {
        setBusy(`Uploading ${i.name}…`)
        try {
          await publish(i, await blobOf(i))
        } finally {
          setBusy('')
        }
        await load()
        return setNote('Public: anyone on Kinspirit can read it from your profile.')
      }
      await setPublic(i.id, next)
      setItems((cur) => (cur ?? []).map((x) => (x.id === i.id ? { ...x, is_public: next } : x)))
      setNote(next ? 'Public: anyone on Kinspirit can read it from your profile.' : `Private: ${privateLabel(i, isGroup).toLowerCase()} can read it.`)
    } catch (e) {
      setNote(failText(e))
    }
  }

  const upload = async (isPublic: boolean) => {
    const files = picked ?? []
    setPicked(null)
    const problems: string[] = []
    for (let n = 0; n < files.length; n++) {
      setBusy(files.length > 1 ? `Adding ${n + 1} of ${files.length}…` : `Adding ${files[n].name}…`)
      try {
        await addFile(files[n], { isPublic, conversationId: chatId || undefined })
      } catch (e) {
        problems.push(failText(e))
      }
    }
    setBusy('')
    if (problems.length) setNote(problems.join(' '))
    await load()
  }

  const title = scope.type === 'mine' ? 'My library' : scope.type === 'person' ? `@${scope.person.username}'s library` : 'Library'
  const sub = scope.type === 'chat' ? scope.name : scope.type === 'mine' ? 'You choose who can read each file' : 'Public documents'

  return createPortal(
    <div className="shelf" role="dialog" aria-label={title}>
      <header className="shelf-top">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onClose}>
          <BackIcon />
        </button>
        <span className="shelf-title">
          <b>{title}</b>
          <small>{sub}</small>
        </span>
      </header>

      <div className="shelf-body">
        <label className="search">
          <SearchIcon />
          <input type="search" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Search documents" aria-label="Search documents" value={q} onChange={(e) => setQ(e.target.value)} />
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

        {scope.type === 'mine' && !!items?.some((i) => !i.is_public) && (
          <p className="muted">
            {items.filter((i) => !i.is_public).length} of your documents are private, so others do not see them on your profile. To share one, tap its three dots, then Make public.
          </p>
        )}
        {items === null && <p className="muted center">Loading…</p>}
        {items?.length === 0 && (
          <div className="shelf-empty">
            <span className="shelf-empty-art" aria-hidden="true">
              <FileIcon />
            </span>
            <h2>Nothing here yet</h2>
            <p>
              {scope.type === 'person'
                ? 'They have not shared any public documents.'
                : scope.type === 'chat'
                  ? 'Documents posted in this chat are collected here. You can also add one.'
                  : 'Add PDFs, Word, Excel or slides. Each one is private until you make it public.'}
            </p>
          </div>
        )}
        {!!items?.length && !shown.length && <p className="muted center">Nothing matches.</p>}

        <ul className="shelf-list">
          {shown.map((i) => {
            const g = docGroup(i.name, i.mime)
            const mine = i.owner === me
            const who = scope.type === 'chat' ? (mine ? 'You' : names.get(i.owner) ? `@${names.get(i.owner)}` : '') : ''
            return (
              <li key={i.id} className="shelf-card">
                <button type="button" className="shelf-open" onClick={() => tap(i)}>
                  <span className={`file-art ${g}`} aria-hidden="true">
                    <FileIcon />
                    <b>{GROUP_LABEL[g]}</b>
                  </span>
                  <span className="shelf-main">
                    <b>{i.name}</b>
                    <small>{[who, fmtSize(i.size), shortWhen(i.created_at)].filter(Boolean).join(' · ')}</small>
                    {scope.type !== 'person' && (
                      <em className={i.is_public ? 'pub' : ''}>
                        {i.is_public ? <GlobeIcon /> : <LockIcon />}
                        {i.is_public ? 'Public' : onPhoneOnly(i) ? 'Only me · on this phone' : privateLabel(i, isGroup)}
                      </em>
                    )}
                  </span>
                </button>
                <button type="button" className="icon-btn" aria-label={`More for ${i.name}`} onClick={() => (setConfirm(false), setMenu(i))}>
                  <DotsIcon />
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {(busy || note) && (
        <p className="shelf-note" role="status" onClick={() => setNote('')}>
          {busy || note}
        </p>
      )}

      {scope.type !== 'person' && (
        <>
          <button type="button" className="shelf-add" disabled={!!busy} onClick={() => input.current?.click()}>
            + Add document
          </button>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            accept={ACCEPT}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              const bad = files.map((f) => refuse(f.name, f.type, f.size)).filter(Boolean)
              const good = files.filter((f) => !refuse(f.name, f.type, f.size))
              setNote(bad.join(' '))
              if (good.length) setPicked(good)
            }}
          />
        </>
      )}

      {picked && (
        <div className="sheet-wrap" onClick={() => setPicked(null)}>
          <div className="sheet" role="dialog" aria-label="Who can read these" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">Who can read {picked.length > 1 ? `these ${picked.length} files` : 'this file'}?</p>
            <button type="button" className="shelf-choice" onClick={() => void upload(false)}>
              <LockIcon />
              <span>
                <b>Private</b>
                <small>{scope.type === 'chat' ? (isGroup ? 'Only members of this group' : 'Only the two of you') : 'Only you. Stays on this phone and is not uploaded'}</small>
              </span>
            </button>
            <button type="button" className="shelf-choice" onClick={() => void upload(true)}>
              <GlobeIcon />
              <span>
                <b>Public</b>
                <small>Anyone on Kinspirit can read it from your profile</small>
              </span>
            </button>
            <button type="button" className="menu-item" onClick={() => setPicked(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {menu && (
        <div className="sheet-wrap" onClick={() => setMenu(null)}>
          <div className="sheet" role="dialog" aria-label="Document options" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">{menu.name}</p>
            {confirm ? (
              <>
                <p className="muted">This removes it from the library for everyone. Copies people already saved stay on their phones.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setMenu(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const it = menu
                      setMenu(null)
                      removeItem(it)
                        .then(() => setItems((cur) => (cur ?? []).filter((x) => x.id !== it.id)))
                        .catch((e: unknown) => setNote(failText(e)))
                    }}
                  >
                    Remove
                  </button>
                </div>
              </>
            ) : (
              <>
                <button type="button" className="menu-item" onClick={() => (tap(menu), setMenu(null))}>
                  Open
                </button>
                <button type="button" className="menu-item" onClick={() => (void save(menu), setMenu(null))}>
                  <DownloadIcon /> Save to my phone
                </button>
                {menu.owner === me ? (
                  <>
                    <button type="button" className="menu-item" onClick={() => void flip(menu)}>
                      {menu.is_public ? 'Make private' : 'Make public'}
                    </button>
                    <button type="button" className="menu-item danger" onClick={() => setConfirm(true)}>
                      Remove from library
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="menu-item danger"
                    onClick={() => {
                      const id = menu.owner
                      const username = scope.type === 'person' ? scope.person.username : (names.get(id) ?? 'this person')
                      setReport({ id, username, avatar_url: null })
                      setMenu(null)
                    }}
                  >
                    Report
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {report && <ReportSheet person={report} onClose={() => setReport(null)} />}
      {open && <DocViewer name={open.name} type={open.mime} fileKey={open.id} getBlob={() => blobOf(open)} onSave={() => void save(open)} onClose={() => setOpen(null)} />}
    </div>,
    document.body,
  )
}
