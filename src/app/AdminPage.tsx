import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api'
import {
  ACT_LABEL,
  KIND_LABEL,
  SUSPEND_CHOICES,
  actionsFor,
  adminAct,
  adminFindUsers,
  adminLog,
  adminReports,
  adminStats,
  adminUser,
  untilText,
  type AdminAct,
  type AdminHit,
  type AdminReport,
  type AdminRole,
  type AdminStats,
  type AdminUser,
  type LogEntry,
  type Standing,
} from '../admin'
import { shortWhen } from '../time'
import { Avatar } from './Avatar'
import { BackIcon } from './icons'
import { PatternLayer } from '../PatternLayer'

type Tab = 'reports' | 'users' | 'numbers' | 'log'
const TABS: { id: Tab; label: string }[] = [
  { id: 'reports', label: 'Reports' },
  { id: 'users', label: 'Users' },
  { id: 'numbers', label: 'Numbers' },
  { id: 'log', label: 'Log' },
]
const msgOf = (e: unknown) => (e instanceof ApiError && e.message ? e.message : 'Could not load. Check your internet and try again.')

/** What an admin is about to do to someone. `report` is set when it comes from the reports queue. */
type Pending = { target: { id: string; username: string; state: Standing }; report?: AdminReport }

export function AdminPage({ role, onBack }: { role: AdminRole; onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('reports')
  const [pending, setPending] = useState<Pending | null>(null)
  const [who, setWho] = useState<string | null>(null)
  const [version, setVersion] = useState(0) // bumped after an action so the lists reload
  const [flash, setFlash] = useState('')

  const done = (note: string) => {
    setPending(null)
    setWho(null)
    setFlash(note)
    setVersion((v) => v + 1)
  }

  return (
    <div className="admin-shell">
      <PatternLayer />
      <header className="chat-top">
        <button type="button" className="icon-btn" aria-label="Back to settings" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="chat-name">Admin</span>
        <span className="admin-role">{role === 'owner' ? 'Owner' : 'Moderator'}</span>
      </header>
      <div className="mg-tabs" role="tablist" aria-label="Admin sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`mg-tab${tab === t.id ? ' on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="page-body">
        <div className="tab">
          {flash && (
            <p className="notice" role="status">
              {flash}
            </p>
          )}
          {tab === 'reports' && <ReportsList key={version} onAct={(p) => setPending(p)} onOpenUser={setWho} />}
          {tab === 'users' && <UsersTab key={version} onOpenUser={setWho} />}
          {tab === 'numbers' && <Numbers key={version} />}
          {tab === 'log' && <LogList key={version} />}
        </div>
      </div>
      {who && !pending && (
        <UserSheet
          id={who}
          role={role}
          onClose={() => setWho(null)}
          onAct={(u) => setPending({ target: { id: u.id, username: u.username, state: u.state } })}
        />
      )}
      {pending && <ActionSheet role={role} pending={pending} onClose={() => setPending(null)} onDone={done} />}
    </div>
  )
}

const STATE_TAG: Record<Standing, string> = { ok: '', suspended: 'Suspended', banned: 'Banned' }

function StateTag({ state }: { state: Standing }) {
  return state === 'ok' ? null : <span className={`admin-tag ${state}`}>{STATE_TAG[state]}</span>
}

function ReportsList({ onAct, onOpenUser }: { onAct: (p: Pending) => void; onOpenUser: (id: string) => void }) {
  const [status, setStatus] = useState<AdminReport['status']>('open')
  const [rows, setRows] = useState<AdminReport[]>([])
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const run = useRef(0)

  const load = useCallback(async (s: AdminReport['status'], before?: string) => {
    const mine = ++run.current
    setLoading(true)
    setErr('')
    try {
      const got = await adminReports(s, before)
      if (mine !== run.current) return
      setRows((cur) => (before ? [...cur, ...got] : got))
      setMore(got.length >= 30)
    } catch (e) {
      if (mine === run.current) setErr(msgOf(e))
    }
    if (mine === run.current) setLoading(false)
  }, [])

  useEffect(() => {
    void load(status)
  }, [load, status])

  return (
    <>
      <div className="chips" role="group" aria-label="Show reports">
        {(['open', 'actioned', 'dismissed'] as const).map((s) => (
          <button key={s} type="button" className={`chip${status === s ? ' on' : ''}`} onClick={() => setStatus(s)}>
            {s === 'open' ? 'Open' : s === 'actioned' ? 'Acted on' : 'Dismissed'}
          </button>
        ))}
      </div>
      {err && <p className="error center">{err}</p>}
      {loading && rows.length === 0 && <p className="muted center">Loading…</p>}
      {!loading && !err && rows.length === 0 && <p className="muted center">{status === 'open' ? 'No open reports. All clear.' : 'Nothing here yet.'}</p>}
      <ul className="admin-list">
        {rows.map((r) => (
          <li key={r.id} className="admin-card">
            <div className="admin-row">
              <Avatar src={r.reported.avatar_url} name={r.reported.username} size={40} />
              <div className="admin-grow">
                <button type="button" className="admin-name" onClick={() => onOpenUser(r.reported.id)}>
                  @{r.reported.username}
                </button>
                <StateTag state={r.reported.state} />
                <p className="muted admin-sub">
                  Reported by @{r.reporter.username} · {shortWhen(r.created_at)}
                </p>
              </div>
            </div>
            <p className="admin-reason">
              <strong>Reason:</strong> {r.reason}
            </p>
            {r.message && (
              <blockquote className="admin-quote">
                {r.message.deleted ? <em>This message was deleted.</em> : r.message.kind === 'text' ? r.message.body : <em>[{r.message.kind}]</em>}
                <cite>
                  {r.message.by_reported ? 'Sent by the reported person' : r.message.by ? `Sent by @${r.message.by}` : ''}
                  {r.chat ? ` · ${r.chat.kind === 'direct' ? 'private chat' : (r.chat.title ?? 'group')}` : ''}
                </cite>
              </blockquote>
            )}
            <p className="muted admin-sub">
              {r.reported.open_reports} open report{r.reported.open_reports === 1 ? '' : 's'} · {r.reported.past_actions} earlier action{r.reported.past_actions === 1 ? '' : 's'}
            </p>
            {r.status === 'open' ? (
              <button type="button" className="btn admin-act" onClick={() => onAct({ target: { id: r.reported.id, username: r.reported.username, state: r.reported.state }, report: r })}>
                Take action
              </button>
            ) : (
              <p className="muted admin-sub">
                {r.status === 'actioned' ? 'Acted on' : 'Dismissed'} {r.handled_at ? shortWhen(r.handled_at) : ''}
                {r.note ? ` — ${r.note}` : ''}
              </p>
            )}
          </li>
        ))}
      </ul>
      {more && (
        <button type="button" className="btn btn-quiet wide" disabled={loading} onClick={() => void load(status, rows[rows.length - 1]?.created_at)}>
          {loading ? 'Loading…' : 'Show older'}
        </button>
      )}
    </>
  )
}

function UsersTab({ onOpenUser }: { onOpenUser: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<AdminHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const search = async () => {
    const term = q.trim()
    if (term.length < 2 || busy) return
    setBusy(true)
    setErr('')
    try {
      setHits(await adminFindUsers(term))
    } catch (e) {
      setErr(msgOf(e))
    }
    setBusy(false)
  }

  return (
    <>
      <form
        className="admin-search"
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <input className="sheet-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by username" aria-label="Search by username" autoCapitalize="none" autoCorrect="off" />
        <button type="submit" className="btn" disabled={busy || q.trim().length < 2}>
          {busy ? '…' : 'Search'}
        </button>
      </form>
      {err && <p className="error center">{err}</p>}
      {hits && hits.length === 0 && <p className="muted center">No one found.</p>}
      <ul className="admin-list">
        {(hits ?? []).map((h) => (
          <li key={h.id}>
            <button type="button" className="admin-card admin-hit" onClick={() => onOpenUser(h.id)}>
              <span className="admin-name">@{h.username}</span>
              <StateTag state={h.state} />
              <span className="muted admin-sub">
                Joined {shortWhen(h.joined)}
                {h.open_reports ? ` · ${h.open_reports} open report${h.open_reports === 1 ? '' : 's'}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function Numbers() {
  const [s, setS] = useState<AdminStats | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    adminStats()
      .then((v) => !dead && setS(v))
      .catch((e) => !dead && setErr(msgOf(e)))
    return () => {
      dead = true
    }
  }, [])
  if (err) return <p className="error center">{err}</p>
  if (!s) return <p className="muted center">Loading…</p>
  const tiles: [string, number][] = [
    ['People', s.users],
    ['New this week', s.new_7d],
    ['Active today', s.active_24h],
    ['Messages today', s.messages_24h],
    ['Groups', s.groups],
    ['Open reports', s.open_reports],
    ['Suspended', s.suspended],
    ['Banned', s.banned],
  ]
  return (
    <div className="admin-tiles">
      {tiles.map(([label, n]) => (
        <div key={label} className="admin-tile">
          <strong>{n.toLocaleString()}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  )
}

function LogList() {
  const [rows, setRows] = useState<LogEntry[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    adminLog()
      .then((v) => !dead && setRows(v))
      .catch((e) => !dead && setErr(msgOf(e)))
    return () => {
      dead = true
    }
  }, [])
  if (err) return <p className="error center">{err}</p>
  if (!rows) return <p className="muted center">Loading…</p>
  if (rows.length === 0) return <p className="muted center">No actions yet.</p>
  return (
    <ul className="admin-list">
      {rows.map((r, i) => (
        <li key={`${r.at}-${i}`} className="admin-card">
          <p className="admin-reason">
            <strong>{KIND_LABEL[r.kind] ?? r.kind}</strong> @{r.user}
            {r.until ? ` · until ${untilText(r.until)}` : ''}
          </p>
          {r.reason && <p className="muted admin-sub">“{r.reason}”</p>}
          <p className="muted admin-sub">
            By @{r.by ?? 'unknown'} · {shortWhen(r.at)}
          </p>
        </li>
      ))}
    </ul>
  )
}

function UserSheet({ id, role, onClose, onAct }: { id: string; role: AdminRole; onClose: () => void; onAct: (u: AdminUser) => void }) {
  const [u, setU] = useState<AdminUser | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    adminUser(id)
      .then((v) => {
        if (dead) return
        if (v) setU(v)
        else setErr('That person was not found.')
      })
      .catch((e) => !dead && setErr(msgOf(e)))
    return () => {
      dead = true
    }
  }, [id])

  const can = u && !u.is_admin ? actionsFor(role, u.state, false) : []
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet admin-sheet" role="dialog" aria-label="Person details" onClick={(e) => e.stopPropagation()}>
        {err && <p className="error center">{err}</p>}
        {!u && !err && <p className="muted center">Loading…</p>}
        {u && (
          <>
            <div className="admin-row">
              <Avatar src={u.avatar_url} name={u.username} size={56} />
              <div className="admin-grow">
                <h2 className="sheet-title flush">@{u.username}</h2>
                <StateTag state={u.state} />
                {u.is_admin && <span className="admin-tag">Admin</span>}
                <p className="muted admin-sub">Joined {shortWhen(u.joined)}</p>
              </div>
            </div>
            {u.bio && <p className="admin-quote plain">{u.bio}</p>}
            <p className="muted admin-sub">
              {u.reports_against} report{u.reports_against === 1 ? '' : 's'} against ({u.reports_open} open) · {u.reports_filed} filed · in {u.groups} group{u.groups === 1 ? '' : 's'}
            </p>
            {u.history.length > 0 && (
              <>
                <h3 className="admin-h">History</h3>
                <ul className="admin-hist">
                  {u.history.map((h, i) => (
                    <li key={`${h.at}-${i}`}>
                      <strong>{KIND_LABEL[h.kind] ?? h.kind}</strong> {shortWhen(h.at)}
                      {h.until ? ` · until ${untilText(h.until)}` : ''} — {h.reason}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {u.recent_reports.length > 0 && (
              <>
                <h3 className="admin-h">Recent reports</h3>
                <ul className="admin-hist">
                  {u.recent_reports.map((r, i) => (
                    <li key={`${r.at}-${i}`}>
                      {shortWhen(r.at)} · {r.status} — {r.reason}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {can.length > 0 ? (
              <button type="button" className="btn admin-act" onClick={() => onAct(u)}>
                Take action
              </button>
            ) : (
              <p className="muted admin-sub">{u.is_admin ? 'Admins cannot be acted on here.' : 'You cannot act on this account.'}</p>
            )}
            <button type="button" className="btn btn-quiet wide" onClick={onClose}>
              Close
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function ActionSheet({ role, pending, onClose, onDone }: { role: AdminRole; pending: Pending; onClose: () => void; onDone: (note: string) => void }) {
  const { target, report } = pending
  const options = actionsFor(role, target.state, !!report)
  const [act, setAct] = useState<AdminAct | null>(options.find((a) => a !== 'dismiss') ?? options[0] ?? null)
  const [hours, setHours] = useState(SUSPEND_CHOICES[0].hours)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const needsReason = act !== null && act !== 'dismiss'
  const ready = act !== null && (!needsReason || reason.trim().length >= 3)

  const go = async () => {
    if (!act || !ready || busy) return
    setBusy(true)
    setErr('')
    try {
      const r = await adminAct({ act, target: target.id, reason: reason.trim(), hours: act === 'suspend' ? hours : undefined, rid: report?.id })
      onDone(r.warning ?? `${ACT_LABEL[act]} done for @${target.username}.`)
    } catch (e) {
      setErr(e instanceof ApiError && e.message ? e.message : 'That did not work. Try again.')
      setBusy(false)
    }
  }

  return (
    <div className="sheet-wrap" onClick={busy ? undefined : onClose}>
      <div className="sheet admin-sheet" role="dialog" aria-label={`Action for @${target.username}`} onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet-title flush">@{target.username}</h2>
        <div className="chips" role="group" aria-label="Action">
          {options.map((a) => (
            <button key={a} type="button" className={`chip${act === a ? ' on' : ''}${a === 'ban' ? ' danger' : ''}`} onClick={() => setAct(a)}>
              {ACT_LABEL[a]}
            </button>
          ))}
        </div>
        {act === 'warn' && <p className="muted admin-sub">They see your reason the next time they open the app and must tap OK.</p>}
        {act === 'suspend' && (
          <>
            <p className="muted admin-sub">They cannot log in or send anything until the time is up.</p>
            <div className="chips" role="group" aria-label="How long">
              {SUSPEND_CHOICES.map((c) => (
                <button key={c.hours} type="button" className={`chip${hours === c.hours ? ' on' : ''}`} onClick={() => setHours(c.hours)}>
                  {c.label}
                </button>
              ))}
            </div>
          </>
        )}
        {act === 'ban' && <p className="muted admin-sub">They cannot log in, join calls or send anything. Only an owner can undo this.</p>}
        {act === 'lift' && <p className="muted admin-sub">Their account works again straight away.</p>}
        {act === 'dismiss' && <p className="muted admin-sub">Closes this report with no action against them.</p>}
        <textarea
          className="admin-reason-box"
          rows={3}
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={act === 'dismiss' ? 'Why? (kept in the log)' : 'Reason (they will see this)'}
          aria-label="Reason"
        />
        {needsReason && <p className="muted admin-sub">At least 3 letters.</p>}
        {err && <p className="error center">{err}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`btn${act === 'ban' ? ' delete-confirm' : ''}`} disabled={!ready || busy} onClick={() => void go()}>
            {busy ? 'Working…' : act ? ACT_LABEL[act] : 'Choose'}
          </button>
        </div>
      </div>
    </div>
  )
}
