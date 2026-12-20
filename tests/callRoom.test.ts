// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CallRoom, isDenied, type Hooks, type Libs, type Pass } from '../src/callRoom'
import { rtcUidOf, screenUidOf } from '../src/callIds'

// ---- fake Agora ----
type Fn = (...a: any[]) => void
class Emitter {
  handlers = new Map<string, Fn[]>()
  on(e: string, f: Fn) {
    this.handlers.set(e, [...(this.handlers.get(e) ?? []), f])
  }
  off(e: string, f: Fn) {
    this.handlers.set(e, (this.handlers.get(e) ?? []).filter((x) => x !== f))
  }
  emit(e: string, ...a: unknown[]) {
    for (const f of this.handlers.get(e) ?? []) f(...a)
  }
}
const mst = (extra = {}) => ({ readyState: 'live', muted: false, ...extra }) as unknown as MediaStreamTrack

class FakeTrack extends Emitter {
  muted = false
  stopped = false
  closed = false
  played = 0
  volume = 100
  level = 0
  sink = ''
  mediaTrack = mst()
  setMuted = vi.fn(async (m: boolean) => void (this.muted = m))
  stop() {
    this.stopped = true
  }
  close() {
    this.closed = true
  }
  getMediaStreamTrack() {
    return this.mediaTrack
  }
  getVolumeLevel() {
    return this.level
  }
  play() {
    this.played++
  }
  setVolume(v: number) {
    this.volume = v
  }
  setPlaybackDevice = vi.fn(async (id: string) => void (this.sink = id))
}

class FakeClient extends Emitter {
  remoteUsers: any[] = []
  connectionState = 'DISCONNECTED'
  joined: unknown[] | null = null
  published: FakeTrack[] = []
  left = false
  join = vi.fn(async (...a: unknown[]) => {
    this.joined = a
    this.connectionState = 'CONNECTED'
    return a[3]
  })
  leave = vi.fn(async () => void (this.left = true))
  publish = vi.fn(async (t: FakeTrack) => void this.published.push(t))
  unpublish = vi.fn(async (t: FakeTrack) => void (this.published = this.published.filter((x) => x !== t)))
  subscribe = vi.fn(async (u: any, kind: 'audio' | 'video') => {
    if (kind === 'audio') u.audioTrack = u.audioTrack ?? new FakeTrack()
    else u.videoTrack = u.videoTrack ?? new FakeTrack()
  })
  renewToken = vi.fn(async () => undefined)
}

class FakeRtc extends Emitter {
  clients: FakeClient[] = []
  mics: FakeTrack[] = []
  cams: any[] = []
  customs: any[] = []
  screens: any[] = []
  failMic: unknown = null
  createClient = vi.fn(() => {
    const c = new FakeClient()
    this.clients.push(c)
    return c
  })
  createMicrophoneAudioTrack = vi.fn(async (cfg: unknown) => {
    if (this.failMic) throw this.failMic
    const t = new FakeTrack()
    this.mics.push(t)
    ;(t as any).cfg = cfg
    return t
  })
  createCameraVideoTrack = vi.fn(async (cfg: unknown) => {
    const t = new FakeTrack()
    ;(t as any).cfg = cfg
    this.cams.push(t)
    return t
  })
  createCustomVideoTrack = vi.fn((cfg: unknown) => {
    const t = new FakeTrack()
    ;(t as any).cfg = cfg
    this.customs.push(t)
    return t
  })
  createScreenVideoTrack = vi.fn(async (cfg: unknown) => {
    const t = new FakeTrack()
    ;(t as any).cfg = cfg
    this.screens.push(t)
    return t
  })
}

class FakeRtm extends Emitter {
  static last: FakeRtm
  static failLogin = false
  static occupants: string[][] = [[]]
  args: unknown[]
  published: { channel: string; message: string; opts: any }[] = []
  loggedIn: unknown = null
  subscribed: unknown = null
  loggedOut = false
  constructor(...args: unknown[]) {
    super()
    this.args = args
    FakeRtm.last = this
  }
  addEventListener(e: string, f: Fn) {
    this.on(e, f)
  }
  removeEventListener(e: string, f: Fn) {
    this.off(e, f)
  }
  login = vi.fn(async (o: unknown) => {
    if (FakeRtm.failLogin) throw new Error('rtm down')
    this.loggedIn = o
  })
  subscribe = vi.fn(async (ch: string, o: unknown) => void (this.subscribed = [ch, o]))
  unsubscribe = vi.fn(async () => undefined)
  logout = vi.fn(async () => void (this.loggedOut = true))
  renewToken = vi.fn(async () => undefined)
  publish = vi.fn(async (channel: string, message: string, opts: unknown) => void this.published.push({ channel, message, opts }))
  presence = {
    whoNow: vi.fn(async (_ch: string, _t: string, o: { page?: string }) => {
      const pageNo = o.page ? Number(o.page) : 0
      const list = FakeRtm.occupants[pageNo] ?? []
      return { totalOccupancy: list.length, occupants: list.map((userId) => ({ userId, states: {} })), nextPage: pageNo + 1 < FakeRtm.occupants.length ? String(pageNo + 1) : '' }
    }),
  }
}

const ME = '11111111-1111-4111-8111-111111111111'
const HOST = '22222222-2222-4222-8222-222222222222'
const BOB = '33333333-3333-4333-8333-333333333333'
const CAL = '44444444-4444-4444-8444-444444444444'

const pass = (over: Partial<Pass> = {}): Pass => ({
  app: 'APPID',
  channel: 'kin-chat1',
  uid: rtcUidOf(ME),
  token: 'TOKEN',
  me: ME,
  name: 'me_user',
  role: 'member',
  locked: false,
  hosts: [HOST],
  ...over,
})

let rtc: FakeRtc
const libs = (): Libs => ({ rtc: async () => rtc as any, rtm: async () => FakeRtm as any })
const mkHooks = () => ({
  onChange: vi.fn(),
  onMessage: vi.fn(),
  onPeerJoin: vi.fn(),
  onPeerLeave: vi.fn(),
  onReconnecting: vi.fn(),
  onClosed: vi.fn(),
  onNeedSound: vi.fn(),
  onAudioTrack: vi.fn(),
  onShareEnded: vi.fn(),
  renewPass: vi.fn(async () => pass({ token: 'NEWTOKEN' })),
  screenPass: vi.fn(async () => ({ app: 'APPID', channel: 'kin-chat1', uid: screenUidOf(ME), token: 'SCREENTOKEN' })),
})
const main = () => rtc.clients[0]
const flush = () => new Promise((r) => setTimeout(r, 0))

async function open(over: Partial<Pass> = {}) {
  const hooks = mkHooks()
  const room = new CallRoom(pass(over), hooks as unknown as Hooks, libs())
  await room.connect()
  return { room, hooks }
}
const remote = (uid: number, over: Record<string, unknown> = {}) => ({ uid, hasAudio: false, hasVideo: false, ...over })

beforeEach(() => {
  rtc = new FakeRtc()
  FakeRtm.failLogin = false
  FakeRtm.occupants = [[]]
})
afterEach(() => vi.restoreAllMocks())

describe('joining', () => {
  it('joins the Agora channel with the pass and logs in to Signaling as the person', async () => {
    const { room } = await open()
    expect(main().joined).toEqual(['APPID', 'kin-chat1', 'TOKEN', rtcUidOf(ME)])
    expect(rtc.createClient).toHaveBeenCalledWith({ mode: 'rtc', codec: 'vp8' })
    expect(FakeRtm.last.args[0]).toBe('APPID')
    expect(FakeRtm.last.args[1]).toBe(ME)
    expect(FakeRtm.last.loggedIn).toEqual({ token: 'TOKEN' })
    expect(FakeRtm.last.subscribed).toEqual(['kin-chat1', { withMessage: true, withPresence: true }])
    expect(room.signaling).toBe(true)
    await room.close()
  })
  it('still works as a call when Signaling is down', async () => {
    FakeRtm.failLogin = true
    const { room } = await open()
    expect(room.connected).toBe(true)
    expect(room.signaling).toBe(false)
    await expect(room.send({ k: 'away', v: true })).rejects.toThrow()
    await room.close()
  })
  it('knows the hosts the server named', async () => {
    const { room } = await open()
    expect(room.hosts.has(HOST)).toBe(true)
    expect(room.hosts.has(BOB)).toBe(false)
    await room.close()
  })
})

describe('who is here', () => {
  it('matches Agora numbers to people using the Signaling roster, including a second page', async () => {
    FakeRtm.occupants = [[ME, HOST], [BOB]]
    const { room } = await open()
    main().remoteUsers = [remote(rtcUidOf(HOST), { hasAudio: true }), remote(rtcUidOf(BOB)), remote(rtcUidOf(CAL))]
    const peers = room.peers()
    expect(peers.map((p) => p.userId)).toEqual([HOST, BOB, null]) // Cal is in the call but not in Signaling (yet)
    expect(peers[0]).toMatchObject({ hasAudio: true, hasVideo: false, sharing: false })
    expect(FakeRtm.last.presence.whoNow).toHaveBeenCalledTimes(2)
    await room.close()
  })
  it('folds a screen connection into its owner and does not list it as a person', async () => {
    FakeRtm.occupants = [[BOB]]
    const { room } = await open()
    main().remoteUsers = [remote(rtcUidOf(BOB), { hasAudio: true }), remote(screenUidOf(BOB), { hasVideo: true, videoTrack: new FakeTrack() })]
    const peers = room.peers()
    expect(peers).toHaveLength(1)
    expect(peers[0]).toMatchObject({ userId: BOB, sharing: true })
    expect(room.remoteSharer()).toEqual({ uid: rtcUidOf(BOB), identity: BOB })
    expect(room.screenOf()?.identity).toBe(BOB)
    await room.close()
  })
  it('tells people joining and leaving apart through presence', async () => {
    const { room, hooks } = await open()
    FakeRtm.last.emit('presence', { eventType: 'REMOTE_JOIN', channelType: 'MESSAGE', publisher: BOB })
    expect(hooks.onPeerJoin).toHaveBeenCalledWith(BOB)
    main().remoteUsers = [remote(rtcUidOf(BOB))]
    expect(room.peers()[0].userId).toBe(BOB)
    FakeRtm.last.emit('presence', { eventType: 'REMOTE_TIMEOUT', channelType: 'MESSAGE', publisher: BOB })
    expect(hooks.onPeerLeave).toHaveBeenCalledWith(BOB)
    expect(room.peers()[0].userId).toBeNull()
    await room.close()
  })
  it('ignores presence of other kinds of channel and of myself', async () => {
    const { room, hooks } = await open()
    FakeRtm.last.emit('presence', { eventType: 'REMOTE_JOIN', channelType: 'USER', publisher: BOB })
    FakeRtm.last.emit('presence', { eventType: 'REMOTE_JOIN', channelType: 'MESSAGE', publisher: ME })
    expect(hooks.onPeerJoin).not.toHaveBeenCalled()
    await room.close()
  })
})

describe('sound and pictures from others', () => {
  it('subscribes, plays their sound and hands the track to the recorder; removes it when they mute', async () => {
    const { room, hooks } = await open()
    const u = remote(rtcUidOf(BOB), { hasAudio: true })
    main().remoteUsers = [u]
    main().emit('user-published', u, 'audio')
    await flush()
    expect(main().subscribe).toHaveBeenCalledWith(u, 'audio')
    const t = u.audioTrack as FakeTrack
    expect(t.played).toBe(1)
    expect(hooks.onAudioTrack).toHaveBeenCalledWith(String(rtcUidOf(BOB)), t.mediaTrack)
    expect(room.audioTracks()).toEqual([[String(rtcUidOf(BOB)), t.mediaTrack]])
    u.hasAudio = false
    main().emit('user-unpublished', u, 'audio')
    expect(hooks.onAudioTrack).toHaveBeenLastCalledWith(String(rtcUidOf(BOB)), null)
    expect(room.audioTracks()).toEqual([])
    // switching the microphone on again subscribes again
    main().emit('user-published', u, 'audio')
    await flush()
    expect(main().subscribe).toHaveBeenCalledTimes(2)
    await room.close()
  })
  it('asks for a tap when the browser blocks sound, and plays again after it', async () => {
    const { room, hooks } = await open()
    rtc.emit('autoplay-failed')
    expect(hooks.onNeedSound).toHaveBeenCalledWith(true)
    const u = remote(rtcUidOf(BOB), { hasAudio: true })
    main().remoteUsers = [u]
    main().emit('user-published', u, 'audio')
    await flush()
    expect(room.resumeSound()).toBe(true)
    expect((u.audioTrack as FakeTrack).played).toBe(2)
    await room.close()
  })
  it('turns one person down for me only', async () => {
    FakeRtm.occupants = [[BOB]]
    const { room } = await open()
    const u = remote(rtcUidOf(BOB), { hasAudio: true })
    main().remoteUsers = [u]
    main().emit('user-published', u, 'audio')
    await flush()
    room.silence(BOB, true)
    expect((u.audioTrack as FakeTrack).volume).toBe(0)
    room.silence(BOB, false)
    expect((u.audioTrack as FakeTrack).volume).toBe(100)
    await room.close()
  })
  it('gives the camera picture of a person, mine included', async () => {
    FakeRtm.occupants = [[BOB]]
    const { room } = await open()
    const v = new FakeTrack()
    main().remoteUsers = [remote(rtcUidOf(BOB), { hasVideo: true, videoTrack: v })]
    expect(room.cameraOf(BOB)).toBe(v.mediaTrack)
    expect(room.cameraOf(`uid:${rtcUidOf(BOB)}`)).toBe(v.mediaTrack)
    expect(room.cameraOf(HOST)).toBeUndefined()
    await room.setCamera(true, false)
    expect(room.cameraOf(ME)).toBe(rtc.cams[0].mediaTrack)
    await room.close()
  })
  it('notices who is speaking', async () => {
    vi.useFakeTimers()
    try {
      const { room, hooks } = await open()
      const u = remote(rtcUidOf(BOB), { hasAudio: true })
      main().remoteUsers = [u]
      main().emit('user-published', u, 'audio')
      await vi.advanceTimersByTimeAsync(10)
      ;(u.audioTrack as FakeTrack).level = 0.4
      hooks.onChange.mockClear()
      await vi.advanceTimersByTimeAsync(300)
      expect(room.peers()[0].speaking).toBe(true)
      expect(hooks.onChange).toHaveBeenCalled()
      ;(u.audioTrack as FakeTrack).level = 0
      await vi.advanceTimersByTimeAsync(300)
      expect(room.peers()[0].speaking).toBe(false)
      await room.close()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('messages', () => {
  const msg = (publisher: string, text: string, channelType = 'MESSAGE') => ({ publisher, message: text, channelType, channelName: 'kin-chat1' })
  it('passes on messages from others', async () => {
    const { room, hooks } = await open()
    FakeRtm.last.emit('message', msg(BOB, '{"k":"away","v":true}'))
    FakeRtm.last.emit('message', msg(BOB, '{"k":"rec","on":true}'))
    expect(hooks.onMessage).toHaveBeenNthCalledWith(1, BOB, { k: 'away', v: true }, false)
    expect(hooks.onMessage).toHaveBeenNthCalledWith(2, BOB, { k: 'rec', on: true }, false)
    await room.close()
  })
  it('only obeys host commands from hosts', async () => {
    const { room, hooks } = await open()
    for (const k of ['{"k":"mute"}', '{"k":"mute_all"}', '{"k":"lock","on":true}', '{"k":"remove"}', '{"k":"end"}']) FakeRtm.last.emit('message', msg(BOB, k, 'USER'))
    expect(hooks.onMessage).not.toHaveBeenCalled()
    FakeRtm.last.emit('message', msg(HOST, '{"k":"remove"}', 'USER'))
    FakeRtm.last.emit('message', msg(HOST, '{"k":"lock","on":true}'))
    FakeRtm.last.emit('message', msg(HOST, '{"k":"end"}'))
    expect(hooks.onMessage).toHaveBeenNthCalledWith(1, HOST, { k: 'remove' }, true)
    expect(hooks.onMessage).toHaveBeenNthCalledWith(2, HOST, { k: 'lock', on: true }, false)
    expect(hooks.onMessage).toHaveBeenNthCalledWith(3, HOST, { k: 'end' }, false)
    await room.close()
  })
  it('ignores my own messages and rubbish', async () => {
    const { room, hooks } = await open()
    FakeRtm.last.emit('message', msg(ME, '{"k":"away","v":true}'))
    FakeRtm.last.emit('message', msg(BOB, 'not json'))
    FakeRtm.last.emit('message', msg(BOB, '{"k":"nuke"}'))
    expect(hooks.onMessage).not.toHaveBeenCalled()
    await room.close()
  })
  it('sends to the whole channel, or to one person', async () => {
    const { room } = await open()
    await room.send({ k: 'rec', on: true })
    await room.sendTo(BOB, { k: 'remove' })
    expect(FakeRtm.last.published).toEqual([
      { channel: 'kin-chat1', message: '{"k":"rec","on":true}', opts: { channelType: 'MESSAGE' } },
      { channel: BOB, message: '{"k":"remove"}', opts: { channelType: 'USER' } },
    ])
    await room.close()
  })
})

describe('my microphone and camera', () => {
  it('starts the microphone once, then only mutes and unmutes it', async () => {
    const { room } = await open()
    expect(room.micOn).toBe(false)
    await room.setMic(true)
    expect(rtc.mics).toHaveLength(1)
    expect(main().published).toEqual([rtc.mics[0]])
    expect(room.micOn).toBe(true)
    expect((rtc.mics[0] as any).cfg).toMatchObject({ encoderConfig: 'speech_low_quality', AEC: true, ANS: true, AGC: true })
    await room.setMic(false)
    expect(rtc.mics[0].muted).toBe(true)
    expect(room.micOn).toBe(false)
    await room.setMic(true)
    expect(rtc.mics).toHaveLength(1) // not created again
    expect(room.micOn).toBe(true)
    await room.close()
  })
  it('starts over when the phone took the microphone away', async () => {
    const { room } = await open()
    await room.setMic(true)
    ;(rtc.mics[0].mediaTrack as any).readyState = 'ended'
    expect(room.micBroken()).toBe(true)
    await room.restartMic()
    expect(rtc.mics).toHaveLength(2)
    expect(rtc.mics[0].closed).toBe(true)
    expect(main().published).toEqual([rtc.mics[1]])
    expect(room.micBroken()).toBe(false)
    await room.close()
  })
  it('reports a blocked microphone as denied', async () => {
    const { room } = await open()
    rtc.failMic = { code: 'PERMISSION_DENIED' }
    await expect(room.setMic(true)).rejects.toMatchObject({ code: 'PERMISSION_DENIED' })
    expect(isDenied(rtc.failMic)).toBe(true)
    expect(isDenied(new DOMException('x', 'NotAllowedError'))).toBe(true)
    expect(isDenied(new Error('other'))).toBe(false)
    expect(room.micOn).toBe(false)
    await room.close()
  })
  it('keeps the camera small, and lets go of it when it is switched off', async () => {
    const { room } = await open()
    await room.setCamera(true, true)
    expect((rtc.cams[0] as any).cfg.encoderConfig).toMatchObject({ width: 240, height: 180, frameRate: 10, bitrateMax: 70 })
    expect(room.camOn).toBe(true)
    await room.setCamera(false, true)
    expect(rtc.cams[0].stopped && rtc.cams[0].closed).toBe(true)
    expect(main().published).toEqual([])
    expect(room.camOn).toBe(false)
    await room.setCamera(true, false)
    expect((rtc.cams[1] as any).cfg.encoderConfig).toMatchObject({ width: 480, height: 360, frameRate: 15, bitrateMax: 150 })
    await room.close()
  })
})

describe('presenting', () => {
  it('shares the screen on a second connection with its own number', async () => {
    const { room, hooks } = await open()
    await room.shareScreen(true)
    expect(rtc.clients).toHaveLength(2)
    const sc = rtc.clients[1]
    expect(sc.joined).toEqual(['APPID', 'kin-chat1', 'SCREENTOKEN', screenUidOf(ME)])
    expect(sc.published).toEqual([rtc.screens[0]])
    expect((rtc.screens[0] as any).cfg).toMatchObject({ optimizationMode: 'detail', encoderConfig: { width: 1280, height: 720, frameRate: 5, bitrateMax: 800 } })
    expect(room.sharing).toBe(true)
    expect(room.screenOf()?.identity).toBe(ME)
    expect(main().published).toEqual([]) // the main connection is not used for it
    await room.stopShare()
    expect(sc.left).toBe(true)
    expect(rtc.screens[0].closed).toBe(true)
    expect(room.sharing).toBe(false)
    expect(hooks.screenPass).toHaveBeenCalledTimes(1)
    await room.close()
  })
  it('uses the normal frame rate when data saver is off', async () => {
    const { room } = await open()
    await room.shareScreen(false)
    expect((rtc.screens[0] as any).cfg.encoderConfig).toMatchObject({ frameRate: 15, bitrateMax: 1500 })
    await room.close()
  })
  it('shares slides and the back camera as small, slow pictures', async () => {
    const { room } = await open()
    const slide = mst()
    await room.shareTrack(slide, true)
    expect((rtc.customs[0] as any).cfg).toMatchObject({ mediaStreamTrack: slide, frameRate: 3, bitrateMax: 150 })
    expect(room.sharing).toBe(true)
    await room.shareBackCamera(false)
    expect((rtc.cams[0] as any).cfg).toMatchObject({ facingMode: 'environment', encoderConfig: { width: 960, height: 540, frameRate: 5, bitrateMax: 400 } })
    expect(rtc.customs[0].closed).toBe(true) // the earlier share was replaced
    expect(rtc.clients.filter((c) => c.left)).toHaveLength(1)
    await room.close()
  })
  it('tells the app when the browser ends the share by itself', async () => {
    const { room, hooks } = await open()
    await room.shareScreen(true)
    rtc.screens[0].emit('track-ended')
    await flush()
    expect(hooks.onShareEnded).toHaveBeenCalledTimes(1)
    expect(room.sharing).toBe(false)
    await room.close()
  })
  it('cleans up when it cannot publish', async () => {
    const { room } = await open()
    const orig = rtc.createClient.getMockImplementation()!
    rtc.createClient.mockImplementationOnce(() => {
      const c = orig()
      c.publish = vi.fn(async () => {
        throw new Error('nope')
      })
      return c
    })
    await expect(room.shareScreen(true)).rejects.toThrow('nope')
    expect(rtc.screens[0].closed).toBe(true)
    expect(room.sharing).toBe(false)
    await room.close()
  })
})

describe('connection', () => {
  it('says when my own connection wobbles and recovers', async () => {
    const { room, hooks } = await open()
    main().emit('connection-state-change', 'RECONNECTING', 'CONNECTED')
    main().emit('connection-state-change', 'CONNECTED', 'RECONNECTING')
    expect(hooks.onReconnecting.mock.calls).toEqual([[true], [false]])
    await room.close()
  })
  it('tells apart being removed, losing the network and leaving', async () => {
    const { room, hooks } = await open()
    main().emit('connection-state-change', 'DISCONNECTED', 'CONNECTED', 'LEAVE')
    expect(hooks.onClosed).not.toHaveBeenCalled()
    main().emit('connection-state-change', 'DISCONNECTED', 'CONNECTED', 'UID_BANNED')
    expect(hooks.onClosed).toHaveBeenLastCalledWith('removed')
    main().emit('connection-state-change', 'DISCONNECTED', 'CONNECTED', 'CHANNEL_BANNED')
    expect(hooks.onClosed).toHaveBeenLastCalledWith('removed')
    main().emit('connection-state-change', 'DISCONNECTED', 'RECONNECTING', 'NETWORK_ERROR')
    expect(hooks.onClosed).toHaveBeenLastCalledWith('lost')
    await room.close()
  })
  it('renews the pass before it runs out', async () => {
    const { room, hooks } = await open()
    main().emit('token-privilege-will-expire')
    await flush()
    expect(hooks.renewPass).toHaveBeenCalled()
    expect(main().renewToken).toHaveBeenCalledWith('NEWTOKEN')
    expect(FakeRtm.last.renewToken).toHaveBeenCalledWith('NEWTOKEN')
    await room.close()
  })
  it('leaves everything and stops all tracks when closed, and goes quiet', async () => {
    const { room, hooks } = await open()
    await room.setMic(true)
    await room.setCamera(true, false)
    await room.shareScreen(true)
    const rtm = FakeRtm.last
    await room.close()
    expect(main().left && rtc.clients[1].left).toBe(true)
    expect(rtm.loggedOut).toBe(true)
    expect(rtc.mics[0].closed && rtc.cams[0].closed && rtc.screens[0].closed).toBe(true)
    hooks.onClosed.mockClear()
    main().emit('connection-state-change', 'DISCONNECTED', 'CONNECTED', 'LEAVE')
    main().emit('connection-state-change', 'DISCONNECTED', 'CONNECTED', 'NETWORK_ERROR')
    rtm.emit('message', { publisher: BOB, message: '{"k":"away","v":true}', channelType: 'MESSAGE' })
    expect(hooks.onClosed).not.toHaveBeenCalled()
    expect(hooks.onMessage).not.toHaveBeenCalled()
    await room.close() // closing twice is harmless
  })
})

describe('where the sound comes out', () => {
  it('moves every sound track to the chosen speaker, and new ones follow', async () => {
    const { room } = await open()
    await expect(room.setSink('spk1')).rejects.toThrow() // nobody is speaking yet
    const a = remote(rtcUidOf(BOB), { hasAudio: true })
    main().remoteUsers = [a]
    main().emit('user-published', a, 'audio')
    await flush()
    expect(room.canChooseSink).toBe(true)
    await room.setSink('spk1')
    expect((a.audioTrack as FakeTrack).sink).toBe('spk1')
    const b = remote(rtcUidOf(CAL), { hasAudio: true })
    main().remoteUsers = [a, b]
    main().emit('user-published', b, 'audio')
    await flush()
    expect((b.audioTrack as FakeTrack).setPlaybackDevice).toHaveBeenCalledWith('spk1')
    await room.close()
  })
})
