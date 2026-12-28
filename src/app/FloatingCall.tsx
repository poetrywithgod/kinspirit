import { useDrag } from '../useDrag'
import { Avatar } from './Avatar'
import { HangupIcon, MicIcon, MicOffIcon, PhoneIcon, VideoIcon } from './icons'

export type FloatingPerson = { id: string; name: string; avatar: string | null; speaking?: boolean; muted?: boolean }

/**
 * The call pill that floats at the top of the screen. In a call: mute, who is there, hang up.
 * For a call going on that I have not joined: who is there and Join. Tapping the middle opens the call.
 */
export function FloatingCall({ label, sub, people, video, onOpen, micOn, canSpeak = true, onMic, onHangup, onJoin }: {
  label: string
  sub: string
  people: FloatingPerson[]
  video?: boolean
  onOpen: () => void
  micOn?: boolean
  canSpeak?: boolean
  onMic?: () => void
  onHangup?: () => void
  onJoin?: () => void
}) {
  const shown = people.slice(0, 3)
  const more = people.length - shown.length
  // Can be dragged anywhere; pushed past a side edge it shrinks to a bubble (the same as the reading bar).
  const drag = useDrag('kin-float-call-spot', 430)
  const moved = drag.style ? ' moved' : ''
  if (drag.docked) {
    return (
      <div className={`float-call docked${moved}`} role="group" aria-label={label} style={drag.style} {...drag.handlers}>
        <button type="button" className="float-btn live" aria-label="Show the call bar" onClick={drag.open}>
          {video ? <VideoIcon /> : <PhoneIcon />}
        </button>
      </div>
    )
  }
  return (
    <div className={`float-call${moved}`} role="group" aria-label={label} style={drag.style} {...drag.handlers}>
      {onMic ? (
        <button type="button" className={`float-btn${micOn ? '' : ' off'}`} aria-label={micOn ? 'Mute yourself' : 'Unmute yourself'} disabled={!canSpeak} onClick={onMic}>
          {micOn ? <MicIcon /> : <MicOffIcon />}
        </button>
      ) : (
        <span className="float-btn live" aria-hidden="true">
          {video ? <VideoIcon /> : <PhoneIcon />}
        </span>
      )}
      <button type="button" className="float-main" onClick={onOpen}>
        {shown.length > 0 && (
          <span className="float-faces" aria-hidden="true">
            {shown.map((p) => (
              <span key={p.id} className={`float-face${p.speaking ? ' speaking' : ''}`}>
                <Avatar src={p.avatar} name={p.name} size={32} />
              </span>
            ))}
            {more > 0 && <span className="float-more">+{more}</span>}
          </span>
        )}
        <span className="float-text">
          <b>{label}</b>
          <small>{sub}</small>
        </span>
      </button>
      {onHangup && (
        <button type="button" className="float-btn end" aria-label="Leave call" onClick={onHangup}>
          <HangupIcon />
        </button>
      )}
      {onJoin && (
        <button type="button" className="float-join" onClick={onJoin}>
          Join
        </button>
      )}
    </div>
  )
}
