// The voice that reads aloud. Today it is the voices already installed on the phone (free, works offline).
// The reader only talks to the small TtsEngine shape below, so a cloud voice can be added later as another engine.
import { QueueStrategy, TextToSpeech } from '@capacitor-community/text-to-speech'

export type Voice = {
  /** Stays the same between visits, so the chosen voice is remembered. */
  id: string
  /** What the phone calls it, such as "en-us-x-tpd-network". */
  name: string
  lang: string
  /** False when the voice needs the internet. */
  local: boolean
  /** Its place in the phone's list, which the speech call needs. */
  index: number
  label: string
  score: number
}

export type SpeakOptions = { rate: number; voice?: Voice }

export interface TtsEngine {
  id: string
  label: string
  voices(): Promise<Voice[]>
  /** Resolves when the text has been spoken. Rejects if speech fails. Resolves early (and quietly) if stop() is called. */
  speak(text: string, o: SpeakOptions): Promise<void>
  stop(): Promise<void>
}

/* ----------------------------------------------------------------- Chunks */

/** Cuts a paragraph into pieces a phone voice can handle, at sentence ends where possible. */
export function splitForSpeech(text: string, max = 380): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["”’')\]]*|$)\s*/g) ?? [clean]
  const out: string[] = []
  let cur = ''
  const push = () => {
    if (cur.trim()) out.push(cur.trim())
    cur = ''
  }
  for (const s of sentences) {
    if (s.length > max) {
      push()
      let rest = s
      while (rest.length > max) {
        let cut = rest.lastIndexOf(' ', max)
        if (cut < max * 0.4) cut = max
        out.push(rest.slice(0, cut).trim())
        rest = rest.slice(cut)
      }
      cur = rest
      continue
    }
    if ((cur + s).length > max) push()
    cur += s
  }
  push()
  return out
}

/* ----------------------------------------------------------------- Voices */

const QUALITY = /natural|neural|enhanced|premium|wavenet|studio|online/i
const POOR = /compact|espeak/i

function langName(tag: string): string {
  try {
    const [lang, region] = tag.split(/[-_]/)
    const l = new Intl.DisplayNames(['en'], { type: 'language' }).of(lang)
    const r = region ? new Intl.DisplayNames(['en'], { type: 'region' }).of(region.toUpperCase()) : ''
    return r ? `${l} (${r})` : (l ?? tag)
  } catch {
    return tag
  }
}

/** Names like "en-us-x-tpd-network" become "English (US) · TPD · online". */
export function describeVoice(name: string, lang: string, local: boolean): string {
  const m = name.match(/-x-([a-z0-9]+)(?:-(network|local))?$/i)
  const tag = m ? ` · ${m[1].toUpperCase()}` : /^[a-z]{2,3}[-_][a-z]{2}$/i.test(name) ? '' : ` · ${name}`
  return `${langName(lang)}${tag}${local ? '' : ' · online'}`
}

export function scoreVoice(v: { name: string; lang: string; local: boolean }, want: string, online = true): number {
  const w = want.toLowerCase()
  const l = v.lang.toLowerCase().replace('_', '-')
  let s = 0
  if (l === w) s += 60
  else if (l.slice(0, 2) === w.slice(0, 2)) s += 40
  if (QUALITY.test(v.name) || /network/i.test(v.name)) s += 25
  if (v.local) s += 5
  if (POOR.test(v.name)) s -= 40
  // A voice that needs the internet cannot be the first choice when there is none.
  if (!v.local && !online) s -= 100
  return s
}

export function rankVoices(vs: Voice[]): Voice[] {
  return [...vs].sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
}

const wantLang = () => (typeof navigator !== 'undefined' && navigator.language) || 'en-US'

type RawVoice = { voiceURI?: string; name?: string; lang?: string; localService?: boolean }

export function toVoices(raw: RawVoice[], want = wantLang(), online = typeof navigator === 'undefined' || navigator.onLine !== false): Voice[] {
  return rankVoices(
    raw.map((r, index) => {
      const name = r.voiceURI || r.name || `voice ${index}`
      const lang = r.lang || 'en-US'
      const local = r.localService !== false
      return { id: `${name}|${lang}`, name, lang, local, index, label: describeVoice(name, lang, local), score: scoreVoice({ name, lang, local }, want, online) }
    }),
  )
}

const KEY_VOICE = 'kin-read-voice'
const KEY_RATE = 'kin-read-rate'

export const savedVoiceId = () => {
  try {
    return localStorage.getItem(KEY_VOICE)
  } catch {
    return null
  }
}
export const saveVoiceId = (id: string) => {
  try {
    localStorage.setItem(KEY_VOICE, id)
  } catch {
    // not remembered
  }
}
export const RATES = [0.75, 1, 1.25, 1.5, 2]
export const savedRate = () => {
  try {
    const r = Number(localStorage.getItem(KEY_RATE))
    return RATES.includes(r) ? r : 1
  } catch {
    return 1
  }
}
export const saveRate = (r: number) => {
  try {
    localStorage.setItem(KEY_RATE, String(r))
  } catch {
    // not remembered
  }
}

/** The best voice that works without the internet, for when an online voice fails. */
export const bestLocalVoice = (voices: Voice[], current?: Voice): Voice | undefined => voices.find((v) => v.local && v.id !== current?.id && v.lang.slice(0, 2) === (current?.lang ?? wantLang()).slice(0, 2)) ?? voices.find((v) => v.local && v.id !== current?.id)

/** The voice to use: the one chosen before if it is still there, otherwise the best match for the person's language. */
export const pickVoice = (voices: Voice[], savedId: string | null): Voice | undefined => voices.find((v) => v.id === savedId) ?? voices[0]

/* ------------------------------------------------------- The phone's voices */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function deviceEngine(): TtsEngine {
  let cancel: (() => void) | null = null
  return {
    id: 'device',
    label: "This phone's voices",
    async voices() {
      // Browsers fill their voice list a moment after loading, so ask a few times.
      for (let i = 0; i < 6; i++) {
        try {
          const { voices } = await TextToSpeech.getSupportedVoices()
          if (voices.length) return toVoices(voices)
        } catch {
          return []
        }
        await sleep(350)
      }
      return []
    },
    async speak(text, o) {
      let dead = false
      const stopped = new Promise<void>((resolve) => {
        cancel = () => {
          dead = true
          resolve()
        }
      })
      const say = (async () => {
        let lastErr: unknown
        for (let attempt = 0; attempt < 3 && !dead; attempt++) {
          const began = Date.now()
          try {
            await TextToSpeech.speak({ text, lang: o.voice?.lang ?? 'en-US', rate: o.rate, voice: o.voice?.index, queueStrategy: QueueStrategy.Flush })
            return
          } catch (e) {
            // Stopping on purpose also ends the call with an error in browsers: that is not a failure.
            if (dead) return
            lastErr = e
            // A failure right away usually means the engine was still starting up; try again shortly.
            if (Date.now() - began > 1500) break
            await sleep(450)
          }
        }
        if (!dead) throw lastErr instanceof Error ? lastErr : new Error('speech failed')
      })()
      // If stop() wins the race, a late failure of the abandoned call must not surface.
      say.catch(() => undefined)
      await Promise.race([say, stopped])
    },
    async stop() {
      cancel?.()
      cancel = null
      try {
        await TextToSpeech.stop()
      } catch {
        // nothing was speaking
      }
    },
  }
}
