import { formatReference } from '../bible/books'
import type { ShownVerse } from '../call'

/** The verse someone is showing to the call. Everyone can hide it for themselves; the person showing it can take it down for all. */
export function VerseBanner({
  shown,
  mine,
  onOpen,
  onShare,
  onHide,
  onStop,
}: {
  shown: ShownVerse
  mine: boolean
  onOpen: () => void
  onShare: () => void
  onHide: () => void
  onStop: () => void
}) {
  const ref = formatReference(shown.p.book, shown.p.chapter, shown.p.from, shown.p.to)
  const several = shown.verses.length > 1
  return (
    <section className="verse-banner" aria-label="Bible verse shown to the call" aria-live="polite">
      <div className="verse-top">
        <p className="verse-ref">
          📖 {ref} <span>· {shown.label}</span>
        </p>
        <p className="verse-by">{mine ? 'You are showing this' : `@${shown.by} is showing this`}</p>
      </div>
      <div className="verse-text">
        {shown.verses.map((v) => (
          <p key={v.n}>
            {several && <sup>{v.n}</sup>}
            {v.text}
          </p>
        ))}
      </div>
      {shown.cr && <p className="verse-cr">{shown.cr}</p>}
      <div className="verse-actions">
        <button type="button" onClick={onOpen}>
          Open chapter
        </button>
        <button type="button" onClick={onShare}>
          Share to chat
        </button>
        {mine ? (
          <button type="button" onClick={onStop}>
            Stop showing
          </button>
        ) : (
          <button type="button" onClick={onHide}>
            Hide
          </button>
        )}
      </div>
    </section>
  )
}
