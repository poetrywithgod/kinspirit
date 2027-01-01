import { useCallback, useEffect, useRef, useState } from 'react'
import '../update.css'
import { isAndroid, isNative } from '../native'
import {
  CHECK_UPDATE_EVENT,
  FORCE_BEHIND,
  LATEST_APK_URL,
  WHATS_NEW,
  checkForUpdate,
  installedVersion,
  hideInvite,
  inviteHidden,
  markWhatsNewSeen,
  readWhatsNewSeen,
  shouldShowWhatsNew,
  skipThisVisit,
  skippedThisVisit,
  wantsApkInvite,
  type Decision,
} from '../appUpdate'
import { downloadAndInstall, installDownloaded } from '../nativeUpdate'

type Phase = 'idle' | 'downloading' | 'permission' | 'error'

/**
 * Everything about new versions, in one place (shown once the person is signed in):
 *  - Android app: "Update available" (skippable, comes back at every login for 2 weeks) and "Update required" (3+ updates behind)
 *  - after an update: the "What's new" list, once
 *  - Android phones on the web: an invitation to install the app
 */
export function AppUpdates() {
  const android = isAndroid()
  const [decision, setDecision] = useState<Decision>({ kind: 'none' })
  const [checked, setChecked] = useState(!android)
  const [notice, setNotice] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [percent, setPercent] = useState(0)
  const [whatsNew, setWhatsNew] = useState(() => shouldShowWhatsNew(WHATS_NEW, readWhatsNewSeen()))
  const [invite, setInvite] = useState(() => wantsApkInvite(navigator.userAgent, isNative()) && !inviteHidden())
  const downloaded = useRef(false)

  const check = useCallback(async (manual: boolean) => {
    if (manual) setNotice('Checking for updates…')
    const r = await checkForUpdate(manual)
    if (manual) {
      const v = await installedVersion()
      if (!r.ok) setNotice('Could not check for updates. Please check your connection and try again.')
      else if (r.decision.kind === 'none') setNotice(`Kinspirit${v ? ` ${v}` : ''} is up to date.`)
      else setNotice('')
    }
    if (r.decision.kind === 'soft' && !manual && skippedThisVisit()) setDecision({ kind: 'none' })
    else setDecision(r.decision)
    setChecked(true)
  }, [])

  useEffect(() => {
    if (!android) return
    void check(false)
    const onManual = () => {
      downloaded.current = false
      setPhase('idle')
      void check(true)
    }
    window.addEventListener(CHECK_UPDATE_EVENT, onManual)
    return () => window.removeEventListener(CHECK_UPDATE_EVENT, onManual)
  }, [android, check])

  const go = async () => {
    if (decision.kind === 'none' || phase === 'downloading') return
    try {
      let r
      if (downloaded.current) r = await installDownloaded()
      else {
        setPercent(0)
        setPhase('downloading')
        r = await downloadAndInstall(decision.latest.apkUrl, setPercent)
        downloaded.current = true
      }
      setPhase(r === 'permission' ? 'permission' : 'idle')
    } catch {
      setPhase('error')
    }
  }

  const later = () => {
    skipThisVisit()
    setDecision({ kind: 'none' })
    setPhase('idle')
  }

  const buttonText = phase === 'downloading' ? `Downloading… ${percent}%` : downloaded.current ? 'Install now' : 'Update now'
  const status = (
    <>
      {phase === 'downloading' && (
        <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{ width: `${percent}%` }} />
        </div>
      )}
      {phase === 'permission' && (
        <p className="update-hint">
          Android needs your permission first. Switch on "Allow from this source" for Kinspirit, go back to Kinspirit, then tap Install now.
        </p>
      )}
      {phase === 'error' && <p className="update-hint update-error">The update could not be downloaded. Check your connection and try again.</p>}
    </>
  )

  // 1. Switched off until updated
  if (decision.kind === 'force') {
    return (
      <div className="lock-screen update-screen" role="alertdialog" aria-labelledby="update-title">
        <h1 id="update-title">Update required</h1>
        <p>
          This version of Kinspirit is {decision.behind} updates behind, so it has been switched off. Update now to keep using Kinspirit. Your chats and contacts are safe.
        </p>
        {status}
        <button type="button" className="btn" disabled={phase === 'downloading'} onClick={() => void go()}>
          {buttonText}
        </button>
      </div>
    )
  }

  // 2. A new version is ready
  if (decision.kind === 'soft') {
    const warn = decision.behind >= FORCE_BEHIND - 1
    return (
      <div className="sheet-wrap" role="dialog" aria-labelledby="update-title">
        <div className="sheet">
          <h2 id="update-title" className="sheet-title">
            Update available
          </h2>
          <p className="update-lead">A new version of Kinspirit is ready.</p>
          {decision.latest.items.length > 0 && (
            <ul className="update-list">
              {decision.latest.items.slice(0, 5).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          {warn && (
            <p className="update-hint">
              You are {decision.behind} updates behind. After {FORCE_BEHIND - decision.behind === 1 ? 'one more update' : `${FORCE_BEHIND - decision.behind} more updates`} this version will be switched off until you update.
            </p>
          )}
          {status}
          <div className="sheet-actions">
            <button type="button" className="btn btn-quiet" disabled={phase === 'downloading'} onClick={later}>
              Later
            </button>
            <button type="button" className="btn" disabled={phase === 'downloading'} onClick={() => void go()}>
              {buttonText}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 3. Answer to "Check for updates"
  if (notice) {
    return (
      <div className="sheet-wrap" role="dialog" aria-label="Updates">
        <div className="sheet">
          <p className="update-lead">{notice}</p>
          <div className="sheet-actions one">
            <button type="button" className="btn" onClick={() => setNotice('')}>
              OK
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 4. After an update: what changed (once)
  const notes = WHATS_NEW
  if (checked && whatsNew && notes) {
    return (
      <div className="sheet-wrap" role="dialog" aria-labelledby="whatsnew-title">
        <div className="sheet">
          <h2 id="whatsnew-title" className="sheet-title">
            {notes.title}
          </h2>
          <ul className="update-list">
            {notes.items.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <div className="sheet-actions one">
            <button
              type="button"
              className="btn"
              onClick={() => {
                markWhatsNewSeen(notes.id)
                setWhatsNew(false)
              }}
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 5. Android phone using the website: offer the app
  if (checked && invite) {
    return (
      <div className="apk-invite" role="status">
        <span>Get the Kinspirit Android app for calls and notifications that work better.</span>
        <a href={LATEST_APK_URL} download onClick={() => { hideInvite(); setInvite(false) }}>
          Install
        </a>
        <button type="button" className="later" aria-label="Not now" onClick={() => { hideInvite(); setInvite(false) }}>
          ×
        </button>
      </div>
    )
  }

  return null
}
