// Calls. One call at a time; it lives outside React so it keeps going while you move around the app.
import { callServiceOff, callServiceOn, callServiceRunning } from './nativeCall'
import { resetRoutes } from './nativeSpeaker'
import { useSyncExternalStore } from 'react'
import { dataSaver } from './dataSaver'
import { canPresentSlides, makeSlideshow, type Slideshow } from './present'
import { decodeVerseMsg, encodeVerseText, type Shown } from './bible/verses'
import { ApiError, type CallPass, answerCall, callIsVideo, callSetVideo, avatarsFor, usernamesFor, inviteToCall, callHost, callPass, screenPass, callRow, callStatus, endCall, startCallRpc, callBeat, callLeave, callOngoing, callRoster, callEndAll, callCommand, callCommandsSince } from './api'
import { CallRoom, isDenied, warmCall } from './callRoom'
import type { Wire } from './callWire'
import { addLocalAudio } from './library'
import { EXTENSION, LABEL, RECORDER_TYPES, getRecFormat, resolveRecFormat, type RecFormat } from './recfmt'
import { canEncodeMp3, startMp3, type Mp3Stream } from './mp3'

export type Row = { id: string; name: string; muted: boolean; speaking: boolean; host: boolean; me: boolean; away: boolean; video: boolean; sharing: boolean; avatar: string | null }
/** A Bible passage being shown to the whole call, and who is showing it. */
export type ShownVerse = Shown & { by: string; byId: string; at: number }
export type CallState = {
  phase: 'idle' | 'connecting' | 'live'
  dial: 'none' | 'calling' | 'ringing' // the caller is waiting for the other side
  callId: string
  isCaller: boolean
  direct: boolean
  guest: boolean // joined by a link without being in the chat
  meeting: boolean // a scheduled meeting: people join with a link, nobody is rung
  open: boolean // the full call screen is showing
  cid: string
  title: string
  role: 'host' | 'member'
  micOn: boolean
  camOn: boolean
  video: boolean // this is a video call: the pictures take the screen
  camBack: boolean // I am showing the back camera
  weak: boolean // the network is poor right now
  sharing: boolean // I am sharing my screen
  present: { index: number; count: number } | null // I am showing slides from my phone
  shown: ShownVerse | null // a Bible passage someone is showing to the call
  canSpeak: boolean
  locked: boolean
  people: Row[]
  startedAt: number
  recording: boolean
  recStarting: boolean // the Record button was pressed and the recorder is getting ready
  recordingBy: string
  recKind: '' | 'audio' | 'screen'
  speaker: string
  reconnecting: boolean // my own connection dropped and is being restored
  peerAway: boolean // the other person dropped out; waiting for them to come back
  needsSound: boolean // the browser is holding back call sound until a tap
  notice: string
  error: string
}

const idle: CallState = {
  phase: 'idle',
  dial: 'none',
  callId: '',
  isCaller: false,
  direct: false,
  guest: false,
  meeting: false,
  open: false,
  cid: '',
  title: '',
  role: 'member',
  micOn: false,
  camOn: false,
  video: false,
  camBack: false,
  weak: false,
  sharing: false,
  present: null,
  shown: null,
  canSpeak: true,
  locked: false,
  people: [],
  startedAt: 0,
  recording: false,
  recStarting: false,
  recordingBy: '',
  recKind: '',
  speaker: '',
  reconnecting: false,
  peerAway: false,
  needsSound: false,
  notice: '',
  error: '',
}
let st: CallState = idle
const subs = new Set<() => void>()
function set(p: Partial<CallState>) {
  st = { ...st, ...p }
  subs.forEach((f) => f())
}

let room: CallRoom | null = null
let refreshTimer = 0
let watchTimer = 0
let peerSeen = false
let peerGone = 0
let wake: WakeLockSentinel | null = null
let micWanted = false // I want my mic on (not switched off by me)
const silenced = new Set<string>() // people I turned down just for me
const awayIds = new Set<string>() // people who switched to another app (their phone pauses their mic)
let rejoining = false
const stopWatch = () => window.clearInterval(watchTimer)

// Usernames of the people in the call, looked up once and kept.
const nameCache = new Map<string, string>()
const nameAsked = new Set<string>()
const nameOf = (id: string) => nameCache.get(id)

function loadNames(ids: string[]) {
  const need = ids.filter((i) => !nameCache.has(i) && !nameAsked.has(i) && !i.startsWith('uid:'))
  if (!need.length) return
  need.forEach((i) => nameAsked.add(i))
  void usernamesFor(need)
    .then((m) => {
      m.forEach((name, id) => nameCache.set(id, name))
      refresh()
    })
    .catch(() => need.forEach((i) => nameAsked.delete(i))) // try again at the next refresh
}

// Profile photos of the people in the call, looked up once and kept (photos change rarely).
const avatarCache = new Map<string, string | null>()
const avatarAsked = new Set<string>()

function loadAvatars(ids: string[]) {
  const need = ids.filter((i) => !avatarCache.has(i) && !avatarAsked.has(i))
  if (!need.length) return
  need.forEach((i) => avatarAsked.add(i))
  void avatarsFor(need)
    .then((m) => {
      m.forEach((url, id) => avatarCache.set(id, url))
      refresh()
    })
    .catch(() => need.forEach((i) => avatarAsked.delete(i))) // try again at the next refresh
}

// People whose account is not known yet (Signaling slow or off): ask the server who can be in this call.
let rosterAt = 0
function loadRoster() {
  const cid = st.cid
  if (!cid || Date.now() - rosterAt < 6000) return
  rosterAt = Date.now()
  void callRoster(cid)
    .then((rows) => {
      if (!room || st.cid !== cid) return
      for (const p of rows) {
        nameCache.set(p.user_id, p.username)
        avatarCache.set(p.user_id, p.avatar_url)
      }
      room.learn?.(rows.map((p) => p.user_id))
      refresh()
    })
    .catch(() => undefined) // not set up yet, or offline: try again later
}

// Tell the server I am still in the call, so others are told about it and the chat can show who joined.
let beatTimer = 0
let beatCid = ''
function startBeat(cid: string) {
  window.clearInterval(beatTimer)
  beatCid = cid
  // If I hung up while a report was on its way, say "I left" again so it does not put me back in the call.
  const beat = () =>
    void callBeat(cid)
      .then(() => (beatCid === cid ? undefined : callLeave(cid)))
      .catch(() => undefined)
  beat()
  beatTimer = window.setInterval(beat, 25000)
}
function stopBeat() {
  window.clearInterval(beatTimer)
  const cid = beatCid
  beatCid = ''
  if (cid) void retry(() => callLeave(cid)).catch(() => undefined)
}

// Host commands also come through the database (see hostAction). Asked every few seconds in a group call or meeting.
let cmdTimer = 0
let wireCmdAt = 0 // when a command last came through call messaging, so the same one is not applied twice
function startCommands(cid: string) {
  window.clearInterval(cmdTimer)
  let after = -1
  let busy = false
  const ask = async () => {
    if (busy) return
    busy = true
    try {
      const rows = (await callCommandsSince(cid, after)) ?? []
      if (st.phase === 'live' && st.cid === cid) {
        for (const c of rows) {
          after = Math.max(after, Number(c.id))
          if (Date.now() - wireCmdAt < 8000) continue
          if (c.kind === 'mute' || c.kind === 'mute_all') muteMe()
          else if (c.kind === 'lock') applyLock(true)
          else if (c.kind === 'unlock') applyLock(false)
        }
      }
    } catch {
      /* offline, or the database is not updated yet: call messaging still works */
    }
    busy = false
  }
  void ask()
  cmdTimer = window.setInterval(() => void ask(), 3000)
}

/** A host switched my microphone off. I can switch it on again unless microphones are locked. */
function muteMe() {
  const r = room
  if (!r || (!micWanted && !r.micOn)) return
  micWanted = false
  void r.setMic(false).then(refresh).catch(() => undefined)
  set({ notice: 'A host muted you.' })
}

function refresh() {
  if (!room) return
  window.clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(() => {
    if (!room) return
    if (st.phase === 'live' && micWanted) void callServiceOn(st.title || 'Kinspirit call')
    const r = room
    const row = (id: string, o: Omit<Row, 'id' | 'name' | 'host' | 'avatar'>): Row => ({
      id,
      name: id === r.me ? r.name : (nameOf(id) ?? 'Connecting…'),
      host: !id.startsWith('uid:') && r.hosts.has(id),
      avatar: avatarCache.get(id) ?? null,
      ...o,
    })
    const people: Row[] = [
      row(r.me, { muted: !r.micOn, speaking: r.iAmSpeaking && r.micOn, me: true, away: false, video: r.camOn, sharing: r.sharing }),
      ...r.peers().map((pe) => {
        const id = pe.userId ?? `uid:${pe.uid}`
        return row(id, { muted: !pe.hasAudio, speaking: pe.speaking && pe.hasAudio, me: false, away: awayIds.has(id), video: pe.hasVideo, sharing: pe.sharing })
      }),
    ].sort((a, b) => Number(b.me) - Number(a.me) || Number(b.host) - Number(a.host) || a.name.localeCompare(b.name))
    if (people.length > 1) peerSeen = true
    loadAvatars(people.map((p) => p.id))
    loadNames(people.map((p) => p.id))
    if (people.some((p) => !p.me && (p.id.startsWith('uid:') || !nameCache.has(p.id)))) loadRoster()
    // One-to-one: if the other person disappears (closed the app, lost signal, refreshed the page) wait a while
    // for them to come back before calling it over. Pressing End ends it at once (see watchEnded).
    if (st.direct && peerSeen && people.length === 1 && st.phase === 'live') {
      if (!peerGone) {
        peerGone = window.setTimeout(() => {
          peerGone = 0
          if (st.phase === 'live' && st.people.length <= 1) {
            if (st.callId) finish(st.callId)
            cleanup('The call ended.')
          }
        }, 30000)
        set({ peerAway: true })
      }
    } else if (people.length > 1 && peerGone) {
      window.clearTimeout(peerGone)
      peerGone = 0
      set({ peerAway: false })
    }
    set({
      people,
      ...(people.length > 1 && st.dial !== 'none' ? { dial: 'none' as const } : {}),
      micOn: r.micOn,
      camOn: r.camOn,
      camBack: !!r.facingBack,
      weak: !!r.weakNetwork,
      // Once someone shows their camera it stays a video call, so the screen does not jump about.
      ...(people.some((p) => p.video) ? { video: true } : {}),
      sharing: r.sharing,
      ...(r.sharing || !st.present ? {} : { present: null }),
    })
  }, 120)
}

// Goes up every time a call is ended here. Anything still connecting for an older number must stop:
// otherwise pressing End while a call was still connecting let it carry on in the background.
let gen = 0
class Ended extends Error {}
/** Ending must reach the server even on a weak network, or the chat keeps saying the call is going on. */
const finish = (id: string, failed = false) => void retry(() => endCall(id, failed)).catch(() => undefined)

function cleanup(reason = '') {
  gen++
  micWanted = false
  void callServiceOff()
  void resetRoutes()
  awayIds.clear()
  window.clearTimeout(refreshTimer)
  window.clearTimeout(peerGone)
  peerGone = 0
  stopWatch()
  peerSeen = false
  rejoining = false
  rosterAt = 0
  stopBeat()
  window.clearInterval(cmdTimer)
  wireCmdAt = 0
  forgetCall()
  void wake?.release().catch(() => {})
  wake = null
  stopMixer(true)
  silenced.clear()
  stopPresenting()
  const r = room
  room = null
  void r?.close()
  st = { ...idle, error: reason }
  subs.forEach((f) => f())
}

// ---------- joining and leaving ----------

export type CallTarget = { id: string; name: string; kind?: 'direct' | 'group'; meeting?: boolean }

const KEEP = 'kinspirit.activecall'
/** Remember the running call so a refresh (or the browser closing the page) does not lose it. */
function rememberCall() {
  try {
    localStorage.setItem(KEEP, JSON.stringify({ cid: st.cid, title: st.title, direct: st.direct, guest: st.guest, meeting: st.meeting, callId: st.callId, at: Date.now() }))
  } catch {
    /* storage blocked */
  }
}
function forgetCall() {
  try {
    localStorage.removeItem(KEEP)
  } catch {
    /* storage blocked */
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Networks on phones hiccup. Try twice more before telling the person it failed. */
async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      if (e instanceof Ended) throw e // hung up on purpose: trying again would restart the call
      if (e instanceof ApiError && e.status && e.status >= 400 && e.status < 500) throw e // a real "no", not a hiccup
      await wait(700 * (i + 1))
    }
  }
  throw last
}

async function holdScreenAwake() {
  try {
    if (!wake && 'wakeLock' in navigator) {
      wake = await navigator.wakeLock.request('screen')
      wake.addEventListener('release', () => {
        wake = null
      })
    }
  } catch {
    /* not allowed right now */
  }
}
/** Tell the others I left / came back to the app (phones pause the microphone while an app is in the background). */
function announceAway(away: boolean) {
  void room?.send({ k: 'away', v: away }).catch(() => {})
}

/** After coming back to the app: if the browser paused or dropped my microphone, switch it on again. */
async function ensureMic(showNote: boolean) {
  if (!room || !micWanted || !st.canSpeak || st.phase !== 'live') return
  await wait(700) // the browser needs a moment to hand the microphone back
  const r = room
  if (!r || r !== room || (!r.micBroken() && r.micOn)) return
  try {
    await r.restartMic()
    remixLocal()
    if (showNote) set({ notice: 'Welcome back. Your microphone is on again.' })
  } catch {
    set({ notice: 'Your phone stopped the microphone while Kinspirit was in the background. Tap Mute, then the mic again to speak.' })
  }
  refresh()
}

document.addEventListener('visibilitychange', () => {
  if (st.phase === 'idle') return
  if (document.visibilityState === 'hidden') return callServiceRunning() ? undefined : announceAway(true)
  announceAway(false)
  void holdScreenAwake()
  room?.resumeSound()
  void ensureMic(true)
  void ensureCamera()
  refresh()
})

/** What happens when the others do something (messages over Agora Signaling). */
function onWire(r: CallRoom, from: string, m: Wire, direct: boolean) {
  if (room !== r) return
  if (m.k === 'away') {
    if (m.v) awayIds.add(from)
    else awayIds.delete(from)
    return refresh()
  }
  if (m.k === 'verse') {
    const v = decodeVerseMsg(m.m)
    if (!v) return
    // While microphones are locked only hosts may take the floor (the same rule as speaking).
    if (st.locked && !r.hosts.has(from)) return
    if (v.t === 'clear') {
      if (st.shown) set({ shown: null })
      return
    }
    set({ shown: { p: v.p, label: v.label, verses: v.verses, ...(v.cr ? { cr: v.cr } : {}), by: nameOf(from) || 'Someone', byId: from, at: Date.now() } })
    return
  }
  if (m.k === 'rec') return set({ recording: m.on, recordingBy: m.on ? (nameOf(from) ?? 'The host') : '' })
  // Host commands (the sender is already checked to be a host).
  if (m.k === 'lock') {
    wireCmdAt = Date.now()
    return applyLock(m.on)
  }
  if (m.k === 'mute_all' || (m.k === 'mute' && direct)) {
    wireCmdAt = Date.now()
    return muteMe() // other hosts too: they can simply unmute
  }
  if (m.k === 'remove' && direct) cleanup('You were removed from the call.')
  if (m.k === 'end') cleanup('The host ended the call.')
}

/** Microphones locked or unlocked by a host. While locked only hosts can speak, show or share. */
function applyLock(on: boolean) {
  if (st.locked === on) return
  const host = st.role === 'host'
  set({ locked: on, canSpeak: !on || host })
  if (!room || host) return
  if (on) {
    micWanted = false
    const r = room
    void Promise.allSettled([r.setMic(false), r.setCamera(false, false), r.stopShare()]).then(refresh)
    stopPresenting()
    set({ notice: 'The host has locked microphones.' })
  } else {
    set({ notice: 'Microphones unlocked. Tap the mic to speak.' })
  }
}

/** Opens the room: gets a pass, connects and wires up events. Used for joining and for coming back after a drop. */
async function openRoom(cid: string): Promise<CallPass> {
  warmCall() // download the call libraries while the pass is being fetched
  const at = gen
  const pass = await retry(() => callPass(cid))
  if (at !== gen) throw new Ended()
  nameCache.set(pass.me, pass.name)
  const r: CallRoom = new CallRoom(pass, {
    onChange: () => room === r && refresh(),
    onMessage: (from, m, direct) => onWire(r, from, m, direct),
    onPeerJoin: (id) => {
      if (room !== r) return
      refresh()
      // Someone joined: tell them what is going on (messages in a call are not replayed).
      const s = st.shown
      if (s && s.byId === r.me) void r.sendTo(id, { k: 'verse', m: encodeVerseText({ t: 'show', p: s.p, label: s.label, verses: s.verses, ...(s.cr ? { cr: s.cr } : {}) }) }).catch(() => {})
      if (st.recording && st.recordingBy === 'You') void r.sendTo(id, { k: 'rec', on: true }).catch(() => {})
      if (st.role === 'host' && st.locked) void r.sendTo(id, { k: 'lock', on: true }).catch(() => {})
    },
    onPeerLeave: (id) => {
      if (room !== r) return
      awayIds.delete(id)
      silenced.delete(id)
      if (st.shown?.byId === id) set({ shown: null }) // the person showing the verse left
      refresh()
    },
    onReconnecting: (on) => {
      if (room !== r) return
      set({ reconnecting: on })
      if (!on) refresh()
    },
    onClosed: (why) => {
      if (room !== r || st.phase !== 'live') return
      if (why === 'removed') return cleanup('You were removed from the call, or you joined it on another device.')
      void comeBack() // dropped by the network or the server: get back in
    },
    onNeedSound: (on) => room === r && set({ needsSound: on }),
    onAudioTrack: (key, t) => {
      unmixTrack(key)
      if (t) mixTrack(key, t)
    },
    onShareEnded: () => {
      if (room !== r) return
      slides?.stop()
      slides = null
      set({ present: null })
      refresh()
    },
    renewPass: () => callPass(cid),
    screenPass: () => retry(() => screenPass(cid)),
  })
  room = r
  try {
    await r.connect()
  } catch (e) {
    if (room === r) room = null
    void r.close()
    throw e
  }
  if (at !== gen) {
    void r.close()
    throw new Ended()
  }
  set({ needsSound: false })
  return pass
}

/** The connection was lost for good: build a new one, a few times, before giving up. */
async function comeBack() {
  if (rejoining || st.phase === 'idle') return
  rejoining = true
  const at = gen
  const wantMic = st.micOn
  set({ reconnecting: true })
  try {
    for (let i = 0; i < 6 && at === gen; i++) {
      try {
        const old = room
        room = null
        void old?.close()
        const pass = await openRoom(st.cid)
        set({ role: pass.role, locked: pass.locked, canSpeak: pass.role === 'host' || !pass.locked })
        if (wantMic && (pass.role === 'host' || !pass.locked)) {
          micWanted = true
          await room!.setMic(true).catch(() => {})
          remixLocal()
        }
        set({ reconnecting: false })
        refresh()
        rejoining = false
        return
      } catch (e) {
        if (e instanceof Ended) return
        if (e instanceof ApiError && e.status && e.status >= 400 && e.status < 500) break // not allowed back in
        await wait(2000 * (i + 1))
      }
    }
  } finally {
    rejoining = false
  }
  if (at === gen && getCall().phase !== 'idle') cleanup('You lost connection and the call ended.')
}

/** Join the call for this chat. As the caller (`opts.caller`) this also starts ringing the others. */
export async function joinCall(chat: CallTarget, opts: { caller?: boolean; callId?: string; resume?: boolean; guest?: boolean; video?: boolean } = {}) {
  if (st.phase !== 'idle') {
    if (st.cid === chat.id) {
      set({ open: true })
      if (opts.video && !st.camOn) await toggleCamera()
      return
    }
    return set({ error: 'You are already in another call. Leave it first.', open: false })
  }
  set({ ...idle, phase: 'connecting', open: true, cid: chat.id, title: chat.name, direct: chat.kind !== 'group', meeting: !!chat.meeting, guest: !!opts.guest, callId: opts.callId ?? '' })
  const at = gen
  const stillOn = () => {
    if (at !== gen) throw new Ended()
  }
  try {
    // Get the pass first: if calls are not working, nobody is rung for nothing.
    const pass = await retry(() => openRoom(chat.id), 2)
    if (opts.caller) {
      stillOn()
      const c = await startCallRpc(chat.id)
      if (at !== gen) {
        if (c?.mine) finish(c.id) // I hung up while it was starting: do not leave it ringing
        throw new Ended()
      }
      if (!c) throw new ApiError('call_failed', 'Could not start the call. Try again.')
      if (c.mine) {
        set({ callId: c.id, isCaller: true, dial: 'calling' })
        if (opts.video) await callSetVideo(c.id)?.catch(() => undefined) // the other phone then says "video call"
      } else {
        // The other person rang at the same moment: just answer their call.
        await answerCall(c.id).catch(() => undefined)
        set({ callId: c.id })
      }
    }
    stillOn()
    set({ phase: 'live', role: pass.role, startedAt: Date.now(), locked: pass.locked, canSpeak: pass.role === 'host' || !pass.locked })
    void holdScreenAwake()
    if (pass.role === 'host' || !pass.locked) {
      micWanted = true
      await room!.setMic(true).catch(() => {
        micWanted = false
        set({ notice: 'Microphone is blocked. Allow it in your browser to speak.' })
      })
      if (micWanted && !st.notice) set({ notice: 'Stay on Kinspirit while you talk. Your phone pauses the microphone if you switch to another app.' })
    } else {
      set({ notice: 'The host has locked microphones.' })
    }
    stillOn()
    const video = !!opts.video || (!opts.caller && !opts.resume && !!opts.callId && (await callIsVideo(opts.callId)) === true)
    if (video && room) {
      set({ video: true })
      if (pass.role === 'host' || !pass.locked) {
        await room.setCamera(true, dataSaver()).catch((e) =>
          set({ notice: isDenied(e) ? 'The camera is blocked. Allow it in your browser to share video.' : 'Could not start the camera. Check that no other app is using it.' }),
        )
      }
    }
    stillOn()
    // Joined a one-to-one call without knowing its number (from the banner or a link)? Find it, so that
    // End on either phone ends it for both.
    if (st.direct && !st.callId) {
      const running = await callOngoing(chat.id)?.catch(() => null)
      stillOn()
      if (running?.call_id) set({ callId: running.call_id })
    }
    rememberCall()
    startBeat(chat.id)
    if (!st.direct) startCommands(chat.id)
    refresh()
    if (st.isCaller) watchCall()
    else if (st.direct && st.callId) watchEnded()
  } catch (e) {
    if (at !== gen) return // ended on purpose while connecting (there may already be a new call)
    if (st.isCaller && st.callId) finish(st.callId, true)
    cleanup(e instanceof ApiError ? e.message : 'Could not join the call. Check your internet and try again.')
  }
}

/** After a page refresh: go back into the call that was running, if it is still going. */
export async function resumeCall() {
  if (st.phase !== 'idle') return
  let saved: { cid: string; title: string; direct: boolean; guest?: boolean; meeting?: boolean; callId: string; at: number } | null = null
  try {
    saved = JSON.parse(localStorage.getItem(KEEP) ?? 'null')
  } catch {
    saved = null
  }
  if (!saved || Date.now() - saved.at > 6 * 3600_000) return forgetCall()
  try {
    const live = await callStatus(saved.cid)
    if (!live.active) return forgetCall()
    if (saved.callId) {
      const row = await callRow(saved.callId).catch(() => null)
      if (row && (row.call_status === 'ended' || row.call_status === 'missed' || row.call_status === 'declined' || row.call_status === 'cancelled')) return forgetCall()
    }
  } catch {
    return // no internet right now; keep it and try on the next start
  }
  await joinCall({ id: saved.cid, name: saved.title, kind: saved.direct ? 'direct' : 'group', meeting: saved.meeting }, { callId: saved.callId, resume: true, guest: saved.guest })
}

/** One-to-one: when either person presses End, the other one's call ends too (quickly, within seconds). */
function watchEnded() {
  stopWatch()
  const id = st.callId
  watchTimer = window.setInterval(async () => {
    if (st.phase === 'idle' || st.callId !== id) return stopWatch()
    const row = await callRow(id).catch(() => null)
    if (st.callId !== id) return
    if (row && (row.call_status === 'ended' || row.call_status === 'missed' || row.call_status === 'cancelled')) cleanup('The call ended.')
  }, 3000)
}

/** While ringing: learn when the other phone is reached, when they answer or say no, and give up after 45 seconds. */
function watchCall() {
  stopWatch()
  const id = st.callId
  const t0 = Date.now()
  watchTimer = window.setInterval(async () => {
    if (st.phase === 'idle' || st.callId !== id) return stopWatch()
    const row = await callRow(id).catch(() => null)
    if (st.callId !== id) return
    if (row?.call_status === 'declined') return cleanup('They declined the call.')
    if (row?.call_status === 'missed' || row?.call_status === 'ended') return cleanup(st.dial !== 'none' ? 'No answer.' : 'The call ended.')
    if (row?.call_status === 'answered' && st.dial !== 'none') {
      set({ dial: 'none' })
      if (st.direct) return watchEnded()
    }
    else if (row?.call_ringing_at && st.dial === 'calling') set({ dial: 'ringing' })
    if (st.dial !== 'none' && Date.now() - t0 > 45000) {
      await endCall(id).catch(() => undefined)
      cleanup('No answer.')
    }
  }, 2000)
}

/** Starts a call: rings the others. If a call is already running in this chat, joins it instead. */
export async function startCall(chat: CallTarget, opts: { video?: boolean } = {}) {
  if (st.phase !== 'idle') return void joinCall(chat, opts)
  // Is a call already running here? Then everyone goes into that one. Nobody is rung again.
  const running = await callOngoing(chat.id).catch(() => null)
  if (running?.count) {
    await joinCall(chat, { ...opts, callId: running.call_id ?? undefined })
    if (getCall().phase === 'live') set({ notice: 'A call was already going on, so you joined it.' })
    return
  }
  await joinCall(chat, { ...opts, caller: true })
}

export function leaveCall() {
  if (st.phase === 'idle') return
  const { callId, isCaller, dial, direct } = st
  // Hanging up while it is still ringing makes it a missed call; ending a one-to-one call closes it.
  if (callId && ((direct && st.people.length <= 2) || (isCaller && dial !== 'none'))) finish(callId)
  cleanup()
}

/**
 * A host ends a group call or meeting for everyone, so nobody left behind (asleep, away from the phone) keeps burning minutes.
 * First everybody's app is told to hang up; whoever is still connected after a moment is removed by the server.
 */
export async function endCallForAll(): Promise<boolean> {
  const r = room
  const cid = st.cid
  if (!r || !cid || st.phase !== 'live' || st.direct || st.role !== 'host') return false
  set({ notice: 'Ending the call for everyone…' })
  await r.send({ k: 'end' }).catch(() => undefined) // if messages are down the server step below still removes everyone
  await wait(1500) // time for the apps to hang up by themselves
  if (room !== r) return true // the call ended in the meantime (for example I was dropped)
  if (r.peers().length > 0) {
    try {
      await callHost(cid, 'end') // the server removes everybody still connected, and clears the lock
    } catch (e) {
      set({ notice: e instanceof ApiError ? e.message : 'Could not end the call for everyone. Try again.' })
      return false
    }
  }
  await callEndAll(cid)?.catch(() => undefined) // and the chat stops showing it as running
  cleanup()
  return true
}

export const getCall = (): CallState => st
export const showCall = (open: boolean) => set({ open })
export const clearCallError = () => set({ error: '', notice: '' })

export async function toggleMic() {
  if (!room || !st.canSpeak) return
  try {
    const next = !room.micOn
    micWanted = next
    await room.setMic(next)
    if (next) remixLocal()
  } catch {
    micWanted = false
    set({ notice: 'Microphone is blocked. Allow it in your browser to speak.' })
  }
  refresh()
}

/** Camera on/off. Video is kept small on purpose (data is expensive): one low-resolution, low-frame-rate stream. */
export async function toggleCamera() {
  if (!room) return
  try {
    if (room.camOn) await room.setCamera(false, false)
    else {
      if (!st.canSpeak) return set({ notice: 'The host has locked the call for now.' })
      await room.setCamera(true, dataSaver())
    }
  } catch (e) {
    set({ notice: isDenied(e) ? 'The camera is blocked. Allow it in your browser to share video.' : 'Could not start the camera. Check that no other app is using it.' })
  }
  refresh()
}

export async function flipCamera() {
  if (!room?.camOn) return
  try {
    await room.flipCamera()
  } catch {
    set({ notice: 'Could not switch cameras.' })
  }
  refresh()
}

/** After coming back to the app: phones can take the camera away while another app is in front. */
async function ensureCamera() {
  if (!room || st.phase !== 'live') return
  await wait(700)
  const r = room
  if (!r || !r.camBroken?.()) return
  await r.restartCamera().catch(() => set({ notice: 'Your camera stopped. Tap Video to turn it on again.' }))
  refresh()
}

/** The camera picture of one person in the call (me or someone else), if their camera is on. */
export function videoTrackOf(identity: string): MediaStreamTrack | undefined {
  return room?.cameraOf(identity)
}

/** Sharing a screen needs a computer: phone browsers cannot do it (they can still watch). */
export const canShareScreen = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

/** Someone else is already sharing? Says so and returns true. One person shares at a time. */
function someoneElseSharing(): boolean {
  const other = room?.remoteSharer()
  if (!other) return false
  set({ notice: `${nameOf(other.identity) ?? 'Someone'} is already sharing.` })
  return true
}

/** Starts or stops sharing my screen. One person shares at a time. */
export async function toggleScreenShare() {
  if (!room) return
  try {
    if (room.sharing) {
      await room.stopShare()
      stopPresenting()
    } else {
      if (!canShareScreen()) return set({ notice: 'Sharing your screen works from a computer. On a phone you can present photos or show your back camera.' })
      if (st.canSpeak === false) return set({ notice: 'The host has locked sharing for now.' })
      if (someoneElseSharing()) return
      await room.shareScreen(dataSaver())
    }
  } catch (e) {
    // Closing the browser's own "choose a screen" box counts as changing your mind, not as an error.
    if (!isDenied(e)) set({ notice: 'Could not share your screen. Try again.' })
  }
  refresh()
}

// ---------- presenting from a phone ----------

let slides: Slideshow | null = null

/** Phones cannot share their screen, but can present photos or show something with the back camera. */
export const canPresentFromPhone = () => !canShareScreen() && typeof navigator !== 'undefined' && !!navigator.mediaDevices

function stopPresenting() {
  slides?.stop()
  slides = null
  void room?.stopShare()
  if (st.present) set({ present: null })
}

/** May I start presenting right now? (not locked, and nobody else is) */
function canStartPresenting(): boolean {
  if (st.canSpeak === false) {
    set({ notice: 'The host has locked sharing for now.' })
    return false
  }
  return !someoneElseSharing()
}

/** Shows the chosen photos to everyone in the call, one slide at a time. */
export async function presentSlides(files: File[]) {
  if (!room || files.length === 0) return
  try {
    if (!canPresentSlides()) return set({ notice: 'This phone cannot present slides. Try the back camera instead.' })
    stopPresenting()
    if (!canStartPresenting()) return
    slides = await makeSlideshow(files)
    await room.shareTrack(slides.track, dataSaver())
    if (room.sharing) set({ present: { index: 0, count: slides.count } })
    else stopPresenting()
  } catch {
    stopPresenting()
    set({ notice: 'Could not present those pictures. Try fewer or smaller ones.' })
  }
  refresh()
}

/** Next (1) or previous (-1) slide. */
export function slideStep(dir: 1 | -1) {
  if (!slides || !st.present) return
  set({ present: { index: slides.go(dir), count: slides.count } })
}

/** Shows what the back camera sees (a page, a board, a room) to everyone in the call. */
export async function presentBackCamera() {
  if (!room) return
  try {
    stopPresenting()
    if (!canStartPresenting()) return
    await room.shareBackCamera(dataSaver())
    if (!room.sharing) stopPresenting()
  } catch (e) {
    stopPresenting()
    set({ notice: isDenied(e) ? 'The camera is blocked. Allow it in your browser to share.' : 'Could not start the back camera.' })
  }
  refresh()
}

/** The shared screen of whoever is sharing right now (me or someone else). */
export function screenTrack(): { track: MediaStreamTrack; identity: string } | undefined {
  return room?.screenOf()
}

// ---------- showing a Bible passage to the call ----------

/** Hosts can always show a verse; everyone else can while they are allowed to speak (so locking microphones also takes the floor). */
export const canPresentVerse = () => st.phase === 'live' && (st.role === 'host' || st.canSpeak)

/** Shows a passage (with its words) on everyone's call screen. */
export async function showVerse(s: Shown): Promise<boolean> {
  if (!room || !canPresentVerse()) {
    set({ notice: 'Only people who can speak can show a verse right now.' })
    return false
  }
  try {
    await room.send({ k: 'verse', m: encodeVerseText({ t: 'show', ...s }) })
    set({ shown: { ...s, by: 'You', byId: room.me, at: Date.now() } })
    return true
  } catch {
    set({ notice: 'Could not show the verse to the call. Try again.' })
    return false
  }
}

/** Takes the verse off everyone's screen. */
export async function clearVerse() {
  if (st.shown) set({ shown: null })
  if (!room) return
  await room.send({ k: 'verse', m: encodeVerseText({ t: 'clear' }) }).catch(() => {})
}

// ---------- host controls ----------

/** Is this person turned down for me only? (others still hear them) */
export const isSilencedForMe = (identity: string) => silenced.has(identity)

/** Turns one person's sound off or on just for me. Nobody else is affected, and it is not recorded as a host action. */
export function silenceForMe(identity: string, on: boolean) {
  if (!room) return
  room.silence(identity, on)
  if (on) silenced.add(identity)
  else silenced.delete(identity)
}

export async function hostAction(action: 'mute_all' | 'lock_all' | 'unlock_all' | 'remove' | 'mute', identity?: string) {
  if (!st.cid || st.role !== 'host') return
  try {
    await callHost(st.cid, action, identity) // the server checks that I am a host, remembers the lock and removes people
    // Also leave the command in the database, for anyone call messaging cannot reach.
    let saved = false
    if (action !== 'remove') {
      try {
        await callCommand(st.cid, action === 'lock_all' ? 'lock' : action === 'unlock_all' ? 'unlock' : action, identity)
        saved = true
      } catch {
        /* database not updated yet */
      }
    }
    // The server has agreed; now tell the others in the call (they only obey messages from hosts).
    const r = room
    if (r) {
      try {
        if (action === 'mute_all') await r.send({ k: 'mute_all' })
        else if (action === 'lock_all') await r.send({ k: 'lock', on: true }) // locking mutes everyone who is not a host
        else if (action === 'unlock_all') await r.send({ k: 'lock', on: false })
        else if (identity && action === 'mute') await r.sendTo(identity, { k: 'mute' })
        else if (identity && action === 'remove') await r.sendTo(identity, { k: 'remove' })
      } catch {
        if (action !== 'remove' && !saved) return set({ notice: 'Could not reach everyone in the call. Try again.' })
      }
    }
    if (action === 'lock_all') set({ locked: true })
    if (action === 'unlock_all') set({ locked: false })
    set({
      notice:
        action === 'mute_all'
          ? 'Everyone has been muted.'
          : action === 'lock_all'
            ? 'Microphones locked. Only hosts can speak.'
            : action === 'unlock_all'
              ? 'Microphones unlocked.'
              : action === 'mute'
                ? 'Muted.'
                : 'Person removed.',
    })
  } catch (e) {
    set({ notice: e instanceof ApiError ? e.message : 'That did not work. Try again.' })
  }
}

// ---------- recording (host, saved on this phone) ----------
// Audio: Opus, AAC or MP3 (chosen in Settings), saved in the Audio tab.
// Screen: the host's screen plus the call audio, saved as a video file in Downloads (computers only).

let ctx: AudioContext | null = null
let bus: GainNode | null = null
let dest: MediaStreamAudioDestinationNode | null = null
let mixer: MediaRecorder | null = null
let mp3: Mp3Stream | null = null
let display: MediaStream | null = null
let kind: 'audio' | 'screen' = 'audio'
let chunks: Blob[] = []
let recStarted = 0
let recFormat: RecFormat = 'opus'
const sources = new Map<string, MediaStreamAudioSourceNode>()

function mixTrack(key: string, t: MediaStreamTrack) {
  if (!ctx || !bus) return
  try {
    const src = ctx.createMediaStreamSource(new MediaStream([t]))
    src.connect(bus)
    sources.set(key, src)
  } catch {
    /* track not ready */
  }
}
function unmixTrack(key: string) {
  sources.get(key)?.disconnect()
  sources.delete(key)
}

function announceRecording(on: boolean) {
  void room?.send({ k: 'rec', on }).catch(() => {})
}

/** After my microphone was started again: put the new one into the recording. */
function remixLocal() {
  if (!ctx || !room) return
  unmixTrack('local')
  const m = room.micTrack()
  if (m) mixTrack('local', m)
}

export const canRecordScreen = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

/** Loads the MP3 encoder in the background, so pressing Record does not have to wait for it. */
/** Hosts can record any call. In a one-on-one call either person can (the other person is told, and sees a recording banner). */
export const canRecordCall = () => st.role === 'host' || (st.direct && !st.meeting)

export function warmRecorder() {
  void import('@breezystack/lamejs').catch(() => undefined)
}

export async function startRecording(what: 'audio' | 'screen' = 'audio') {
  if (!room || !canRecordCall() || mixer || mp3 || st.recording || st.recStarting) return
  set({ recStarting: true }) // the button answers at once; the recorder finishes starting behind it
  try {
    await startRecordingNow(what)
  } finally {
    set({ recStarting: false })
  }
}

async function startRecordingNow(what: 'audio' | 'screen') {
  if (!room) return
  if (typeof MediaRecorder === 'undefined') return set({ notice: 'Recording is not supported on this browser.' })
  kind = what

  // Ask for the screen first: browsers only allow this right after a tap.
  if (what === 'screen') {
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false })
    } catch {
      return set({ notice: 'Screen recording was cancelled.' })
    }
  }

  ctx = new AudioContext()
  bus = ctx.createGain()
  dest = ctx.createMediaStreamDestination()
  bus.connect(dest)
  // A silent source keeps the recording running even when nobody is talking.
  const keep = ctx.createOscillator()
  const mute = ctx.createGain()
  mute.gain.value = 0
  keep.connect(mute).connect(bus)
  keep.start()
  for (const [key, t] of room.audioTracks()) mixTrack(key, t)
  const mine = room.micTrack()
  if (mine) mixTrack('local', mine)

  chunks = []
  recStarted = Date.now()

  if (what === 'screen') {
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
    const stream = new MediaStream([...display!.getVideoTracks(), ...dest.stream.getAudioTracks()])
    mixer = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 64000 })
    mixer.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
    display!.getVideoTracks()[0].onended = () => stopRecording() // the browser's own "Stop sharing" button
    mixer.start(2000)
  } else {
    const want = getRecFormat()
    let use = resolveRecFormat(want)
    if (use === 'mp3' && !canEncodeMp3(ctx)) use = resolveRecFormat(want === 'mp3' ? 'aac' : want) === 'mp3' ? null : resolveRecFormat(want === 'mp3' ? 'aac' : want)
    if (!use) {
      void ctx.close().catch(() => {})
      ctx = bus = dest = null
      return set({ notice: 'This phone cannot record audio in the browser.' })
    }
    recFormat = use
    if (use === 'mp3') {
      mp3 = await startMp3(ctx, bus)
    } else {
      const type = RECORDER_TYPES[use].find((t) => MediaRecorder.isTypeSupported(t))
      mixer = new MediaRecorder(dest.stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: use === 'aac' ? 48000 : 32000 })
      mixer.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
      mixer.start(2000)
    }
    if (use !== want) set({ notice: `${LABEL[want]} is not available on this phone, so this call is recorded as ${LABEL[use]}.` })
  }
  set({ recording: true, recordingBy: 'You', recKind: what })
  announceRecording(true)
}

function fileLabel(title: string, when: Date) {
  return `${title} – ${when.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}

function saveAudioRecording(blob: Blob, ext: string, title: string, cid: string, seconds: number) {
  const when = new Date()
  void addLocalAudio(
    {
      id: `rec-${when.getTime()}`,
      name: `Call recording – ${fileLabel(title, when)}.${ext}`,
      from: 'you',
      conversation_id: cid,
      size: blob.size,
      duration: seconds,
      added_at: Date.now(),
    },
    blob,
  ).catch(() => {})
}

function downloadVideo(blob: Blob, title: string) {
  const when = new Date()
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `Screen recording – ${fileLabel(title, when)}.${ext}`.replace(/[\\/:*?"<>|]/g, '-')
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

function stopMixer(save: boolean) {
  const m = mixer
  const enc = mp3
  const k = kind
  const fmt = recFormat
  const title = st.title
  const cid = st.cid
  const seconds = (Date.now() - recStarted) / 1000
  mixer = null
  mp3 = null
  const finish = () => {
    display?.getTracks().forEach((t) => t.stop())
    display = null
    sources.forEach((s) => s.disconnect())
    sources.clear()
    void ctx?.close().catch(() => {})
    ctx = null
    bus = null
    dest = null
  }
  if (enc) {
    const blob = enc.stop()
    finish()
    if (save && blob.size > 0) saveAudioRecording(blob, EXTENSION.mp3, title, cid, seconds)
    return
  }
  if (!m) return finish()
  m.onstop = () => {
    finish()
    if (!save || chunks.length === 0) return
    const blob = new Blob(chunks, { type: m.mimeType || (k === 'screen' ? 'video/webm' : 'audio/webm') })
    chunks = []
    if (k === 'screen') downloadVideo(blob, title)
    else saveAudioRecording(blob, EXTENSION[fmt], title, cid, seconds)
  }
  if (m.state !== 'inactive') m.stop()
  else m.onstop(new Event('stop'))
}

export function stopRecording() {
  if (!mixer && !mp3) return
  const k = kind
  stopMixer(true)
  set({
    recording: false,
    recordingBy: '',
    recKind: '',
    notice: k === 'screen' ? 'Screen recording saved to your Downloads.' : `Recording saved in your Audio tab as ${LABEL[recFormat]}. There you can share it, send it to a chat or save it to your phone.`,
  })
  if (room && room.connected) announceRecording(false)
}

// ---------- reading the state ----------

export const useCall = (): CallState =>
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => void subs.delete(f)
    },
    () => st,
  )

export const inCallWith = (cid: string) => st.phase !== 'idle' && st.cid === cid

/**
 * Speaker button: switches where the call sound comes out (loudspeaker, earpiece, headset, Bluetooth)
 * when the browser lets apps choose. Many phones do not, and then the phone's own volume keys are used.
 */
export async function cycleSpeaker() {
  try {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
    if (list.length < 2 || !room?.canChooseSink) {
      return set({ notice: 'This phone does not let a web app choose the speaker. Use the volume keys or a headset. A Kinspirit phone app can add this later.' })
    }
    const at = list.findIndex((d) => d.deviceId === st.speaker)
    const next = list[(at + 1) % list.length]
    await room.setSink(next.deviceId)
    set({ speaker: next.deviceId, notice: `Sound now plays on ${next.label || 'the next speaker'}.` })
  } catch {
    set({ notice: 'Could not switch the speaker on this phone.' })
  }
}

/** "Add": ring another person into this call. They can join even if they are not in this chat. */
export async function addToCall(person: { id: string; username: string }): Promise<void> {
  if (!st.cid || st.phase === 'idle') return
  try {
    await inviteToCall(st.cid, person.id)
    set({ notice: `Ringing @${person.username}…` })
  } catch (e) {
    set({ notice: e instanceof ApiError ? e.message : 'Could not add them. Check your internet.' })
  }
}

/** Tap to hear the call (needed once after a refresh, because browsers block sound until you touch the page). */
export function enableSound() {
  if (room?.resumeSound()) set({ needsSound: false })
}
