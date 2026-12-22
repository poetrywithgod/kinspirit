import { functions } from './supabase'
import { hostOf, type Preview } from './links'

// What a pasted link looks like (title, picture, short description). The server reads the page, because the
// phone cannot read other websites directly. Answers are kept for a week so each link is looked up once.
const KEY = 'kin-link-previews'
const WEEK = 7 * 24 * 3600 * 1000
const MAX = 150

type Saved = Record<string, { at: number; p: Preview | null }>
const memory = new Map<string, Promise<Preview | null>>()

function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved
  } catch {
    return {}
  }
}
function save(url: string, p: Preview | null) {
  try {
    const all = load()
    all[url] = { at: Date.now(), p }
    const keys = Object.keys(all)
    if (keys.length > MAX) keys.sort((a, b) => all[a]!.at - all[b]!.at).slice(0, keys.length - MAX).forEach((k) => delete all[k])
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    /* storage full or blocked: previews still work, just not remembered */
  }
}

/** The preview for a web address, or null when the page has nothing to show or could not be read. */
export function linkPreview(url: string): Promise<Preview | null> {
  const hit = memory.get(url)
  if (hit) return hit
  const saved = load()[url]
  const run: Promise<Preview | null> =
    saved && Date.now() - saved.at < WEEK
      ? Promise.resolve(saved.p)
      : functions
          .invoke<{ preview: Preview | null }>('link-preview', { url })
          .then((r) => {
            const p = r.preview && (r.preview.title || r.preview.description || r.preview.image) ? { ...r.preview, site: r.preview.site || hostOf(url) } : null
            save(url, p)
            return p
          })
          .catch(() => {
            memory.delete(url) // a network failure is not remembered: try again next time
            return null
          })
  memory.set(url, run)
  return run
}
