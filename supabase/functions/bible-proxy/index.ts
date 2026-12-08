// Kinspirit Bible: reads chapters from API.Bible for signed-in people, so the API key never reaches the phone.
// Secrets needed (Edge Functions -> Secrets): API_BIBLE_KEY. Optional: API_BIBLE_URL (default https://rest.api.bible/v1).
// Turn OFF "Enforce JWT verification" for this function: it checks the signed-in user itself below (same as livekit-token).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Short-lived memory of recent answers on this server instance: when many people open the same chapter at the
// same moment (for example during a service) only the first one costs an API.Bible call.
const memory = new Map<string, { at: number; body: unknown }>()
const KEEP_MS = 10 * 60_000
const MAX_ITEMS = 200
const remember = (k: string, body: unknown) => {
  if (memory.size >= MAX_ITEMS) memory.delete(memory.keys().next().value as string)
  memory.set(k, { at: Date.now(), body })
}
const recall = (k: string) => {
  const hit = memory.get(k)
  if (!hit) return null
  if (Date.now() - hit.at > KEEP_MS) {
    memory.delete(k)
    return null
  }
  return hit.body
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const key = Deno.env.get('API_BIBLE_KEY')
    const base = (Deno.env.get('API_BIBLE_URL') ?? 'https://rest.api.bible/v1').replace(/\/+$/, '')
    if (!key) return json({ error: 'The Bible service is not set up on the server yet.' }, 500)

    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: u } = await sb.auth.getUser()
    if (!u?.user) return json({ error: 'Please log in again.' }, 401)

    const body = await req.json().catch(() => ({}))
    const action = String(body.action ?? '')
    const get = async (path: string) => {
      const r = await fetch(`${base}${path}`, { headers: { 'api-key': key, Accept: 'application/json' } })
      if (r.status === 401 || r.status === 403) throw new Error('forbidden')
      if (r.status === 404) throw new Error('missing')
      if (!r.ok) throw new Error(`upstream ${r.status}`)
      return await r.json()
    }

    if (action === 'versions') {
      const lang = /^[a-z]{3}$/.test(String(body.lang ?? 'eng')) ? String(body.lang ?? 'eng') : 'eng'
      const k = `v:${lang}`
      const hit = recall(k)
      if (hit) return json(hit)
      const d = await get(`/bibles?language=${lang}`)
      const versions = (d.data ?? [])
        .map((b: { id: string; abbreviationLocal?: string; abbreviation?: string; name?: string; nameLocal?: string }) => ({
          id: b.id,
          abbr: b.abbreviationLocal || b.abbreviation || '',
          name: b.nameLocal || b.name || '',
        }))
        .filter((b: { id: string; abbr: string }) => b.id && b.abbr)
      const out = { versions }
      remember(k, out)
      return json(out)
    }

    if (action === 'chapter') {
      const bibleId = String(body.bibleId ?? '')
      const chapterId = String(body.chapterId ?? '')
      if (!/^[A-Za-z0-9-]{8,40}$/.test(bibleId) || !/^[0-9A-Z]{3}\.\d{1,3}$/.test(chapterId)) return json({ error: 'That chapter was not found.' }, 400)
      const k = `c:${bibleId}:${chapterId}`
      const hit = recall(k)
      if (hit) return json(hit)
      const q = 'content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false'
      const d = await get(`/bibles/${bibleId}/chapters/${chapterId}?${q}`)
      const out = { content: d.data?.content ?? [], copyright: d.data?.copyright ?? '', fumsToken: d.meta?.fumsToken ?? '' }
      remember(k, out)
      return json(out)
    }

    return json({ error: 'Unknown action.' }, 400)
  } catch (e) {
    const m = e instanceof Error ? e.message : ''
    console.error('bible-proxy', m)
    if (m === 'forbidden') return json({ error: 'This Bible version is not available to Kinspirit yet.' }, 403)
    if (m === 'missing') return json({ error: 'That chapter was not found in this version.' }, 400)
    return json({ error: 'The Bible service did not answer. Try again in a moment.' }, 502)
  }
})
