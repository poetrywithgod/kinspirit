import { useEffect, useState } from 'react'
import { ApiError, addContact, listContacts, myId, profileDetails, type Person } from '../api'
import { dropAddedMe } from '../addedMe'
import { hostAction, isSilencedForMe, silenceForMe, type Row } from '../call'
import { Avatar } from './Avatar'
import { Lightbox } from './Lightbox'
import { ProfileView } from './ProfileView'

/**
 * What opens when you tap someone in a call: their photo (tap it to see it big), whether they are your friend,
 * and what you can do: add them, message them, turn them down just for you, see their full profile (block, report).
 * Hosts can also mute them or remove them from the call.
 */
export function ParticipantSheet({
  p,
  iAmHost,
  direct,
  onMessage,
  onClose,
}: {
  p: Row
  iAmHost: boolean
  direct: boolean
  onMessage: (who: Person) => Promise<void>
  onClose: () => void
}) {
  const me = p.me || p.id === myId()
  const unknown = p.id.startsWith('uid:') // the server has not told us who this is yet
  const person: Person = { id: p.id, username: p.name, avatar_url: p.avatar }
  const [isFriend, setIsFriend] = useState<boolean | null>(null)
  const [since, setSince] = useState('')
  const [bio, setBio] = useState('')
  const [photo, setPhoto] = useState(false)
  const [profile, setProfile] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [silenced, setSilenced] = useState(() => isSilencedForMe(p.id))
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let dead = false
    if (unknown) return
    if (!me)
      listContacts()
        .then((rows) => !dead && setIsFriend(rows.some((c) => c.id === p.id)))
        .catch(() => undefined)
    profileDetails(p.id)
      .then((d) => {
        if (dead) return
        if (d.since) setSince(new Date(d.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }))
        if (d.bio) setBio(d.bio)
      })
      .catch(() => undefined)
    return () => {
      dead = true
    }
  }, [p.id, me, unknown])

  const run = async (what: string, fn: () => Promise<void>, after?: () => void) => {
    if (busy) return
    setBusy(what)
    setErr('')
    try {
      await fn()
      after?.()
    } catch (e) {
      setErr(e instanceof ApiError && e.message ? e.message : 'That did not work. Try again.')
    }
    setBusy('')
  }

  const message = async (who: Person) => {
    await onMessage(who)
    onClose()
  }

  // Hosts are protected from other hosts here, the same way "Mute all" skips them.
  const hostTools = iAmHost && !me && !unknown && !direct && !p.host

  return (
    <>
      <div className="sheet-wrap" onClick={onClose}>
        <div className="sheet psheet" role="dialog" aria-label={`@${p.name}`} onClick={(e) => e.stopPropagation()}>
          <div className="psheet-head">
            {p.avatar ? (
              <button type="button" className="p-photo" aria-label="View photo" onClick={() => setPhoto(true)}>
                <Avatar src={p.avatar} name={p.name} size={88} />
              </button>
            ) : (
              <span className="p-photo static">
                <Avatar src={null} name={p.name} size={88} />
              </span>
            )}
            <p className="psheet-name">
              @{p.name}
              {me ? ' (you)' : ''}
            </p>
            <p className="psheet-tags">
              {p.host && <span className="role small">Host</span>}
              {p.muted ? <span className="role small away">Mic off</span> : p.speaking ? <span className="role small">Talking</span> : null}
              {p.away && <span className="role small away">In another app</span>}
              {isFriend === true && <span className="role small">Friend</span>}
            </p>
            {bio && <p className="psheet-bio">{bio}</p>}
            {since && <p className="muted psheet-since">On Kinspirit since {since}</p>}
          </div>

          {unknown && <p className="muted center">Still finding out who this is…</p>}
          {!me && !unknown && (
            <>
              {isFriend === false && (
                <button
                  type="button"
                  className="menu-item"
                  disabled={!!busy}
                  onClick={() =>
                    void run('add', async () => {
                      await addContact(p.id)
                      dropAddedMe(p.id)
                      setIsFriend(true)
                    })
                  }
                >
                  {busy === 'add' ? 'Adding…' : 'Add friend'}
                </button>
              )}
              <button type="button" className="menu-item" disabled={!!busy} onClick={() => void run('msg', () => message(person))}>
                {busy === 'msg' ? 'Opening…' : 'Message'}
              </button>
              <button type="button" className="menu-item" onClick={() => setProfile(true)}>
                View profile
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  silenceForMe(p.id, !silenced)
                  setSilenced(!silenced)
                }}
              >
                {silenced ? `Hear @${p.name} again` : `Mute @${p.name} for me`}
              </button>
              {hostTools && !p.muted && (
                <button type="button" className="menu-item" disabled={!!busy} onClick={() => void run('mute', () => hostAction('mute', p.id), onClose)}>
                  Mute for everyone
                </button>
              )}
              {hostTools &&
                (confirm ? (
                  <div className="psheet-confirm">
                    <p className="muted">Remove @{p.name} from this call? They can join again if they have the call.</p>
                    <div className="sheet-actions">
                      <button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>
                        Cancel
                      </button>
                      <button type="button" className="btn" disabled={!!busy} onClick={() => void run('rm', () => hostAction('remove', p.id), onClose)}>
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="menu-item danger" onClick={() => setConfirm(true)}>
                    Remove from call
                  </button>
                ))}
            </>
          )}
          {err && (
            <p className="error center" role="alert">
              {err}
            </p>
          )}
          <button type="button" className="menu-item cancel-item" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {photo && p.avatar && <Lightbox src={p.avatar} name={`@${p.name}`} onClose={() => setPhoto(false)} />}
      {profile && <ProfileView person={person} onClose={() => setProfile(false)} onMessage={message} />}
    </>
  )
}
