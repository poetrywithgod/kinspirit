// The small player shown on every screen while a PDF is being read and its reader is closed.
import { useEffect, useState } from 'react'
import { useCall } from '../call'
import { listenSnapshot, nextParagraph, pauseReading, prevParagraph, stopReading, toggleReading, useListening } from '../listenStore'
import { toggle as toggleAudio } from '../player'
import { useDrag } from '../useDrag'
import { DocViewer } from './DocViewer'
import { Bars } from './Listen'
import { CloseIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon } from './icons'
import '../listen.css'

export function ReadingMini() {
  const { doc, rs } = useListening()
  const [open, setOpen] = useState<ReturnType<typeof listenSnapshot>['doc']>(null)
  const inCall = useCall().phase !== 'idle'
  const drag = useDrag('kin-read-mini-spot')

  // A call takes the speaker: hold the reading and the music.
  useEffect(() => {
    if (!inCall) return
    pauseReading()
    void toggleAudio(false)
  }, [inCall])

  const playing = rs.status === 'playing' || rs.status === 'loading'
  return (
    <>
      {doc && rs.status !== 'idle' && drag.docked && (
        <div className="read-mini docked" style={drag.style} {...drag.handlers}>
          <button type="button" className="read-mini-bubble" aria-label="Show the reading controls" onClick={drag.open}>
            <Bars on={playing} />
          </button>
        </div>
      )}
      {doc && rs.status !== 'idle' && !drag.docked && (
        <div className="read-mini" role="region" aria-label="Reading aloud. Drag to move it." style={drag.style} {...drag.handlers}>
          <span className="read-mini-grip" aria-hidden="true" />
          <button type="button" className="read-mini-info" aria-label={`Open ${doc.name}`} onClick={() => setOpen(doc)}>
            <Bars on={playing} />
            <span>
              <b>{doc.name}</b>
              <small>{rs.status === 'error' ? rs.error : rs.status === 'ended' ? 'Finished' : rs.pos ? `Page ${rs.pos.page} of ${doc.pages} · paragraph ${rs.pos.i + 1}` : 'Starting…'}</small>
            </span>
          </button>
          <button type="button" className="icon-btn" aria-label="Previous paragraph" disabled={!rs.pos} onClick={prevParagraph}>
            <PrevIcon />
          </button>
          <button type="button" className="read-mini-play" aria-label={playing ? 'Pause' : 'Play'} disabled={rs.status === 'ended' || rs.status === 'error'} onClick={toggleReading}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button type="button" className="icon-btn" aria-label="Next paragraph" disabled={!rs.pos} onClick={nextParagraph}>
            <NextIcon />
          </button>
          <button type="button" className="icon-btn" aria-label="Stop reading" onClick={stopReading}>
            <CloseIcon />
          </button>
        </div>
      )}
      {open && <DocViewer name={open.name} type={open.type} fileKey={open.key} getBlob={open.getBlob} onSave={open.save} onClose={() => setOpen(null)} />}
    </>
  )
}
