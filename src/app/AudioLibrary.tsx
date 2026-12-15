import { useEffect, useMemo, useState } from 'react'
import { clock, copyPhoneAudio, listPhoneAudio, type AudioItem } from '../nativeFiles'
import { fmtSize } from '../time'
import { MusicIcon } from './icons'

/** Android app: the audio files on the phone (MP3s, recordings...), ready to tick and send. */
export function AudioLibrary({ onPick, onClose, onBrowse }: { onPick: (files: File[]) => void; onClose: () => void; onBrowse: () => void }) {
  const [items, setItems] = useState<AudioItem[] | null>(null)
  const [denied, setDenied] = useState(false)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  const load = () => {
    setErr('')
    setDenied(false)
    setItems(null)
    listPhoneAudio()
      .then((r) => {
        if (!r.granted) setDenied(true)
        setItems(r.items)
      })
      .catch(() => {
        setErr('Could not read the audio on this phone.')
        setItems([])
      })
  }
  useEffect(load, [])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (items ?? []).filter((a) => !t || a.name.toLowerCase().includes(t))
  }, [items, q])

  const send = async () => {
    if (!picked.size || busy) return
    setBusy(true)
    const files = await copyPhoneAudio([...picked]).catch(() => [] as File[])
    setBusy(false)
    if (files.length === 0) return setErr('Those files could not be read. Try again.')
    onPick(files)
  }

  return (
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <div className="sheet audio-sheet" role="dialog" aria-label="Audio on this phone" onClick={(e) => e.stopPropagation()}>
        <p className="sheet-title">Audio on this phone</p>
        {items === null && <p className="muted center">Looking for audio…</p>}
        {denied && (
          <>
            <p className="muted small">
              Kinspirit needs permission to see the audio on your phone. Tap Allow below. If nothing appears, open Phone Settings, then Apps, then Kinspirit, then Permissions, and allow Music and audio.
            </p>
            <button type="button" className="btn" onClick={load}>
              Allow and try again
            </button>
          </>
        )}
        {err && <p className="error center">{err}</p>}
        {items !== null && !denied && (
          <>
            <input className="sheet-input" type="search" placeholder="Search your audio" value={q} onChange={(e) => setQ(e.target.value)} />
            {items.length === 0 && <p className="muted center">No audio files found on this phone.</p>}
            <ul className="add-list" style={{ maxHeight: '45vh', overflowY: 'auto' }}>
              {shown.map((a) => (
                <li key={a.uri}>
                  <label className="menu-item add-row">
                    <input
                      type="checkbox"
                      checked={picked.has(a.uri)}
                      onChange={() =>
                        setPicked((cur) => {
                          const n = new Set(cur)
                          if (!n.delete(a.uri)) n.add(a.uri)
                          return n
                        })
                      }
                    />
                    <span className="row-main">
                      <span className="row-name">{a.name}</span>
                      <span className="audio-sub">
                        {a.duration > 0 ? `${clock(a.duration)} · ` : ''}
                        {fmtSize(a.size)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" className="btn" disabled={picked.size === 0 || busy} onClick={() => void send()}>
              {busy ? 'Getting files…' : picked.size > 0 ? `Send ${picked.size}` : 'Choose audio to send'}
            </button>
          </>
        )}
        <button type="button" className="link-btn" onClick={onBrowse}>
          <MusicIcon /> Browse phone files instead
        </button>
      </div>
    </div>
  )
}
