import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ackWarning, myStatus, untilText, type MyStatus } from '../admin'
import { leaveCall } from '../call'
import { usePolling } from '../usePolling'

const CHECK_MS = 60_000

/**
 * Wraps the signed-in app. If an admin has warned, suspended or banned this account, says so.
 * A failed check counts as "fine", so a bad connection never locks anyone out.
 */
export function StatusGate({ onLogout, children }: { onLogout: () => void; children: ReactNode }) {
  const [st, setSt] = useState<MyStatus>({ state: 'ok' })
  const [busy, setBusy] = useState(false)
  const left = useRef(false)

  usePolling(
    async () => {
      setSt(await myStatus())
    },
    CHECK_MS,
    true,
    true,
  )

  const blocked = st.state === 'suspended' || st.state === 'banned'
  useEffect(() => {
    if (blocked && !left.current) {
      left.current = true
      leaveCall()
    }
    if (!blocked) left.current = false
  }, [blocked])

  const ok = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (st.id) await ackWarning(st.id)
    } catch {
      // if it could not be saved they will see it once more, which is fine
    }
    setSt({ state: 'ok' })
    setBusy(false)
  }

  return (
    <>
      {children}
      {blocked && (
        <div className="lock-screen status-screen" role="alertdialog" aria-labelledby="status-title">
          <h1 id="status-title">{st.state === 'banned' ? 'Account banned' : 'Account suspended'}</h1>
          {st.state === 'suspended' && st.until && <p className="lock-msg">Until {untilText(st.until)}</p>}
          {st.reason && <p>Reason: {st.reason}</p>}
          <p>{st.state === 'banned' ? 'You can no longer use Kinspirit with this account.' : 'You cannot use Kinspirit until the time is up. Please log in again then.'}</p>
          <button type="button" className="btn" onClick={onLogout}>
            Log out
          </button>
        </div>
      )}
      {st.state === 'warned' && (
        <div className="sheet-wrap status-warn" role="presentation">
          <div className="sheet" role="alertdialog" aria-labelledby="warn-title">
            <h2 id="warn-title" className="sheet-title flush">
              A message from the Kinspirit team
            </h2>
            <p>{st.reason ?? 'You received a warning about how you use Kinspirit.'}</p>
            <p className="muted">Please follow the community rules. Repeated problems can lead to a suspension.</p>
            <button type="button" className="btn" disabled={busy} onClick={() => void ok()}>
              OK, I understand
            </button>
          </div>
        </div>
      )}
    </>
  )
}
