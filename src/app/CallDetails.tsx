import { useEffect, useState } from 'react'
import { callSummary, type CallAttendee } from '../api'
import type { Message } from '../api'
import { fmtDur } from '../time'
import { Avatar } from './Avatar'

/** What happened in one call: when, how long, who joined, and calling back. */
export function CallDetails({ m, note, onCallBack, onClose }: { m: Message; note: string; onCallBack?: () => void; onClose: () => void }) {
  const [list, setList] = useState<CallAttendee[] | null>(null)
  useEffect(() => {
    let dead = false
    callSummary(m.id)
      .then((r) => !dead && setList(r))
      .catch(() => !dead && setList([]))
    return () => {
      dead = true
    }
  }, [m.id])
  const secs = m.call_answered_at && m.call_ended_at ? Math.max(0, Math.round((Date.parse(m.call_ended_at) - Date.parse(m.call_answered_at)) / 1000)) : 0
  const started = new Date(m.created_at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Call details" onClick={(e) => e.stopPropagation()}>
        <p className="sheet-title">{note}</p>
        <p className="muted center">
          {started}
          {secs ? ` · lasted ${fmtDur(secs)}` : ''}
        </p>
        {list === null && <p className="muted center">Loading who joined…</p>}
        {list && list.length === 0 && <p className="muted center">No list of who joined this call. It is kept for calls made with this version onwards.</p>}
        {list && list.length > 0 && (
          <>
            <p className="muted">
              {list.length} joined
            </p>
            <ul className="who-list">
              {list.map((p) => (
                <li key={p.user_id}>
                  <Avatar src={p.avatar_url} name={p.username} size={32} />
                  <span>@{p.username}</span>
                  <span className="muted">{p.seconds > 0 ? fmtDur(p.seconds) : ''}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {onCallBack && (
          <div className="sheet-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                onClose()
                onCallBack()
              }}
            >
              Call back
            </button>
          </div>
        )}
        <button type="button" className="menu-item cancel-item" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
