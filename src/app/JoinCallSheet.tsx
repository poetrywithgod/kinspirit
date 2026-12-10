import { useEffect, useState } from 'react'
import { ApiError, callLinkPreview, joinCallByLink, type CallLinkJoin, type CallLinkPreview } from '../api'
import { Avatar } from './Avatar'

/** Someone opened a call link: show whose call it is and let them join. Joining is a tap, so the phone can ask for the microphone. */
export function JoinCallSheet({ code, onClose, onJoin }: { code: string; onClose: () => void; onJoin: (j: CallLinkJoin) => void }) {
  const [p, setP] = useState<CallLinkPreview | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    callLinkPreview(code)
      .then(setP)
      .catch((e: unknown) => {
        setP(null)
        setError(e instanceof ApiError ? e.message : 'Could not check this link. Check your internet and try again.')
      })
  }, [code])

  const join = async () => {
    if (!p || busy) return
    setBusy(true)
    setError('')
    try {
      onJoin(await joinCallByLink(code))
    } catch (e) {
      setError(e instanceof ApiError && e.message ? e.message : 'Could not join. Check your internet and try again.')
      setBusy(false)
    }
  }

  return (
    <div className="sheet-wrap" onClick={() => !busy && onClose()}>
      <div className="sheet" role="dialog" aria-label="Join call" onClick={(e) => e.stopPropagation()}>
        {p === undefined && <p className="muted center">Checking the link…</p>}
        {p === null && (
          <>
            <p className="sheet-title">Link not valid</p>
            <p className="muted">{error || 'This call link has expired. Ask the person for a new one.'}</p>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={onClose}>
                OK
              </button>
            </div>
          </>
        )}
        {p && (
          <>
            <div className="group-head">
              <Avatar src={null} name={p.title} size={76} group={p.kind === 'group'} />
              <p className="group-title">{p.title}</p>
              <p className="muted">{p.by ? `@${p.by} shared this call link` : 'You are invited to a call'}</p>
            </div>
            {error && <p className="error center">{error}</p>}
            <div className="sheet-actions join-actions">
              <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>
                Not now
              </button>
              <button type="button" className="btn" onClick={() => void join()} disabled={busy}>
                {busy ? 'Joining…' : 'Join call'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
