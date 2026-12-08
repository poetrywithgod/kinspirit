import { useEffect, useState } from 'react'
import { myPresence, setPresence, type PresenceChoice } from '../api'

const OPTIONS: { id: PresenceChoice; label: string; hint: string }[] = [
  { id: 'available', label: 'Available', hint: 'People you chat with see a green dot while you have Kinspirit open.' },
  { id: 'busy', label: 'Busy', hint: 'You show a red dot and "Busy". People can still message and call you.' },
  { id: 'invisible', label: 'Invisible', hint: 'You appear offline and your "last seen" is hidden. You still get your messages.' },
]

/** Settings: pick how you show up to other people. */
export function AvailabilityCard() {
  const [now, setNow] = useState<PresenceChoice | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    myPresence()
      .then((v) => !dead && setNow(v))
      .catch(() => undefined)
    return () => {
      dead = true
    }
  }, [])
  if (now === null) return null

  const pick = async (v: PresenceChoice) => {
    const before = now
    setNow(v)
    setErr('')
    try {
      await setPresence(v)
    } catch {
      setNow(before)
      setErr('Could not change this. Try again.')
    }
  }

  return (
    <div className="settings-card">
      <h2 className="section-title flush">Availability</h2>
      <div className="avail-options" role="radiogroup" aria-label="Availability">
        {OPTIONS.map((o) => (
          <label key={o.id} className={`avail-option${now === o.id ? ' on' : ''}`}>
            <input type="radio" name="availability" className="sr-only" checked={now === o.id} onChange={() => void pick(o.id)} />
            <span className={`presence-dot ${o.id === 'available' ? '' : o.id}`} aria-hidden="true" />
            <span>
              <strong>{o.label}</strong>
              <small>{o.hint}</small>
            </span>
          </label>
        ))}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  )
}
