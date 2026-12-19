import { useEffect, useRef, useState } from 'react'
import '../qr.css'
import { cardToFile, drawQrCard, qrFileName } from '../qr'

/**
 * A QR code for a link, with the person's or group's photo (or the app logo) in the middle.
 * Other people point their phone camera at it and the link opens, the same as if it was sent to them.
 */
export function QrSheet({
  title,
  caption,
  link,
  photo,
  onClose,
}: {
  title: string
  caption: string
  link: string
  photo?: string | null
  onClose: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'drawing' | 'ready' | 'failed'>('drawing')
  const [note, setNote] = useState('')

  useEffect(() => {
    let dead = false
    const c = canvas.current
    if (!c) return
    setState('drawing')
    drawQrCard(c, { link, title, caption, photo })
      .then(() => !dead && setState('ready'))
      .catch(() => !dead && setState('failed'))
    return () => {
      dead = true
    }
  }, [link, title, caption, photo])

  const fileName = qrFileName(title)

  const save = async () => {
    const c = canvas.current
    const f = c ? await cardToFile(c, fileName) : null
    if (!f) return setNote('Could not save the picture. Take a screenshot of the code instead.')
    const url = URL.createObjectURL(f)
    const a = document.createElement('a')
    a.href = url
    a.download = f.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
    setNote('Saved to your Downloads.')
  }

  const share = async () => {
    const c = canvas.current
    const f = c ? await cardToFile(c, fileName) : null
    if (!f) return setNote('Could not make the picture. Take a screenshot of the code instead.')
    if (typeof navigator.share !== 'function' || (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [f] }))) {
      return void save()
    }
    try {
      await navigator.share({ files: [f], title, text: `${title} on Kinspirit: ${link}` })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) void save()
    }
  }

  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet qr-sheet" role="dialog" aria-label={`QR code for ${title}`} onClick={(e) => e.stopPropagation()}>
        <canvas ref={canvas} className="qr-canvas" role="img" aria-label={`QR code. ${caption}`} />
        {state === 'drawing' && <p className="muted center">Making the code…</p>}
        {state === 'failed' && <p className="error center">Could not make the code. Try again.</p>}
        <p className="muted center qr-help">Point a phone camera at this code to open the link.</p>
        {note && (
          <p className="muted center" role="status">
            {note}
          </p>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn btn-quiet" disabled={state !== 'ready'} onClick={() => void save()}>
            Save picture
          </button>
          <button type="button" className="btn" disabled={state !== 'ready'} onClick={() => void share()}>
            Share picture
          </button>
        </div>
        <button type="button" className="link-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
