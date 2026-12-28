// Kinspirit push notifications.
//  1. The database calls this after every new message (header x-push-secret must equal PUSH_SECRET).
//  2. The app's "Send me a test notification" button calls it with the person's login (body {"test": true}).
// Secrets (Edge Functions -> Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. mailto:you@example.com), PUSH_SECRET.
// Android app (Firebase FCM): also FIREBASE_SERVICE_ACCOUNT (the whole service-account JSON file pasted as one secret).
// Turn OFF "Verify JWT" for this function: it does its own checks below.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } })


// ---- Android app: Firebase Cloud Messaging (HTTP v1). Tokens are stored in push_subscriptions as endpoint "fcm:<token>". ----
let fcmCache: { token: string; exp: number } | null = null
const b64url = (b: ArrayBuffer | string) => {
  const u = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b)
  let t = ''
  for (const x of u) t += String.fromCharCode(x)
  return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
async function fcmAuth(): Promise<{ token: string; project: string }> {
  const raw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT')
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT secret is not set.')
  const sa = JSON.parse(raw)
  if (fcmCache && fcmCache.exp > Date.now() + 60000) return { token: fcmCache.token, project: sa.project_id }
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const der = Uint8Array.from(atob(String(sa.private_key).replace(/-----[A-Z ]+-----/g, '').replace(/\s/g, '')), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`))
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64url(sig)}` }),
  })
  const j = await r.json()
  if (!j.access_token) throw new Error('Google refused the service account: ' + JSON.stringify(j).slice(0, 160))
  fcmCache = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return { token: j.access_token, project: sa.project_id }
}
async function sendFcm(token: string, payload: string, urgent: boolean, newApp: boolean) {
  const { token: at, project } = await fcmAuth()
  const d = JSON.parse(payload) as Record<string, unknown>
  const data: Record<string, string> = {}
  for (const [k, v] of Object.entries(d)) if (v !== undefined && v !== null && k !== 'title' && k !== 'body') data[k] = String(v)
  const call = data.call === 'true'
  data.title = String(d.title ?? 'Kinspirit')
  data.body = String(d.body ?? '')
  // New app ("fcm2"): data-only, the app builds the notification (sender's picture + Kinspirit badge + sound).
  // Older app ("fcm"): a ready-made notification, which is all that version can show while it is closed.
  const message = newApp
    ? { token, data, android: { priority: 'HIGH', ttl: urgent ? '45s' : '86400s', collapse_key: data.mention ? undefined : data.cid || undefined } }
    : {
        token,
        notification: { title: data.title, body: data.body },
        data,
        android: {
          priority: 'HIGH',
          ttl: urgent ? '45s' : '86400s',
          collapse_key: data.mention ? undefined : data.cid || undefined,
          notification: { channel_id: call ? 'kin_calls' : 'kin_messages', sound: call ? 'kin_ring.wav' : 'kin_message.wav', default_vibrate_timings: true },
        },
      }
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  })
  if (!r.ok) {
    const t = await r.text()
    const e = new Error(t.slice(0, 300)) as Error & { statusCode?: number }
    e.statusCode = r.status === 404 || t.includes('UNREGISTERED') ? 404 : r.status
    throw e
  }
}

type Sub = { endpoint: string; p256dh: string; auth: string }

async function sendAll(sb: ReturnType<typeof createClient>, subs: Sub[], payload: string, urgent: boolean) {
  const failed: { status: number | null; message: string }[] = []
  let sent = 0
  await Promise.all(
    subs.map(async (s) => {
      try {
        if (s.endpoint.startsWith('fcm:')) await sendFcm(s.endpoint.slice(4), payload, urgent, s.p256dh === 'fcm2')
        else
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload,
            { TTL: urgent ? 45 : 86400, urgency: urgent ? 'high' : 'normal' },
          )
        sent++
        console.log('push sent', s.endpoint.startsWith('fcm:') ? 'android-app' : 'web')
      } catch (e) {
        const err = e as { statusCode?: number; body?: string; message?: string }
        console.error('push failed', s.endpoint.startsWith('fcm:') ? 'android-app' : 'web', err.statusCode, err.body ?? err.message)
        failed.push({ status: err.statusCode ?? null, message: String(err.body ?? err.message ?? '').slice(0, 200) })
        // Gone (404/410), or a web subscription made with an old VAPID key (401/403): it can never work again, so forget it.
        if (err.statusCode === 404 || err.statusCode === 410 || (!s.endpoint.startsWith('fcm:') && (err.statusCode === 401 || err.statusCode === 403))) await sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
      }
    }),
  )
  return { sent, failed }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json().catch(() => ({}))
    const isTest = body?.test === true
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    const pub = Deno.env.get('VAPID_PUBLIC_KEY')?.trim()
    const priv = Deno.env.get('VAPID_PRIVATE_KEY')?.trim()
    if (!pub || !priv) return json({ ok: false, step: 'vapid-missing', message: 'VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is not set.' }, 500)
    try {
      webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')?.trim() || 'mailto:admin@kinspirit.app', pub, priv)
    } catch (e) {
      return json({ ok: false, step: 'vapid-invalid', message: String((e as Error).message) }, 500)
    }

    // ---- Test: send a notification to the person who asked ----
    if (isTest) {
      const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
      const { data: u } = await sb.auth.getUser(token)
      if (!u?.user) return json({ ok: false, step: 'not-signed-in', message: 'Please log in again.' }, 401)
      const { data: subs, error } = await sb.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', u.user.id)
      if (error) return json({ ok: false, step: 'database', message: error.message }, 500)
      if (!subs?.length) return json({ ok: false, step: 'no-device', message: 'No device is registered for you.' })
      const r = await sendAll(sb, subs, JSON.stringify({ title: 'Kinspirit', body: 'Notifications are working 🎉', test: true }), false)
      return json({ ok: r.sent > 0, step: 'sent', devices: subs.length, ...r })
    }

    // ---- New message: sent by the database ----
    const secret = Deno.env.get('PUSH_SECRET')
    if (!secret || req.headers.get('x-push-secret') !== secret) return json({ ok: false, step: 'secret', message: 'wrong secret' }, 401)

    // ---- Someone added a person as a contact: tell that person (sent by the database) ----
    if (body.kind === 'contact_added') {
      const [{ data: who }, { data: subs }] = await Promise.all([
        sb.from('profiles').select('username, avatar_url').eq('id', body.owner).maybeSingle(),
        sb.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', body.contact_id),
      ])
      if (!who) return json({ ok: true, step: 'skip' })
      if (!subs?.length) return json({ ok: true, step: 'no-devices' })
      const payload = JSON.stringify({ title: 'New contact', body: `@${who.username} added you on Kinspirit`, contacts: true, icon: who.avatar_url ?? '' })
      const r = await sendAll(sb, subs, payload, false)
      return json({ ok: true, step: 'sent', devices: subs.length, ...r })
    }

    // ---- Meeting invitation or reminder: sent by the database ----
    if (body.kind === 'meeting_invite' || body.kind === 'meeting_reminder') {
      const { data: mt } = await sb
        .from('meetings')
        .select('id, title, starts_at, host_id, cancelled_at')
        .eq('id', body.meeting_id)
        .maybeSingle()
      if (!mt || mt.cancelled_at) return json({ ok: true, step: 'skip' })
      const [{ data: host }, { data: inv }, { data: blockers }] = await Promise.all([
        sb.from('profiles').select('username, avatar_url').eq('id', mt.host_id).maybeSingle(),
        sb.from('meeting_invites').select('user_id').eq('meeting_id', mt.id),
        sb.from('blocks').select('blocker').eq('blocked', mt.host_id),
      ])
      const blocked = new Set((blockers ?? []).map((b) => b.blocker))
      const ids = (inv ?? []).map((x) => x.user_id).filter((id) => !blocked.has(id))
      if (body.kind === 'meeting_reminder') ids.push(mt.host_id)
      if (!ids.length) return json({ ok: true, step: 'nobody' })
      const { data: subs } = await sb.from('push_subscriptions').select('endpoint, p256dh, auth').in('user_id', ids)
      if (!subs?.length) return json({ ok: true, step: 'no-devices' })
      const mins = Math.max(0, Math.round((new Date(mt.starts_at).getTime() - Date.now()) / 60000))
      // Everyone is in a different time zone, so say how far away it is instead of a clock time.
      const away = (m: number) => (m < 1 ? 'now' : m < 60 ? `in ${m} min` : m < 2880 ? `in ${Math.round(m / 60)} h` : `on ${new Date(mt.starts_at).toISOString().slice(0, 10)}`)
      const payload = JSON.stringify({
        title: body.kind === 'meeting_invite' ? `@${host?.username ?? 'Someone'} invited you to a meeting` : `Meeting starting ${away(mins)}`,
        body: body.kind === 'meeting_invite' ? `${mt.title} · starts ${away(mins)}` : mt.title,
        meeting: mt.id,
        icon: host?.avatar_url ?? '',
      })
      const r = await sendAll(sb, subs, payload, body.kind === 'meeting_reminder')
      return json({ ok: true, step: 'sent', devices: subs.length, ...r })
    }

    const { data: m, error: mErr } = await sb
      .from('messages')
      .select('id, conversation_id, sender_id, kind, body, file_name, deleted_at')
      .eq('id', body.message_id)
      .maybeSingle()
    if (mErr) {
      console.error('message lookup failed', mErr.message)
      return json({ ok: false, step: 'database', message: mErr.message }, 500)
    }
    if (!m || m.deleted_at) return json({ ok: true, step: 'skip' })

    const [{ data: convo }, { data: sender }, { data: members }, { data: blockers }] = await Promise.all([
      sb.from('conversations').select('kind, title').eq('id', m.conversation_id).maybeSingle(),
      sb.from('profiles').select('username, avatar_url').eq('id', m.sender_id).maybeSingle(),
      sb.from('conversation_members').select('user_id').eq('conversation_id', m.conversation_id).neq('user_id', m.sender_id),
      sb.from('blocks').select('blocker').eq('blocked', m.sender_id),
    ])
    const blocked = new Set((blockers ?? []).map((b) => b.blocker))
    const to = (members ?? []).map((x) => x.user_id).filter((id) => !blocked.has(id))
    if (!to.length) return json({ ok: true, step: 'nobody' })

    const { data: subs } = await sb.from('push_subscriptions').select('endpoint, p256dh, auth, user_id').in('user_id', to)
    if (!subs?.length) return json({ ok: true, step: 'no-devices' })

    const who = '@' + (sender?.username ?? 'someone')
    const isCall = m.kind === 'call'
    const what =
      isCall ? 'Incoming call'
      : m.kind === 'voice' ? '🎤 Voice note'
      : m.kind === 'audio' ? '🎵 ' + (m.body ?? 'Audio')
      : m.kind === 'sticker' ? '🙂 Sticker'
      : m.kind === 'image' ? '📷 Photo'
      : m.kind === 'video' ? '🎥 Video'
      : m.kind === 'file' ? '📄 ' + (m.file_name ?? 'File')
      : String(m.body ?? '').slice(0, 120)
    const group = convo?.kind === 'group'
    const payloadFor = (mention: boolean) =>
      JSON.stringify({
        title: isCall ? `${who} is calling` : group ? (convo?.title ?? 'Group') : who,
        body: group && !isCall ? `${who}: ${mention ? '@ mentioned you: ' : ''}${what}` : isCall ? (group ? (convo?.title ?? 'Group call') : 'Kinspirit call') : what,
        cid: m.conversation_id,
        call: isCall,
        icon: sender?.avatar_url ?? '',
        ...(mention ? { mention: true } : {}),
      })

    // Who did the message @name? Only in groups, and only members of this group (they are the only ones in `to`).
    let mentioned = new Set<string>()
    const tags = group && !isCall ? [...String(m.body ?? '').matchAll(/(?<![\w@.])@([a-zA-Z0-9_]{3,20})/g)].map((x) => x[1].toLowerCase()) : []
    if (tags.length) {
      const { data: named } = await sb.from('profiles').select('id, username').in('id', to)
      mentioned = new Set((named ?? []).filter((n) => tags.includes(String(n.username).toLowerCase())).map((n) => n.id))
    }
    const mine = (s: Sub & { user_id?: string }) => mentioned.has(s.user_id ?? '')
    const all = subs as (Sub & { user_id?: string })[]
    const plain = await sendAll(sb, all.filter((s) => !mine(s)), payloadFor(false), isCall)
    const tagged = await sendAll(sb, all.filter(mine), payloadFor(true), false)
    const r = { sent: plain.sent + tagged.sent, failed: [...plain.failed, ...tagged.failed] }
    console.log('push', m.id, 'devices', subs.length, 'sent', r.sent, 'failed', r.failed.length)
    return json({ ok: true, step: 'sent', devices: subs.length, ...r })
  } catch (e) {
    console.error('send-push crashed', e)
    return json({ ok: false, step: 'crash', message: String(e) }, 500)
  }
})
