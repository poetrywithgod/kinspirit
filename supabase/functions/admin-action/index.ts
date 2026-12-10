// Kinspirit admin actions: warn, suspend, ban, lift, dismiss.
// The database function "admin_apply" does the real checking (is this person an admin? is the action allowed?)
// and writes the log. This function then blocks (or unblocks) the person's LOGIN, which needs the server key.
// Turn OFF "Enforce JWT verification" for this function: it checks the signed-in user itself below.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const MESSAGES: [string, string][] = [
  ['not_admin', 'You are not an admin.'],
  ['owner_only', 'Only the owner can ban someone or lift a ban.'],
  ['target_is_admin', 'You cannot act on an admin.'],
  ['reason_needed', 'Please write a reason (at least 3 letters).'],
  ['bad_hours', 'Choose a suspension of 1 hour to 30 days.'],
  ['bad_target', 'That person was not found, or it is you.'],
  ['bad_action', 'That action is not known.'],
]
const friendly = (m: string) => MESSAGES.find(([k]) => m.includes(k))?.[1] ?? 'That did not work. Try again.'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const sb = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: u } = await sb.auth.getUser()
    if (!u?.user) return json({ error: 'Please log in again.' }, 401)

    const b = (await req.json().catch(() => ({}))) as { target?: string; act?: string; reason?: string; hours?: number; rid?: string }
    // Runs as the signed-in person, so the database decides whether they may do this.
    const { data, error } = await sb.rpc('admin_apply', {
      target: b.target ?? null,
      act: String(b.act ?? ''),
      reason: b.reason ?? null,
      hours: b.hours ?? null,
      rid: b.rid ?? null,
    })
    if (error) return json({ error: friendly(error.message) }, 400)

    let warning: string | undefined
    if (data?.auth && b.target) {
      const svc = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
      const duration = data.auth === 'ban' ? '876000h' : data.auth === 'suspend' ? `${Number(data.hours)}h` : 'none'
      const { error: e2 } = await svc.auth.admin.updateUserById(b.target, { ban_duration: duration })
      if (e2) warning = `Recorded, but their login could not be blocked (${e2.message}). They still cannot post.`
    }
    return json({ ok: true, ...(warning ? { warning } : {}) })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
