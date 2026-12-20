import { useState } from 'react'
import { HangupIcon, CloseIcon } from './icons'

/**
 * Shown when a host of a group call or meeting taps the red button while others are still in the call.
 * "Leave call": I go, the call carries on. "End call for everyone": the call is over for all, so nobody
 * left behind (asleep, away from the phone) keeps using minutes.
 */
export function EndCallSheet({ onLeave, onEnd, onClose }: { onLeave: () => void; onEnd: () => Promise<boolean>; onClose: () => void }) {
  const [ending, setEnding] = useState(false)

  const endAll = async () => {
    if (ending) return
    setEnding(true)
    const ok = await onEnd()
    if (!ok) setEnding(false) // it could not finish: the call screen shows why, and the host can try again
    onClose()
  }

  return (
    <div className="sheet-wrap" onClick={ending ? undefined : onClose}>
      <div className="sheet" role="dialog" aria-label="Leave or end the call" onClick={(e) => e.stopPropagation()}>
        <p className="sheet-title">Leave or end this call?</p>
        <button type="button" disabled={ending} onClick={onLeave}>
          <HangupIcon />
          <span>Leave call (others stay in it)</span>
        </button>
        <button type="button" className="danger" disabled={ending} onClick={() => void endAll()}>
          <HangupIcon />
          <span>{ending ? 'Ending for everyone…' : 'End call for everyone'}</span>
        </button>
        <button type="button" className="cancel" disabled={ending} onClick={onClose}>
          <CloseIcon />
          <span>Cancel</span>
        </button>
      </div>
    </div>
  )
}
