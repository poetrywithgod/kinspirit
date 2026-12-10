import { useEffect, useState } from 'react'
import { ApiError, BIO_MAX, cleanBio, myId, profileDetails, setMyBio } from '../api'

/** Settings: write a short bit about yourself. People see it when they open your profile. */
export function BioCard() {
  const [saved, setSaved] = useState<string | null>(null) // null = still loading
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let dead = false
    profileDetails(myId())
      .then((d) => {
        if (dead) return
        setSaved(d.bio ?? '')
        setText(d.bio ?? '')
      })
      .catch(() => !dead && setSaved(''))
    return () => {
      dead = true
    }
  }, [])

  if (saved === null) return null
  const changed = cleanBio(text) !== saved

  const save = async () => {
    if (busy || !changed) return
    setBusy(true)
    setErr('')
    setMsg('')
    try {
      const done = await setMyBio(text)
      setSaved(done)
      setText(done)
      setMsg(done ? 'Saved. People see this on your profile.' : 'Bio removed.')
    } catch (e) {
      setErr(e instanceof ApiError && e.message ? e.message : 'Could not save. Check your internet and try again.')
    }
    setBusy(false)
  }

  return (
    <div className="settings-card">
      <h2 className="section-title flush">About me</h2>
      <p className="muted">Tell people a little about you. They see it when they open your profile.</p>
      <label className="bio-field">
        <textarea
          aria-label="Your bio"
          value={text}
          maxLength={BIO_MAX}
          rows={4}
          placeholder="For example: Teacher, mother of two, and a lover of the Psalms."
          onChange={(e) => {
            setText(e.target.value)
            setMsg('')
          }}
        />
      </label>
      <div className="bio-foot">
        <span className="muted" aria-live="polite">
          {text.length}/{BIO_MAX}
        </span>
        <button type="button" className="btn" disabled={busy || !changed} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {msg && (
        <p className="muted" role="status">
          {msg}
        </p>
      )}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
    </div>
  )
}
