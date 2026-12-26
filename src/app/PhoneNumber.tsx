import { useState } from 'react'
import { ApiError, changePhone, signupPhone } from '../api'
import { COUNTRIES, countryOfNumber, flag, guessCountry, normalizePhone, phoneProblem, type Country } from '../phone'

/** Settings: see and correct the phone number friends find you by. */
export function PhoneNumber() {
  const [saved, setSaved] = useState(signupPhone)
  const [editing, setEditing] = useState(false)
  const [country, setCountry] = useState<Country>(() => (saved ? countryOfNumber(saved) : guessCountry()))
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const next = normalizePhone(country, value)

  const save = async () => {
    if (!next || busy) return
    setBusy(true)
    setMsg('')
    try {
      await changePhone(next)
      setSaved(next)
      setEditing(false)
      setValue('')
      setMsg('Phone number saved.')
    } catch (e) {
      setMsg(e instanceof ApiError && e.message ? e.message : 'Could not save. Check your internet and try again.')
    }
    setBusy(false)
  }

  return (
    <div className="settings-card">
      <h2 className="section-title flush">Phone number</h2>
      <p className="muted">{saved ? `${flag(countryOfNumber(saved).iso)} ${saved}` : 'No number saved.'}</p>
      {!editing ? (
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => {
            setEditing(true)
            setMsg('')
          }}
        >
          Change number
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <select
            className="sheet-input"
            aria-label="Country"
            value={country.iso}
            onChange={(e) => setCountry(COUNTRIES.find((c) => c.iso === e.target.value) ?? country)}
          >
            {COUNTRIES.map((c) => (
              <option key={c.iso} value={c.iso}>
                {flag(c.iso)} {c.name} (+{c.dial})
              </option>
            ))}
          </select>
          <input className="sheet-input" type="tel" inputMode="tel" aria-label="Phone number" placeholder="Phone number" value={value} onChange={(e) => setValue(e.target.value)} />
          <p className={value && !next ? 'error' : 'muted'}>{next ? `Will be saved as ${next}` : value ? phoneProblem(country, value) : 'Pick your country, then type your number.'}</p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={!next || busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}
      {msg && (
        <p className="muted" role="status">
          {msg}
        </p>
      )}
    </div>
  )
}
