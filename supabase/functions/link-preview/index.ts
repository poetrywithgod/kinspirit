// Kinspirit link previews: when someone pastes a web address in a chat, this reads the page's title, short
// description and picture so the chat can show a card. The phone cannot read other websites itself.
// No secrets needed. Turn OFF "Enforce JWT verification" for this function: it checks the signed-in user itself below.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

type Preview = { url: string; title: string; description: string; image: string; site: string }

// Recent answers on this server instance, so a link pasted into a busy group is read once.
const memory = new Map<string, { at: number; p: Preview | null }>()
const KEEP_MS = 30 * 60_000
const MAX_ITEMS = 300

const MAX_BYTES = 600_000 // enough for the <head> of any normal page
const MAX_HOPS = 4
const TIMEOUT_MS = 6000

/** True when the address is a private, local or reserved one: we must never fetch those for someone. */
function privateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const v = ip.toLowerCase()
    if (v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    return mapped ? privateIp(mapped[1]) : false
  }
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = p
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  )
}

/** Throws unless the address is a public http(s) page. Checks every address the name points to. */
async function assertPublic(u: URL) {
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('scheme')
  if (u.username || u.password) throw new Error('credentials')
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host.includes('.') && !host.includes(':')) throw new Error('local name')
  if (/(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) throw new Error('local name')
  if (/^[\d.]+$/.test(host) || host.includes(':')) {
    if (privateIp(host)) throw new Error('private address')
    return
  }
  const ips: string[] = []
  for (const type of ['A', 'AAAA'] as const) {
    try {
      ips.push(...(await Deno.resolveDns(host, type)))
    } catch {
      /* no records of this type */
    }
  }
  if (!ips.length) throw new Error('no address')
  if (ips.some(privateIp)) throw new Error('private address')
}

/** Fetches the page, following up to MAX_HOPS redirects, re-checking each hop. Reads only the start of the page. */
async function readPage(start: URL): Promise<{ html: string; url: URL } | null> {
  let url = start
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    await assertPublic(url)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    try {
      const r = await fetch(url, {
        redirect: 'manual',
        signal: ctl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; KinspiritLinkPreview/1.0; +https://kinspirit.vercel.app)',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en',
        },
      })
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get('location')
        if (!loc) return null
        url = new URL(loc, url)
        continue
      }
      if (!r.ok) return null
      const type = r.headers.get('content-type') ?? ''
      if (!/html|xml/i.test(type)) return null
      const reader = r.body?.getReader()
      if (!reader) return null
      const chunks: Uint8Array[] = []
      let size = 0
      while (size < MAX_BYTES) {
        const { done, value } = await reader.read()
        if (done || !value) break
        chunks.push(value)
        size += value.length
        if (/<\/head>/i.test(new TextDecoder().decode(value))) break
      }
      void reader.cancel().catch(() => undefined)
      const all = new Uint8Array(size)
      let o = 0
      for (const c of chunks) {
        all.set(c, o)
        o += c.length
      }
      const charset = type.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8'
      let html: string
      try {
        html = new TextDecoder(charset).decode(all)
      } catch {
        html = new TextDecoder('utf-8').decode(all)
      }
      return { html, url }
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim()

function metaTags(html: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const tag of html.slice(0, MAX_BYTES).match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase()
    const val = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1]
    if (key && val !== undefined && !out.has(key)) out.set(key, decode(val))
  }
  return out
}

function parse(html: string, url: URL): Preview {
  const m = metaTags(html)
  const pageTitle = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  let image = m.get('og:image:secure_url') ?? m.get('og:image') ?? m.get('twitter:image') ?? m.get('twitter:image:src') ?? ''
  if (image) {
    try {
      const abs = new URL(image, url)
      // pictures must come over https (the app is https) and must not point at a private address
      image = abs.protocol === 'https:' ? abs.href : abs.protocol === 'http:' ? abs.href.replace(/^http:/, 'https:') : ''
    } catch {
      image = ''
    }
  }
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
  return {
    url: url.href,
    title: clip(m.get('og:title') ?? m.get('twitter:title') ?? pageTitle, 120),
    description: clip(m.get('og:description') ?? m.get('twitter:description') ?? m.get('description') ?? '', 220),
    image,
    site: clip(m.get('og:site_name') ?? url.hostname.replace(/^www\./, ''), 60),
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: u } = await sb.auth.getUser()
    if (!u?.user) return json({ error: 'Please log in again.' }, 401)

    const body = await req.json().catch(() => ({}))
    let target: URL
    try {
      target = new URL(String(body.url ?? ''))
    } catch {
      return json({ preview: null })
    }
    const key = target.href
    const hit = memory.get(key)
    if (hit && Date.now() - hit.at < KEEP_MS) return json({ preview: hit.p })

    let preview: Preview | null = null
    try {
      const page = await readPage(target)
      if (page) {
        const p = parse(page.html, page.url)
        preview = p.title || p.description || p.image ? p : null
      }
    } catch {
      preview = null // blocked address, slow page, not a web page: no card, the link still works
    }
    if (memory.size >= MAX_ITEMS) memory.delete(memory.keys().next().value as string)
    memory.set(key, { at: Date.now(), p: preview })
    return json({ preview })
  } catch {
    return json({ preview: null })
  }
})
