import { useEffect, useState } from 'react'
import { ApiError, addContact, listContacts, myId, profileDetails, type Person } from '../api'
import { dropAddedMe } from '../addedMe'
import { presenceText, usePresence } from '../presence'
import { useCall } from '../call'
import { openDirect } from '../openChat'
import { PatternLayer } from '../PatternLayer'
import { Avatar } from './Avatar'
import { BackIcon } from './icons'
import { Lightbox } from './Lightbox'
import { ReportSheet } from './ReportSheet'
import { LibraryView } from './LibraryView'
import { blockPerson, unblockPerson, useBlocks } from '../blocks'
import { useBackClose } from '../backStack'

/** Someone's profile: their display photo (tap to see it full size), username and when they joined. */
export function ProfileView({
  person,
  onClose,
  onMessage,
}: {
  person: Person
  onClose: () => void
  onMessage?: (p: Person) => void | Promise<void>
}) {
  useBackClose(true, onClose)
  const [since, setSince] = useState<string | null>(null)
  const [bio, setBio] = useState<string | null>(null)
  const [photo, setPhoto] = useState(false)
  const [report, setReport] = useState(false)
  const [shelf, setShelf] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const presence = usePresence(person.id === myId() ? [] : [person.id]).get(person.id)
  const [isContact, setIsContact] = useState<boolean | null>(null)
  const [opening, setOpening] = useState<'' | 'chat' | 'call'>('')
  const inCall = useCall().phase !== 'idle'
  const { isBlocked } = useBlocks()
  const blocked = isBlocked(person.id)
  const me = myId()
  useEffect(() => {
    let dead = false
    profileDetails(person.id)
      .then((d) => {
        if (dead) return
        setSince(d.since)
        setBio(d.bio)
      })
      .catch(() => undefined)
    return () => {
      dead = true
    }
  }, [person.id])

  useEffect(() => {
    if (person.id === me) return
    let dead = false
    listContacts()
      .then((rows) => !dead && setIsContact(rows.some((c) => c.id === person.id)))
      .catch(() => undefined)
    return () => {
      dead = true
    }
  }, [person.id, me])

  const addThem = async () => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      await addContact(person.id)
      dropAddedMe(person.id)
      setIsContact(true)
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not add. Try again.')
    }
    setBusy(false)
  }

  const go = async (call: boolean) => {
    if (opening) return
    setOpening(call ? 'call' : 'chat')
    setErr('')
    try {
      if (!call && onMessage) await onMessage(person)
      else await openDirect(person, { call })
      // If this profile was opened from inside the chat with that very person, the chat is already
      // showing behind it: close the profile so the person lands in the chat.
      onClose()
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not open the chat. Try again.')
    }
    setOpening('')
  }

  const joined = since ? new Date(since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : ''
  return (
    <div className="profile-view" role="dialog" aria-label={`@${person.username}`}>
      <PatternLayer />
      <header className="profile-top">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onClose}>
          <BackIcon />
        </button>
      </header>
      <div className="profile-body">
        {person.avatar_url ? (
          <button type="button" className="profile-photo" aria-label="View photo" onClick={() => setPhoto(true)}>
            <Avatar src={person.avatar_url} name={person.username} size={168} />
          </button>
        ) : (
          <span className="profile-photo static">
            <Avatar src={null} name={person.username} size={168} />
          </span>
        )}
        <h1 className="profile-name">@{person.username}</h1>
        {presence && <p className={`muted${presence.state === 'online' ? ' profile-live' : ''}`}>{presenceText(presence.state, presence.last_seen)}</p>}
        {!person.avatar_url && <p className="muted">No profile photo yet</p>}
        {bio && <p className="profile-bio">{bio}</p>}
        {joined && <p className="muted">On Kinspirit since {joined}</p>}
        {!blocked && (
          <button type="button" className="btn btn-quiet profile-add" onClick={() => setShelf(true)}>
            {me === person.id ? 'My library' : 'Library'}
          </button>
        )}
        {me !== person.id && !blocked && (
          <div className="profile-actions">
            <button type="button" className="btn profile-action" disabled={!!opening} onClick={() => void go(false)}>
              {opening === 'chat' ? 'Opening…' : 'Message'}
            </button>
            <button
              type="button"
              className="btn btn-quiet profile-action"
              disabled={!!opening || inCall}
              title={inCall ? 'You are already in a call' : undefined}
              onClick={() => void go(true)}
            >
              {opening === 'call' ? 'Calling…' : 'Call'}
            </button>
          </div>
        )}
        {me !== person.id && !blocked && isContact === false && (
          <button type="button" className="btn btn-quiet profile-add" disabled={busy} onClick={() => void addThem()}>
            {busy ? 'Adding…' : 'Add to contacts'}
          </button>
        )}
        {me !== person.id && isContact === true && <p className="muted">✓ In your contacts</p>}
        {inCall && me !== person.id && !blocked && <p className="muted">Finish your current call to call @{person.username}.</p>}
        {me !== person.id && (
          <div className="profile-safety">
            {blocked ? (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  setErr('')
                  unblockPerson(person.id)
                    .catch(() => setErr('Could not unblock. Try again.'))
                    .finally(() => setBusy(false))
                }}
              >
                Unblock @{person.username}
              </button>
            ) : (
              <button type="button" className="link-btn danger-text" onClick={() => setConfirm(true)}>
                Block @{person.username}
              </button>
            )}
            <button type="button" className="link-btn danger-text" onClick={() => setReport(true)}>
              Report @{person.username}
            </button>
            {err && <p className="error" role="alert">{err}</p>}
          </div>
        )}
      </div>
      {confirm && (
        <div className="sheet-backdrop" role="presentation" onClick={() => setConfirm(false)}>
          <div className="sheet" role="dialog" aria-label="Block" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">Block @{person.username}? They will not be able to message or call you, and will not be told.</p>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                setErr('')
                blockPerson(person)
                  .catch(() => setErr('Could not block. Try again.'))
                  .finally(() => {
                    setBusy(false)
                    setConfirm(false)
                  })
              }}
            >
              Block
            </button>
            <button type="button" className="cancel" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {shelf && <LibraryView scope={me === person.id ? { type: 'mine' } : { type: 'person', person }} onClose={() => setShelf(false)} />}
      {report && <ReportSheet person={person} onClose={() => setReport(false)} />}
      {photo && person.avatar_url && <Lightbox src={person.avatar_url} name={`@${person.username}`} onClose={() => setPhoto(false)} />}
    </div>
  )
}
