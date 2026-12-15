// The admin side: reports queue, warn / suspend / ban, lookups and numbers. Every call is checked again on the server.
import { ApiError, db, functions } from './supabase'

export type AdminRole = 'owner' | 'moderator'
export type Standing = 'ok' | 'suspended' | 'banned'
export type AdminAct = 'warn' | 'suspend' | 'ban' | 'lift' | 'dismiss'

/** What the person themselves sees. */
export type MyStatus = { state: 'ok' | 'warned' | 'suspended' | 'banned'; reason?: string; until?: string; id?: string }

export type AdminReport = {
  id: string
  created_at: string
  status: 'open' | 'dismissed' | 'actioned'
  reason: string
  note: string | null
  handled_at: string | null
  reporter: { id: string; username: string }
  reported: { id: string; username: string; avatar_url: string | null; joined: string; state: Standing; open_reports: number; past_actions: number }
  message: { id: string; kind: string; body: string; created_at: string; deleted: boolean; by: string | null; by_reported: boolean } | null
  chat: { id: string; kind: string; title: string | null } | null
}
export type AdminStats = { users: number; new_7d: number; active_24h: number; messages_24h: number; groups: number; open_reports: number; suspended: number; banned: number }
export type AdminHit = { id: string; username: string; joined: string; state: Standing; open_reports: number }
export type AdminUsersPage = { total: number; rows: AdminHit[] }
export type WaitRow = { id: string; name: string; email: string; phone: string | null; country: string | null; device: 'android' | 'iphone' | 'both' | 'other'; at: string }
export type AdminWaitlist = { total: number; android: number; iphone: number; last_7d: number; rows: WaitRow[] }
export type LivekitUsage = { limit: number; used: number; tracked: number; left: number; since: string | null; resets_on: string; days: { day: string; minutes: number; joins: number }[] }
export type HistoryItem = { kind: 'warning' | 'suspension' | 'ban' | 'lifted'; reason: string; until: string | null; at: string; by: string | null }
export type AdminUser = {
  id: string
  username: string
  avatar_url: string | null
  joined: string
  bio: string | null
  state: Standing
  is_admin: boolean
  reports_against: number
  reports_open: number
  reports_filed: number
  groups: number
  history: HistoryItem[]
  recent_reports: { reason: string; status: string; at: string }[]
}
export type LogEntry = { kind: HistoryItem['kind'] | 'dismissed'; reason: string | null; until: string | null; at: string; user: string; by: string | null }

export const SUSPEND_CHOICES = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
  { hours: 720, label: '30 days' },
]

export const KIND_LABEL: Record<LogEntry['kind'], string> = { warning: 'Warned', suspension: 'Suspended', ban: 'Banned', lifted: 'Restored', dismissed: 'Report dismissed' }

/** Which actions this admin may take on a person who is in this standing. Moderators cannot ban or lift. */
export function actionsFor(role: AdminRole, state: Standing, hasReport: boolean): AdminAct[] {
  const out: AdminAct[] = []
  if (hasReport) out.push('dismiss')
  if (state !== 'banned') out.push('warn', 'suspend')
  if (role === 'owner') {
    if (state !== 'banned') out.push('ban')
    if (state !== 'ok') out.push('lift')
  }
  return out
}

export const ACT_LABEL: Record<AdminAct, string> = { warn: 'Warn', suspend: 'Suspend', ban: 'Ban', lift: 'Restore account', dismiss: 'Dismiss report' }

/** "until 12 Dec, 14:30" for a time in the future. */
export const untilText = (iso?: string | null): string => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const notReady = (e: unknown): never => {
  if (e instanceof ApiError && (e.code === 'calls_not_ready' || e.code === 'calls_unreachable')) {
    throw new ApiError('admin_not_ready', 'The admin function is not set up yet. Add "admin-action" under Edge Functions in Supabase (JWT check off).')
  }
  throw e
}

/** Am I an admin? Never throws: before the database update is run, or when offline, the answer is no. */
export async function adminRole(): Promise<AdminRole | null> {
  try {
    const r = await db.rpc<string | null>('admin_role', {})
    return r === 'owner' || r === 'moderator' ? r : null
  } catch {
    return null
  }
}

/** My own standing: fine, warned, suspended or banned. A failure counts as fine, so a bad connection never locks anyone out. */
export async function myStatus(): Promise<MyStatus> {
  try {
    const s = await db.rpc<MyStatus>('my_status', {})
    return s && ['ok', 'warned', 'suspended', 'banned'].includes(s.state) ? s : { state: 'ok' }
  } catch {
    return { state: 'ok' }
  }
}
export const ackWarning = (id: string) => db.rpc<unknown>('ack_warning', { wid: id }).then(() => undefined)

export const adminStats = () => db.rpc<AdminStats>('admin_stats', {})
export const adminReports = (status: AdminReport['status'] = 'open', before?: string) => db.rpc<AdminReport[]>('admin_reports', { p_status: status, lim: 30, before: before ?? null })
export const adminFindUsers = (q: string) => db.rpc<AdminHit[]>('admin_find_users', { q })
export const adminUser = (uid: string) => db.rpc<AdminUser | null>('admin_user', { uid })
export const adminLog = () => db.rpc<LogEntry[]>('admin_log', { lim: 60 })

/** Does the action, writes the log, and blocks or unblocks their login. Returns a warning if the login block failed. */
export async function adminAct(a: { act: AdminAct; target?: string; reason?: string; hours?: number; rid?: string }): Promise<{ warning?: string }> {
  try {
    const r = await functions.invoke<{ ok: boolean; warning?: string }>('admin-action', { ...a })
    return { warning: r.warning }
  } catch (e) {
    return notReady(e)
  }
}

export const USERS_PAGE = 50
/** Everyone on Kinspirit, newest first. With a word, only names containing it. */
export const adminListUsers = (q: string, offset: number) => db.rpc<AdminUsersPage>('admin_list_users', { p_q: q.trim() || null, p_limit: USERS_PAGE, p_offset: offset })
export const adminWaitlist = (offset = 0) => db.rpc<AdminWaitlist>('admin_waitlist', { p_limit: 50, p_offset: offset })
export const adminLivekit = () => db.rpc<LivekitUsage>('admin_livekit_usage', {})
export const adminLivekitSet = (limit: number, usedSoFar: number | null) => db.rpc<null>('admin_livekit_set', { p_limit: limit, p_used_so_far: usedSoFar })

/** "1,234 min" style text, and the share of the plan used (0 to 100). */
export const minutesText = (n: number) => `${Math.round(n).toLocaleString()} min`
export const percentUsed = (u: Pick<LivekitUsage, 'used' | 'limit'>) => (u.limit > 0 ? Math.min(100, Math.round((u.used / u.limit) * 100)) : 0)
/** Whole days from today (UTC) until the plan resets. */
export const daysUntil = (iso: string, now = new Date()) => {
  const d = Date.parse(iso + 'T00:00:00Z')
  return Math.max(0, Math.ceil((d - now.getTime()) / 86400000))
}
