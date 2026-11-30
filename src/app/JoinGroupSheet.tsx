import { useEffect, useState } from 'react'
import { ApiError, groupInvitePreview, joinGroupByCode, type GroupPreview } from '../api'
import { Avatar } from './Avatar'

/** Someone opened a group link: show the group and let them join it. */
export function JoinGroupSheet({ code, onClose, onJoined }: { code: string; onClose: () => void; onJoined: (g: { id: string; title: string }) => void }) {
  const [g, setG] = useState<GroupPreview | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    groupInvitePreview(code)
      .then(setG)
      .catch((e: unknown) => {
        setG(null)
        setError(e instanceof ApiError ? e.message : 'Could not check this link. Check your internet and try again.')
      })
  }, [code])

  const join = async () => {
    if (!g || busy) return
    setBusy(true)
    setError('')
    try {
      const id = await joinGroupByCode(code)
      onJoined({ id, title: g.title })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not join. Check your internet and try again.')
      setBusy(false)
    }
  }

  return (
    <div className="sheet-wrap" onClick={() => !busy && onClose()}>
      <div className="sheet" role="dialog" aria-label="Join group" onClick={(e) => e.stopPropagation()}>
        {g === undefined && <p className="muted center">Checking the link…</p>}
        {g === null && (
          <>
            <p className="sheet-title">Link not valid</p>
            <p className="muted">{error || 'This invite link is not valid any more. Ask the group admin for a new one.'}</p>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={onClose}>
                OK
              </button>
            </div>
          </>
        )}
        {g && (
          <>
            <div className="group-head">
              <Avatar src={null} name={g.title} size={76} group />
              <p className="group-title">{g.title}</p>
              <p className="muted">
                {g.members} {g.members === 1 ? 'member' : 'members'}
              </p>
            </div>
            {error && <p className="error center">{error}</p>}
            <div className="sheet-actions">
              <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>
                {g.already ? 'Close' : 'Not now'}
              </button>
              <button type="button" className="btn" onClick={() => (g.already ? onJoined({ id: g.conversation_id, title: g.title }) : void join())} disabled={busy}>
                {g.already ? 'Open group' : busy ? 'Joining…' : 'Join group'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
