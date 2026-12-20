// Kinspirit calls: gives people a pass into an Agora call and runs host controls.
// Secrets needed (Edge Functions -> Secrets): AGORA_APP_ID, AGORA_APP_CERTIFICATE, AGORA_CUSTOMER_ID, AGORA_CUSTOMER_SECRET.
// (The last two are the "RESTful API" Customer ID and Secret from the Agora console.)
// Turn OFF "Enforce JWT verification" for this function: it checks the signed-in user itself below.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { RtcRole, RtcTokenBuilder } from 'npm:agora-token@2.0.7'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const MAX_PEOPLE = 150
const TOKEN_SECONDS = 6 * 3600
const LOCK_MAX_AGE_MS = 12 * 3600 * 1000
const BAN_SECONDS = 300 // someone removed by a host cannot come back for 5 minutes
const END_BAN_SECONDS = 60 // after "end call for everyone", people still connected are kicked and cannot slip back in for a minute
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---- BEGIN uid (must stay identical to src/callIds.ts; tests/callIds.test.ts checks it) ----
function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
const rtcUidOf = (id: string): number => ((fnv1a(id.toLowerCase()) % 1073741823) + 1) * 2
const screenUidOf = (id: string): number => rtcUidOf(id) + 1
// ---- END uid ----

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const app = Deno.env.get('AGORA_APP_ID')
    const cert = Deno.env.get('AGORA_APP_CERTIFICATE')
    const custId = Deno.env.get('AGORA_CUSTOMER_ID')
    const custSecret = Deno.env.get('AGORA_CUSTOMER_SECRET')
    if (!app || !cert || !custId || !custSecret) return json({ error: 'Calls are not set up on the server yet.' }, 500)

    // Who is asking?
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: u } = await sb.auth.getUser()
    if (!u?.user) return json({ error: 'Please log in again.' }, 401)
    const me = u.user.id

    const body = await req.json().catch(() => ({}))
    const action = String(body.action ?? '')
    const cid = String(body.cid ?? '')
    if (!UUID_RE.test(cid)) return json({ error: 'You are not part of this chat.' }, 403)

    // Are they in this chat, and are they a host (group admin / meeting host)?
    const { data: info, error: infoErr } = await sb.rpc('call_info', { cid })
    if (infoErr || !info?.[0]) return json({ error: 'You are not part of this chat.' }, 403)
    const role: 'host' | 'member' = info[0].role === 'host' ? 'host' : 'member'
    const username: string = info[0].username

    const channel = `kin-${cid}`
    const basic = 'Basic ' + btoa(`${custId}:${custSecret}`)
    const rest = (path: string, init?: RequestInit) =>
      fetch(`https://api.agora.io${path}`, { ...init, headers: { Authorization: basic, 'Content-Type': 'application/json' } })

    /** Every connection in the call: people (even numbers) and screen shares (odd numbers). null = could not ask. */
    const connections = async (): Promise<number[] | null> => {
      try {
        const r = await rest(`/dev/v1/channel/user/${app}/${encodeURIComponent(channel)}`)
        if (!r.ok) {
          console.error('agora channel user list failed', r.status)
          return null
        }
        const d = await r.json()
        if (!d?.data?.channel_exist) return []
        const users: unknown[] = Array.isArray(d.data.users) ? d.data.users : []
        return users.map(Number).filter((n) => Number.isFinite(n))
      } catch (e) {
        console.error('agora channel user list error', e)
        return null
      }
    }
    /** The people now in the call (screen connections do not count). null = could not ask. */
    const people = async (): Promise<number[] | null> => {
      const all = await connections()
      return all === null ? null : all.filter((n) => n % 2 === 0)
    }
    /** Throws one connection out of the call and stops it joining again for `seconds`. */
    const kick = async (uid: number, seconds: number): Promise<boolean> => {
      const r = await rest('/dev/v1/kicking-rule', {
        method: 'POST',
        body: JSON.stringify({ appid: app, cname: channel, uid, time_in_seconds: seconds, privileges: ['join_channel'] }),
      }).catch(() => null)
      if (!r || !r.ok) console.error('agora kick failed', uid, r?.status)
      return !!r && r.ok
    }

    // The service key is used only for the host list and the lock memory, never for anything the caller chooses.
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    const hostsOf = async (): Promise<string[]> => {
      const out = new Set<string>()
      if (role === 'host') out.add(me)
      try {
        const { data: mt } = await admin.from('meetings').select('host_id').eq('id', cid).maybeSingle()
        if (mt?.host_id) out.add(mt.host_id as string)
        const { data: c } = await admin.from('conversations').select('kind').eq('id', cid).maybeSingle()
        if (c?.kind === 'group') {
          const { data: ad } = await admin.from('conversation_members').select('user_id').eq('conversation_id', cid).eq('role', 'admin')
          for (const r of ad ?? []) out.add(r.user_id as string)
        }
      } catch (e) {
        console.error('host list failed', e)
      }
      return [...out]
    }

    const readLock = async (active: boolean): Promise<boolean> => {
      try {
        const { data } = await admin.from('call_locks').select('locked, updated_at').eq('cid', cid).maybeSingle()
        if (!data?.locked) return false
        const fresh = Date.now() - new Date(data.updated_at as string).getTime() < LOCK_MAX_AGE_MS
        if (active && fresh) return true
        await admin.from('call_locks').upsert({ cid, locked: false, updated_at: new Date().toISOString() }) // an empty or old call starts unlocked
        return false
      } catch {
        return false // table not created yet
      }
    }
    const writeLock = async (locked: boolean) => {
      const { error } = await admin.from('call_locks').upsert({ cid, locked, updated_at: new Date().toISOString() })
      if (error) console.error('call_locks write failed', error.message)
    }

    if (action === 'status') {
      const list = (await people()) ?? []
      return json({ active: list.length > 0, count: list.length })
    }

    if (action === 'join') {
      const list = await people()
      const myUid = rtcUidOf(me)
      if (list && list.length >= MAX_PEOPLE && !list.includes(myUid)) return json({ error: 'This call is full.' }, 403)
      const locked = await readLock(list === null ? true : list.length > 0)
      const token = RtcTokenBuilder.buildTokenWithRtm2(
        app, cert, channel, myUid, RtcRole.PUBLISHER,
        TOKEN_SECONDS, TOKEN_SECONDS, TOKEN_SECONDS, TOKEN_SECONDS, TOKEN_SECONDS,
        me, TOKEN_SECONDS,
      )
      return json({ app, channel, uid: myUid, token, me, name: username, role, locked, hosts: await hostsOf() })
    }

    if (action === 'screen') {
      if (role !== 'host' && (await readLock(true))) return json({ error: 'The host has locked sharing for now.' }, 403)
      const uid = screenUidOf(me)
      const token = RtcTokenBuilder.buildTokenWithUid(app, cert, channel, uid, RtcRole.PUBLISHER, TOKEN_SECONDS, TOKEN_SECONDS)
      return json({ app, channel, uid, token })
    }

    // Everything below is for hosts only.
    if (role !== 'host') return json({ error: 'Only hosts can do that.' }, 403)

    // Muting is done by the people's own phones (they obey a host's message); the server only says who may ask.
    if (action === 'mute_all') return json({ ok: true })

    if (action === 'lock_all' || action === 'unlock_all') {
      await writeLock(action === 'lock_all')
      return json({ ok: true })
    }

    if (action === 'mute' || action === 'remove') {
      const who = String(body.identity ?? '')
      if (!UUID_RE.test(who) || who === me) return json({ error: `Choose someone else to ${action}.` }, 400)
      if (action === 'mute') return json({ ok: true })
      // Remove: stop them joining for a few minutes (both their call connection and their screen connection).
      const done = await Promise.all([rtcUidOf(who), screenUidOf(who)].map((uid) => kick(uid, BAN_SECONDS)))
      if (done.includes(false)) return json({ error: 'Could not remove them. Try again.' }, 502)
      return json({ ok: true })
    }

    // End the call for everyone. The host's own app has already told everybody's app to hang up;
    // this removes whoever is still connected (asleep, app frozen, old version) so they stop using minutes.
    if (action === 'end') {
      await writeLock(false) // the next call starts unlocked
      const all = await connections()
      if (all === null) return json({ error: 'Could not end the call. Try again.' }, 502)
      const mine = new Set([rtcUidOf(me), screenUidOf(me)])
      const others = all.filter((u) => !mine.has(u))
      let failed = 0
      // A few at a time, with a short pause, so Agora's rate limit is not hit in a big call.
      for (let i = 0; i < others.length; i += 5) {
        const ok = await Promise.all(others.slice(i, i + 5).map((u) => kick(u, END_BAN_SECONDS)))
        failed += ok.filter((x) => !x).length
        if (i + 5 < others.length) await new Promise((r) => setTimeout(r, 500))
      }
      if (failed) return json({ error: `${failed} connection${failed === 1 ? '' : 's'} could not be removed. Try again.` }, 502)
      return json({ ok: true, removed: others.length })
    }

    return json({ error: 'Unknown action.' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: 'Something went wrong with the call. Try again.' }, 500)
  }
})
