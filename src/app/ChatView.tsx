import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, MAX_AUDIO_BYTES, MAX_MEDIA_BYTES, audioPath, deleteMessage, editMessage, fetchFrom, groupRules, type GroupRules, setTypingRpc, whoTyping, markRead, myId, sendAudio, sendMedia, sendMessage, sendVoice, groupMembers, type Message, type Person } from '../api'
import { AudioLibrary } from './AudioLibrary'
import { isAndroid } from '../native'
import { AUDIO_ACCEPT, DOCUMENT_ACCEPT, isAudioFile, claimPick, isImage, readable, isVideo, prepareImage, probeVideo, typeOf, type Prepared } from '../media'
import { keepOwnMedia } from '../mediaStore'
import { Lightbox } from './Lightbox'
import { LinkPreview } from './LinkPreview'
import { firstLink } from '../links'
import { useBackClose } from '../backStack'
import { MediaBubble } from './MediaBubble'
import { FloatingCall, type FloatingPerson } from './FloatingCall'
import { FIRST_PAGE, olderHistory, openHistory, syncHistory } from '../history'
import type { ChatMeta } from '../localdb'
import { ProfileView } from './ProfileView'
import { ReportSheet } from './ReportSheet'
import { QUICK_REACTIONS, STICKER_GROUPS } from '../stickers'
import { splitScripture } from '../bible/verses'
import { chatReceipts, listReactions, reactTo, usernamesFor, type Reaction, type Receipts } from '../api'
import { TicksIcon, LibraryIcon } from './icons'
import { useBlocks } from '../blocks'
import { dataSaver } from '../dataSaver'
import { downloadAudio, keepOwnAudio, useLibrary } from '../library'
import { syncIncomingMedia } from '../mediaSync'
import { currentTrack, play, toggle, usePlayer } from '../player'
import { fmtSize } from '../time'
import { MiniPlayer } from './MiniPlayer'
import { MessageText } from './MessageText'
import { ReactionsSheet } from './ReactionsSheet'
import { CallDetails } from './CallDetails'
import { applyFormat, plainText, type Mark } from '../format'
import { callOngoing, callPresent, pinMessage, pinnedMessages } from '../api'
import { previewOf } from '../forwardMedia'
import { joinCall, showCall, startCall, useCall } from '../call'
import { VoiceBubble } from './VoiceBubble'
import { encodeWave } from '../wave'
import { getAudioBlob } from '../localdb'
import { startRecording, type Recording } from '../recorder'
import { keepOwnVoice, useVoiceIds } from '../voice'
import { GroupInfo } from './GroupInfo'
import { LibraryView } from './LibraryView'
import { PatternLayer } from '../PatternLayer'
import { clock, fmtDur } from '../time'
import { usePolling } from '../usePolling'
import { Avatar } from './Avatar'
import type { ChatTarget } from './ChatsTab'
import { FileIcon, ImageIcon, BackIcon, ChevronDownIcon, ClipIcon, CloseIcon, CopyIcon, EditIcon, MicIcon, PhoneIcon, VideoIcon, ReplyIcon, TrashIcon, DownloadIcon, MusicIcon, PauseIcon, PlayIcon, SendIcon, ForwardIcon, SearchIcon, PinIcon } from './icons'
import { ForwardSheet } from './ForwardSheet'
import { canForward } from '../forwardMedia'
import { ChatSearch } from './ChatSearch'
import { markChatReadLocally, refreshConversations } from '../unread'

const newId = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
        (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16),
      )

const PALETTE = ['#c42759', '#9b3fb5', '#2f7fb8', '#2e8f6b', '#b8742f', '#7a54c9', '#b03a3a', '#318a8f']
function senderColor(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

function merge(a: Message[], b: Message[]): Message[] {
  const map = new Map<string, Message>()
  for (const m of a) map.set(m.id, m)
  for (const m of b) {
    const old = map.get(m.id)
    map.set(m.id, old && !m.status ? { ...m, status: undefined } : m)
  }
  return [...map.values()].sort((x, y) =>
    x.created_at === y.created_at ? x.id.localeCompare(y.id) : x.created_at < y.created_at ? -1 : 1,
  )
}

/** What a call looks like in the chat. Returns '' for calls that never really started. */
function callNote(m: Message, mine: boolean, who: string): string {
  const age = Date.now() - new Date(m.created_at).getTime()
  const status = m.call_status === 'ringing' && age > 120000 ? 'missed' : m.call_status
  switch (status) {
    case 'cancelled':
      return ''
    case 'ringing':
      return mine ? '📞 Calling…' : `📞 ${who} is calling…`
    case 'answered':
      return '📞 Call in progress'
    case 'ended': {
      const secs =
        m.call_answered_at && m.call_ended_at
          ? Math.max(0, Math.round((new Date(m.call_ended_at).getTime() - new Date(m.call_answered_at).getTime()) / 1000))
          : 0
      return secs ? `📞 Call · ${fmtDur(secs)}` : '📞 Call'
    }
    case 'missed':
      return mine ? '📞 No answer' : `📞 Missed call from ${who}`
    case 'declined':
      return mine ? `📞 ${who} declined the call` : '📞 You declined the call'
    default:
      return `📞 ${who} started a call`
  }
}

function preview(m: Message | undefined): string {
  if (!m) return 'Original message'
  if (m.deleted_at) return '🚫 Message deleted'
  if (m.kind === 'sticker') return `${m.body} Sticker`
  if (m.kind === 'voice') return '🎤 Voice note'
  if (m.kind === 'audio') return `🎵 ${m.file_name ?? m.body}`
  if (m.kind === 'image') return '📷 Photo'
  if (m.kind === 'video') return '🎥 Video'
  if (m.kind === 'file') return `📄 ${m.file_name ?? m.body}`
  const text = plainText(m.body)
  return text.length > 120 ? `${text.slice(0, 120)}…` : text
}

export function ChatView({
  chat,
  onBack,
  onRenamed,
  onPhoto,
  shared,
  onSharedUsed,
}: {
  chat: ChatTarget
  onBack: () => void
  onRenamed: (title: string) => void
  onPhoto?: (url: string | null) => void
  shared?: File[] | null
  onSharedUsed?: () => void
}) {
  const me = myId()
  const isGroup = chat.kind === 'group'
  /** Tells the server I read this chat, and clears its counter on the Chats icon at once. */
  const readChat = async () => {
    markChatReadLocally(chat.id)
    try {
      await markRead(chat.id)
      refreshConversations()
    } catch {
      /* offline: the counter comes back with the next refresh */
    }
  }
  const [info, setInfo] = useState(false)
  const [shelf, setShelf] = useState(false)
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [amAdmin, setAmAdmin] = useState(false)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [menu, setMenu] = useState<Message | null>(null)
  const [forwarding, setForwarding] = useState<Message | null>(null)
  const [fwdNote, setFwdNote] = useState('')
  const [searching, setSearching] = useState(false)
  const [typers, setTypers] = useState<string[]>([])
  const [rules, setRules] = useState<GroupRules | null>(null)
  const [mentionAt, setMentionAt] = useState<{ start: number; query: string } | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const lastTyping = useRef(0)
  const [confirmDelete, setConfirmDelete] = useState<Message | null>(null)
  const [busy, setBusy] = useState(false)
  const [attach, setAttach] = useState(false)
  // "Audio file": the audio already on this phone through Kinspirit, plus a way to browse the phone's files.
  const [audioSheet, setAudioSheet] = useState(false)
  const [phoneAudio, setPhoneAudio] = useState(false) // Android app: list of the phone's own audio files
  const audioBrowse = useRef<HTMLInputElement>(null)
  const [audioPicked, setAudioPicked] = useState<Set<string>>(new Set())
  const [audioFilter, setAudioFilter] = useState('')
  const library = useLibrary()
  const [viewer, setViewer] = useState<{ src: string; name: string; save?: () => void } | null>(null)
  const [profile, setProfile] = useState<Person | null>(null)
  const [reporting, setReporting] = useState<Message | null>(null)
  const [reactions, setReactions] = useState<Reaction[]>([])
  const [receipts, setReceipts] = useState<Receipts | null>(null)
  const [stickers, setStickers] = useState(false)
  const [stickerTab, setStickerTab] = useState('smileys')
  const { isBlocked } = useBlocks()
  const iBlocked = !isGroup && isBlocked(chat.userId)
  const [people, setPeople] = useState<Map<string, Person>>(new Map())
  const [progress, setProgress] = useState<Record<string, number>>({})
  const media = useRef(new Map<string, Prepared>())
  const photoPicker = useRef<HTMLInputElement>(null)
  const docPicker = useRef<HTMLInputElement>(null)
  const anyPicker = useRef<HTMLInputElement>(null)
  const asked = useRef(0)
  const [messages, setMessages] = useState<Message[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const files = useRef(new Map<string, File>())
  const voices = useRef(new Map<string, { blob: Blob; seconds: number; wave: string }>())
  const voiceIds = useVoiceIds()
  const call = useCall()
  const [callInfo, setCallInfo] = useState<{ active: boolean; count: number } | null>(null)
  const [inCall, setInCall] = useState<FloatingPerson[]>([]) // who is in the running call, for the floating bar
  const recentCall = messages.some((m) => m.kind === 'call' && Date.now() - new Date(m.created_at).getTime() < 6 * 3600 * 1000)
  const inThisCall = call.phase !== 'idle' && call.cid === chat.id
  // While I am in the call the banner is not refreshed, so forget it: it must not reappear when I hang up.
  useEffect(() => {
    if (inThisCall) setCallInfo(null)
  }, [inThisCall])
  usePolling(
    async () => {
      try {
        // Our own record decides. The call service is slow to notice people leaving, so it is not asked.
        const running = await callOngoing(chat.id)
        setCallInfo(running?.count ? { active: true, count: running.count } : null)
        if (running?.count) {
          const rows = (await callPresent(chat.id)?.catch(() => [])) ?? []
          setInCall(rows.map((p) => ({ id: p.user_id, name: p.username, avatar: p.avatar_url })))
        }
      } catch {
        setCallInfo(null) // calls not set up, or offline: no banner
      }
    },
    8000,
    recentCall && !inThisCall,
  )
  const [rec, setRec] = useState<Recording | null>(null)
  const [whoReacted, setWhoReacted] = useState('') // message id
  const [reactorNames, setReactorNames] = useState<Map<string, string>>(new Map())
  const [allEmoji, setAllEmoji] = useState(false)
  const [callOpen, setCallOpen] = useState('') // message id of the call whose details are open
  const [selected, setSelected] = useState(false) // some text in the box is selected: show the format buttons
  const [starting, setStarting] = useState(false) // the mic was pressed; the microphone is still waking up
  const cancelStart = useRef(false)
  const [recSecs, setRecSecs] = useState(0)
  const [levels, setLevels] = useState<number[]>([])
  const [holding, setHolding] = useState(false) // finger still on the mic button
  const [slide, setSlide] = useState(0) // how far it has been dragged left (cancel)
  const hold = useRef<{ x: number; y: number; t: number; released: boolean } | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const lib = useLibrary()
  const have = new Set((lib ?? []).map((x) => x.id))
  const player = usePlayer()
  const nowId = currentTrack(player)?.id
  const [saving, setSaving] = useState<Set<string>>(new Set())
  const [notes, setNotes] = useState<Record<string, string>>({})
  const stick = useRef(true)
  const messagesRef = useRef(messages)
  messagesRef.current = messages

  // Messages are kept on this phone: they show at once (even offline), then only what changed is fetched.
  const meta = useRef<ChatMeta | null>(null)
  const openedStore = useRef(false)
  const [hasOlder, setHasOlder] = useState(false)
  const olderBusy = useRef(false)
  const oldestShown = useRef('')
  const fromBottom = useRef<number | null>(null)

  usePolling(async () => {
    try {
      const stored: Message[] = []
      if (!openedStore.current) {
        openedStore.current = true
        const h = await openHistory(chat.id)
        if (h) {
          meta.current = { floor: h.floor, cursor: h.cursor }
          oldestShown.current = h.rows[0].created_at
          stored.push(...h.rows)
          setHasOlder(!!h.floor || h.rows.length >= FIRST_PAGE)
          setMessages((cur) => merge(h.rows, cur))
          setLoaded(true)
        }
      }
      const first = !meta.current
      const synced = await syncHistory(chat.id, meta.current)
      meta.current = synced.meta
      const rows = synced.rows
      setLoaded(true)
      setError('')
      if (first && rows.length) {
        oldestShown.current = rows[0].created_at
        setHasOlder(!!synced.meta.floor)
      }
      if (rows.length) {
        // The look-back re-fetches a few recent rows; only react to what is new or changed.
        const known = new Map([...stored, ...messagesRef.current].map((m) => [m.id, m]))
        // A change to a message far back (not on screen) is stored, but does not appear out of place.
        const changed = rows.filter((r) => known.get(r.id)?.updated_at !== r.updated_at && (known.has(r.id) || r.created_at >= oldestShown.current))
        if (changed.length) setMessages((cur) => merge(cur, changed))
        if (rows.some((m) => m.sender_id !== me && !known.has(m.id))) {
          void readChat()
          void syncIncomingMedia() // new voice notes and audio are saved to this phone right away
        }
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load messages.')
    }
  }, 4000, true, false, true)

  usePolling(async () => {
    try {
      setReactions(await listReactions(chat.id))
    } catch {
      /* reactions are not set up yet, or offline: show none */
    }
    try {
      setReceipts(await chatReceipts(chat.id))
    } catch {
      /* reactions are not set up yet, or offline: show none */
    }
  }, 5000)

  // Pinned messages: a banner under the header shows them one at a time.
  const [pins, setPins] = useState<Message[]>([])
  const [pinIdx, setPinIdx] = useState(0)
  const loadPins = async () => {
    try {
      const rows = await pinnedMessages(chat.id)
      setPins((cur) => (JSON.stringify(cur.map((x) => x.id)) === JSON.stringify(rows.map((x) => x.id)) ? cur : rows))
      setPinIdx((i) => (i >= rows.length ? 0 : i))
    } catch {
      /* pins not set up yet */
    }
  }
  usePolling(loadPins, 20000)
  const togglePinned = async (m: Message) => {
    try {
      await pinMessage(m.id, !pins.some((p) => p.id === m.id))
      await loadPins()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not pin that message.')
    }
  }
  // Tapping a person's photo or name opens their profile.
  const openSender = (id: string) => {
    if (!isGroup) {
      if (chat.userId) setProfile({ id: chat.userId, username: chat.name.replace(/^@/, ''), avatar_url: chat.avatar })
      return
    }
    const p = people.get(id)
    const name = names.get(id)
    if (p) setProfile(p)
    else if (name) setProfile({ id, username: name, avatar_url: null })
  }
  // Group rules: in an announcement-style group only admins can write.
  usePolling(async () => {
    if (!isGroup) return
    try {
      const r = await groupRules(chat.id)
      setRules((cur) => (JSON.stringify(cur) === JSON.stringify(r) ? cur : r))
    } catch {
      /* rules not set up yet: everyone can write */
    }
  }, 15000)
  // @mentions: typing "@" in a group lists the members; the chosen name is written into the message.
  const mentionOptions =
    isGroup && mentionAt
      ? [...people.values()]
          .filter((p) => p.id !== me && p.username.toLowerCase().startsWith(mentionAt.query.toLowerCase()))
          .sort((a, b) => a.username.localeCompare(b.username))
          .slice(0, 6)
      : []
  const noteMention = (value: string, caret: number) => {
    if (!isGroup) return
    const m = /(^|\s)@([a-zA-Z0-9_]{0,20})$/.exec(value.slice(0, caret))
    setMentionAt(m ? { start: caret - m[2].length - 1, query: m[2] } : null)
  }
  const pickMention = (username: string) => {
    if (!mentionAt) return
    const el = box.current
    const caret = el?.selectionStart ?? text.length
    const next = `${text.slice(0, mentionAt.start)}@${username} ${text.slice(caret)}`
    const pos = mentionAt.start + username.length + 2
    setText(next)
    setMentionAt(null)
    window.requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(pos, pos)
    })
  }
  const myName = names.get(me) ?? ''
  const mentionNames = new Set([...names.values()].map((n) => n.toLowerCase()))
  /** Message text with @names of group members highlighted (stronger when it is me). */
  const withMentions = (body: string) => {
    if (!isGroup || mentionNames.size === 0 || !body.includes('@')) return body
    return body.split(/(@[a-zA-Z0-9_]{3,20})/g).map((part, i) => {
      if (part[0] !== '@') return part
      const n = part.slice(1).toLowerCase()
      return mentionNames.has(n) ? (
        <button
          key={i}
          type="button"
          className={`mention${n === myName.toLowerCase() ? ' me' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            const id = [...names].find(([, name]) => name.toLowerCase() === n)?.[0]
            if (id) openSender(id)
          }}
        >
          {part}
        </button>
      ) : (
        part
      )
    })
  }
  /** Message text with web addresses made tappable (and @names highlighted in groups). */
  const renderBody = (body: string) => <MessageText body={body} plain={withMentions} />
  const format = (what: Mark | 'quote') => {
    const el = box.current
    if (!el) return
    const r = applyFormat(el.value, el.selectionStart, el.selectionEnd, what)
    if (r.text.length > 4000) return
    setText(r.text)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(r.from, r.to)
    })
  }
  const readOnly = isGroup && !!rules?.only_admins_send && rules.my_role !== 'admin'

  // Typing indicator: ask who is typing every 3 s while this chat is open (off in data saver mode).
  usePolling(async () => {
    if (dataSaver()) return setTypers((t) => (t.length ? [] : t))
    try {
      const names = await whoTyping(chat.id)
      setTypers((cur) => (cur.join() === names.join() ? cur : names))
    } catch {
      /* not set up yet, or offline: show nothing */
    }
  }, 3000)

  // Tell the others I am typing (at most every 3 s), and that I stopped when the text is cleared or sent.
  const noteTyping = (value: string) => {
    if (dataSaver() || editing) return
    if (!value.trim()) {
      if (lastTyping.current) {
        lastTyping.current = 0
        void setTypingRpc(chat.id, false).catch(() => undefined)
      }
      return
    }
    if (Date.now() - lastTyping.current > 3000) {
      lastTyping.current = Date.now()
      void setTypingRpc(chat.id, true).catch(() => undefined)
    }
  }

  const showReactions = (mid: string) => {
    setWhoReacted(mid)
    const need = reactions.filter((r) => r.message_id === mid && r.user_id !== me && !names.has(r.user_id)).map((r) => r.user_id)
    if (need.length) void usernamesFor(need).then((got) => setReactorNames((cur) => new Map([...cur, ...got]))).catch(() => undefined)
  }
  const react = (m: Message, emoji: string) => {
    const mine = reactions.find((r) => r.message_id === m.id && r.user_id === me)
    const next = mine?.emoji === emoji ? null : emoji
    setReactions((cur) => {
      const rest = cur.filter((r) => !(r.message_id === m.id && r.user_id === me))
      return next ? [...rest, { message_id: m.id, user_id: me, emoji: next }] : rest
    })
    reactTo(m.id, next).catch(() => setError('Could not add that reaction.'))
  }

  const sendSticker = (emoji: string) => {
    const m: Message = { id: newId(), conversation_id: chat.id, sender_id: me, body: emoji, kind: 'sticker', created_at: new Date().toISOString(), reply_to: replyTo?.id ?? null, status: 'sending' }
    stick.current = true
    setStickers(false)
    setMessages((cur) => merge(cur, [m]))
    setReplyTo(null)
    push(m)
  }

  useEffect(() => {
    void readChat()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id])

  // In groups, learn who is who. Asks again when a message arrives from someone not known yet
  // (a new member), but at most once every 10 seconds.
  useEffect(() => {
    if (!isGroup) return
    const unknown = messages.some((m) => m.sender_id !== me && !names.has(m.sender_id))
    if ((names.size === 0 || unknown) && Date.now() - asked.current > 10000) {
      asked.current = Date.now()
      groupMembers(chat.id)
        .then((ms) => {
          const known = new Map(ms.map((x) => [x.id, x.username]))
          setNames((prev) => new Map([...prev, ...known]))
          setPeople(new Map(ms.map((x) => [x.id, { id: x.id, username: x.username, avatar_url: x.avatar_url }])))
          setAmAdmin(ms.some((x) => x.id === me && x.role === 'admin'))
        })
        .catch(() => {})
    }
  }, [isGroup, messages, names, chat.id, me])

  // People who have left still wrote messages and history notes ("@dee left"): look their names up once.
  const lookedUp = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!isGroup || names.size === 0) return
    const gone = [...new Set(messages.map((m) => m.sender_id))].filter((id) => id !== me && !names.has(id) && !lookedUp.current.has(id))
    if (gone.length === 0) return
    gone.forEach((id) => lookedUp.current.add(id))
    usernamesFor(gone)
      .then((extra) => {
        if (extra.size > 0) setNames((prev) => new Map([...prev, ...extra]))
      })
      .catch(() => {})
  }, [isGroup, messages, names, me])

  useLayoutEffect(() => {
    const el = list.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [messages, loaded])

  const onScroll = () => {
    const el = list.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    if (el && el.scrollTop < 160 && el.scrollHeight > el.clientHeight) void loadOlder()
  }

  /** Brings in the page before what is on screen, keeping the person's place. */
  const loadOlder = async () => {
    if (!hasOlder || olderBusy.current || !meta.current) return
    olderBusy.current = true
    try {
      const r = await olderHistory(chat.id, meta.current, oldestShown.current)
      meta.current = { floor: r.meta.floor, cursor: meta.current.cursor }
      if (r.rows.length) {
        oldestShown.current = r.rows[0].created_at
        const el = list.current
        if (el) fromBottom.current = el.scrollHeight - el.scrollTop
        stick.current = false
        setMessages((cur) => merge(r.rows, cur))
      }
      if (r.done) setHasOlder(false)
    } catch {
      /* offline: scrolling up tries again */
    } finally {
      olderBusy.current = false
    }
  }
  useLayoutEffect(() => {
    const el = list.current
    if (el && fromBottom.current !== null) el.scrollTop = el.scrollHeight - fromBottom.current
    fromBottom.current = null
  }, [messages])

  const push = useCallback(
    (m: Message) => {
      const file = files.current.get(m.id)
      const vo = voices.current.get(m.id)
      const job =
        m.kind === 'voice' && vo
          ? sendVoice({ id: m.id, conversation_id: m.conversation_id, blob: vo.blob, seconds: vo.seconds, wave: vo.wave })
          : m.kind === 'audio' && file
          ? sendAudio({ id: m.id, conversation_id: m.conversation_id, file })
          : (m.kind === 'image' || m.kind === 'video' || m.kind === 'file') && media.current.has(m.id)
          ? sendMedia({
              id: m.id,
              conversation_id: m.conversation_id,
              kind: m.kind,
              file: media.current.get(m.id)!.blob,
              name: media.current.get(m.id)!.name,
              type: media.current.get(m.id)!.type,
              width: media.current.get(m.id)!.width,
              height: media.current.get(m.id)!.height,
              duration: media.current.get(m.id)!.duration,
              onProgress: (f) => setProgress((cur) => ({ ...cur, [m.id]: f })),
            })
          : sendMessage({ id: m.id, conversation_id: m.conversation_id, body: m.body, reply_to: m.reply_to, ...(m.kind === 'sticker' ? { kind: 'sticker' as const } : {}) })
      job
        .then(() => {
          setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, status: undefined } : x)))
        })
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.code === 'too_large') setError(e.message)
          setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, status: 'failed' } : x)))
        })
    },
    [],
  )

  const send = () => {
    const body = text.trim()
    if (!body) return
    if (editing) return void saveEdit(body)
    const m: Message = {
      id: newId(),
      conversation_id: chat.id,
      sender_id: me,
      body,
      created_at: new Date().toISOString(),
      reply_to: replyTo?.id ?? null,
      status: 'sending',
    }
    stick.current = true
    setMessages((cur) => merge(cur, [m]))
    setText('')
    noteTyping('')
    setReplyTo(null)
    push(m)
  }

  const saveEdit = async (body: string) => {
    const target = editing
    if (!target) return
    if (body === target.body) {
      setEditing(null)
      setText('')
      return
    }
    setBusy(true)
    try {
      await editMessage(target.id, body)
      setMessages((cur) => cur.map((x) => (x.id === target.id ? { ...x, body, edited_at: new Date().toISOString() } : x)))
      setEditing(null)
      setText('')
      setError('')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not edit that message.')
    } finally {
      setBusy(false)
    }
  }

  const doDelete = async (target: Message) => {
    setConfirmDelete(null)
    setBusy(true)
    try {
      await deleteMessage(target.id)
      setMessages((cur) => cur.map((x) => (x.id === target.id ? { ...x, deleted_at: new Date().toISOString() } : x)))
      if (replyTo?.id === target.id) setReplyTo(null)
      if (editing?.id === target.id) {
        setEditing(null)
        setText('')
      }
      setError('')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not delete that message.')
    } finally {
      setBusy(false)
    }
  }

  const who = (id: string) => (id === me ? 'You' : isGroup ? `@${names.get(id) ?? '…'}` : chat.name)

  // Opens the chat history at a search result: loads everything from that message onwards, then scrolls to it.
  const openResult = async (m: Message) => {
    setSearching(false)
    if (!list.current?.querySelector(`[data-mid="${m.id}"]`)) {
      try {
        const rows = await fetchFrom(chat.id, m.created_at)
        stick.current = false
        setMessages((cur) => merge(cur, rows.length ? rows : [m]))
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not open that message.')
        return
      }
    }
    window.setTimeout(() => jumpTo(m.id), 120)
  }

  const jumpTo = (id: string) => {
    const el = list.current?.querySelector<HTMLElement>(`[data-mid="${id}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.classList.add('flash')
    window.setTimeout(() => el.classList.remove('flash'), 1200)
  }

  const pickAudio = (file: File | undefined) => {
    if (!file) return
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|opus|wav|flac|amr|wma)$/i.test(file.name)
    if (!isAudio) return setError(`“${file.name}” is not an audio file. Use Document to send other files.`)
    if (file.size > MAX_AUDIO_BYTES) return setError('That file is too big. The limit is 50 MB.')
    setError('')
    const id = newId()
    files.current.set(id, file)
    void keepOwnAudio(id, file, chat.id).catch(() => {})
    const m: Message = {
      id,
      conversation_id: chat.id,
      sender_id: me,
      body: file.name,
      created_at: new Date().toISOString(),
      kind: 'audio',
      file_path: audioPath(chat.id, id, file.name),
      file_name: file.name,
      file_size: file.size,
      status: 'sending',
    }
    stick.current = true
    setMessages((cur) => merge(cur, [m]))
    push(m)
  }

  /** Photos, videos, audio files and documents. Each keeps its own name and format. */
  const pickFiles = async (list: FileList | File[] | null, mode: 'photo' | 'audio' | 'document') => {
    const picked = Array.from(list ?? [])
    setAttach(false)
    for (const file of picked) {
      if (!(await claimPick(`${chat.id}|${mode}|${file.name}|${file.size}|${file.lastModified}`))) continue
      if (file.size > MAX_MEDIA_BYTES) {
        setError(`“${file.name}” is too big. The limit is 50 MB.`)
        continue
      }
      if (!(await readable(file))) {
        setError(`“${file.name}” could not be read. If it is in the cloud, download it to this phone first, then try again.`)
        continue
      }
      if (mode === 'audio') {
        if (!isAudioFile(file)) {
          setError(`“${file.name}” is not an audio file. Use “Any other file” for that one.`)
          continue
        }
        pickAudio(file)
        continue
      }
      let kind: 'image' | 'video' | 'file' = 'file'
      let prep: Prepared = { blob: file, name: file.name, type: typeOf(file) }
      if (mode === 'photo') {
        if (isImage(file)) {
          kind = 'image'
          prep = await prepareImage(file)
        } else if (isVideo(file)) {
          kind = 'video'
          prep = { ...prep, ...(await probeVideo(file)) }
        } else {
          setError('Choose photos or videos here. Use Document to send other files.')
          continue
        }
      }
      setError('')
      const id = newId()
      media.current.set(id, prep)
      void keepOwnMedia(id, prep.blob, prep.name, prep.type).catch(() => {})
      const m: Message = {
        id,
        conversation_id: chat.id,
        sender_id: me,
        body: prep.name,
        created_at: new Date().toISOString(),
        kind,
        file_path: audioPath(chat.id, id, prep.name),
        file_name: prep.name,
        file_size: prep.blob.size,
        file_type: prep.type,
        media_w: prep.width ?? null,
        media_h: prep.height ?? null,
        duration: prep.duration ? Math.round(prep.duration) : null,
        status: 'sending',
      }
      stick.current = true
      setMessages((cur) => merge(cur, [m]))
      push(m)
    }
  }

  const save = async (m: Message) => {
    setSaving((c) => new Set(c).add(m.id))
    setNotes((n) => ({ ...n, [m.id]: '' }))
    try {
      await downloadAudio(m, isGroup ? (names.get(m.sender_id) ?? 'a friend') : chat.name.replace(/^@/, ''))
    } catch (e) {
      setNotes((n) => ({
        ...n,
        [m.id]:
          m.sender_id === me
            ? 'This file is only stored on the device you sent it from. Open Kinspirit there to play it.'
            : e instanceof ApiError
              ? e.message
              : 'Download failed. Tap to retry.',
      }))
    } finally {
      setSaving((c) => {
        const n = new Set(c)
        n.delete(m.id)
        return n
      })
    }
  }

  const MAX_VOICE_SECONDS = 600

  // Files that came in through the phone's Share menu: send them into this chat.
  const sharedDone = useRef(false)
  useEffect(() => {
    if (!shared || shared.length === 0 || sharedDone.current) return
    sharedDone.current = true
    void (async () => {
      for (const f of shared) {
        const audio = f.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|opus|wav|flac|amr|wma)$/i.test(f.name)
        await pickFiles([f], audio ? 'audio' : f.type.startsWith('image/') || f.type.startsWith('video/') ? 'photo' : 'document')
      }
      onSharedUsed?.()
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])

  useEffect(() => {
    if (!rec) return
    const t0 = Date.now()
    setRecSecs(0)
    setLevels([])
    const iv = window.setInterval(() => {
      const secs = Math.floor((Date.now() - t0) / 1000)
      setRecSecs(secs)
    }, 250)
    const lv = window.setInterval(() => setLevels((cur) => [...cur.slice(-47), rec.level()]), 100)
    return () => {
      window.clearInterval(iv)
      window.clearInterval(lv)
    }
  }, [rec])

  // Leaving the chat while recording throws the recording away.
  const recRef = useRef<Recording | null>(null)
  useEffect(() => {
    recRef.current = rec
  }, [rec])
  useEffect(
    () => () => {
      cancelStart.current = true
      recRef.current?.cancel()
    },
    [],
  )

  const beginVoice = async () => {
    if (starting || recRef.current) return
    setError('')
    cancelStart.current = false
    setStarting(true) // the recording bar shows straight away, before the microphone is ready
    try { navigator.vibrate?.(12) } catch { /* no vibration here */ }
    try {
      const r = await startRecording()
      if (cancelStart.current) r.cancel() // let go / slid to cancel before it was ready
      else setRec(r)
    } catch (e) {
      hold.current = null
      setHolding(false)
      setError(e instanceof ApiError ? e.message : 'Could not start recording.')
    } finally {
      setStarting(false)
    }
  }

  // Hold the mic to record, let go to send, slide left to cancel, slide up to lock (hands-free).
  // A quick tap also keeps recording hands-free, as before.
  const onMicDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    hold.current = { x: e.clientX, y: e.clientY, t: Date.now(), released: false }
    setHolding(true)
    setSlide(0)
    const move = (ev: PointerEvent) => {
      const h = hold.current
      if (!h) return
      const dx = ev.clientX - h.x
      const dy = ev.clientY - h.y
      setSlide(Math.min(0, dx))
      if (dx < -110) {
        end()
        cancelStart.current = true
        recRef.current?.cancel()
        setRec(null)
        setHolding(false)
        hold.current = null
      } else if (dy < -90) {
        end()
        setHolding(false) // locked: keeps recording until Send or the bin
      }
    }
    const up = () => {
      end()
      const h = hold.current
      if (!h) return
      h.released = true
      setHolding(false) // a quick tap keeps recording hands-free
      setSlide(0)
      if (recRef.current && Date.now() - h.t >= 450) void finishVoiceRef.current()
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    void beginVoice()
  }

  const finishVoice = async () => {
    const r = rec
    if (!r) return
    hold.current = null
    setRec(null)
    const { blob, seconds, levels: lv } = await r.stop()
    if (seconds < 1 || blob.size === 0) return setError('Hold on a little longer to record a voice note.')
    const id = newId()
    const wave = encodeWave(lv)
    voices.current.set(id, { blob, seconds, wave })
    void keepOwnVoice(id, blob).catch(() => {})
    const m: Message = {
      id,
      conversation_id: chat.id,
      sender_id: me,
      body: `Voice note${wave}`,
      created_at: new Date().toISOString(),
      kind: 'voice',
      duration: Math.max(1, Math.round(seconds)),
      status: 'sending',
    }
    stick.current = true
    setMessages((cur) => merge(cur, [m]))
    push(m)
  }

  const finishVoiceRef = useRef<() => Promise<void>>(async () => {})
  finishVoiceRef.current = finishVoice

  // The finger lifted before the microphone was ready: send as soon as it is.
  useEffect(() => {
    const h = hold.current
    if (rec && h?.released && Date.now() - h.t >= 450) void finishVoice()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec])

  useEffect(() => {
    if (rec && recSecs >= MAX_VOICE_SECONDS) void finishVoice()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recSecs])

  useBackClose(info, () => setInfo(false)) // Back leaves group info, not the chat
  const retry = (m: Message) => {
    setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, status: 'sending' } : x)))
    push(m)
  }

  if (info)
    return (
      <GroupInfo
        chat={chat}
        onBack={() => setInfo(false)}
        onLeft={onBack}
        onPhoto={onPhoto}
        onRenamed={(t) => {
          onRenamed(t)
        }}
      />
    )

  return (
    <div className="chat">
      <PatternLayer />
      <header className="chat-top">
        <button type="button" className="icon-btn" aria-label="Back to chats" onClick={onBack}>
          <BackIcon />
        </button>
        {isGroup ? (
          <button type="button" className="chat-title-btn" aria-label="Group info" onClick={() => setInfo(true)}>
            <Avatar src={chat.avatar} name={chat.name} size={40} group />
            <span className="chat-name">{chat.name}</span>
          </button>
        ) : (
          <button
            type="button"
            className="chat-title-btn"
            aria-label="View profile"
            onClick={() => chat.userId && setProfile({ id: chat.userId, username: chat.name.replace(/^@/, ''), avatar_url: chat.avatar })}
          >
            <Avatar src={chat.avatar} name={chat.name} size={40} />
            <span className="chat-name">{chat.name}</span>
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Library of this chat" onClick={() => setShelf(true)}>
          <LibraryIcon />
        </button>
        <button type="button" className="icon-btn" aria-label="Search in this chat" aria-expanded={searching} onClick={() => setSearching((v) => !v)}>
          <SearchIcon />
        </button>
        <button
          type="button"
          className="icon-btn call-btn"
          aria-label={inThisCall ? 'Return to the video call' : 'Start a video call'}
          disabled={iBlocked && !inThisCall}
          onClick={() => void startCall(chat, { video: true })}
        >
          <VideoIcon />
        </button>
        <button
          type="button"
          className="icon-btn call-btn"
          aria-label={inThisCall ? 'Return to the call' : 'Start a call'}
          disabled={iBlocked && !inThisCall}
          onClick={() => (inThisCall ? showCall(true) : void startCall(chat))}
        >
          <PhoneIcon />
        </button>
      </header>

      {shelf && <LibraryView scope={{ type: 'chat', id: chat.id, name: chat.name, group: isGroup }} onClose={() => setShelf(false)} />}

      {searching && <ChatSearch chatId={chat.id} who={who} onPick={(m) => void openResult(m)} onClose={() => setSearching(false)} />}

      {call.phase === 'idle' && callInfo?.active && (
        <FloatingCall
          label={isGroup ? 'Group call going on' : 'Call going on'}
          sub={`${callInfo.count} in call · Tap to join`}
          people={inCall}
          onOpen={() => void joinCall(chat)}
          onJoin={() => void joinCall(chat)}
        />
      )}

      {pins.length > 0 && pins[pinIdx] && (
        <div className="pin-banner">
          <button
            type="button"
            className="pin-banner-main"
            aria-label="Go to pinned message"
            onClick={() => {
              void openResult(pins[pinIdx])
              setPinIdx((i) => (i + 1) % pins.length)
            }}
          >
            <span className="pin-banner-title">
              <PinIcon /> Pinned{pins.length > 1 ? ` ${pinIdx + 1}/${pins.length}` : ''}
            </span>
            <span className="pin-banner-text">
              {who(pins[pinIdx].sender_id)}: {previewOf(pins[pinIdx])}
            </span>
          </button>
          {(!isGroup || amAdmin) && (
            <button type="button" className="icon-btn" aria-label="Unpin message" onClick={() => void togglePinned(pins[pinIdx])}>
              ×
            </button>
          )}
        </div>
      )}

      <MiniPlayer />

      <div className="chat-list" ref={list} onScroll={onScroll}>
        {!loaded && !error && <p className="muted center">Loading…</p>}
        {hasOlder && (
          <button type="button" className="older-btn" onClick={() => void loadOlder()}>
            Load earlier messages
          </button>
        )}
        {fwdNote && (
          <p className="muted center error-x" role="status">
            <span>{fwdNote}</span>
            <button type="button" className="toast-x" aria-label="Close" onClick={() => setFwdNote('')}>
              <CloseIcon />
            </button>
          </p>
        )}
        {error && (
          <p className="error center error-x">
            <span>{error}</span>
            <button type="button" className="toast-x" aria-label="Close" onClick={() => setError('')}>
              <CloseIcon />
            </button>
          </p>
        )}
        {loaded && messages.length === 0 && <p className="muted center">No messages yet. Say hello 👋</p>}
        {messages.map((m, i) => {
          const mine = m.sender_id === me
          const before = messages[i - 1]
          const head = !before || before.sender_id !== m.sender_id || before.kind === 'system' || before.kind === 'call'
          if (m.kind === 'system') {
            return (
              <p key={m.id} className="sys-note">
                {mine ? 'You' : `@${names.get(m.sender_id) ?? '…'}`} {m.body}
              </p>
            )
          }
          if (m.kind === 'call') {
            const who = mine ? 'You' : isGroup ? `@${names.get(m.sender_id) ?? '…'}` : chat.name
            const note = callNote(m, mine, who)
            if (!note) return null
            const missed = note.startsWith('📞 Missed')
            return (
              <p key={m.id} className={`sys-note tappable${missed ? ' missed' : ''}`}>
                <button type="button" className="link-btn call-note-btn" aria-label={`${note}. Call details`} onClick={() => setCallOpen(m.id)}>
                  {note}
                </button>
                {inThisCall === false && !callInfo?.active && m.call_status !== 'ringing' && (!isGroup ? !iBlocked : true) && (
                  <>
                    {' · '}
                    <button type="button" className="link-btn" onClick={() => void startCall(chat)}>
                      Call back
                    </button>
                  </>
                )}
              </p>
            )
          }
          return (
            <div key={m.id} data-mid={m.id} className={`bubble-row${mine ? ' mine' : ''}`}>
              {!mine && (
                <span className="bubble-avatar">
                  {head && (
                    <button type="button" aria-label={`View ${isGroup ? '@' + (names.get(m.sender_id) ?? 'member') : chat.name}'s profile`} onClick={() => openSender(m.sender_id)}>
                      <Avatar
                        src={isGroup ? (people.get(m.sender_id)?.avatar_url ?? null) : chat.avatar}
                        name={isGroup ? (names.get(m.sender_id) ?? '?') : chat.name}
                        size={30}
                      />
                    </button>
                  )}
                </span>
              )}
              <div
                className={`bubble${mine ? ' mine' : ''}${(m.kind === 'image' || m.kind === 'video' || m.kind === 'file') && !m.deleted_at ? ' has-media' : ''}${m.kind === 'sticker' && !m.deleted_at ? ' sticker-bubble' : ''}${m.status === 'failed' ? ' failed' : ''}${m.deleted_at ? ' deleted' : ''}`}
                onContextMenu={(e) => {
                  if (m.deleted_at || m.status) return
                  e.preventDefault()
                  { setAllEmoji(false); setMenu(m) }
                }}
              >
                {!m.deleted_at && !m.status && (
                  <button type="button" className="bubble-more" aria-label="Message options" onClick={() => { setAllEmoji(false); setMenu(m) }}>
                    <ChevronDownIcon />
                  </button>
                )}
                {isGroup && !mine && head && (
                  <button type="button" className="sender" style={{ color: senderColor(m.sender_id) }} onClick={() => openSender(m.sender_id)}>
                    @{names.get(m.sender_id) ?? '…'}
                  </button>
                )}
                {m.deleted_at ? (
                  <span className="bubble-text deleted-text">🚫 {mine ? 'You deleted this message' : 'This message was deleted'}</span>
                ) : (
                  <>
                {m.reply_to && (
                  <button type="button" className="quote" onClick={() => jumpTo(m.reply_to!)}>
                    <span className="quote-who">{who(messages.find((x) => x.id === m.reply_to)?.sender_id ?? '')}</span>
                    <span className="quote-text">{preview(messages.find((x) => x.id === m.reply_to))}</span>
                  </button>
                )}
                {m.kind === 'voice' ? (
                  <VoiceBubble m={m} mine={mine} local={voiceIds.has(m.id)} />
                ) : m.kind === 'audio' ? (
                  <span className="audio-card">
                    {have.has(m.id) ? (
                      <button
                        type="button"
                        className="audio-btn"
                        aria-label={nowId === m.id && player.playing ? 'Pause' : 'Play'}
                        onClick={() => (nowId === m.id ? void toggle() : void play(m.id, lib ?? []))}
                      >
                        {nowId === m.id && player.playing ? <PauseIcon /> : <PlayIcon />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="audio-btn"
                        aria-label="Save to your phone"
                        disabled={saving.has(m.id)}
                        onClick={() => void save(m)}
                      >
                        <DownloadIcon />
                      </button>
                    )}
                    <span className="audio-info">
                      <span className="audio-name">{m.file_name ?? m.body}</span>
                      <span className="audio-sub">
                        {m.file_size ? fmtSize(m.file_size) : 'Audio'}
                        {!have.has(m.id) && (saving.has(m.id) ? ' · Saving…' : mine ? ' · Sent from another device · Tap to get it' : ' · Tap to save')}
                        {have.has(m.id) && ' · On your phone'}
                      </span>
                      {notes[m.id] && <span className="audio-sub warn">{notes[m.id]}</span>}
                    </span>
                  </span>
                ) : m.kind === 'image' || m.kind === 'video' || m.kind === 'file' ? (
                  <MediaBubble m={m} onView={(src, name, saveIt) => setViewer({ src, name, save: saveIt })} />
                ) : m.kind === 'sticker' ? (
                  <span className="sticker" aria-label={`Sticker ${m.body}`}>{m.body}</span>
                ) : (() => {
                  const sc = splitScripture(m.body)
                  return sc ? (
                    <span className="scripture">
                      <b className="scripture-ref">📖 {sc.head}</b>
                      <span className="scripture-text">{sc.text}</span>
                    </span>
                  ) : (
                    <>
                      <span className="bubble-text">{renderBody(m.body)}</span>
                      {(() => {
                        const href = firstLink(m.body)
                        return href ? <LinkPreview href={href} /> : null
                      })()}
                    </>
                  )
                })()}
                  </>
                )}
                {!m.deleted_at && !m.status && (() => {
                  const rs = reactions.filter((r) => r.message_id === m.id)
                  if (!rs.length) return null
                  const groups = new Map<string, number>()
                  rs.forEach((r) => groups.set(r.emoji, (groups.get(r.emoji) ?? 0) + 1))
                  const mineE = rs.find((r) => r.user_id === me)?.emoji
                  return (
                    <span className="reactions">
                      {[...groups].map(([e, n]) => (
                        <button key={e} type="button" className={`react-chip${mineE === e ? ' on' : ''}`} aria-label={`${e} ${n}`} onClick={() => showReactions(m.id)}>
                          {e}{n > 1 ? ` ${n}` : ''}
                        </button>
                      ))}
                    </span>
                  )
                })()}
                <span className="bubble-meta">
                  {m.status === 'sending' ? (progress[m.id] ? `Sending ${Math.round(progress[m.id] * 100)}%` : 'Sending…') : m.status === 'failed' ? '' : `${m.edited_at && !m.deleted_at ? 'Edited · ' : ''}${clock(m.created_at)}`}
                  {mine && !m.status && !m.deleted_at && (() => {
                    const t = Date.parse(m.created_at)
                    const level = receipts?.read_at && t <= Date.parse(receipts.read_at) ? 'read' : receipts?.delivered_at && t <= Date.parse(receipts.delivered_at) ? 'delivered' : 'sent'
                    return <TicksIcon level={level} />
                  })()}
                  {m.status === 'failed' && (
                    <button type="button" className="retry" onClick={() => retry(m)}>
                      Not sent. Tap to retry
                    </button>
                  )}
                </span>
              </div>
            </div>
          )
        })}
      </div>

      {phoneAudio && (
        <AudioLibrary
          onClose={() => setPhoneAudio(false)}
          onBrowse={() => {
            setPhoneAudio(false)
            audioBrowse.current?.click()
          }}
          onPick={(files) => {
            setPhoneAudio(false)
            void pickFiles(files, 'audio')
          }}
        />
      )}

      {audioSheet && (
        <div className="sheet-backdrop" role="presentation" onClick={() => setAudioSheet(false)}>
          <div className="sheet audio-sheet" role="dialog" aria-label="Send audio" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">Share audio files</p>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setAudioSheet(false)
                if (isAndroid()) setPhoneAudio(true)
                else audioBrowse.current?.click()
              }}
            >
              <MusicIcon /> {isAndroid() ? 'Audio on this phone' : 'Choose audio from phone storage'}
            </button>
            <p className="muted small">
              This opens your phone's files. Tap the ☰ menu and choose Audio (or Downloads) to find your MP3s. You can also share a song to
              Kinspirit from your Files or Music app.
            </p>
            {library && library.length > 0 && (
              <>
                <input className="sheet-input" placeholder="Search audio already in Kinspirit" value={audioFilter} onChange={(e) => setAudioFilter(e.target.value)} />
                <ul className="add-list">
                  {library
                    .filter((a) => a.name.toLowerCase().includes(audioFilter.trim().toLowerCase()))
                    .map((a) => (
                      <li key={a.id}>
                        <label className="menu-item add-row">
                          <input
                            type="checkbox"
                            checked={audioPicked.has(a.id)}
                            onChange={() =>
                              setAudioPicked((cur) => {
                                const n = new Set(cur)
                                if (!n.delete(a.id)) n.add(a.id)
                                return n
                              })
                            }
                          />
                          <span className="row-main">
                            <span className="row-name">{a.name}</span>
                            <span className="audio-sub">{fmtSize(a.size)}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                </ul>
              </>
            )}
            <button
              type="button"
              className="btn"
              disabled={audioPicked.size === 0}
              onClick={async () => {
                const ids = [...audioPicked]
                setAudioSheet(false)
                for (const id of ids) {
                  const meta = library?.find((a) => a.id === id)
                  const blob = meta ? await getAudioBlob(id).catch(() => undefined) : undefined
                  if (meta && blob) pickAudio(new File([blob], meta.name, { type: blob.type || 'audio/mpeg' }))
                }
              }}
            >
              {audioPicked.size > 0 ? `Send ${audioPicked.size}` : 'Choose audio to send'}
            </button>
          </div>
        </div>
      )}

      {attach && (
        <div className="sheet-backdrop" role="presentation" onClick={() => setAttach(false)}>
          <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
            <button type="button" role="menuitem" onClick={() => { photoPicker.current?.click(); setAttach(false) }}>
              <ImageIcon /> Photo or video
            </button>
            <button type="button" role="menuitem" onClick={() => { setAudioPicked(new Set()); setAudioFilter(''); setAudioSheet(true); setAttach(false) }}>
              <MusicIcon /> Audio file
            </button>
            <button type="button" role="menuitem" onClick={() => { docPicker.current?.click(); setAttach(false) }}>
              <FileIcon /> Document (PDF, Word, Excel…)
            </button>
            <button type="button" role="menuitem" onClick={() => { anyPicker.current?.click(); setAttach(false) }}>
              <ClipIcon /> Any other file
            </button>
            <button type="button" role="menuitem" className="cancel" onClick={() => setAttach(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {viewer && <Lightbox src={viewer.src} name={viewer.name} onClose={() => setViewer(null)} onSave={viewer.save} />}
      {reporting && (
        <ReportSheet
          person={{ id: reporting.sender_id, username: names.get(reporting.sender_id) ?? chat.name.replace(/^@/, ''), avatar_url: people.get(reporting.sender_id)?.avatar_url ?? null }}
          messageId={reporting.id}
          conversationId={chat.id}
          onClose={() => setReporting(null)}
        />
      )}
      {profile && <ProfileView person={profile} onClose={() => setProfile(null)} />}

      {(replyTo || editing) && !rec && (
        <div className="compose-banner">
          <span className="compose-banner-body">
            <span className="quote-who">{editing ? 'Editing message' : `Replying to ${who(replyTo!.sender_id)}`}</span>
            <span className="quote-text">{preview(editing ?? replyTo!)}</span>
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cancel"
            onClick={() => {
              if (editing) setText('')
              setEditing(null)
              setReplyTo(null)
            }}
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {forwarding && (
        <ForwardSheet
          message={forwarding}
          fromChat={chat.id}
          onClose={() => setForwarding(null)}
          onDone={(t) => {
            setForwarding(null)
            setFwdNote(t)
          }}
        />
      )}
      {whoReacted && reactions.some((r) => r.message_id === whoReacted) && (
        <ReactionsSheet
          list={reactions.filter((r) => r.message_id === whoReacted)}
          me={me}
          who={(id) => `@${names.get(id) ?? reactorNames.get(id) ?? (!isGroup ? chat.name.replace(/^@/, '') : '…')}`}
          onToggle={(e) => {
            const m = messages.find((x) => x.id === whoReacted)
            if (m) react(m, e)
            setWhoReacted('')
          }}
          onClose={() => setWhoReacted('')}
        />
      )}
      {callOpen && (() => {
        const m = messages.find((x) => x.id === callOpen)
        if (!m) return null
        const mine = m.sender_id === me
        return (
          <CallDetails
            m={m}
            note={callNote(m, mine, mine ? 'You' : isGroup ? `@${names.get(m.sender_id) ?? '…'}` : chat.name)}
            onCallBack={inThisCall || iBlocked ? undefined : () => void startCall(chat)}
            onClose={() => setCallOpen('')}
          />
        )
      })()}
      {menu && (
        <div className="sheet-backdrop" role="presentation" onClick={() => { setMenu(null); setAllEmoji(false) }}>
          <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
            {menu.kind !== 'call' && (
              <div className="quick-react" role="group" aria-label="React">
                {(allEmoji ? [] : QUICK_REACTIONS).map((e) => (
                  <button key={e} type="button" aria-label={`React ${e}`} onClick={() => { react(menu, e); setMenu(null) }}>
                    {e}
                  </button>
                ))}
                <button type="button" aria-label={allEmoji ? 'Fewer emojis' : 'More emojis'} aria-expanded={allEmoji} onClick={() => setAllEmoji((v) => !v)}>
                  {allEmoji ? '✕' : '➕'}
                </button>
                {allEmoji && (
                  <div className="react-grid">
                    {[...new Set(STICKER_GROUPS.flatMap((g) => (g.id === 'flags' ? [] : g.items)))].map((e) => (
                      <button key={e} type="button" aria-label={`React ${e}`} onClick={() => { react(menu, e); setMenu(null); setAllEmoji(false) }}>
                        {e}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setEditing(null)
                setReplyTo(menu)
                setMenu(null)
              }}
            >
              <ReplyIcon /> Reply
            </button>
            {canForward(menu) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setForwarding(menu)
                  setMenu(null)
                }}
              >
                <ForwardIcon /> Forward
              </button>
            )}
            {menu.kind === 'text' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void navigator.clipboard?.writeText(menu.body).catch(() => {})
                  setMenu(null)
                }}
              >
                <CopyIcon /> Copy
              </button>
            )}
            {menu.kind === 'text' && menu.sender_id === me && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReplyTo(null)
                  setEditing(menu)
                  setText(menu.body)
                  setMenu(null)
                }}
              >
                <EditIcon /> Edit
              </button>
            )}
            {!menu.deleted_at && menu.kind !== 'call' && menu.kind !== 'system' && (!isGroup || amAdmin) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void togglePinned(menu)
                  setMenu(null)
                }}
              >
                <PinIcon />
                {pins.some((p) => p.id === menu.id) ? 'Unpin' : 'Pin'}
              </button>
            )}
            {menu.sender_id !== me && menu.kind !== 'call' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReporting(menu)
                  setMenu(null)
                }}
              >
                Report
              </button>
            )}
            {(menu.sender_id === me || (isGroup && amAdmin)) && (
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  setConfirmDelete(menu)
                  setMenu(null)
                }}
              >
                <TrashIcon /> Delete for everyone
              </button>
            )}
            <button type="button" role="menuitem" className="cancel" onClick={() => setMenu(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="sheet-backdrop" role="presentation" onClick={() => setConfirmDelete(null)}>
          <div className="sheet" role="alertdialog" aria-label="Delete message" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-title">
              {confirmDelete.sender_id === me ? 'Delete this message for everyone?' : `Delete @${names.get(confirmDelete.sender_id) ?? 'this person'}'s message for everyone?`}
            </p>
            <button type="button" className="danger" disabled={busy} onClick={() => void doDelete(confirmDelete)}>
              <TrashIcon /> Delete
            </button>
            <button type="button" className="cancel" onClick={() => setConfirmDelete(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {stickers && !iBlocked && !rec && (
        <div className="sticker-wrap">
          <div className="sticker-tabs" role="tablist" aria-label="Emoji groups">
            {STICKER_GROUPS.map((g) => (
              <button key={g.id} type="button" role="tab" aria-selected={stickerTab === g.id} aria-label={g.label} className={stickerTab === g.id ? 'on' : ''} onClick={() => setStickerTab(g.id)}>
                {g.icon}
              </button>
            ))}
          </div>
          <div className="sticker-panel" role="group" aria-label="Stickers">
            {(STICKER_GROUPS.find((g) => g.id === stickerTab) ?? STICKER_GROUPS[0]).items.map((e) => (
              <button key={e} type="button" onClick={() => sendSticker(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
      {iBlocked ? (
        <div className="blocked-bar" role="status">
          You blocked {chat.name}. Open their profile to unblock.
          <button type="button" className="link-btn" onClick={() => chat.userId && setProfile({ id: chat.userId, username: chat.name.replace(/^@/, ''), avatar_url: chat.avatar })}>
            Profile
          </button>
        </div>
      ) : rec || starting ? (
        <div className={`composer recording${holding ? ' holding' : ''}`} role="status" aria-label="Recording a voice note">
          {holding ? (
            <span className="rec-lock" aria-hidden="true">▲ slide up to lock</span>
          ) : (
            <button type="button" className="icon-btn" aria-label="Cancel recording" onClick={() => {
                cancelStart.current = true
                rec?.cancel()
                setRec(null)
              }}>
              <TrashIcon />
            </button>
          )}
          <span className="rec-dot" aria-hidden="true" />
          <span className="rec-time">{`${Math.floor(recSecs / 60)}:${String(recSecs % 60).padStart(2, '0')}`}</span>
          <span className="rec-wave" aria-hidden="true">
            {levels.map((l, i) => (
              <span key={i} style={{ height: `${Math.max(12, Math.round(l * 100))}%` }} />
            ))}
          </span>
          {holding ? (
            <span className="rec-hint slide" style={{ transform: `translateX(${slide}px)`, opacity: Math.max(0.2, 1 + slide / 120) }}>
              ◀ slide to cancel
            </span>
          ) : (
            <button type="button" className="send" aria-label="Send voice note" disabled={!rec} onClick={() => void finishVoice()}>
              <SendIcon />
            </button>
          )}
        </div>
      ) : (
      <>
      {typers.length > 0 && (
        <p className="typing-line" role="status">
          {isGroup ? `${typers.map((t) => '@' + t).join(', ')} ${typers.length > 1 ? 'are' : 'is'} typing` : 'typing'}
          <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>
        </p>
      )}
      {mentionOptions.length > 0 && !readOnly && (
        <ul className="mention-list" role="listbox" aria-label="Mention someone">
          {mentionOptions.map((p) => (
            <li key={p.id}>
              <button type="button" role="option" aria-selected="false" onPointerDown={(e) => e.preventDefault()} onClick={() => pickMention(p.username)}>
                <Avatar src={p.avatar_url} name={p.username} size={32} />
                <span>@{p.username}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {readOnly && (
        <p className="admins-only" role="status">
          Only admins can send messages in this group.
        </p>
      )}
      {selected && !readOnly && (
        <div className="format-bar" role="toolbar" aria-label="Format the selected text">
          {(
            [
              ['b', 'Bold', <strong key="b">B</strong>],
              ['i', 'Italic', <em key="i">I</em>],
              ['u', 'Underline', <u key="u">U</u>],
              ['s', 'Strike through', <s key="s">S</s>],
              ['quote', 'Quote', <span key="q">❝</span>],
            ] as const
          ).map(([what, label, face]) => (
            <button
              key={what}
              type="button"
              aria-label={label}
              title={label}
              onPointerDown={(e) => e.preventDefault()} // keep the selection
              onClick={() => format(what)}
            >
              {face}
            </button>
          ))}
        </div>
      )}
      <form
        className="composer"
        style={readOnly ? { display: 'none' } : undefined}
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          ref={picker}
          type="file"
          accept={AUDIO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void pickFiles(e.target.files, 'audio')
            e.target.value = ''
          }}
        />
        <input
          ref={audioBrowse}
          type="file"
          accept="*/*"
          multiple
          hidden
          onChange={(e) => {
            void pickFiles(e.target.files, 'audio')
            e.target.value = ''
          }}
        />
        <input
          ref={photoPicker}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => {
            void pickFiles(e.target.files, 'photo')
            e.target.value = ''
          }}
        />
        <input
          ref={docPicker}
          type="file"
          accept={DOCUMENT_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void pickFiles(e.target.files, 'document')
            e.target.value = ''
          }}
        />
        <input
          ref={anyPicker}
          type="file"
          accept="*/*"
          multiple
          hidden
          onChange={(e) => {
            void pickFiles(e.target.files, 'document')
            e.target.value = ''
          }}
        />
        <button type="button" className="icon-btn attach" aria-label="Attach a photo, video, audio or file" onClick={() => setAttach(true)}>
          <ClipIcon />
        </button>
        <button type="button" className="icon-btn attach" aria-label="Stickers" aria-expanded={stickers} onClick={() => setStickers((v) => !v)}>
          <span aria-hidden="true" style={{ fontSize: '1.4rem', lineHeight: 1 }}>🙂</span>
        </button>
        <textarea
          ref={box}
          rows={1}
          placeholder="Message"
          aria-label="Message"
          value={text}
          maxLength={4000}
          onChange={(e) => {
            setText(e.target.value)
            noteTyping(e.target.value)
            noteMention(e.target.value, e.target.selectionStart)
          }}
          onClick={(e) => noteMention(e.currentTarget.value, e.currentTarget.selectionStart)}
          onSelect={(e) => setSelected(e.currentTarget.selectionEnd > e.currentTarget.selectionStart)}
          onBlur={() => setSelected(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) {
              e.preventDefault()
              send()
            }
          }}
        />
        {text.trim() ? (
          <button type="submit" className="send" aria-label="Send">
            <SendIcon />
          </button>
        ) : (
          <button
            type="button"
            className="send mic-hold"
            aria-label="Record a voice note. Hold to record, let go to send."
            onPointerDown={onMicDown}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => e.detail === 0 && void beginVoice()}
          >
            <MicIcon />
          </button>
        )}
      </form>
      </>
      )}
    </div>
  )
}
