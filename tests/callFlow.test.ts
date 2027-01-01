// @vitest-environment jsdom
// The call as the app runs it, with the Agora room replaced by a stand-in so every rule can be tried.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ME = '11111111-1111-4111-8111-111111111111'
const HOST = '22222222-2222-4222-8222-222222222222'
const BOB = '33333333-3333-4333-8333-333333333333'
const CHAT = '99999999-9999-4999-8999-999999999999'

type Hooks = Record<string, (...a: any[]) => any>
let rooms: any[] = []
let passFor: () => any
let callHostMock: ReturnType<typeof vi.fn>
let commandMock: ReturnType<typeof vi.fn>
let queued: { id: number; kind: string }[] = []

class FakeRoom {
  me: string
  name: string
  hosts: Set<string>
  hooks: Hooks
  closed = false
  mic = false
  cam = false
  shareOn = false
  peerList: any[] = []
  sent: any[] = []
  sentTo: any[] = []
  failSend = false
  setMic = vi.fn(async (on: boolean) => void (this.mic = on))
  setCamera = vi.fn(async (on: boolean) => void (this.cam = on))
  stopShare = vi.fn(async () => void (this.shareOn = false))
  constructor(pass: any, hooks: Hooks) {
    this.me = pass.me
    this.name = pass.name
    this.hosts = new Set(pass.hosts)
    this.hooks = hooks
    rooms.push(this)
  }
  connect = vi.fn(async () => undefined)
  close = vi.fn(async () => void (this.closed = true))
  peers() {
    return this.peerList
  }
  get micOn() {
    return this.mic
  }
  get camOn() {
    return this.cam
  }
  get sharing() {
    return this.shareOn
  }
  iAmSpeaking = false
  connected = true
  signaling = true
  canChooseSink = false
  micBroken = () => false
  restartMic = vi.fn(async () => void (this.mic = true))
  resumeSound = () => true
  micTrack = () => undefined
  audioTracks = () => []
  cameraOf = () => undefined
  screenOf = () => undefined
  remoteSharer = () => undefined
  silence = vi.fn()
  async send(m: any) {
    if (this.failSend) throw new Error('x')
    this.sent.push(m)
  }
  async sendTo(id: string, m: any) {
    if (this.failSend) throw new Error('x')
    this.sentTo.push([id, m])
  }
}

async function load() {
  vi.resetModules()
  callHostMock = vi.fn(async () => ({ ok: true }))
  commandMock = vi.fn(async () => undefined)
  queued = []
  passFor = () => ({ app: 'A', channel: `kin-${CHAT}`, uid: 2, token: 'T', me: ME, name: 'me_user', role: 'member', locked: false, hosts: [HOST] })
  class ApiError extends Error {
    status?: number
    constructor(public code: string, message: string, status?: number) {
      super(message)
      this.status = status
    }
  }
  vi.doMock('../src/callRoom', () => ({ CallRoom: FakeRoom, isDenied: () => false, warmCall: () => undefined }))
  vi.doMock('../src/api', () => ({
    ApiError,
    answerCall: vi.fn(async () => 'answered'),
    avatarsFor: vi.fn(async () => new Map()),
    usernamesFor: vi.fn(async (ids: string[]) => new Map(ids.map((i) => [i, i === HOST ? 'hostess' : i === BOB ? 'bob' : 'someone']))),
    inviteToCall: vi.fn(),
    callHost: callHostMock,
    callCommand: commandMock,
    callCommandsSince: vi.fn(async (_cid: string, after: number) => (after < 0 ? [{ id: 0, kind: 'start' }] : queued.filter((q) => q.id > after))),
    callPass: vi.fn(async () => passFor()),
    screenPass: vi.fn(),
    callRow: vi.fn(async () => null),
    callStatus: vi.fn(async () => ({ active: false, count: 0 })),
    endCall: vi.fn(async () => undefined),
    callBeat: vi.fn(async () => 1),
    callLeave: vi.fn(async () => undefined),
    callOngoing: vi.fn(async () => null),
    callRoster: vi.fn(async () => []),
    callEndAll: vi.fn(async () => undefined),
    startCallRpc: vi.fn(async () => ({ id: 'm1', mine: true })),
  }))
  vi.doMock('../src/nativeCall', () => ({ callServiceOn: vi.fn(), callServiceOff: vi.fn(async () => undefined), callServiceRunning: () => false }))
  vi.doMock('../src/nativeSpeaker', () => ({ resetRoutes: vi.fn(async () => undefined) }))
  vi.doMock('../src/library', () => ({ addLocalAudio: vi.fn(async () => undefined) }))
  vi.doMock('../src/mp3', () => ({ canEncodeMp3: () => false, startMp3: vi.fn() }))
  return await import('../src/call')
}

const verse = (label = 'John 3:16') =>
  JSON.stringify({ t: 'show', p: { v: 'KJV', book: 'JHN', chapter: 3, from: 16, to: 16 }, label, verses: [{ n: 16, text: 'For God so loved the world.' }] })
const flush = () => new Promise((r) => setTimeout(r, 160))

beforeEach(() => {
  rooms = []
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile', mediaDevices: {}, wakeLock: undefined })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../src/callRoom')
})

const join = async (c: Awaited<ReturnType<typeof load>>, over: Record<string, unknown> = {}) => {
  passFor = () => ({ app: 'A', channel: `kin-${CHAT}`, uid: 2, token: 'T', me: ME, name: 'me_user', role: 'member', locked: false, hosts: [HOST], ...over })
  await c.joinCall({ id: CHAT, name: 'Choir', kind: 'group' })
  return rooms[rooms.length - 1] as FakeRoom
}

describe('joining', () => {
  it('goes live and starts the microphone', async () => {
    const c = await load()
    const r = await join(c)
    expect(c.getCall().phase).toBe('live')
    expect(r.setMic).toHaveBeenCalledWith(true)
    expect(c.getCall().canSpeak).toBe(true)
    c.leaveCall()
    expect(r.close).toHaveBeenCalled()
    expect(c.getCall().phase).toBe('idle')
  })
  it('lists me first and the others with their names and host marks', async () => {
    const c = await load()
    const r = await join(c)
    r.peerList = [
      { uid: 4, userId: BOB, hasAudio: true, hasVideo: false, sharing: false, speaking: true },
      { uid: 6, userId: HOST, hasAudio: false, hasVideo: true, sharing: false, speaking: false },
      { uid: 8, userId: null, hasAudio: true, hasVideo: false, sharing: false, speaking: false },
    ]
    r.hooks.onChange()
    await flush()
    await flush()
    const people = c.getCall().people
    expect(people[0]).toMatchObject({ id: ME, name: 'me_user', me: true })
    expect(people.map((p) => p.name).sort()).toEqual(['Connecting…', 'bob', 'hostess', 'me_user'])
    expect(people.find((p) => p.id === HOST)).toMatchObject({ host: true, muted: true, video: true })
    expect(people.find((p) => p.id === BOB)).toMatchObject({ host: false, muted: false, speaking: true })
    expect(people.find((p) => p.id === 'uid:8')).toMatchObject({ name: 'Connecting…', host: false })
    c.leaveCall()
  })
  it('does not start the microphone for a member when microphones are locked', async () => {
    const c = await load()
    const r = await join(c, { locked: true })
    expect(r.setMic).not.toHaveBeenCalled()
    expect(c.getCall()).toMatchObject({ locked: true, canSpeak: false })
    c.leaveCall()
  })
  it('lets a host speak even when locked', async () => {
    const c = await load()
    const r = await join(c, { locked: true, role: 'host', hosts: [ME] })
    expect(r.setMic).toHaveBeenCalledWith(true)
    expect(c.getCall()).toMatchObject({ locked: true, canSpeak: true, role: 'host' })
    c.leaveCall()
  })
})

describe('what hosts can make happen', () => {
  it('lock: a member is muted and stopped from showing video or sharing', async () => {
    const c = await load()
    const r = await join(c)
    r.mic = true
    r.hooks.onMessage(HOST, { k: 'lock', on: true }, false)
    await flush()
    expect(c.getCall()).toMatchObject({ locked: true, canSpeak: false })
    expect(r.setMic).toHaveBeenLastCalledWith(false)
    expect(r.setCamera).toHaveBeenCalledWith(false, false)
    expect(r.stopShare).toHaveBeenCalled()
    r.hooks.onMessage(HOST, { k: 'lock', on: false }, false)
    expect(c.getCall()).toMatchObject({ locked: false, canSpeak: true })
    c.leaveCall()
  })
  it('lock changes nothing for a host', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.setMic.mockClear()
    r.hooks.onMessage(ME, { k: 'lock', on: true }, false)
    expect(c.getCall().canSpeak).toBe(true)
    expect(r.setMic).not.toHaveBeenCalled()
    c.leaveCall()
  })
  it('mute (to me) and mute for everyone switch my microphone off', async () => {
    const c = await load()
    const r = await join(c)
    r.mic = true
    r.hooks.onMessage(HOST, { k: 'mute' }, true)
    await flush()
    expect(r.setMic).toHaveBeenLastCalledWith(false)
    expect(c.getCall().notice).toBe('A host muted you.')
    r.mic = true
    r.setMic.mockClear()
    r.hooks.onMessage(HOST, { k: 'mute_all' }, false)
    await flush()
    expect(r.setMic).toHaveBeenCalledWith(false)
    c.leaveCall()
  })
  it('a "mute" sent to the whole channel (not to me) is ignored', async () => {
    const c = await load()
    const r = await join(c)
    r.mic = true
    r.setMic.mockClear()
    r.hooks.onMessage(HOST, { k: 'mute' }, false)
    expect(r.setMic).not.toHaveBeenCalled()
    c.leaveCall()
  })
  it('other hosts are muted by "mute for everyone" too (they can unmute)', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME, HOST] })
    r.mic = true
    r.setMic.mockClear()
    r.hooks.onMessage(HOST, { k: 'mute_all' }, false)
    await flush()
    expect(r.setMic).toHaveBeenCalledWith(false)
    c.leaveCall()
  })
  it('remove: leaves the call with a message (only when sent to me)', async () => {
    const c = await load()
    const r = await join(c)
    r.hooks.onMessage(HOST, { k: 'remove' }, false)
    expect(c.getCall().phase).toBe('live')
    r.hooks.onMessage(HOST, { k: 'remove' }, true)
    expect(c.getCall().phase).toBe('idle')
    expect(c.getCall().error).toBe('You were removed from the call.')
    expect(r.close).toHaveBeenCalled()
  })
  it('being banned by the server also ends the call', async () => {
    const c = await load()
    const r = await join(c)
    r.hooks.onClosed('removed')
    expect(c.getCall().phase).toBe('idle')
    expect(c.getCall().error).toMatch(/removed/)
  })
})

describe('host buttons', () => {
  it('lock: asks the server, then tells everyone, and mutes them', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    await c.hostAction('lock_all')
    expect(callHostMock).toHaveBeenCalledWith(CHAT, 'lock_all', undefined)
    expect(r.sent).toEqual([{ k: 'lock', on: true }])
    expect(c.getCall().locked).toBe(true)
    await c.hostAction('unlock_all')
    expect(r.sent.at(-1)).toEqual({ k: 'lock', on: false })
    expect(c.getCall().locked).toBe(false)
    c.leaveCall()
  })
  it('mute and remove go to one person', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    await c.hostAction('mute', BOB)
    await c.hostAction('remove', BOB)
    expect(callHostMock).toHaveBeenCalledWith(CHAT, 'remove', BOB)
    expect(r.sentTo).toEqual([[BOB, { k: 'mute' }], [BOB, { k: 'remove' }]])
    c.leaveCall()
  })
  it('does nothing for a member', async () => {
    const c = await load()
    const r = await join(c)
    await c.hostAction('mute_all')
    expect(callHostMock).not.toHaveBeenCalled()
    expect(r.sent).toEqual([])
    c.leaveCall()
  })
  it('sends nothing when the server says no', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    callHostMock.mockRejectedValueOnce(new Error('403'))
    await c.hostAction('mute_all')
    expect(r.sent).toEqual([])
    expect(c.getCall().notice).toBe('That did not work. Try again.')
    c.leaveCall()
  })
  it('says so when the others cannot be reached', async () => {
    const c = await load()
    commandMock.mockRejectedValueOnce(new Error('database not updated'))
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.failSend = true
    await c.hostAction('mute_all')
    expect(c.getCall().notice).toBe('Could not reach everyone in the call. Try again.')
    c.leaveCall()
  })
})

describe('host commands through the database (call messaging down)', () => {
  const tick = () => vi.advanceTimersByTimeAsync(3100)
  afterEach(() => void vi.useRealTimers())

  it('a mute waiting in the database is applied once', async () => {
    const c = await load()
    vi.useFakeTimers()
    await c.joinCall({ id: CHAT, name: 'Group', kind: 'group' })
    const r = rooms.at(-1)
    await tick()
    r.mic = true
    r.setMic.mockClear()
    queued = [{ id: 1, kind: 'mute_all' }]
    await tick()
    expect(r.setMic).toHaveBeenCalledWith(false)
    r.mic = true // unmuted again by hand
    r.setMic.mockClear()
    await tick()
    expect(r.setMic).not.toHaveBeenCalled()
    c.leaveCall()
  })

  it('lock and unlock arrive too', async () => {
    const c = await load()
    vi.useFakeTimers()
    await c.joinCall({ id: CHAT, name: 'Group', kind: 'group' })
    queued = [{ id: 1, kind: 'lock' }]
    await tick()
    expect(c.getCall().canSpeak).toBe(false)
    queued = [{ id: 2, kind: 'unlock' }]
    await tick()
    expect(c.getCall().canSpeak).toBe(true)
    c.leaveCall()
  })

  it('a host is not told "could not reach" when the database took the command', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.failSend = true
    await c.hostAction('mute', BOB)
    expect(commandMock).toHaveBeenCalledWith(CHAT, 'mute', BOB)
    expect(c.getCall().notice).toBe('Muted.')
    c.leaveCall()
  })
})

describe('away, recording and verses', () => {
  it('marks people who switched to another app', async () => {
    const c = await load()
    const r = await join(c)
    r.peerList = [{ uid: 4, userId: BOB, hasAudio: true, hasVideo: false, sharing: false, speaking: false }]
    r.hooks.onMessage(BOB, { k: 'away', v: true }, false)
    await flush()
    expect(c.getCall().people.find((p) => p.id === BOB)?.away).toBe(true)
    r.hooks.onMessage(BOB, { k: 'away', v: false }, false)
    await flush()
    expect(c.getCall().people.find((p) => p.id === BOB)?.away).toBe(false)
    c.leaveCall()
  })
  it('shows who is recording', async () => {
    const c = await load()
    const r = await join(c)
    r.peerList = [{ uid: 6, userId: HOST, hasAudio: true, hasVideo: false, sharing: false, speaking: false }]
    r.hooks.onChange()
    await flush()
    await flush() // the host's name is looked up
    r.hooks.onMessage(HOST, { k: 'rec', on: true }, false)
    expect(c.getCall()).toMatchObject({ recording: true, recordingBy: 'hostess' })
    r.hooks.onMessage(HOST, { k: 'rec', on: false }, false)
    expect(c.getCall()).toMatchObject({ recording: false, recordingBy: '' })
    c.leaveCall()
  })
  it('shows a passage sent by someone, and clears it', async () => {
    const c = await load()
    const r = await join(c)
    r.hooks.onMessage(BOB, { k: 'verse', m: verse() }, false)
    expect(c.getCall().shown).toMatchObject({ label: 'John 3:16', byId: BOB })
    r.hooks.onMessage(BOB, { k: 'verse', m: JSON.stringify({ t: 'clear' }) }, false)
    expect(c.getCall().shown).toBeNull()
    r.hooks.onMessage(BOB, { k: 'verse', m: 'garbage' }, false)
    expect(c.getCall().shown).toBeNull()
    c.leaveCall()
  })
  it('while locked, only hosts can take the floor with a passage', async () => {
    const c = await load()
    const r = await join(c, { locked: true })
    r.hooks.onMessage(BOB, { k: 'verse', m: verse() }, false)
    expect(c.getCall().shown).toBeNull()
    r.hooks.onMessage(HOST, { k: 'verse', m: verse() }, false)
    expect(c.getCall().shown).toMatchObject({ byId: HOST })
    c.leaveCall()
  })
  it('takes the passage down when the person showing it leaves', async () => {
    const c = await load()
    const r = await join(c)
    r.hooks.onMessage(BOB, { k: 'verse', m: verse() }, false)
    r.hooks.onPeerLeave(BOB)
    expect(c.getCall().shown).toBeNull()
    c.leaveCall()
  })
  it('shows a passage to everyone and tells a newcomer about it', async () => {
    const c = await load()
    const r = await join(c)
    const shown = { p: { v: 'KJV', book: 'JHN', chapter: 3, from: 16, to: 16 }, label: 'John 3:16', verses: [{ n: 16, text: 'For God so loved the world.' }] } as any
    expect(await c.showVerse(shown)).toBe(true)
    expect(r.sent[0]).toMatchObject({ k: 'verse' })
    expect(c.getCall().shown).toMatchObject({ by: 'You', byId: ME })
    r.hooks.onPeerJoin(BOB)
    expect(r.sentTo[0][0]).toBe(BOB)
    expect(r.sentTo[0][1]).toMatchObject({ k: 'verse' })
    await c.clearVerse()
    expect(r.sent.at(-1)).toEqual({ k: 'verse', m: '{"t":"clear"}' })
    c.leaveCall()
  })
  it('does not claim to have shown a passage when it could not be sent', async () => {
    const c = await load()
    const r = await join(c)
    r.failSend = true
    expect(await c.showVerse({ p: { v: 'KJV', book: 'JHN', chapter: 3, from: 16, to: 16 }, label: 'John 3:16', verses: [{ n: 16, text: 'x' }] } as any)).toBe(false)
    expect(c.getCall().shown).toBeNull()
    c.leaveCall()
  })
})

describe('losing and regaining the connection', () => {
  it('builds a new room after a drop and keeps the call going', async () => {
    const c = await load()
    const first = await join(c)
    first.mic = true
    first.hooks.onChange()
    await flush() // the screen now knows my microphone is on
    expect(c.getCall().micOn).toBe(true)
    first.hooks.onClosed('lost')
    await vi.waitFor(() => expect(rooms).toHaveLength(2), { timeout: 3000 })
    await vi.waitFor(() => expect(c.getCall().reconnecting).toBe(false), { timeout: 3000 })
    expect(first.closed).toBe(true)
    expect(c.getCall().phase).toBe('live')
    expect(rooms[1].setMic).toHaveBeenCalledWith(true)
    c.leaveCall()
  })
  it('ignores a drop report from a room that was already replaced', async () => {
    const c = await load()
    const first = await join(c)
    first.hooks.onClosed('lost')
    await vi.waitFor(() => expect(rooms).toHaveLength(2), { timeout: 3000 })
    first.hooks.onClosed('removed') // late, from the old room
    expect(c.getCall().phase).toBe('live')
    c.leaveCall()
  })
  it('shows the "reconnecting" note', async () => {
    const c = await load()
    const r = await join(c)
    r.hooks.onReconnecting(true)
    expect(c.getCall().reconnecting).toBe(true)
    r.hooks.onReconnecting(false)
    expect(c.getCall().reconnecting).toBe(false)
    c.leaveCall()
  })
})

describe('ending the call for everyone', () => {
  const people = [
    { uid: 4, userId: BOB, hasAudio: true, hasVideo: false, sharing: false, speaking: false },
    { uid: 6, userId: HOST, hasAudio: false, hasVideo: false, sharing: false, speaking: false },
  ]
  // The call waits a moment for the other apps to hang up; fake time lets the test skip it.
  const run = async (c: Awaited<ReturnType<typeof load>>) => {
    const p = c.endCallForAll()
    await vi.advanceTimersByTimeAsync(2000)
    return p
  }
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
  afterEach(() => vi.useRealTimers())

  it('a host who ends it tells everyone, then has the server remove whoever is left, then leaves', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.peerList = people
    expect(await run(c)).toBe(true)
    expect(r.sent).toContainEqual({ k: 'end' })
    expect(callHostMock).toHaveBeenCalledWith(CHAT, 'end')
    expect(c.getCall().phase).toBe('idle')
    expect(c.getCall().error).toBe('') // the host is not shown a message about their own choice
    expect(r.close).toHaveBeenCalled()
  })
  it('does not bother the server when everybody has already hung up', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.peerList = people
    const p = c.endCallForAll()
    r.peerList = [] // their apps obeyed the message
    await vi.advanceTimersByTimeAsync(2000)
    expect(await p).toBe(true)
    expect(callHostMock).not.toHaveBeenCalled()
    expect(c.getCall().phase).toBe('idle')
  })
  it('still removes people when the messages cannot be sent', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.peerList = people
    r.failSend = true
    expect(await run(c)).toBe(true)
    expect(callHostMock).toHaveBeenCalledWith(CHAT, 'end')
    expect(c.getCall().phase).toBe('idle')
  })
  it('stays in the call and says so when the server could not remove everyone', async () => {
    const c = await load()
    const r = await join(c, { role: 'host', hosts: [ME] })
    r.peerList = people
    callHostMock.mockRejectedValueOnce(new Error('502'))
    expect(await run(c)).toBe(false)
    expect(c.getCall().phase).toBe('live')
    expect(c.getCall().notice).toBe('Could not end the call for everyone. Try again.')
    expect(r.closed).toBe(false)
    c.leaveCall()
  })
  it('is not for members', async () => {
    const c = await load()
    const r = await join(c)
    r.peerList = people
    expect(await c.endCallForAll()).toBe(false)
    expect(r.sent).toEqual([])
    expect(callHostMock).not.toHaveBeenCalled()
    expect(c.getCall().phase).toBe('live')
    c.leaveCall()
  })
  it('is not for one-to-one calls', async () => {
    const c = await load()
    passFor = () => ({ app: 'A', channel: `kin-${CHAT}`, uid: 2, token: 'T', me: ME, name: 'me_user', role: 'host', locked: false, hosts: [ME] })
    await c.joinCall({ id: CHAT, name: 'Bob', kind: 'direct' })
    const r = rooms[rooms.length - 1] as FakeRoom
    r.peerList = people
    expect(await c.endCallForAll()).toBe(false)
    expect(r.sent).toEqual([])
    c.leaveCall()
  })
  it('everyone else hangs up when a host says the call is over', async () => {
    vi.useRealTimers()
    const c = await load()
    const r = await join(c)
    r.hooks.onMessage(HOST, { k: 'end' }, false)
    expect(c.getCall().phase).toBe('idle')
    expect(c.getCall().error).toBe('The host ended the call.')
    expect(r.close).toHaveBeenCalled()
  })
})


describe('ending while still connecting', () => {
  it('stays ended and rings nobody', async () => {
    const c = await load()
    const api = await import('../src/api')
    const joining = c.joinCall({ id: CHAT, name: 'Bob', kind: 'direct' }, { caller: true })
    c.leaveCall()
    await joining
    await flush()
    expect(c.getCall().phase).toBe('idle')
    expect(rooms.every((r) => r.closed)).toBe(true)
    expect(api.startCallRpc).not.toHaveBeenCalled()
    expect(api.callBeat).not.toHaveBeenCalled()
  })
})
