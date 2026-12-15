// Counts call minutes for the admin "LiveKit minutes" meter.
// LiveKit Cloud calls this address whenever someone leaves a call (Settings > Webhooks in the LiveKit dashboard).
// Verify JWT must be OFF for this function: LiveKit signs each request with your LiveKit API secret, and we check that here.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const enc = new TextEncoder()
const b64urlToBytes = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}
const bytesToB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))

async function verify(authHeader: string, body: string, key: string, secret: string): Promise<boolean> {
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const hmac = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify('HMAC', hmac, b64urlToBytes(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`))
  if (!ok) return false
  let claims: Record<string, unknown>
  try {
    claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])))
  } catch {
    return false
  }
  const now = Date.now() / 1000
  if (claims.iss !== key) return false
  if (typeof claims.exp === 'number' && claims.exp < now - 60) return false
  if (typeof claims.nbf === 'number' && claims.nbf > now + 60) return false
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(body)))
  return claims.sha256 === bytesToB64(digest)
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
// Only real app users count towards the plan's participant minutes (not recorders, SIP phones or agents).
const COUNTED_KINDS = new Set([undefined, null, 0, 'STANDARD'])

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')
  const key = Deno.env.get('LIVEKIT_API_KEY')
  const secret = Deno.env.get('LIVEKIT_API_SECRET')
  if (!key || !secret) return new Response('not configured', { status: 500 })
  const body = await req.text()
  const auth = req.headers.get('Authorization') ?? req.headers.get('authorization') ?? ''
  if (!(await verify(auth, body, key, secret).catch(() => false))) return new Response('bad signature', { status: 401 })

  let ev: Record<string, any>
  try {
    ev = JSON.parse(body)
  } catch {
    return new Response('bad body', { status: 400 })
  }
  if (ev.event !== 'participant_left') return new Response('ignored')
  const p = ev.participant ?? {}
  if (!COUNTED_KINDS.has(p.kind)) return new Response('ignored')

  const leftAt = num(ev.createdAt ?? ev.created_at) // seconds
  const joinedMs = num(p.joinedAtMs ?? p.joined_at_ms)
  const joinedAt = joinedMs ? joinedMs / 1000 : num(p.joinedAt ?? p.joined_at)
  if (!leftAt || !joinedAt || leftAt < joinedAt) return new Response('no times')
  const seconds = Math.min(Math.round(leftAt - joinedAt), 24 * 3600)
  const day = new Date(leftAt * 1000).toISOString().slice(0, 10)

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { error } = await sb.rpc('livekit_record', { p_event_id: String(ev.id ?? `${p.sid}-${leftAt}`), p_seconds: seconds, p_day: day })
  if (error) {
    console.error('livekit_record failed', error.message)
    return new Response('db error', { status: 500 })
  }
  return new Response('ok')
})
