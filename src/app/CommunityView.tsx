import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  addCommunityMembers,
  ApiError,
  createCommunityGroup,
  groupShortName,
  joinCommunityGroup,
  deleteCommunity,
  leaveCommunity,
  removeCommunityMember,
  setCommunityRole,
  communityDetails,
  type Person,
  type CommunityInfo,
  type WorkspaceMember,
} from '../api'
import { openGroup } from '../openChat'
import { PatternLayer } from '../PatternLayer'
import { canManage, canRemove, canSetRole, ROLE_LABEL } from '../workspace'
import { Avatar } from './Avatar'
import { ContactPicker } from './ContactPicker'
import { BackIcon, DotsIcon, PlusIcon } from './icons'
import { ProfileView } from './ProfileView'

type Sheet = { kind: 'member'; m: WorkspaceMember } | { kind: 'add' } | { kind: 'channel' } | { kind: 'leave' } | { kind: 'delete' }


/** One workspace: its channels, its people, and (for admins) the tools to manage them. */
export function CommunityView({ id, onBack, onGone }: { id: string; onBack: () => void; onGone: () => void }) {
  const [info, setInfo] = useState<CommunityInfo | null>(null)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [cname, setCname] = useState('')
  const [profile, setProfile] = useState<Person | null>(null)

  const load = useCallback(async () => {
    try {
      setInfo(await communityDetails(id))
      setError('')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this community.')
    }
  }, [id])
  useEffect(() => {
    void load()
  }, [load])

  const act = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true)
    try {
      await fn()
      setSheet(null)
      setPicked(new Set())
      setCname('')
      after?.()
      if (!after) await load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work. Check your internet and try again.')
      setSheet(null)
    } finally {
      setBusy(false)
    }
  }

  const mine = info?.my_role ?? 'member'
  const manage = canManage(info?.my_role)

  return createPortal(
    <div className="chat page ws-page">
      <PatternLayer />
      <header className="chat-top">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="chat-name">{info?.name ?? 'Community'}</span>
      </header>
      <div className="page-body">
        <div className="tab">
          <div className="settings-card group-head">
            <Avatar src={null} name={info?.name ?? '?'} size={76} group />
            <p className="group-title">{info?.name ?? ' '}</p>
            <p className="muted">{info ? `${info.members.length} ${info.members.length === 1 ? 'person' : 'people'} · you are ${ROLE_LABEL[mine].toLowerCase()}` : ' '}</p>
          </div>

          {error && <p className="error center">{error}</p>}

          {info?.description && <p className="group-about center">{info.description}</p>}
          <h2 className="section-title">Groups</h2>
          <ul className="rows">
            {info?.groups.map((g) => (
              <li key={g.id} className="row person">
                <button type="button" className="row-hit" disabled={!g.joined} onClick={() => openGroup(g.id, g.title)}>
                  <Avatar src={g.cover_url} name={g.title} group />
                  <span className="row-main">
                    <span className="row-name">{g.kind === 'announcements' ? 'Announcements' : groupShortName(g.title)}</span>
                    <span className="row-bottom">
                      <span className="row-preview">
                        {g.kind === 'announcements' ? 'Only admins post' : 'Open to everyone in the community'} · {g.members} {g.members === 1 ? 'person' : 'people'}
                      </span>
                    </span>
                  </span>
                </button>
                {!g.joined && (
                  <button type="button" className="mini-btn" disabled={busy} onClick={() => void act(() => joinCommunityGroup(id, g.id))}>
                    Join
                  </button>
                )}
              </li>
            ))}
          </ul>
          {manage && (
            <button type="button" className="row add-row" onClick={() => setSheet({ kind: 'channel' })}>
              <span className="track-art" aria-hidden="true">
                <PlusIcon />
              </span>
              <span className="row-name">New group</span>
            </button>
          )}

          <h2 className="section-title">People</h2>
          {manage && (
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
          <ul className="rows">
            {info?.members.map((m) => (
              <li key={m.id} className="row person">
                <button
                  type="button"
                  className="row-hit"
                  aria-label={`View @${m.username}'s profile`}
                  onClick={() => setProfile({ id: m.id, username: m.username, avatar_url: m.avatar_url })}
                >
                  <Avatar src={m.avatar_url} name={m.username} />
                  <span className="row-main">
                    <span className="row-name">@{m.username}</span>
                  </span>
                  {m.role !== 'member' && <span className="role">{ROLE_LABEL[m.role]}</span>}
                </button>
                {(canRemove(mine, m.role) || canSetRole(mine, m.role)) && (
                  <button type="button" className="icon-btn" aria-label={`Options for ${m.username}`} onClick={() => setSheet({ kind: 'member', m })}>
                    <DotsIcon />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <div className="settings-card">
            {mine === 'owner' ? (
              <button type="button" className="btn btn-quiet danger-btn" onClick={() => setSheet({ kind: 'delete' })}>
                Delete community
              </button>
            ) : (
              <button type="button" className="btn btn-quiet danger-btn" onClick={() => setSheet({ kind: 'leave' })}>
                Leave community
              </button>
            )}
          </div>
        </div>
      </div>

      {sheet && (
        <div className="sheet-wrap" onClick={() => !busy && setSheet(null)}>
          <div className="sheet tall" role="dialog" onClick={(e) => e.stopPropagation()}>
            {sheet.kind === 'member' && (
              <>
                <p className="sheet-title">@{sheet.m.username}</p>
                {canSetRole(mine, sheet.m.role) && (
                  <button type="button" className="menu-item" disabled={busy} onClick={() => void act(() => setCommunityRole(id, sheet.m.id, sheet.m.role !== 'admin'))}>
                    {sheet.m.role === 'admin' ? 'Remove as admin' : 'Make admin'}
                  </button>
                )}
                {canRemove(mine, sheet.m.role) && (
                  <button type="button" className="menu-item danger" disabled={busy} onClick={() => void act(() => removeCommunityMember(id, sheet.m.id))}>
                    Remove from community
                  </button>
                )}
              </>
            )}
            {sheet.kind === 'channel' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const t = cname.trim()
                  if (t) void act(() => createCommunityGroup(id, t))
                }}
              >
                <p className="sheet-title">New group</p>
                <p className="muted">Community members can see it and join if they want to.</p>
                <input className="sheet-input" autoFocus aria-label="Group name" maxLength={30} placeholder="e.g. Youth" value={cname} onChange={(e) => setCname(e.target.value)} />
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn" disabled={!cname.trim() || busy}>
                    Create
                  </button>
                </div>
              </form>
            )}
            {sheet.kind === 'add' && (
              <>
                <p className="sheet-title">Add people</p>
                <p className="muted">They join the community and its Announcements group. They choose which other groups to join.</p>
                <div className="sheet-list">
                  <ContactPicker
                    selected={picked}
                    exclude={new Set((info?.members ?? []).map((m) => m.id))}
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
                  <button type="button" className="btn" disabled={picked.size === 0 || busy} onClick={() => void act(() => addCommunityMembers(id, [...picked]))}>
                    {busy ? 'Adding…' : `Add ${picked.size || ''}`.trim()}
                  </button>
                </div>
              </>
            )}
            {sheet.kind === 'leave' && (
              <>
                <p className="sheet-title">Leave “{info?.name}”?</p>
                <p className="muted">You will leave all of its groups.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void act(() => leaveCommunity(id), onGone)}>
                    Leave
                  </button>
                </div>
              </>
            )}
            {sheet.kind === 'delete' && (
              <>
                <p className="sheet-title">Delete “{info?.name}”?</p>
                <p className="muted">The community is removed. Its groups stay as ordinary group chats for the people in them.</p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-quiet" onClick={() => setSheet(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void act(() => deleteCommunity(id), onGone)}>
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {profile && <ProfileView person={profile} onClose={() => setProfile(null)} />}
    </div>,
    document.body,
  )
}
