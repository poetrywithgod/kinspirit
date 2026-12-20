// Counts call minutes for the admin "Agora minutes" meter.
// Agora calls this address when someone joins or leaves a call (Agora console > Notifications, see README-STEP-97.txt).
// Turn OFF "Enforce JWT verification" for this function: Agora signs each request with your Notifications secret, and we check that here.
// Secret needed: AGORA_WEBHOOK_SECRET (the signing secret shown in the Agora Notifications settings).
import { createClient } from 'npm:@supabase/supabase-js@2'

const enc = new TextEncoder()
const hexToBytes = (h: string): Uint8Array | null => {
  if (!/^[0-9a-f]+$/i.test(h) || h.length % 2 !== 0) return null
  return Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)))
}

/** True when `sig` (hex) is the HMAC of the raw body made with our secret. */
async function signed(hash: 'SHA-256' | 'SHA-1', secret: string, body: string, sig: string | null): Promise<boolean> {
  const bytes = sig ? hexToBytes(sig.trim()) : null
  if (!bytes) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, bytes, enc.encode(body))
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

// 104 / 106 / 108: a host, an audience member or a user left the channel. Our calls use the communication mode (108).
const LEAVE_EVENTS = new Set([104, 106, 108])
const MAX_SECONDS = 24 * 3600

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true })
  const secret = Deno.env.get('AGORA_WEBHOOK_SECRET')
  if (!secret) return json({ error: 'not configured' }, 500)
  const body = await req.text()
  const ok =
    (await signed('SHA-256', secret, body, req.headers.get('Agora-Signature-V2')).catch(() => false)) ||
    (await signed('SHA-1', secret, body, req.headers.get('Agora-Signature')).catch(() => false))
  if (!ok) return json({ error: 'bad signature' }, 401)

  let ev: Record<string, any>
  try {
    ev = JSON.parse(body)
  } catch {
    return json({ error: 'bad body' }, 400)
  }
  // Agora's own "is this address alive" check and every event we do not count: answer 200 so it is not retried.
  if (!LEAVE_EVENTS.has(num(ev.eventType))) return json({ ok: true, ignored: true })
  if (ev.productId !== undefined && num(ev.productId) !== 1) return json({ ok: true, ignored: true })
  const p = ev.payload ?? {}
  // Only Kinspirit calls (channels are named kin-<chat id>).
  if (typeof p.channelName !== 'string' || !p.channelName.startsWith('kin-')) return json({ ok: true, ignored: true })

  // Time the person (or their screen connection) was in the call. Agora gives this in seconds.
  // If a number is impossibly large for seconds (more than 24 hours) it can only be milliseconds.
  let seconds = num(p.duration)
  if (seconds > MAX_SECONDS) seconds = seconds / 1000
  seconds = Math.min(Math.max(Math.round(seconds), 0), MAX_SECONDS)

  const whenSec = num(p.ts) || num(ev.notifyMs) / 1000 || Date.now() / 1000
  const day = new Date(whenSec * 1000).toISOString().slice(0, 10)
  // Agora may send the same event more than once; the same id is counted once.
  const id = String(ev.noticeId ?? `${ev.sid ?? ''}-${p.uid ?? ''}-${p.clientSeq ?? ''}-${whenSec}`)

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  // The database function keeps its old name (livekit_record) so nothing already saved has to move.
  const { error } = await sb.rpc('livekit_record', { p_event_id: id, p_seconds: seconds, p_day: day })
  if (error) {
    console.error('livekit_record failed', error.message)
    return json({ error: 'db error' }, 500)
  }
  return json({ ok: true })
})
