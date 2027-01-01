import { useEffect, useState } from 'react'
import { autoSaveAudio, autoSaveBig, autoSavePhotos, onLibraryChange, setAutoSaveAudio, setAutoSaveBig, setAutoSavePhotos } from '../library'
import { protectStorage, storageInfo, type StorageInfo } from '../storage'
import { fmtSize } from '../time'
import { myDiscoverable, setDiscoverable } from '../api'
import { applyTheme, getTheme, type ThemePref } from '../theme'
import { Avatar } from './Avatar'
import { AccountCard } from './AccountCard'
import { PhoneNumber } from './PhoneNumber'
import { BioCard } from './BioCard'
import { AdminCard } from './AdminCard'
import { WorkspacesCard } from './WorkspacesCard'
import { CommunitiesCard } from './CommunitiesCard'
import { AvailabilityCard } from './AvailabilityCard'
import { SecurityCard } from './SecurityCard'
import { BackupCard } from './BackupCard'
import { useLiveStatus } from '../realtime'
import { disablePush, enablePush, pushState, testPush, type PushState } from '../push'
import { profileLink, shareProfile } from '../invite'
import { setDataSaver, useDataSaver } from '../dataSaver'
import { LABEL, recSupport, setRecFormat, useRecFormat, type RecFormat } from '../recfmt'
import { refreshBlocks, unblockPerson, useBlocks } from '../blocks'
import { isAndroid, isNative } from '../native'
import { CHECK_UPDATE_EVENT, LATEST_APK_URL, installedVersion } from '../appUpdate'
import { newerVersionLive, refreshToLatest } from '../updateNotice'
import { QrSheet } from './QrSheet'
import { useOwnPhoto } from './OwnPhoto'
import { ChevronDownIcon } from './icons'

const OPTIONS: { id: ThemePref; label: string }[] = [
  { id: 'system', label: 'Match phone' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

/** One Settings section: a header you tap to open or close. Only one is open at a time. */
function Acc({ id, title, open, onToggle, children }: { id: string; title: string; open: string | null; onToggle: (id: string) => void; children: React.ReactNode }) {
  const on = open === id
  return (
    <section className={`acc${on ? ' open' : ''}`}>
      <button type="button" className="acc-head" aria-expanded={on} aria-controls={`acc-${id}`} onClick={() => onToggle(id)}>
        <span>{title}</span>
        <span className="acc-chev" aria-hidden="true">
          <ChevronDownIcon />
        </span>
      </button>
      {on && (
        <div className="acc-body" id={`acc-${id}`}>
          {children}
        </div>
      )}
    </section>
  )
}

export function SettingsTab({
  username,
  avatar,
  onAvatarChange,
  onUsernameChange,
  onLogout,
}: {
  username: string
  avatar: string | null
  onAvatarChange: (url: string) => void
  onUsernameChange: (username: string) => void
  onLogout: () => void
}) {
  const live = useLiveStatus()
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [autoAudio, setAutoAudio] = useState(autoSaveAudio())
  const [autoPhotos, setAutoPhotos] = useState(autoSavePhotos())
  const [autoBig, setAutoBig] = useState(autoSaveBig())
  useEffect(() => {
    let dead = false
    const load = () => void storageInfo().then((i) => !dead && setInfo(i))
    void protectStorage().then(load)
    const off = onLibraryChange(load)
    return () => {
      dead = true
      off()
    }
  }, [])
  const own = useOwnPhoto(avatar, username, onAvatarChange)
  // Sections stay closed until tapped; opening one closes the one that was open.
  const [openId, setOpenId] = useState<string | null>(null)
  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id))

  const saver = useDataSaver()
  const recFmt = useRecFormat()
  const recOk = recSupport()
  const [shareMsg, setShareMsg] = useState('')
  const [qrOpen, setQrOpen] = useState(false)
  const [webCheck, setWebCheck] = useState<'' | 'checking' | 'current' | 'failed'>('')
  const [version, setVersion] = useState('')
  useEffect(() => {
    void installedVersion().then(setVersion)
  }, [])
  const [disc, setDisc] = useState<boolean | null>(null)
  useEffect(() => {
    void myDiscoverable().then(setDisc).catch(() => undefined)
  }, [])
  const [push, setPush] = useState<PushState | null>(null)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMsg, setPushMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    void pushState().then(setPush)
  }, [])
  const { blocked } = useBlocks()
  useEffect(() => void refreshBlocks(), [])
  const [theme, setTheme] = useState<ThemePref>(getTheme())
  const [out, setOut] = useState(false)

  return (
    <section className="tab">
      {own.node}
      <div className="settings-card profile-line">
        <button type="button" className="avatar-change" aria-label="View profile photo" onClick={own.view}>
          <Avatar src={avatar} name={username} size={64} />
        </button>
        <div>
          <p className="row-name">@{username}</p>
          <button type="button" className="link-btn" disabled={own.busy} onClick={own.change}>
            {own.busy ? 'Saving your photo…' : 'Change photo'}
          </button>
        </div>
        {own.msg && <p className={`profile-msg ${own.msg === 'Photo updated.' ? 'muted' : 'error'}`}>{own.msg}</p>}
      </div>

      <AdminCard />

      <Acc id="profile" title="About me and my link" open={openId} onToggle={toggle}>
        <BioCard />

        <AvailabilityCard />

        <div className="settings-card">
          <h2 className="section-title flush">Your profile link</h2>
          <p className="muted">Send this link to friends. They tap it, join (or log in) and land on your profile, ready to message you.</p>
          <div className="link-box">{profileLink(username)}</div>
          <div className="link-actions">
            <button
              type="button"
              className="btn"
              onClick={() =>
                void shareProfile(username).then((r) => setShareMsg(r === 'copied' ? 'Link copied.' : r === 'failed' ? 'Could not share. Copy the link above.' : ''))
              }
            >
              Share my link
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setQrOpen(true)}>
              QR code
            </button>
          </div>
          {shareMsg && <p className="muted" role="status">{shareMsg}</p>}
          {qrOpen && (
            <QrSheet title={`@${username}`} caption="Scan to chat with me on Kinspirit" link={profileLink(username)} photo={avatar} onClose={() => setQrOpen(false)} />
          )}
        </div>
      </Acc>

      <Acc id="account" title="Account and security" open={openId} onToggle={toggle}>
        <AccountCard username={username} onUsernameChange={onUsernameChange} />

        <PhoneNumber />

        <SecurityCard username={username} />

        <BackupCard />

        {disc !== null && (
          <div className="settings-card">
            <h2 className="section-title flush">Privacy</h2>
            <label className="switch-row">
              <input
                type="checkbox"
                checked={disc}
                onChange={(e) => {
                  const v = e.target.checked
                  setDisc(v)
                  void setDiscoverable(v).catch(() => setDisc(!v))
                }}
              />
              <span>Let people who have my phone number find me on Kinspirit</span>
            </label>
          </div>
        )}

        <div className="settings-card">
          <h2 className="section-title flush">Blocked people</h2>
          {blocked.length === 0 ? (
            <p className="muted">You have not blocked anyone.</p>
          ) : (
            <ul className="blocked-list">
              {blocked.map((p) => (
                <li key={p.id}>
                  <Avatar src={p.avatar_url} name={p.username} size={36} />
                  <span>@{p.username}</span>
                  <button type="button" className="link-btn" onClick={() => void unblockPerson(p.id).catch(() => undefined)}>
                    Unblock
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Acc>

      <Acc id="groups" title="Communities and workspaces" open={openId} onToggle={toggle}>
        <CommunitiesCard />

        <WorkspacesCard />
      </Acc>

      <Acc id="notify" title="Notifications" open={openId} onToggle={toggle}>
        <div className="settings-card">
          <h2 className="section-title flush">Notifications</h2>
          {push === 'unsupported' ? (
            <p className="muted">This browser cannot show notifications. On an iPhone, add Kinspirit to your Home Screen first (Share, then Add to Home Screen), then open it from there.</p>
          ) : push === 'unconfigured' ? (
            <p className="muted">Notifications are not switched on for this version of Kinspirit yet.</p>
          ) : push === 'denied' ? (
            <p className="muted">Notifications are blocked. Allow them for Kinspirit in your browser or phone settings, then come back here.</p>
          ) : (
            <>
              <label className="switch-row">
                <input
                  type="checkbox"
                  checked={push === 'on'}
                  disabled={push === null || pushBusy}
                  onChange={(e) => {
                    setPushBusy(true)
                    setPushMsg(null)
                    const go = e.target.checked ? enablePush() : disablePush().then(() => pushState())
                    void go
                      .then(setPush)
                      .catch((err: unknown) => {
                        setPushMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not change notifications.' })
                        void pushState().then(setPush)
                      })
                      .finally(() => setPushBusy(false))
                  }}
                />
                <span>Tell me about new messages and calls, even when Kinspirit is closed</span>
              </label>
              {push === 'on' && (
                <button
                  type="button"
                  className="link-btn"
                  disabled={pushBusy}
                  onClick={() => {
                    setPushBusy(true)
                    setPushMsg({ ok: true, text: 'Sending…' })
                    void testPush()
                      .then(setPushMsg)
                      .finally(() => setPushBusy(false))
                  }}
                >
                  Send me a test notification
                </button>
              )}
              {pushMsg && (
                <p className={pushMsg.ok ? 'muted' : 'error'} role="status">
                  {pushMsg.text}
                </p>
              )}
            </>
          )}
        </div>

        <div className="settings-card">
          <h2 className="section-title flush">Live updates</h2>
          <p className="muted" role="status">
            {live === 'live'
              ? 'On. New messages show up instantly.'
              : live === 'connecting'
                ? 'Connecting… Messages still arrive within a few seconds.'
                : 'Off. Messages arrive within a few seconds.'}
          </p>
        </div>
      </Acc>

      <Acc id="storage" title="Storage and data" open={openId} onToggle={toggle}>
        <div className="settings-card">
          <h2 className="section-title flush">Saved on this phone</h2>
          <p className="muted">
            What you receive is saved on this phone and stays here until you delete it.
            {info ? ` ${info.files} saved file${info.files === 1 ? '' : 's'}, ${fmtSize(info.used)} used.` : ''}
          </p>
          {info && info.persisted === false && (
            <p className="muted">
              {info.installed
                ? 'Your browser has not yet promised to keep these files. Keep using the app and it usually will.'
                : 'Add Kinspirit to your Home Screen (menu → Install app / Add to Home Screen). Browsers may clear saved files from a website that is not installed.'}
            </p>
          )}
          {info && info.persisted && <p className="muted">✓ Protected: this phone will not clear them to free up space.</p>}
          <label className="switch-row">
            <input
              type="checkbox"
              checked={autoAudio}
              onChange={(e) => {
                setAutoAudio(e.target.checked)
                setAutoSaveAudio(e.target.checked)
              }}
            />
            <span>Save audio files automatically (uses data; voice notes are always saved)</span>
          </label>
          <label className="switch-row">
            <input
              type="checkbox"
              checked={autoPhotos}
              onChange={(e) => {
                setAutoPhotos(e.target.checked)
                setAutoSavePhotos(e.target.checked)
              }}
            />
            <span>Save photos automatically</span>
          </label>
          <label className="switch-row">
            <input
              type="checkbox"
              checked={autoBig}
              onChange={(e) => {
                setAutoBig(e.target.checked)
                setAutoSaveBig(e.target.checked)
              }}
            />
            <span>Save videos and documents automatically (they can be big; otherwise tap to download)</span>
          </label>
        </div>

        <div className="settings-card">
          <h2 className="section-title flush">Data saver</h2>
          <label className="switch-row">
            <input type="checkbox" checked={saver} onChange={(e) => setDataSaver(e.target.checked)} />
            <span>Use less data</span>
          </label>
          <p className="muted">
            Nothing downloads by itself (tap to get photos, videos, files and audio), photos you send are made smaller, voice notes use less data,
            and chats refresh a little slower. Calls and message sending work as normal.
          </p>
        </div>
      </Acc>

      <Acc id="calls" title="Call recordings" open={openId} onToggle={toggle}>
        <div className="settings-card">
          <h2 className="section-title flush">Call recordings</h2>
          <p className="muted">When you record a call as host, it is saved in your Audio tab in this format.</p>
          {([
            ['opus', 'Opus – smallest file (.webm). Plays in Chrome, VLC and most Android players.'],
            ['aac', 'AAC – small and plays on iPhone and Android (.m4a).'],
            ['mp3', 'MP3 – plays anywhere, best for sharing (.mp3, a bit bigger).'],
          ] as [RecFormat, string][]).map(([f, text]) => (
            <label key={f} className="switch-row">
              <input type="radio" name="recfmt" checked={recFmt === f} disabled={!recOk[f]} onChange={() => setRecFormat(f)} />
              <span>
                <strong>{LABEL[f]}</strong> {recOk[f] ? text.slice(text.indexOf('–') + 2) : 'Not available on this phone.'}
              </span>
            </label>
          ))}
          <p className="muted">On a computer, the host can also tap Screen during a call to record the screen and the call together as a video saved to Downloads.</p>
        </div>
      </Acc>

      <Acc id="look" title="Appearance" open={openId} onToggle={toggle}>
        <div className="settings-card">
          <h2 className="section-title flush">Appearance</h2>
          <div className="chips" role="radiogroup" aria-label="Appearance">
            {OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={theme === o.id}
                className={`chip${theme === o.id ? ' on' : ''}`}
                onClick={() => {
                  setTheme(o.id)
                  applyTheme(o.id)
                }}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </Acc>

      {!isNative() && (
        <div className="settings-card app-card">
          <h2 className="section-title flush">Kinspirit website</h2>
          <p className="muted small">Not seeing the newest screens? Tap below to get the latest version of Kinspirit. Your chats stay safe.</p>
          <button
            type="button"
            className="btn btn-quiet"
            disabled={webCheck === 'checking'}
            onClick={() => {
              setWebCheck('checking')
              void newerVersionLive().then((newer) => {
                if (newer) return refreshToLatest()
                setWebCheck(newer === false ? 'current' : 'failed')
              })
            }}
          >
            {webCheck === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>
          {(webCheck === 'current' || webCheck === 'failed') && (
            <p className="muted small" role="status">
              {webCheck === 'current' ? 'You have the latest version.' : 'Could not check. Check your connection and try again.'}{' '}
              <button type="button" className="link-btn" onClick={() => void refreshToLatest()}>
                Reload anyway
              </button>
            </p>
          )}
        </div>
      )}
      {!isNative() && (
        <div className="settings-card app-card">
          <h2 className="section-title flush">Kinspirit Android app</h2>
          <p className="muted small">Calls and notifications work better in the app. Come back here any time to get the newest version.</p>
          <a className="btn" href={LATEST_APK_URL} download>
            Download the Android app
          </a>
          <p className="muted small">
            {/Android/i.test(navigator.userAgent)
              ? 'When it has downloaded, open the file to install. If Android asks, allow installs from this source.'
              : 'The app is for Android phones. Open Kinspirit on your Android phone to install it.'}
          </p>
        </div>
      )}

      <div className="settings-card">
        <button
          type="button"
          className="btn btn-quiet"
          disabled={out}
          onClick={() => {
            setOut(true)
            onLogout()
          }}
        >
          {out ? 'Logging out…' : 'Log out'}
        </button>
      </div>
      {isAndroid() && (
        <div className="settings-card">
          <button type="button" className="btn btn-quiet" onClick={() => window.dispatchEvent(new Event(CHECK_UPDATE_EVENT))}>
            Check for updates
          </button>
        </div>
      )}
      <p className="muted small center" aria-label="App version">
        App version {version ? `${version} · ` : ''}
        {typeof __BUILD_TIME__ === 'string' ? new Date(__BUILD_TIME__).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}
      </p>
    </section>
  )
}
