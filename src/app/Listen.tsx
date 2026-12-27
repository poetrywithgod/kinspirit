import { useState } from 'react'
import { TextToSpeech } from '@capacitor-community/text-to-speech'
import { isAndroid } from '../native'
import { RATES, type Voice } from '../tts'
import type { Listen } from '../useListen'
import { ChevronDownIcon, CloseIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon } from './icons'
import '../listen.css'

const rateLabel = (r: number) => `${r}×`

/** What happens when the person leaves, said plainly: phone browsers are not as reliable as the Android app. */
export const minimizeHint = () =>
  isAndroid()
    ? 'Use other chats or apps. Pause or skip from your notifications.'
    : 'Keeps reading while you use Kinspirit. Some phones pause it when you leave the browser.'

/** Moving bars that show sound is playing. */
export const Bars = ({ on }: { on: boolean }) => (
  <span className={`eq${on ? ' on' : ''}`} aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </span>
)

function VoiceSheet({ voices, current, onPick, onClose }: { voices: Voice[]; current: Voice | undefined; onPick: (v: Voice) => void; onClose: () => void }) {
  const moreVoices = () => void TextToSpeech.openInstall().catch(() => undefined)
  return (
    <div className="docv-sheet-wrap" role="dialog" aria-label="Choose a voice">
      <div className="docv-sheet">
        <div className="docv-sheet-top">
          <strong>Choose a voice</strong>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {voices.length === 0 ? (
          <p className="docv-note">No voices were found on this phone. Install one in the phone's Text-to-speech settings.</p>
        ) : (
          <ul className="docv-voices">
            {voices.slice(0, 60).map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className={v.id === current?.id ? 'on' : ''}
                  aria-pressed={v.id === current?.id}
                  onClick={() => {
                    onPick(v)
                    onClose()
                  }}
                >
                  {v.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="docv-more" onClick={moreVoices}>
          Get more voices
        </button>
        <p className="docv-note">Voices that say "online" need internet and usually sound most natural. Others work without it.</p>
      </div>
    </div>
  )
}

export function ListenBar({ listen, currentPage, pages, onClose, onMinimize }: { listen: Listen; currentPage: number; pages: number; onClose: () => void; onMinimize: () => void }) {
  const { rs } = listen
  const [pick, setPick] = useState(false)
  const playing = rs.status === 'playing' || rs.status === 'loading'
  const going = playing || rs.status === 'paused'
  const rateI = Math.max(0, RATES.indexOf(rs.rate))
  const where = rs.pos ? `Page ${rs.pos.page} of ${pages} · paragraph ${rs.pos.i + 1}` : `Page ${currentPage} of ${pages}`
  let line = where
  if (rs.status === 'idle') line = listen.resumeFrom ? `Tap a paragraph to start there, or Play to carry on from page ${listen.resumeFrom.page}` : 'Tap any paragraph to start reading from it, or press Play'
  if (rs.status === 'ended') line = 'Finished. Tap a paragraph to read again.'
  if (rs.status === 'paused') line = `Paused · ${where}`
  return (
    <>
      <div className="docv-listen" role="region" aria-label="Reading aloud">
        <div className="listen-head">
          <Bars on={playing} />
          <p className={`docv-listen-line${rs.status === 'error' ? ' warn' : ''}`} role={rs.status === 'error' ? 'alert' : 'status'}>
            {rs.status === 'error' ? rs.error : line}
          </p>
          <button
            type="button"
            className="listen-x"
            aria-label="Stop and close reading"
            onClick={() => {
              listen.stop()
              onClose()
            }}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="docv-listen-row">
          <button type="button" className="docv-chip" aria-label="Choose a voice" onClick={() => setPick(true)}>
            Voice
          </button>
          <button type="button" className="docv-round" aria-label="Previous paragraph" disabled={!rs.pos} onClick={listen.prev}>
            <PrevIcon />
          </button>
          <button type="button" className="docv-round big" aria-label={playing ? 'Pause' : 'Play'} onClick={() => listen.toggle(currentPage)}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button type="button" className="docv-round" aria-label="Next paragraph" disabled={!rs.pos} onClick={listen.next}>
            <NextIcon />
          </button>
          <button type="button" className="docv-chip" aria-label={`Speed ${rateLabel(rs.rate)}. Tap to change`} onClick={() => listen.setRate(RATES[(rateI + 1) % RATES.length])}>
            {rateLabel(rs.rate)}
          </button>
        </div>
        {going && (
          <button type="button" className="listen-min" onClick={onMinimize}>
            <ChevronDownIcon />
            <span>
              <b>Minimize and keep listening</b>
              <small>{minimizeHint()}</small>
            </span>
          </button>
        )}
      </div>
      {pick && <VoiceSheet voices={listen.voices} current={rs.voice} onPick={listen.setVoice} onClose={() => setPick(false)} />}
    </>
  )
}
