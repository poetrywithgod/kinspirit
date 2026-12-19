import { useEffect, useState } from 'react'
import '../qr.css'
import { ROUTE_LABEL, chooseRoute, listRoutes, type Route, type RouteId } from '../nativeSpeaker'
import { SpeakerIcon } from './icons'

/** Android app: pick where the call sound plays. */
export function SpeakerSheet({ onClose }: { onClose: () => void }) {
  const [routes, setRoutes] = useState<Route[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    let dead = false
    void listRoutes().then((r) => !dead && setRoutes(r))
    return () => {
      dead = true
    }
  }, [])

  const pick = async (id: RouteId) => {
    if (busy) return
    setBusy(true)
    setNote('')
    const ok = await chooseRoute(id)
    if (ok) {
      setRoutes((await listRoutes()).map((r) => ({ ...r, active: r.id === id })))
      setNote(`Sound now plays on ${ROUTE_LABEL[id].toLowerCase()}.`)
    } else {
      setNote('Could not switch to that. Try another one.')
    }
    setBusy(false)
  }

  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Where should the call sound play?" onClick={(e) => e.stopPropagation()}>
        <p className="sheet-title">Play call sound on</p>
        {routes === null && <p className="muted center">Looking…</p>}
        {routes !== null && routes.length === 0 && <p className="muted center">This phone did not list any sound outputs. Use the volume keys or connect a headset.</p>}
        {routes !== null && routes.length > 0 && (
          <ul className="speaker-list">
            {routes.map((r) => (
              <li key={r.id}>
                <button type="button" className={`speaker-item${r.active ? ' on' : ''}`} disabled={busy} aria-pressed={r.active} onClick={() => void pick(r.id)}>
                  <SpeakerIcon />
                  <span>{ROUTE_LABEL[r.id]}</span>
                  {r.active && <span className="tick" aria-hidden="true">✓</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {note && (
          <p className="muted center" role="status">
            {note}
          </p>
        )}
        <button type="button" className="btn btn-quiet" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}
