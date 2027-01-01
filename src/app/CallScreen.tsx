import { useEffect, useRef, useState } from 'react'
import { hueOf } from '../hue'
import { PatternLayer } from '../PatternLayer'
import {
  clearCallError,
  hostAction,
  leaveCall,
  endCallForAll,
  showCall,
  canRecordScreen,
  canShareScreen,
  canPresentVerse,
  clearVerse,
  showVerse,
  canPresentFromPhone,
  presentBackCamera,
  presentSlides,
  slideStep,
  screenTrack,
  toggleScreenShare,
  warmRecorder,
  addToCall,
  cycleSpeaker,
  enableSound,
  startRecording,
  stopRecording,
  toggleMic,
  toggleCamera,
  flipCamera,
  videoTrackOf,
  useCall,
} from '../call'
import { acceptIncoming, declineIncoming, useIncoming } from '../incoming'
import { ApiError, callLinkMake, listContacts, myId, sendMessage, type Person } from '../api'
import { openDirect } from '../openChat'
import { newId } from '../forwardMedia'
import { shareText, type Passage } from '../bible/verses'
import { BibleSheet } from './BibleSheet'
import { VerseBanner } from './VerseBanner'
import { ParticipantSheet } from './ParticipantSheet'
import { callLink, shareCallLink, shareMeeting } from '../invite'
import { isAndroid } from '../native'
import { QrSheet } from './QrSheet'
import { SpeakerSheet } from './SpeakerSheet'
import { EndCallSheet } from './EndCallSheet'
import { useMeetingChat } from '../meetingChat'
import { MeetingChatPanel } from './MeetingChatPanel'
import { fmtDur } from '../time'
import { Avatar } from './Avatar'
import { VideoStage } from './VideoStage'
import { FloatingCall } from './FloatingCall'
import { ChatIcon, CloseIcon, DownIcon, HangupIcon, AnswerIcon, LockIcon, MicIcon, MicOffIcon, RecordIcon, SpeakerIcon, AddPersonIcon, ScreenShareIcon, VideoIcon, PeopleIcon, BookIcon, FlipIcon } from './icons'

function useElapsed(since: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!since) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [since])
  return since ? Math.floor((now - since) / 1000) : 0
}

/** Runs the full-screen call and the slim "in call" bar, whichever is needed. */
/** In a busy call the talker may be scrolled out of sight, so their name is shown above the cards. */
function talking(people: { name: string; me: boolean; speaking: boolean; muted: boolean }[]): string {
  const names = people.filter((p) => p.speaking && !p.muted).map((p) => (p.me ? 'You' : `@${p.name}`))
  if (!names.length) return ''
  return `Talking: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`
}

export function CallLayer() {
  const c = useCall()
  const secs = useElapsed(c.startedAt)
  const [whoId, setWhoId] = useState('') // the person whose card I tapped
  const [immersive, setImmersive] = useState(false) // video fills the screen, buttons hidden
  const [soon, setSoon] = useState('')
  const [adding, setAdding] = useState<Person[] | null>(null)
  const [addFilter, setAddFilter] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  const [presentSheet, setPresentSheet] = useState(false)
  const [bibleOpen, setBibleOpen] = useState(false)
  const [speakerOpen, setSpeakerOpen] = useState(false)
  const [endOpen, setEndOpen] = useState(false)
  // A host of a group call or meeting, with others still in it, chooses between leaving and ending it for everyone.
  const canEnd = c.phase === 'live' && !c.direct && c.role === 'host' && c.people.length > 1
  const [callQr, setCallQr] = useState<string | null>(null)
  const [bibleStart, setBibleStart] = useState<Passage | null>(null)
  const [minAt, setMinAt] = useState(0) // the verse I tucked away (a new verse opens by itself)
  // The tools panel can fold away so more of the people (or videos) show. The choice is remembered.
  const [dockOpen, setDockOpen] = useState(() => {
    try {
      return localStorage.getItem('kinspirit.dock') !== 'closed'
    } catch {
      return true
    }
  })
  const toggleDock = () => {
    const next = !dockOpen
    setDockOpen(next)
    try {
      localStorage.setItem('kinspirit.dock', next ? 'open' : 'closed')
    } catch {
      /* not remembered */
    }
  }
  const picker = useRef<HTMLInputElement>(null)
  const [starting, setStarting] = useState<'audio' | 'screen'>('audio') // which Record button was pressed
  const recLive = c.phase === 'live' && (c.role === 'host' || (c.direct && !c.meeting))
  useEffect(() => {
    if (recLive) warmRecorder()
  }, [recLive])
  const chat = useMeetingChat(c.cid, c.meeting && c.phase === 'live', chatOpen, myId())
  /** Pastes a verse into this call's chat: the meeting chat for meetings, otherwise the group or private chat. */
  const shareToChat = async (text: string) => {
    if (c.meeting) return chat.send(text)
    await sendMessage({ id: newId(), conversation_id: c.cid, body: text })
  }
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkMsg, setLinkMsg] = useState('')
  /** The call link: copy it, share it with the phone's share menu, or show it as a QR code. It is always the same link. */
  const callLinkAction = async (what: 'copy' | 'share' | 'qr') => {
    if (linkBusy) return
    setLinkBusy(true)
    setLinkMsg('')
    try {
      const code = await callLinkMake(c.cid)
      if (what === 'qr') {
        setCallQr(callLink(code))
        setLinkBusy(false)
        return
      }
      const r = await shareCallLink(c.title, code, what === 'share' ? 'share' : 'copy')
      setLinkMsg(
        r === 'failed' && what === 'share'
          ? ''
          : r === 'failed'
            ? `Copy this link: ${callLink(code)}`
            : r === 'shared'
                ? 'Link shared.'
                : 'Link copied. Paste it anywhere.',
      )
    } catch (e) {
      setLinkMsg(e instanceof ApiError && e.message ? e.message : 'Could not make the link. Check your internet.')
    }
    setLinkBusy(false)
  }
  const openAdd = () => {
    setLinkMsg('')
    setAddFilter('')
    setAdding([])
    listContacts().then(setAdding).catch(() => setSoon('Could not load your contacts.'))
  }

  // If the person I opened leaves the call, close their sheet.
  useEffect(() => {
    if (whoId && !c.people.some((p) => p.id === whoId)) setWhoId('')
  }, [whoId, c.people])

  useEffect(() => {
    if (!soon) return
    const t = setTimeout(() => setSoon(''), 3000)
    return () => clearTimeout(t)
  }, [soon])

  // Notes (like "Everyone has been muted") fade away by themselves.
  useEffect(() => {
    if (!c.notice && !c.error) return
    const t = setTimeout(clearCallError, c.error ? 8000 : 4500)
    return () => clearTimeout(t)
  }, [c.notice, c.error])

  if (c.phase === 'idle') {
    return c.error ? (
      <div className="toast" role="alert">
        <span>{c.error}</span>
        <button type="button" className="toast-x" aria-label="Close" onClick={clearCallError}>
          <CloseIcon />
        </button>
      </div>
    ) : null
  }

  if (!c.open) {
    return (
      <FloatingCall
        label={c.reconnecting ? 'Reconnecting…' : c.needsSound ? 'Tap to hear the call' : c.title}
        sub={`${c.people.length} ${c.people.length === 1 ? 'person' : 'people'} · ${fmtDur(secs)}${c.recording ? ' · Recording' : ''}`}
        people={[...c.people].sort((a, b) => Number(b.speaking) - Number(a.speaking) || Number(a.me) - Number(b.me))}
        video={c.video}
        onOpen={() => {
          if (c.needsSound) enableSound()
          showCall(true)
        }}
        micOn={c.micOn}
        canSpeak={c.canSpeak}
        onMic={() => void toggleMic()}
        onHangup={leaveCall}
      />
    )
  }

  const isHost = c.role === 'host'
  const canRec = isHost || (c.direct && !c.meeting) // in a one-on-one call, both people can record
  const other = c.people.find((p) => !p.me)
  const connecting = c.phase === 'connecting'
  const withVideo = c.people.filter((p) => p.video && videoTrackOf(p.id))
  const screen = c.people.some((p) => p.sharing) ? screenTrack() : undefined
  const sharer = screen ? c.people.find((p) => p.id === screen.identity) : undefined
  const staged = !connecting && (withVideo.length > 0 || !!screen)
  const selfShare = (
    <div className="video-tile screen self-share">
      <p>{c.present ? `You are presenting · slide ${c.present.index + 1} of ${c.present.count}` : canShareScreen() ? 'You are sharing your screen.' : 'You are showing your back camera.'}</p>
      {c.present && c.present.count > 1 && (
        <div className="slide-nav" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="btn btn-quiet" disabled={c.present.index === 0} onClick={() => slideStep(-1)}>
            ‹ Back
          </button>
          <button type="button" className="btn" disabled={c.present.index >= c.present.count - 1} onClick={() => slideStep(1)}>
            Next ›
          </button>
        </div>
      )}
      <button
        type="button"
        className="btn"
        onClick={(e) => {
          e.stopPropagation()
          void toggleScreenShare()
        }}
      >
        Stop sharing
      </button>
    </div>
  )

  return (
    <div className={`call${staged ? ' video' : ''}${staged && immersive ? ' immersive' : ''}`} role="dialog" aria-label="Call">
      <PatternLayer />
      <header className="call-top">
        <button type="button" className="icon-btn" aria-label="Minimise the call" onClick={() => showCall(false)}>
          <DownIcon />
        </button>
        <div className="call-head">
          <p className="call-title">{c.title}</p>
          <p className="call-sub">
            {connecting
              ? 'Connecting…'
              : c.dial === 'calling'
                ? 'Calling…'
                : c.dial === 'ringing'
                  ? 'Ringing…'
                  : c.direct
                    ? withVideo.length > 0
                      ? 'Video call'
                      : 'Voice call'
                    : `${c.people.length} in call · ${fmtDur(secs)}`}
            {c.locked && ' · Mics locked'}
          </p>
        </div>
        <span className="call-count" role="status" aria-label={`${c.people.length} ${c.people.length === 1 ? 'person' : 'people'} in the call`}>
          <PeopleIcon />
          <b>{c.people.length}</b>
        </span>
      </header>

      {c.recording && (
        <p className="rec-banner" role="status">
          <span className="rec-dot" aria-hidden="true" /> {c.recordingBy === 'You' ? c.recKind === 'screen' ? 'You are recording your screen and this call' : 'You are recording this call' : `${c.recordingBy} is recording this call`}
        </p>
      )}
      {c.reconnecting && (
        <p className="call-note warn" role="status">
          Your connection dropped. Reconnecting…
        </p>
      )}
      {c.needsSound && (
        <button type="button" className="call-note sound-btn" onClick={enableSound}>
          🔈 Tap here to turn the call sound on
        </button>
      )}
      {c.weak && !c.reconnecting && (
        <p className="call-note warn" role="status">
          Weak network.{c.camOn ? ' Turn your video off if the sound breaks up.' : ''}
        </p>
      )}
      {(soon || c.notice) && <p className="call-note">{soon || c.notice}</p>}

      {staged && (
        <VideoStage
          people={c.people}
          camBack={c.camBack}
          immersive={immersive}
          onImmersive={setImmersive}
          onPerson={setWhoId}
          screen={screen ? { track: screen.track, name: sharer?.me ? 'Your screen' : `@${sharer?.name ?? 'Someone'}'s screen`, content: sharer?.me ? selfShare : undefined } : undefined}
        />
      )}

      {staged ? (
        c.direct && c.people.length <= 2 ? (
          <p className="duo-state compact" role="status">
            {c.peerAway ? 'They lost connection. Waiting for them to come back…' : other?.away ? 'They switched to another app.' : c.dial === 'ringing' ? 'Ringing…' : c.dial === 'calling' ? 'Calling…' : fmtDur(secs)}
          </p>
        ) : null
      ) : c.direct && c.people.length <= 2 ? (
        <div className="duo">
          <div className={`duo-avatar${other?.speaking ? ' speaking' : ''}${c.dial !== 'none' || connecting ? ' calling' : ''}`}>
            <span className="duo-ring" aria-hidden="true" />
            <span className="duo-ring r2" aria-hidden="true" />
            {other ? (
              <button type="button" className="duo-hit" aria-label={`${c.title}: profile and options`} onClick={() => setWhoId(other.id)}>
                <Avatar src={other.avatar ?? null} name={c.title.replace(/^@/, '')} size={132} />
              </button>
            ) : (
              <Avatar src={null} name={c.title.replace(/^@/, '')} size={132} />
            )}
          </div>
          <p className="duo-name">{c.title}</p>
          <p className="duo-state">
            {connecting
              ? 'Connecting…'
              : c.dial === 'ringing'
                ? 'Their phone is ringing…'
                : c.dial === 'calling'
                  ? 'Waiting for them to come online…'
                  : c.peerAway
                    ? 'They lost connection. Waiting for them to come back…'
                    : other?.away
                    ? 'They switched to another app. You cannot hear them until they come back.'
                    : other?.muted
                    ? 'Their mic is off'
                    : other?.speaking
                      ? 'Talking…'
                      : 'Listening'}
          </p>
          {c.dial === 'none' && !connecting && <p className="duo-time">{fmtDur(secs)}</p>}
        </div>
      ) : (
        <>
        {c.people.length > 4 && (
          <p className="talking-now" role="status">
            {talking(c.people)}
          </p>
        )}
        <ul className={`people${c.people.length > 4 ? ' crowd' : ''}`}>
          {c.people.map((p) => (
            <li key={p.id} className={`person-card${p.speaking ? ' speaking' : ''}${p.muted ? ' muted' : ''}`} style={{ '--hue': String(hueOf(p.name)) } as import('react').CSSProperties}>
              <span className={`mic-badge${p.muted ? ' off' : ''}`} aria-label={p.muted ? 'Muted' : 'Mic on'}>
                {p.muted ? <MicOffIcon /> : <MicIcon />}
              </span>
              <button type="button" className="card-hit" aria-label={`@${p.name}${p.me ? ' (you)' : ''}: profile and options`} onClick={() => setWhoId(p.id)}>
                <span className="card-avatar">
                  <span className="card-ring" aria-hidden="true" />
                  <Avatar src={p.avatar} name={p.name} size={c.people.length > 4 ? 48 : 68} />
                </span>
                <span className="card-name">
                  {c.people.length > 4 ? (p.me ? 'You' : p.name) : `@${p.name}${p.me ? ' (you)' : ''}`}
                </span>
                <span className="card-tags">
                  {p.away && <span className="role small away">In another app</span>}
                  {p.speaking && !p.muted && <span className="talking">Talking</span>}
                </span>
              </button>
            </li>
          ))}
          {connecting && <li className="muted center">Joining…</li>}
        </ul>
        </>
      )}

      {c.shown && (
        <VerseBanner
          shown={c.shown}
          mine={c.shown.byId === myId()}
          minimised={minAt === c.shown.at}
          onOpen={() => {
            setBibleStart(c.shown!.p)
            setBibleOpen(true)
          }}
          onShare={c.guest ? undefined : () => {
            const s = c.shown!
            shareToChat(shareText(s.p, s.verses, s.label, c.meeting ? 1000 : 3500))
              .then(() => setSoon('Shared to the chat.'))
              .catch(() => setSoon('Could not share. Check your internet.'))
          }}
          onToggleMin={() => setMinAt((m) => (m === c.shown!.at ? 0 : c.shown!.at))}
          onStop={() => void clearVerse()}
        />
      )}

      {chatOpen && c.meeting && (
        <MeetingChatPanel title={c.title} messages={chat.messages} me={myId()} onSend={chat.send} onClose={() => setChatOpen(false)} />
      )}

      <footer className={`call-dock${dockOpen ? '' : ' folded'}`}>
        <button type="button" className="dock-handle" aria-expanded={dockOpen} onClick={toggleDock}>
          <span className={`dock-chev${dockOpen ? '' : ' up'}`} aria-hidden="true">
            <DownIcon />
          </span>
          <span>{dockOpen ? 'Hide tools' : 'Show tools'}</span>
        </button>
        {dockOpen && (
        <div className="dock-grid">
          <button type="button" className="ctl" onClick={() => (isAndroid() ? setSpeakerOpen(true) : void cycleSpeaker())}>
            <SpeakerIcon />
            <span>Speaker</span>
          </button>
          {!c.guest && (
          <button
            type="button"
            className="ctl"
            onClick={() => {
              if (!c.meeting) return openAdd()
              void shareMeeting(c.title, 'happening now', c.cid).then((r) => r === 'copied' && setSoon('Meeting link copied. Send it to anyone you want to invite.'))
            }}
          >
            <AddPersonIcon />
            <span>{c.meeting ? 'Invite' : 'Add'}</span>
          </button>
          )}
          {c.meeting && (
            <button type="button" className="ctl chat-ctl" onClick={() => setChatOpen(true)}>
              <ChatIcon />
              {chat.unread > 0 && <span className="nav-badge">{chat.unread > 9 ? '9+' : chat.unread}</span>}
              <span>Chat</span>
            </button>
          )}
          <button
            type="button"
            className={`ctl${c.sharing ? ' on' : ''}${canShareScreen() || canPresentFromPhone() ? '' : ' soon'}`}
            aria-pressed={c.sharing}
            onClick={() => (!c.sharing && canPresentFromPhone() ? setPresentSheet(true) : void toggleScreenShare())}
          >
            <ScreenShareIcon />
            <span>{c.sharing ? 'Stop sharing' : 'Share'}</span>
          </button>
          <button type="button" className={`ctl${c.camOn ? ' on' : ''}`} aria-pressed={c.camOn} onClick={() => void toggleCamera()}>
            <VideoIcon />
            <span>{c.camOn ? 'Stop video' : 'Video'}</span>
          </button>
          {c.camOn && (
            <button type="button" className="ctl" onClick={() => void flipCamera()}>
              <FlipIcon />
              <span>Flip</span>
            </button>
          )}
          <button
            type="button"
            className={`ctl${bibleOpen || c.shown ? ' on' : ''}`}
            aria-label="Open the Bible"
            onClick={() => {
              setBibleStart(null)
              setBibleOpen(true)
            }}
          >
            <BookIcon />
            <span>Bible</span>
          </button>
          {canRec && (
            <>
              <button
                type="button"
                className={`ctl${(c.recording && c.recKind !== 'screen') || (c.recStarting && starting === 'audio') ? ' on' : ''}`}
                disabled={(c.recording && c.recKind === 'screen') || c.recStarting}
                onClick={() => {
                  if (c.recording) return void stopRecording()
                  setStarting('audio')
                  void startRecording('audio')
                }}
              >
                <RecordIcon />
                <span>{c.recording && c.recKind !== 'screen' ? 'Stop' : c.recStarting && starting === 'audio' ? 'Starting…' : 'Record'}</span>
              </button>
              {canRecordScreen() && (
                <button
                  type="button"
                  className={`ctl${(c.recording && c.recKind === 'screen') || (c.recStarting && starting === 'screen') ? ' on' : ''}`}
                  disabled={(c.recording && c.recKind !== 'screen') || c.recStarting}
                  onClick={() => {
                    if (c.recording) return void stopRecording()
                    setStarting('screen')
                    void startRecording('screen')
                  }}
                >
                  <RecordIcon />
                  <span>{c.recording && c.recKind === 'screen' ? 'Stop' : c.recStarting && starting === 'screen' ? 'Starting…' : 'Rec screen'}</span>
                </button>
              )}
              {isHost && !c.direct && (
                <>
                  <button type="button" className="ctl" onClick={() => void hostAction('mute_all')}>
                    <MicOffIcon />
                    <span>Mute all</span>
                  </button>
                  <button type="button" className={`ctl${c.locked ? ' on' : ''}`} onClick={() => void hostAction(c.locked ? 'unlock_all' : 'lock_all')}>
                    <LockIcon />
                    <span>{c.locked ? 'Unlock' : 'Lock mics'}</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
        )}
        <div className="dock-main">
          <button
            type="button"
            className={`ctl big${c.micOn ? '' : ' off'}`}
            disabled={!c.canSpeak || connecting}
            aria-label={c.micOn ? 'Mute yourself' : 'Unmute yourself'}
            onClick={() => void toggleMic()}
          >
            {c.micOn ? <MicIcon /> : <MicOffIcon />}
            <span>{c.canSpeak ? (c.micOn ? 'Mute' : 'Unmute') : 'Locked'}</span>
          </button>
          <button
            type="button"
            className="ctl leave"
            aria-label={canEnd ? 'Leave or end the call' : 'Leave call'}
            onClick={() => (canEnd ? setEndOpen(true) : leaveCall())}
          >
            <HangupIcon />
            <span>{c.direct ? 'End' : 'Leave'}</span>
          </button>
        </div>
      </footer>

      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length > 0) void presentSlides(files)
        }}
      />
      {presentSheet && (
        <div className="sheet-wrap" onClick={() => setPresentSheet(false)}>
          <div className="sheet" role="dialog" aria-label="Show something to the call" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">Show something to the call</p>
            <p className="muted">Phones cannot share their own screen. You can present pictures or show what your back camera sees.</p>
            <div className="sheet-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPresentSheet(false)
                  picker.current?.click()
                }}
              >
                Present photos (slides)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPresentSheet(false)
                  void presentBackCamera()
                }}
              >
                Show with the back camera
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setPresentSheet(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {bibleOpen && (
        <BibleSheet
          key={bibleStart ? `${bibleStart.v}-${bibleStart.book}-${bibleStart.chapter}-${bibleStart.from}` : 'free'}
          start={bibleStart}
          canPresent={canPresentVerse()}
          showingMine={!!c.shown && c.shown.byId === myId()}
          shareMax={c.meeting ? 1000 : 3500}
          onShow={showVerse}
          onStopShowing={() => void clearVerse()}
          onShare={c.guest ? undefined : shareToChat}
          onClose={() => setBibleOpen(false)}
        />
      )}

      {speakerOpen && <SpeakerSheet onClose={() => setSpeakerOpen(false)} />}
      {endOpen && c.phase === 'live' && (
        <EndCallSheet
          onLeave={() => {
            setEndOpen(false)
            leaveCall()
          }}
          onEnd={endCallForAll}
          onClose={() => setEndOpen(false)}
        />
      )}

      {callQr && <QrSheet title={c.title || 'Kinspirit call'} caption="Scan to join this call on Kinspirit" link={callQr} onClose={() => setCallQr(null)} />}

      {adding && (
        <div className="sheet-wrap" onClick={() => setAdding(null)}>
          <div className="sheet" role="dialog" aria-label="Add someone to the call" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">Add someone to this call</p>
            <div className="call-link">
              <p className="muted">Or send a link. Anyone who opens it can join this call.</p>
              <div className="call-link-btns">
                <button type="button" className="btn btn-quiet" disabled={linkBusy} onClick={() => void callLinkAction('copy')}>
                  Copy link
                </button>
                <button type="button" className="btn btn-quiet" disabled={linkBusy} onClick={() => void callLinkAction('share')}>
                  Share…
                </button>
                <button type="button" className="btn btn-quiet" disabled={linkBusy} onClick={() => void callLinkAction('qr')}>
                  QR code
                </button>
              </div>
              {linkMsg && (
                <p className="muted" role="status">
                  {linkMsg}
                </p>
              )}
            </div>
            <input className="sheet-input" placeholder="Search your contacts" value={addFilter} onChange={(e) => setAddFilter(e.target.value)} />
            <ul className="add-list">
              {adding
                .filter((p) => !c.people.some((x) => x.id === p.id) && p.username.includes(addFilter.trim().toLowerCase().replace(/^@/, '')))
                .map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="menu-item add-row"
                      onClick={() => {
                        void addToCall(p)
                        setAdding(null)
                      }}
                    >
                      <Avatar src={p.avatar_url} name={p.username} size={36} />
                      <span>@{p.username}</span>
                    </button>
                  </li>
                ))}
              {adding.length === 0 && <li className="muted center">No contacts yet. Add people in the Contacts tab first.</li>}
            </ul>
          </div>
        </div>
      )}

      {whoId && c.people.some((p) => p.id === whoId) && (
        <ParticipantSheet
          key={whoId}
          p={c.people.find((p) => p.id === whoId)!}
          iAmHost={isHost}
          direct={c.direct}
          onMessage={async (who) => {
            await openDirect(who)
            showCall(false) // tuck the call away so the chat shows; the call carries on
          }}
          onClose={() => setWhoId('')}
        />
      )}
    </div>
  )
}

/** Full-screen "someone is calling you" with Accept and Decline. */
export function IncomingLayer() {
  const c = useIncoming()
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(''), 4000)
    return () => clearTimeout(t)
  }, [msg])
  if (!c) {
    return msg ? (
      <div className="toast" role="alert">
        <span>{msg}</span>
        <button type="button" className="toast-x" aria-label="Close" onClick={() => setMsg('')}>
          <CloseIcon />
        </button>
      </div>
    ) : null
  }
  const group = c.kind === 'group'
  return (
    <div className="incoming" role="alertdialog" aria-label="Incoming call">
      <PatternLayer />
      <div className="incoming-body">
        <div className="incoming-ring">
          <Avatar src={c.caller_avatar} name={c.caller_username} size={104} />
        </div>
        <p className="incoming-name">@{c.caller_username}</p>
        <p className="incoming-sub">{group ? `is ${c.video ? 'video ' : ''}calling ${c.title ?? 'the group'}` : c.video ? 'Kinspirit video call…' : 'Kinspirit audio call…'}</p>
      </div>
      <div className="incoming-actions">
        <button type="button" className="ctl leave" aria-label="Decline" onClick={() => void declineIncoming()}>
          <HangupIcon />
          <span>Decline</span>
        </button>
        <button type="button" className="ctl accept" aria-label="Accept" onClick={() => void acceptIncoming().then(setMsg)}>
          <AnswerIcon />
          <span>Accept</span>
        </button>
      </div>
    </div>
  )
}
