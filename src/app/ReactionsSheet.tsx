import type { Reaction } from '../api'

/** Who reacted to a message, and with what. */
export function ReactionsSheet({
  list,
  me,
  who,
  onToggle,
  onClose,
}: {
  list: Reaction[]
  me: string
  who: (id: string) => string
  onToggle: (emoji: string) => void
  onClose: () => void
}) {
  const emojis = [...new Set(list.map((r) => r.emoji))]
  const mine = list.find((r) => r.user_id === me)?.emoji
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Reactions" onClick={(e) => e.stopPropagation()}>
        <p className="sheet-title">
          {list.length} {list.length === 1 ? 'reaction' : 'reactions'}
        </p>
        <ul className="who-list">
          {[...list]
            .sort((a, b) => emojis.indexOf(a.emoji) - emojis.indexOf(b.emoji))
            .map((r) => (
              <li key={r.user_id}>
                <span>{r.user_id === me ? 'You' : who(r.user_id)}</span>
                <span className="who-emoji">{r.emoji}</span>
              </li>
            ))}
        </ul>
        <div className="who-actions">
          {emojis.map((e) => (
            <button key={e} type="button" className="btn btn-quiet" onClick={() => onToggle(e)}>
              {mine === e ? `Remove my ${e}` : `React ${e} too`}
            </button>
          ))}
        </div>
        <button type="button" className="menu-item cancel-item" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
