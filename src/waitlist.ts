// The public waitlist: anyone can join without an account. Names and emails land in the "waitlist" table; only admins can read them.
import { ApiError, db } from './supabase'

export type Device = 'android' | 'iphone' | 'both' | 'other'
export type WaitForm = { name: string; email: string; phone: string; country: string; device: Device }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** A message to show under the form, or '' when it is fine to send. */
export function waitlistProblem(f: WaitForm): string {
  if (f.name.trim().length < 2) return 'Please enter your name.'
  if (!EMAIL_RE.test(f.email.trim())) return 'That email address does not look right.'
  return ''
}

export type JoinResult = 'ok' | 'already'

export async function joinWaitlist(f: WaitForm, source?: string): Promise<JoinResult> {
  const bad = waitlistProblem(f)
  if (bad) throw new ApiError('bad_form', bad)
  try {
    return await db.rpcPublic<JoinResult>('join_waitlist', {
      p_name: f.name.trim(),
      p_email: f.email.trim().toLowerCase(),
      p_phone: f.phone.trim() || null,
      p_country: f.country.trim() || null,
      p_device: f.device,
      p_source: source ?? null,
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) throw e
    if (e instanceof ApiError && (e.code === 'bad_name' || e.code === 'bad_email')) throw new ApiError('bad_form', 'Please check your name and email.')
    throw e
  }
}

/** How many people are waiting, or null when we should not show it (still small, or the server did not answer). */
export async function waitlistCount(): Promise<number | null> {
  try {
    const n = await db.rpcPublic<number>('waitlist_count', {})
    return typeof n === 'number' && n >= 25 ? n : null
  } catch {
    return null
  }
}

export const isWaitlistPath = (path: string) => /^\/(waitlist|join)\/?$/i.test(path)
export const waitlistLink = (origin: string) => `${origin}/waitlist`
