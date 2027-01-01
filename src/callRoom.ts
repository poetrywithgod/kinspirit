// One Agora call room: sound and video (Agora RTC) plus the small messages between people (Agora Signaling / RTM).
// call.ts uses this and keeps the app side (rings, host rules, recording, notices). Nothing else imports the Agora SDKs.
//
// How a call is put together:
//   - Main connection: my microphone and camera. uid = rtcUidOf(my id) (even).
//   - Screen connection (only while I present): a second connection with uid = screenUidOf(my id) (odd),
//     because Agora lets one connection publish only one video.
//   - Signaling: messages such as "I am away", "recording", a Bible passage, host commands. Everyone in the call is
//     also in the Signaling channel, which is also how a uid is matched to a person (we hash each person's id).
// Both SDKs are loaded only when a call starts, so they are not part of the main app download.
import type {
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  ICameraVideoTrack,
  ILocalVideoTrack,
  IMicrophoneAudioTrack,
  IRemoteAudioTrack,
} from 'agora-rtc-sdk-ng'
import type { RTMClient, RTMEvents } from 'agora-rtm'
import { isScreenUid, rtcUidOf } from './callIds'
import { HOST_ONLY, decodeWire, encodeWire, type Wire } from './callWire'

type AgoraRtc = typeof import('agora-rtc-sdk-ng').default
type RtmCtor = new (appId: string, userId: string, config?: { presenceTimeout?: number; logUpload?: boolean }) => RTMClient

/** The SDK loaders. Tests swap these for fakes. */
export type Libs = { rtc: () => Promise<AgoraRtc>; rtm: () => Promise<RtmCtor> }
export const defaultLibs: Libs = {
  rtc: async () => (await import('agora-rtc-sdk-ng')).default,
  rtm: async () => {
    const m = (await import('agora-rtm')) as unknown as { default?: { RTM?: RtmCtor }; RTM?: RtmCtor; RTMClient?: RtmCtor }
    const ctor = m.default?.RTM ?? m.RTM ?? m.RTMClient
    if (!ctor) throw new Error('Agora Signaling did not load')
    return ctor
  },
}

/** Starts downloading the two Agora libraries in the background (they are big, and only calls need them). */
export function warmCall(libs: Libs = defaultLibs) {
  void libs.rtc().catch(() => undefined)
  void libs.rtm().catch(() => undefined)
}

/** What the server gives a person who joins (see supabase/functions/agora-token). */
export type Pass = {
  app: string
  channel: string
  uid: number
  token: string
  me: string // my account id
  name: string // my username
  role: 'host' | 'member'
  locked: boolean
  hosts: string[] // account ids of the hosts of this call
}
/** The pass for the second (screen) connection. */
export type ScreenPass = { app: string; channel: string; uid: number; token: string }

export type CloseWhy = 'removed' | 'lost'

export type Hooks = {
  onChange: () => void
  /** A message from someone else. Host-only messages are already checked: they only arrive when a host sent them. */
  onMessage: (from: string, msg: Wire, direct: boolean) => void
  onPeerJoin: (userId: string) => void
  onPeerLeave: (userId: string) => void
  onReconnecting: (on: boolean) => void
  onClosed: (why: CloseWhy) => void
  onNeedSound: (on: boolean) => void
  /** Someone's microphone sound became available (track) or went away (null). Used by the recorder. */
  onAudioTrack: (key: string, track: MediaStreamTrack | null) => void
  /** My screen share ended by itself (the browser's "Stop sharing" button). */
  onShareEnded: () => void
  /** A new pass for the same call, used to renew the token before it expires. */
  renewPass: () => Promise<Pass>
  screenPass: () => Promise<ScreenPass>
}

export type Peer = { uid: number; userId: string | null; hasAudio: boolean; hasVideo: boolean; sharing: boolean; speaking: boolean }

const SPEAKING = 0.04

/** How long joining waits for Signaling before carrying on without it. */
const SIGNAL_WAIT_MS = 2500

/** True when the person (or the browser) said no to the microphone, camera or screen. */
export function isDenied(e: unknown): boolean {
  const x = e as { code?: string; name?: string } | null
  return x?.code === 'PERMISSION_DENIED' || x?.name === 'NotAllowedError' || x?.name === 'SecurityError'
}

export class CallRoom {
  readonly me: string
  readonly name: string
  readonly uid: number
  readonly hosts: Set<string>

  private pass: Pass
  private libs: Libs
  private hooks: Hooks
  private rtc!: AgoraRtc
  private client: IAgoraRTCClient | null = null
  private screenClient: IAgoraRTCClient | null = null
  private rtm: RTMClient | null = null
  private mic: IMicrophoneAudioTrack | null = null
  private cam: ICameraVideoTrack | null = null
  private facing: 'user' | 'environment' = 'user'
  private saver = false
  private weak = false
  private share: ILocalVideoTrack | null = null
  private roster = new Map<number, string>() // uid -> account id, from the Signaling channel
  private audio = new Map<number, IRemoteAudioTrack>() // uid -> their sound track
  private silenced = new Set<number>()
  private speaking = new Set<number>()
  private mySpeaking = false
  private sink = ''
  private timer = 0
  private closed = false
  private rtmOn = false
  private retryTimer = 0
  private micBusy: Promise<unknown> = Promise.resolve()

  constructor(pass: Pass, hooks: Hooks, libs: Libs = defaultLibs) {
    this.pass = pass
    this.me = pass.me
    this.name = pass.name
    this.uid = pass.uid
    this.hosts = new Set(pass.hosts)
    this.hooks = hooks
    this.libs = libs
    this.roster.set(pass.uid, pass.me)
  }

  // ---------- joining and leaving ----------

  async connect(): Promise<void> {
    const p = this.pass
    this.rtc = await this.libs.rtc()
    const client = this.rtc.createClient({ mode: 'rtc', codec: 'vp8' })
    this.client = client
    this.listen(client)
    try {
      this.rtc.on('autoplay-failed', this.autoplayFailed)
    } catch {
      /* older SDK */
    }
    await client.join(p.app, p.channel, p.token, p.uid)
    // Hung up while still joining: get out again, or I would stay in the call unseen.
    if (this.closed) return void (await client.leave?.()?.catch(() => undefined))
    // On a weak network the call must not wait for Signaling (names and extras): give it a moment, then go on
    // and let it finish behind the scenes.
    let late = 0
    await Promise.race([this.signalingWithRetry(), new Promise<void>((r) => (late = window.setTimeout(r, SIGNAL_WAIT_MS)))])
    window.clearTimeout(late)
    if (this.closed) return
    this.timer = window.setInterval(() => this.pollVolume(), 250)
  }

  private async signalingWithRetry(attempt = 0): Promise<void> {
    try {
      await this.joinSignaling()
    } catch {
      // Without Signaling the call still works; extras (away, verses, host commands) are off until a retry works.
      this.rtmOn = false
      const delay = [3000, 8000, 20000][attempt]
      if (delay === undefined || this.closed) return
      this.retryTimer = window.setTimeout(() => void this.signalingWithRetry(attempt + 1), delay)
    }
  }

  /** Accounts learned another way (from the server), so people are named even when Signaling is slow or off. */
  learn(ids: string[]) {
    let added = false
    for (const id of ids) {
      const uid = rtcUidOf(id)
      if (this.roster.get(uid) === id) continue
      this.roster.set(uid, id)
      added = true
    }
    if (added) this.hooks.onChange()
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    window.clearTimeout(this.retryTimer)
    window.clearInterval(this.timer)
    try {
      this.rtc?.off('autoplay-failed', this.autoplayFailed)
    } catch {
      /* ignore */
    }
    for (const t of [this.mic, this.cam, this.share]) {
      try {
        t?.stop()
        t?.close()
      } catch {
        /* already closed */
      }
    }
    this.mic = this.cam = this.share = null
    const rtm = this.rtm
    this.rtm = null
    const sc = this.screenClient
    this.screenClient = null
    const c = this.client
    this.client = null
    this.audio.clear()
    await Promise.allSettled([
      sc?.leave(),
      c?.leave(),
      (async () => {
        if (!rtm) return
        await rtm.unsubscribe(this.pass.channel).catch(() => undefined)
        await rtm.logout().catch(() => undefined)
      })(),
    ])
  }

  private autoplayFailed = () => this.hooks.onNeedSound(true)

  // ---------- events from Agora ----------

  private listen(c: IAgoraRTCClient) {
    c.on('user-joined', () => this.hooks.onChange())
    c.on('user-left', (u) => {
      const uid = Number(u.uid)
      this.audio.delete(uid)
      this.speaking.delete(uid)
      this.silenced.delete(uid)
      this.hooks.onAudioTrack(String(uid), null)
      this.hooks.onChange()
    })
    c.on('user-published', (u, kind) => void this.take(c, u, kind))
    c.on('user-unpublished', (u, kind) => {
      if (kind === 'audio') {
        this.audio.delete(Number(u.uid))
        this.hooks.onAudioTrack(String(u.uid), null)
      }
      this.hooks.onChange()
    })
    c.on('connection-state-change', (cur, _prev, reason) => {
      if (this.closed || c !== this.client) return
      if (cur === 'RECONNECTING') return this.hooks.onReconnecting(true)
      if (cur === 'CONNECTED') return this.hooks.onReconnecting(false)
      if (cur !== 'DISCONNECTED') return
      if (reason === 'LEAVE') return
      if (reason === 'UID_BANNED' || reason === 'CHANNEL_BANNED' || reason === 'IP_BANNED') return this.hooks.onClosed('removed')
      this.hooks.onClosed('lost')
    })
    let bad = 0
    c.on('network-quality', (q) => {
      if (this.closed || c !== this.client) return
      // 4 and up is poor. A few seconds in a row, so one hiccup says nothing.
      bad = Math.max(q.uplinkNetworkQuality, q.downlinkNetworkQuality) >= 4 ? Math.min(bad + 1, 3) : Math.max(bad - 1, 0)
      const weak = bad >= 3 ? true : bad === 0 ? false : this.weak
      if (weak === this.weak) return
      this.weak = weak
      this.hooks.onChange()
    })
    c.on('token-privilege-will-expire', () => void this.renew())
    c.on('token-privilege-did-expire', () => void this.renew().catch(() => this.hooks.onClosed('lost')))
  }

  /** Subscribes to what someone published (Agora needs this again each time they switch it back on). */
  private async take(c: IAgoraRTCClient, u: IAgoraRTCRemoteUser, kind: 'audio' | 'video' | 'datachannel') {
    if (kind !== 'audio' && kind !== 'video') return
    try {
      await c.subscribe(u, kind)
    } catch {
      return // they left or changed their mind meanwhile
    }
    if (this.closed || c !== this.client) return
    if (kind === 'audio' && u.audioTrack) {
      const t = u.audioTrack
      const uid = Number(u.uid)
      this.audio.set(uid, t)
      t.setVolume(this.silenced.has(uid) ? 0 : 100)
      if (this.sink) void t.setPlaybackDevice(this.sink).catch(() => undefined)
      try {
        t.play()
      } catch {
        this.hooks.onNeedSound(true)
      }
      this.hooks.onAudioTrack(String(u.uid), t.getMediaStreamTrack())
    }
    this.hooks.onChange()
  }

  private async renew() {
    const fresh = await this.hooks.renewPass()
    if (this.closed) return
    this.pass = { ...this.pass, token: fresh.token }
    await this.client?.renewToken(fresh.token)
    await this.rtm?.renewToken(fresh.token).catch(() => undefined)
  }

  // ---------- Signaling ----------

  private async joinSignaling() {
    const p = this.pass
    const RTM = await this.libs.rtm()
    const rtm = new RTM(p.app, p.me, { presenceTimeout: 30, logUpload: false })
    rtm.addEventListener('message', this.onRtmMessage)
    rtm.addEventListener('presence', this.onRtmPresence)
    try {
      await rtm.login({ token: this.pass.token })
      await rtm.subscribe(p.channel, { withMessage: true, withPresence: true })
    } catch (e) {
      void rtm.logout().catch(() => undefined)
      throw e
    }
    if (this.closed) return void rtm.logout().catch(() => undefined)
    this.rtm = rtm
    this.rtmOn = true
    await this.loadRoster()
  }

  private onRtmMessage = (e: RTMEvents.MessageEvent) => {
    if (this.closed || e.publisher === this.me) return
    const msg = decodeWire(e.message)
    if (!msg) return
    if (HOST_ONLY.has(msg.k) && !this.hosts.has(e.publisher)) return
    this.hooks.onMessage(e.publisher, msg, e.channelType === 'USER')
  }

  private onRtmPresence = (e: RTMEvents.PresenceEvent) => {
    if (this.closed || e.channelType !== 'MESSAGE') return
    if (e.eventType === 'SNAPSHOT') return void this.loadRoster()
    if (!e.publisher || e.publisher === this.me) return
    if (e.eventType === 'REMOTE_JOIN') {
      this.roster.set(rtcUidOf(e.publisher), e.publisher)
      this.hooks.onChange()
      this.hooks.onPeerJoin(e.publisher)
    } else if (e.eventType === 'REMOTE_LEAVE' || e.eventType === 'REMOTE_TIMEOUT') {
      this.roster.delete(rtcUidOf(e.publisher))
      this.hooks.onPeerLeave(e.publisher)
      this.hooks.onChange()
    }
  }

  /** Who is in the Signaling channel (the list is paged, up to 50 people at a time). */
  private async loadRoster() {
    const rtm = this.rtm
    if (!rtm) return
    const ids: string[] = []
    let page = ''
    for (let i = 0; i < 10; i++) {
      const r = await rtm.presence.whoNow(this.pass.channel, 'MESSAGE', { includedUserId: true, includedState: false, ...(page ? { page } : {}) })
      for (const o of r.occupants ?? []) ids.push(o.userId)
      page = r.nextPage || ''
      if (!page) break
    }
    for (const id of ids) this.roster.set(rtcUidOf(id), id)
    this.hooks.onChange()
  }

  /** Does Signaling work in this call? */
  get signaling() {
    return this.rtmOn
  }

  /** A message to everyone in the call. */
  async send(msg: Wire): Promise<void> {
    if (!this.rtm) throw new Error('Signaling is off')
    await this.rtm.publish(this.pass.channel, encodeWire(msg), { channelType: 'MESSAGE' })
  }

  /** A message to one person. */
  async sendTo(userId: string, msg: Wire): Promise<void> {
    if (!this.rtm) throw new Error('Signaling is off')
    await this.rtm.publish(userId, encodeWire(msg), { channelType: 'USER' })
  }

  // ---------- who is here ----------

  /** The other people in the call (screen connections are folded into their owner). */
  peers(): Peer[] {
    const users = this.client?.remoteUsers ?? []
    const screens = new Map<number, IAgoraRTCRemoteUser>()
    for (const u of users) if (isScreenUid(Number(u.uid))) screens.set(Number(u.uid) - 1, u)
    const out: Peer[] = []
    for (const u of users) {
      const uid = Number(u.uid)
      if (isScreenUid(uid)) continue
      out.push({
        uid,
        userId: this.roster.get(uid) ?? null,
        hasAudio: !!u.hasAudio,
        hasVideo: !!u.hasVideo,
        sharing: !!screens.get(uid)?.hasVideo,
        speaking: this.speaking.has(uid),
      })
    }
    return out
  }

  /** Someone sharing their screen, slides or camera from another person's connection, if any. */
  remoteSharer(): { uid: number; identity: string } | undefined {
    for (const u of this.client?.remoteUsers ?? []) {
      const uid = Number(u.uid)
      if (isScreenUid(uid) && u.hasVideo) return { uid: uid - 1, identity: this.roster.get(uid - 1) ?? `uid:${uid - 1}` }
    }
    return undefined
  }

  get micOn(): boolean {
    return !!this.mic && !this.mic.muted
  }
  get camOn(): boolean {
    return !!this.cam && !this.cam.muted
  }
  get sharing(): boolean {
    return !!this.share
  }
  get iAmSpeaking(): boolean {
    return this.mySpeaking
  }
  get connected(): boolean {
    return !this.closed && this.client?.connectionState === 'CONNECTED'
  }

  /** The video picture of someone's camera (my own when `userId` is me). */
  cameraOf(userId: string): MediaStreamTrack | undefined {
    if (userId === this.me) return this.cam && !this.cam.muted ? this.cam.getMediaStreamTrack() : undefined
    const uid = this.uidOf(userId)
    const u = this.client?.remoteUsers.find((x) => Number(x.uid) === uid)
    return u?.hasVideo && u.videoTrack ? u.videoTrack.getMediaStreamTrack() : undefined
  }

  /** The shared screen of whoever is sharing (me or someone else). */
  screenOf(): { track: MediaStreamTrack; identity: string } | undefined {
    if (this.share) return { track: this.share.getMediaStreamTrack(), identity: this.me }
    for (const u of this.client?.remoteUsers ?? []) {
      const uid = Number(u.uid)
      if (isScreenUid(uid) && u.hasVideo && u.videoTrack) return { track: u.videoTrack.getMediaStreamTrack(), identity: this.roster.get(uid - 1) ?? `uid:${uid - 1}` }
    }
    return undefined
  }

  /** The sound tracks of everyone else (for the recorder). */
  audioTracks(): [string, MediaStreamTrack][] {
    return [...this.audio].map(([uid, t]) => [String(uid), t.getMediaStreamTrack()] as [string, MediaStreamTrack])
  }
  /** My own microphone (for the recorder). */
  micTrack(): MediaStreamTrack | undefined {
    return this.mic?.getMediaStreamTrack()
  }

  private uidOf(userId: string): number {
    if (userId.startsWith('uid:')) return Number(userId.slice(4))
    for (const [uid, id] of this.roster) if (id === userId) return uid
    return rtcUidOf(userId)
  }

  private pollVolume() {
    if (this.closed) return
    const now = new Set<number>()
    for (const [uid, t] of this.audio) {
      try {
        if (t.getVolumeLevel() > SPEAKING) now.add(uid)
      } catch {
        /* track closed */
      }
    }
    let me = false
    try {
      me = !!this.mic && !this.mic.muted && this.mic.getVolumeLevel() > SPEAKING
    } catch {
      /* track closed */
    }
    const same = now.size === this.speaking.size && [...now].every((u) => this.speaking.has(u))
    if (same && me === this.mySpeaking) return
    this.speaking = now
    this.mySpeaking = me
    this.hooks.onChange()
  }

  // ---------- my microphone ----------

  /** Switches my microphone on or off. Turning it on the first time asks the browser for permission. */
  setMic(on: boolean): Promise<void> {
    const run = this.micBusy.then(() => this.setMicNow(on))
    this.micBusy = run.catch(() => undefined)
    return run
  }

  private async setMicNow(on: boolean) {
    const client = this.client
    if (!client) return
    if (!on) {
      if (this.mic) await this.mic.setMuted(true)
      return this.hooks.onChange()
    }
    if (this.mic && this.mic.getMediaStreamTrack().readyState === 'ended') {
      // the phone took the microphone away: start over
      await client.unpublish(this.mic).catch(() => undefined)
      this.mic.close()
      this.mic = null
    }
    if (!this.mic) {
      const t = await this.rtc.createMicrophoneAudioTrack({ encoderConfig: 'speech_low_quality', AEC: true, ANS: true, AGC: true, DTX: true })
      if (this.closed) return t.close()
      this.mic = t
      await client.publish(t)
    } else {
      await this.mic.setMuted(false)
    }
    this.hooks.onChange()
  }

  /** Throws the microphone away and starts it again (after the phone took it back). */
  restartMic(): Promise<void> {
    const run = this.micBusy.then(async () => {
      const old = this.mic
      this.mic = null
      if (old) {
        await this.client?.unpublish(old).catch(() => undefined)
        old.stop()
        old.close()
      }
      await this.setMicNow(true)
    })
    this.micBusy = run.catch(() => undefined)
    return run
  }

  /** The phone paused or lost the microphone while the app was away? */
  micBroken(): boolean {
    const t = this.mic?.getMediaStreamTrack()
    return !t || t.readyState === 'ended' || t.muted
  }

  // ---------- my camera ----------

  async setCamera(on: boolean, saver: boolean): Promise<void> {
    const client = this.client
    if (!client) return
    if (!on) {
      const t = this.cam
      this.cam = null
      if (t) {
        await client.unpublish(t).catch(() => undefined)
        t.stop()
        t.close()
      }
      return this.hooks.onChange()
    }
    if (this.cam) return
    this.saver = saver
    const max = saver ? 70 : 150
    const t = await this.rtc.createCameraVideoTrack({
      facingMode: this.facing,
      optimizationMode: 'motion',
      encoderConfig: { width: saver ? 240 : 480, height: saver ? 180 : 360, frameRate: saver ? 10 : 15, bitrateMax: max, bitrateMin: Math.round(max / 4) },
    })
    if (this.closed) return void t.close()
    try {
      await client.publish(t)
    } catch (e) {
      t.stop()
      t.close()
      throw e
    }
    this.cam = t
    this.hooks.onChange()
  }

  /** Changes between the front and back camera. The old one is released first (phones allow one at a time). */
  async flipCamera(): Promise<void> {
    if (!this.cam) return
    const was = this.facing
    await this.setCamera(false, false)
    this.facing = was === 'user' ? 'environment' : 'user'
    try {
      await this.setCamera(true, this.saver)
    } catch (e) {
      this.facing = was // no second camera: go back to the one that worked
      await this.setCamera(true, this.saver)
      throw e
    }
  }
  get facingBack(): boolean {
    return this.facing === 'environment'
  }
  /** The phone paused or took the camera while the app was away? */
  camBroken(): boolean {
    return !!this.cam && this.cam.getMediaStreamTrack().readyState === 'ended'
  }
  async restartCamera(): Promise<void> {
    await this.setCamera(false, false)
    await this.setCamera(true, this.saver)
  }
  get weakNetwork(): boolean {
    return this.weak
  }

  // ---------- presenting (screen, slides, back camera) ----------

  /** Shares a computer screen. Needs a tap right before (the browser asks which screen). */
  async shareScreen(saver: boolean): Promise<void> {
    const t = await this.rtc.createScreenVideoTrack(
      {
        optimizationMode: 'detail',
        encoderConfig: { width: 1280, height: 720, frameRate: saver ? 5 : 15, bitrateMax: saver ? 800 : 1500, bitrateMin: 200 },
      },
      'disable',
    )
    await this.publishShare(t)
  }

  /** Shares a picture track made by the app (the slide show). */
  async shareTrack(track: MediaStreamTrack, saver: boolean): Promise<void> {
    const max = saver ? 150 : 400
    const t = this.rtc.createCustomVideoTrack({
      mediaStreamTrack: track,
      optimizationMode: 'detail',
      frameRate: saver ? 3 : 5,
      bitrateMax: max,
      bitrateMin: Math.round(max / 4),
    })
    await this.publishShare(t)
  }

  /** Shares what the back camera sees. */
  async shareBackCamera(saver: boolean): Promise<void> {
    const max = saver ? 150 : 400
    const t = await this.rtc.createCameraVideoTrack({
      facingMode: 'environment',
      optimizationMode: 'detail',
      encoderConfig: { width: saver ? 640 : 960, height: saver ? 360 : 540, frameRate: saver ? 3 : 5, bitrateMax: max, bitrateMin: Math.round(max / 4) },
    })
    await this.publishShare(t)
  }

  private async publishShare(t: ILocalVideoTrack) {
    if (this.closed) return void t.close()
    await this.stopShare()
    try {
      const sp = await this.hooks.screenPass()
      const sc = this.rtc.createClient({ mode: 'rtc', codec: 'vp8' })
      this.screenClient = sc
      await sc.join(sp.app, sp.channel, sp.token, sp.uid)
      if (this.closed || this.screenClient !== sc) throw new Error('closed')
      await sc.publish(t)
    } catch (e) {
      const sc = this.screenClient
      this.screenClient = null
      void sc?.leave().catch(() => undefined)
      t.stop()
      t.close()
      throw e
    }
    this.share = t
    t.on('track-ended', () => {
      if (this.share !== t) return
      void this.stopShare().then(() => this.hooks.onShareEnded())
    })
    this.hooks.onChange()
  }

  async stopShare(): Promise<void> {
    const t = this.share
    const sc = this.screenClient
    this.share = null
    this.screenClient = null
    if (t) {
      try {
        t.stop()
        t.close()
      } catch {
        /* already closed */
      }
    }
    if (sc) await sc.leave().catch(() => undefined)
    if (t) this.hooks.onChange()
  }

  // ---------- sound for me ----------

  /** Turns one person's sound off or on, just for me. */
  silence(userId: string, on: boolean) {
    const uid = this.uidOf(userId)
    if (on) this.silenced.add(uid)
    else this.silenced.delete(uid)
    this.audio.get(uid)?.setVolume(on ? 0 : 100)
  }

  /** Plays the sound of the call again (browsers keep it quiet until a tap). */
  resumeSound(): boolean {
    let ok = true
    for (const t of this.audio.values()) {
      try {
        t.play()
      } catch {
        ok = false
      }
    }
    return ok
  }

  /** Where the call sound comes out. Throws if this browser cannot choose. */
  async setSink(deviceId: string): Promise<void> {
    if (!this.audio.size) throw new Error('no sound yet')
    await Promise.all([...this.audio.values()].map((t) => t.setPlaybackDevice(deviceId)))
    this.sink = deviceId
  }
  get canChooseSink() {
    return this.audio.size > 0
  }
}
