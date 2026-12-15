import { useEffect, useState } from 'react'
import { ApiError } from '../api'
import { PatternLayer } from '../PatternLayer'
import { siteOrigin } from '../native'
import { joinWaitlist, waitlistCount, waitlistLink, waitlistProblem, type Device } from '../waitlist'

const DEVICES: { id: Device; label: string }[] = [
  { id: 'android', label: 'Android' },
  { id: 'iphone', label: 'iPhone' },
  { id: 'both', label: 'Both' },
]

const FEATURES = [
  ['Chats and groups', 'Message friends and family, share photos, voice notes and stickers.'],
  ['Voice and video calls', 'Clear calls that keep going while you use other apps.'],
  ['Meetings', 'Host a meeting with a link anyone can join.'],
  ['Made to be light', 'Works on older phones and slow networks.'],
]

/** The public "join the waitlist" page, at /waitlist. No account needed. */
export function Waitlist() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [country, setCountry] = useState('')
  const [device, setDevice] = useState<Device>('android')
  const [trap, setTrap] = useState('') // hidden field: only bots fill it
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState<'ok' | 'already' | null>(null)
  const [count, setCount] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    document.title = 'Join the Kinspirit waitlist'
    void waitlistCount().then(setCount)
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const form = { name, email, phone, country, device }
    const bad = waitlistProblem(form)
    if (bad) return setErr(bad)
    setErr('')
    if (trap) return setDone('ok') // looks like a bot: pretend it worked, store nothing
    setBusy(true)
    try {
      setDone(await joinWaitlist(form, new URLSearchParams(location.search).get('ref') ?? undefined))
    } catch (x) {
      setErr(x instanceof ApiError && x.message ? x.message : 'Could not join right now. Check your internet and try again.')
    }
    setBusy(false)
  }

  const link = waitlistLink(siteOrigin())
  const share = async () => {
    const text = 'I joined the waitlist for Kinspirit, a new chat and calling app launching in 2027. Join too:'
    try {
      if (navigator.share) return void (await navigator.share({ title: 'Kinspirit', text, url: link }))
      await navigator.clipboard.writeText(`${text} ${link}`)
      setCopied(true)
    } catch {
      // cancelled share: nothing to do
    }
  }

  return (
    <main className="wl">
      <PatternLayer />
      <div className="wl-wrap">
        <header className="wl-head">
          <span className="logo-mark" role="img" aria-label="Kinspirit logo" />
          <p className="wl-pill">Launching in 2027</p>
          <h1 className="wl-title">Kinspirit: Gather anywhere</h1>
          <p className="wl-lead">Chat, call and meet with the people who matter to you, wherever in the world they are. Join the waitlist and be first to know when it is ready.</p>
          {count !== null && <p className="wl-count">{count.toLocaleString()} people are already waiting</p>}
        </header>

        {done ? (
          <section className="wl-card wl-done" role="status">
            <h2>{done === 'ok' ? "You're on the list!" : "You're already on the list"}</h2>
            <p>{done === 'ok' ? 'Thank you. We will email you when Kinspirit is ready to download.' : 'That email is already signed up. We will be in touch when we launch.'}</p>
            <button type="button" className="btn" onClick={() => void share()}>
              {copied ? 'Link copied' : 'Tell a friend'}
            </button>
          </section>
        ) : (
          <form className="wl-card" onSubmit={(e) => void submit(e)} noValidate>
            <label className="wl-label">
              Your name
              <input className="sheet-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} required />
            </label>
            <label className="wl-label">
              Email
              <input className="sheet-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" autoCorrect="off" maxLength={200} required />
            </label>
            <label className="wl-label">
              Phone <span className="muted">(optional)</span>
              <input className="sheet-input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" maxLength={30} />
            </label>
            <label className="wl-label">
              Country <span className="muted">(optional)</span>
              <input className="sheet-input" value={country} onChange={(e) => setCountry(e.target.value)} autoComplete="country-name" maxLength={60} />
            </label>
            <div className="wl-label" role="group" aria-label="Your phone">
              Which phone do you use?
              <div className="chips">
                {DEVICES.map((d) => (
                  <button key={d.id} type="button" className={`chip${device === d.id ? ' on' : ''}`} aria-pressed={device === d.id} onClick={() => setDevice(d.id)}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
            <input className="wl-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} name="website" />
            {err && (
              <p className="error" role="alert">
                {err}
              </p>
            )}
            <button type="submit" className="btn" disabled={busy}>
              {busy ? 'Joining…' : 'Join the waitlist'}
            </button>
            <p className="wl-fine muted">We only use your details to tell you about the launch. No spam.</p>
          </form>
        )}

        <ul className="wl-features">
          {FEATURES.map(([h, t]) => (
            <li key={h}>
              <strong>{h}</strong>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
