import { useCallback, useEffect, useState } from 'react'
import {
  ApiError,
  addGroupMembers,
  groupHistory,
  groupInfo,
  setGroupCover,
  setGroupDescription,
  groupInviteGet,
  groupInviteMake,
  groupInviteOff,
  groupMembers,
  groupRules,
  setGroupRules,
  type GroupRules,
  joinRequestsFor,
  reviewJoinRequest,
  type JoinRequest,
  leaveGroup,
  myId,
  removeGroupMember,
  renameGroup,
  setGroupAdmin,
  type GroupMember,
  type Message,
  type Person,
  usernamesFor,
} from '../api'
import { PatternLayer } from '../PatternLayer'
import { PhotoCropper } from '../PhotoCropper'
import { dotOf, presenceText, useGroupOnline, usePresence } from '../presence'
import { Avatar } from './Avatar'
import type { ChatTarget } from './ChatsTab'
import { ContactPicker } from './ContactPicker'
import { BackIcon, DotsIcon, ImageIcon, PlusIcon } from './icons'
import { shortWhen } from '../time'
import { copyGroupLink, groupLink, shareGroup } from '../invite'
import { QrSheet } from './QrSheet'
import { ProfileView } from './ProfileView'
import { ChatMedia } from './ChatMedia'

type Sheet =
  | { kind: 'member'; m: GroupMember }
  | { kind: 'rename' }
  | { kind: 'about' }
  | { kind: 'leave' }
  | { kind: 'add' }
  | { kind: 'reset' }
  | { kind: 'linkoff' }
  | null

export function GroupInfo({
  chat,
  onBack,
  onLeft,
  onRenamed,
  onPhoto,
}: {
  chat: ChatTarget
  onBack: () => void
  onLeft: () => void
  onRenamed: (title: string) => void
  onPhoto?: (url: string | null) => void
}) {
  const me = myId()
  const [members, setMembers] = useState<GroupMember[] | null>(null)
  const [profile, setProfile] = useState<Person | null>(null)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState<Sheet>(null)
  const [qrOpen, setQrOpen] = useState(false)
  const [title, setTitle] = useState(chat.name)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [requests, setRequests] = useState<JoinRequest[]>([])
  const [rules, setRules] = useState<GroupRules | null>(null)
  const [history, setHistory] = useState<{ m: Message; who: string }[] | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  // The invite link (admins only): undefined = still loading, null = none yet.
  const [link, setLink] = useState<string | null | undefined>(undefined)
  const [linkNote, setLinkNote] = useState('')
  const [about, setAbout] = useState<string | null>(null)
  const presence = usePresence((members ?? []).map((m) => m.id))
  const groupOn = useGroupOnline(chat.id)
  const [cover, setCover] = useState<string | null>(chat.avatar ?? null)
  const [draft, setDraft] = useState('')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [showMedia, setShowMedia] = useState(false)

  useEffect(() => {
    groupInfo(chat.id)
      .then((g) => {
        setAbout(g?.description ?? null)
        setCover(g?.cover_url ?? null)
      })
      .catch(() => {})
  }, [chat.id])

  const openHistory = async () => {
    if (showHistory) return setShowHistory(false)
    setShowHistory(true)
    try {
      const rows = await groupHistory(chat.id)
      const names = new Map((members ?? []).map((x) => [x.id, x.username]))
      const missing = rows.map((r) => r.sender_id).filter((id) => !names.has(id))
      if (missing.length > 0) (await usernamesFor(missing)).forEach((u, id) => names.set(id, u))
      setHistory(rows.map((m) => ({ m, who: m.sender_id === me ? 'You' : `@${names.get(m.sender_id) ?? 'someone'}` })))
    } catch {
      setHistory([])
    }
  }

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')

  const load = useCallback(async () => {
    try {
      setMembers(await groupMembers(chat.id))
      setRequests(await joinRequestsFor(chat.id).catch(() => []))
      setRules(await groupRules(chat.id).catch(() => null))
      setError('')
    } catch (e) {
      fail(e)
    }
  }, [chat.id])

  useEffect(() => {
    void load()
  }, [load])

  const iAmAdmin = members?.find((m) => m.id === me)?.role === 'admin'
  // The general group has its own approval, so it gets no link.
  const canLink = iAmAdmin && chat.name !== 'Kinspirit General'
  useEffect(() => {
    if (!canLink) return
    groupInviteGet(chat.id)
      .then(setLink)
      .catch(() => setLink(null))
  }, [canLink, chat.id])
  const flash = (t: string) => {
    setLinkNote(t)
    setTimeout(() => setLinkNote(''), 2500)
  }

  const act = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true)
    try {
      await fn()
      setSheet(null)
      after?.()
      await load()
    } catch (e) {
      fail(e)
      setSheet(null)
    } finally {
      setBusy(false)
    }
  }

  if (showMedia) return <ChatMedia chatId={chat.id} title={chat.name} onBack={() => setShowMedia(false)} />

  return (
    <div className="chat page">
      <PatternLayer />
      <header className="chat-top">
        <button type="button" className="icon-btn" aria-label="Back to the chat" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="chat-name">Group info</span>
      </header>
      <div className="page-body">
        <div className="tab">
          <div className="settings-card group-head">
            <Avatar src={cover} name={chat.name} size={96} group />
            <p className="group-title">{chat.name}</p>
            <p className="muted">{members ? `${members.length} ${members.length === 1 ? 'member' : 'members'}${groupOn ? ` · ${groupOn.online} online` : ''}` : ' '}</p>
            {iAmAdmin && (
              <button
                type="button"
                className="mini-btn"
                onClick={() => {
                  setTitle(chat.name)
                  setSheet({ kind: 'rename' })
                }}
              >
                Rename
              </button>
            )}
            {about && <p className="group-about">{about}</p>}
            {iAmAdmin && (
              <div className="group-tools">
                <label className="mini-btn">
                  {cover ? 'Change photo' : 'Add photo'}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      setCropFile(e.target.files?.[0] ?? null)
                      e.target.value = ''
                    }}
                  />
                </label>
                {cover && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() =>
                      void act(async () => {
                        await setGroupCover(chat.id, null)
                        setCover(null)
                      }, () => onPhoto?.(null))
                    }
                  >
                    Remove photo
                  </button>
                )}
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    setDraft(about ?? '')
                    setSheet({ kind: 'about' })
                  }}
                >
                  {about ? 'Edit description' : 'Add description'}
                </button>
              </div>
            )}
          </div>

          {error && <p className="error center">{error}</p>}

          <button type="button" className="row add-row" onClick={() => setShowMedia(true)}>
            <span className="track-art" aria-hidden="true">
              <ImageIcon />
            </span>
            <span className="row-name">Media, links and docs</span>
          </button>

          {(iAmAdmin || !rules?.only_admins_add) && (
          <button
            type="button"
            className="row add-row"
            onClick={() => {
              setPicked(new Set())
              setSheet({ kind: 'add' })
            }}
          >
            <span className="track-art" aria-hidden="true">
              <PlusIcon />
            </span>
            <span className="row-name">Add people</span>
          </button>
          )}

          {rules && (
            <div className="settings-card">
              <h2 className="section-title flush">Group rules</h2>
              {iAmAdmin ? (
                <>
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      checked={rules.only_admins_send}
                      disabled={busy}
                      onChange={(e) => void act(() => setGroupRules(chat.id, e.target.checked, rules.only_admins_add))}
                    />
                    <span>
                      <strong>Only admins can send messages</strong>
                      <span className="muted" style={{ display: 'block' }}>Everyone else can read, but not write.</span>
                    </span>
                  </label>
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      checked={rules.only_admins_add}
                      disabled={busy}
                      onChange={(e) => void act(() => setGroupRules(chat.id, rules.only_admins_send, e.target.checked))}
                    />
                    <span>
                      <strong>Only admins can add people</strong>
                      <span className="muted" style={{ display: 'block' }}>Members cannot add their friends.</span>
                    </span>
                  </label>
                </>
              ) : (
                <ul className="muted delete-list">
                  <li>{rules.only_admins_send ? 'Only admins can send messages.' : 'Everyone can send messages.'}</li>
                  <li>{rules.only_admins_add ? 'Only admins can add people.' : 'Everyone can add people.'}</li>
                </ul>
              )}
            </div>
          )}

          {iAmAdmin && requests.length > 0 && (
            <>
              <h2 className="section-title">Waiting to join ({requests.length})</h2>
              <ul className="rows">
                {requests.map((r) => (
                  <li key={r.user_id} className="row person">
                    <Avatar src={r.avatar_url} name={r.username} />
                    <span className="row-main">
                      <span className="row-name">@{r.username}</span>
                    </span>
                    <button type="button" className="mini-btn" disabled={busy} onClick={() => void act(() => reviewJoinRequest(chat.id, r.user_id, true))}>
                      Approve
                    </button>
                    <button type="button" className="mini-btn" disabled={busy} onClick={() => void act(() => reviewJoinRequest(chat.id, r.user_id, false))}>
                      Decline
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {canLink && (
            <>
              <h2 className="section-title">Invite link</h2>
              <div className="settings-card">
                {link === undefined && <p className="muted center">Loading…</p>}
                {link === null && (
                  <>
                    <p className="muted">Anyone with the link can join this group, even if they do not have Kinspirit yet. They make an account first. Only admins can see the link.</p>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void act(async () => setLink(await groupInviteMake(chat.id)))}
                    >
                      Create invite link
                    </button>
                  </>
                )}
                {link && (
                  <>
                    <input className="sheet-input link-box" readOnly aria-label="Group invite link" value={groupLink(link)} onFocus={(e) => e.currentTarget.select()} />
                    <div className="sheet-actions">
                      <button type="button" className="btn btn-quiet" onClick={() => void copyGroupLink(link).then((ok) => flash(ok ? 'Link copied.' : 'Could not copy. Press and hold the link to copy it.'))}>
                        Copy
                      </button>
                      <button type="button" className="btn" onClick={() => void shareGroup(chat.name, link).then((r) => r === 'copied' && flash('Link copied.'))}>
                        Share
                      </button>
                    </div>
                    {linkNote && <p className="notice" role="status">{linkNote}</p>}
                    <button type="button" className="btn btn-quiet qr-open" onClick={() => setQrOpen(true)}>
                      Show QR code
                    </button>
                    {qrOpen && (
                      <QrSheet title={chat.name} caption="Scan to join this group on Kinspirit" link={groupLink(link)} photo={cover} onClose={() => setQrOpen(false)} />
                    )}
                    <div className="sheet-actions">
                      <button type="button" className="mini-btn" onClick={() => setSheet({ kind: 'reset' })}>
                        New link
                      </button>
                      <button type="button" className="mini-btn" onClick={() => setSheet({ kind: 'linkoff' })}>
                        Turn off
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          <h2 className="section-title">Members</h2>
          {members === null && !error && <p className="muted center">Loading…</p>}
          <ul className="rows">
            {(members ?? []).map((m) => (
              <li key={m.id} className="row person">
                <button
                  type="button"
                  className="row-hit"
                  aria-label={`View @${m.username}'s profile`}
                  onClick={() => setProfile({ id: m.id, username: m.username, avatar_url: m.avatar_url })}
                >
                  <Avatar src={m.avatar_url} name={m.username} presence={dotOf(presence.get(m.id))} />
                  <span className="row-main">
                    <span className="row-name">@{m.username}{m.id === me ? ' (you)' : ''}</span>
                    {presence.get(m.id) && <span className="row-preview">{presenceText(presence.get(m.id)?.state, presence.get(m.id)?.last_seen)}</span>}
                  </span>
                  {m.role === 'admin' && <span className="role">Admin</span>}
                </button>
                {iAmAdmin && m.id !== me && (
                  <button type="button" className="icon-btn" aria-label={`Options for ${m.username}`} onClick={() => setSheet({ kind: 'member', m })}>
                    <DotsIcon />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <h2 className="section-title">History</h2>
          <div className="settings-card">
            <button type="button" className="btn btn-quiet" aria-expanded={showHistory} onClick={() => void openHistory()}>
              {showHistory ? 'Hide group history' : 'Show group history'}
            </button>
            {showHistory && history === null && <p className="muted center">Loading…</p>}
            {showHistory && history?.length === 0 && <p className="muted center">Nothing yet. Adds, removals, renames and people leaving will show here.</p>}
            {showHistory && history && history.length > 0 && (
              <ul className="history-list">
                {history.map(({ m, who }) => (
                  <li key={m.id}>
                    <span>
                      {who} {m.body}
                    </span>
                    <time dateTime={m.created_at}>{shortWhen(m.created_at)}</time>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="settings-card">
            <button type="button" className="btn btn-quiet danger-btn" onClick={() => setSheet({ kind: 'leave' })}>
              Leave group
            </button>
          </div>
        </div>
      </div>

      {sheet && (
        <div className="sheet-wrap" onClick={() => !busy && setSheet(null)}>
          <div className="sheet tall" role="dialog" onClick={(e) => e.stopPropagation()}>
            {sheet.kind === 'member' && (
              <>
                <p className="sheet-title">@{sheet.m.username}</p>
                <button
                  type="button"
                  className="menu-item"
                  disabled={busy}
                  onClick={() => void act(() => setGroupAdmin(chat.id, sheet.m.id, sheet.m.role !== 'admin'))}
                >
                  {sheet.m.role === 'admin' ? 'Remove as admin' : 'Make admin'}
                </button>
                <button
                  type="button"
                  className="menu-item danger"
                  disabled={busy}
                  onClick={() => void act(() => removeGroupMember(chat.id, sheet.m.id))}
                >
                  Remove from group
                </button>
              </>
            )}
            {sheet.kind === 'about' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const t = draft.trim()
                  void act(async () => {
                    await setGroupDescription(chat.id, t)
                    setAbout(t || null)
                  })
                }}
              >
                <p className="sheet-title">Group description</p>
                <textarea className="sheet-input" autoFocus rows={4} aria-label="Group description" maxLength={500} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <p className="muted char-count">{draft.length}/500</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn" disabled={busy}>
                    Save
                  </button>
                </div>
              </form>
            )}
            {sheet.kind === 'rename' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const t = title.trim()
                  if (t) void act(() => renameGroup(chat.id, t), () => onRenamed(t))
                }}
              >
                <p className="sheet-title">Rename group</p>
                <input className="sheet-input" autoFocus aria-label="Group name" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn" disabled={!title.trim() || busy}>
                    Save
                  </button>
                </div>
              </form>
            )}
            {sheet.kind === 'reset' && (
              <>
                <p className="sheet-title">Make a new link?</p>
                <p className="muted">The old link stops working. People already in the group stay.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void act(async () => setLink(await groupInviteMake(chat.id, true)))}>
                    New link
                  </button>
                </div>
              </>
            )}
            {sheet.kind === 'linkoff' && (
              <>
                <p className="sheet-title">Turn off the invite link?</p>
                <p className="muted">The link stops working. You can make a new one any time.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await groupInviteOff(chat.id)
                        setLink(null)
                      })
                    }
                  >
                    Turn off
                  </button>
                </div>
              </>
            )}
            {sheet.kind === 'leave' && (
              <>
                <p className="sheet-title">Leave “{chat.name}”?</p>
                <p className="muted">You will stop getting its messages.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void act(() => leaveGroup(chat.id), onLeft)}>
                    Leave
                  </button>
                </div>
              </>
            )}
            {sheet.kind === 'add' && (
              <>
                <p className="sheet-title">Add people</p>
                <div className="sheet-scroll">
                  <ContactPicker
                    selected={picked}
                    exclude={new Set((members ?? []).map((m) => m.id))}
                    onToggle={(p: Person) =>
                      setPicked((cur) => {
                        const n = new Set(cur)
                        if (n.has(p.id)) n.delete(p.id)
                        else n.add(p.id)
                        return n
                      })
                    }
                  />
                </div>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={picked.size === 0 || busy}
                    onClick={() => void act(() => addGroupMembers(chat.id, [...picked]))}
                  >
                    {busy ? 'Adding…' : `Add ${picked.size || ''}`.trim()}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {profile && <ProfileView person={profile} onClose={() => setProfile(null)} />}
      {cropFile && (
        <PhotoCropper
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onDone={(photo) => {
            setCropFile(null)
            void act(async () => {
              const url = await setGroupCover(chat.id, photo)
              setCover(url)
              onPhoto?.(url)
            })
          }}
        />
      )}
    </div>
  )
}
