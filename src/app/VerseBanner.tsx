import { formatReference } from '../bible/books'
import type { ShownVerse } from '../call'
import { DownIcon } from './icons'

/**
 * The verse someone is showing to the call. Anyone can tuck it away into a small bar and bring it back with one tap;
 * a new verse opens it again by itself. The person showing it can also take it down for everyone.
 */
export function VerseBanner({
  shown,
  mine,
  minimised,
  onOpen,
  onShare,
  onToggleMin,
  onStop,
}: {
  shown: ShownVerse
  mine: boolean
  minimised: boolean
  onOpen: () => void
  onShare?: () => void
  onToggleMin: () => void
  onStop: () => void
}) {
  const ref = formatReference(shown.p.book, shown.p.chapter, shown.p.from, shown.p.to)
  const several = shown.verses.length > 1

  if (minimised) {
    return (
      <button type="button" className="verse-pill" aria-label={`Show the verse again: ${ref}`} aria-expanded={false} onClick={onToggleMin}>
        <span className="verse-pill-ref">
          📖 {ref} <em>· {shown.label}</em>
        </span>
        <span className="verse-pill-tap">{mine ? 'You are showing' : 'Tap to open'}</span>
        <span className="dock-chev up" aria-hidden="true">
          <DownIcon />
        </span>
      </button>
    )
  }

  return (
    <section className="verse-banner" aria-label="Bible verse shown to the call" aria-live="polite">
      <div className="verse-head">
        <div className="verse-top">
          <p className="verse-ref">
            📖 {ref} <span>· {shown.label}</span>
          </p>
          <p className="verse-by">{mine ? 'You are showing this' : `@${shown.by} is showing this`}</p>
        </div>
        <button type="button" className="verse-min" aria-label="Minimise the verse" aria-expanded onClick={onToggleMin}>
          <DownIcon />
        </button>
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
        {onShare && (
          <button type="button" onClick={onShare}>
            Share to chat
          </button>
        )}
        {mine && (
          <button type="button" onClick={onStop}>
            Stop showing
          </button>
        )}
      </div>
    </section>
  )
}
