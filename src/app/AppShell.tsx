import { startRealtime, stopRealtime } from '../realtime'
import { useEffect, useRef, useState } from 'react'
import { refreshBlocks } from '../blocks'
import { ApiError, listConversations, markDelivered, myId, profileByUsername, startChat, type Person } from '../api'
import { clearInvite, clearPendingCall, clearPendingGroup, clearPendingMeeting, pendingCall, pendingGroup, pendingInvite, pendingMeeting } from '../invite'
import { JoinGroupSheet } from './JoinGroupSheet'
import { JoinCallSheet } from './JoinCallSheet'
import { joinCall, showCall } from '../call'
import { warmCall } from '../callRoom'
import { dataSaver } from '../dataSaver'
import { isNative } from '../native'
import { ProfileView } from './ProfileView'
import { registerChatOpener } from '../openChat'
import { resyncPush } from '../push'
import { takePendingChat } from '../nativePush'
import { PushPrompt } from './PushPrompt'
import { AppUpdates } from './AppUpdates'
import { PatternLayer } from '../PatternLayer'
import { NewGroup } from './NewGroup'
import { ChatView } from './ChatView'
import { ChatsTab, type ChatTarget } from './ChatsTab'
import { AudioTab } from './AudioTab'
import { FilesTab } from './FilesTab'
import { MiniPlayer } from './MiniPlayer'
import { stop } from '../player'
import { stopReading } from '../listenStore'
import { ReadingMini } from './ReadingMini'
import { stopVoice } from '../voice'
import { leaveCall, resumeCall } from '../call'
import { hasShared, takeShared } from '../share'
import { watchNativeShared } from '../nativeFiles'
import { ShareTo } from './ShareTo'
import { CallLayer, IncomingLayer } from './CallScreen'
import { pollIncoming } from '../incoming'
import { ContactsTab } from './ContactsTab'
import { MeetingsTab } from './MeetingsTab'
import { SettingsTab } from './SettingsTab'
import { syncIncomingMedia } from '../mediaSync'
import { protectStorage } from '../storage'
import { usePolling } from '../usePolling'
import { usePresenceHeartbeat } from '../presence'
import { refreshAddedMe, clearAddedMe, useAddedMeUnseen } from '../addedMe'
import { clearConversations, refreshConversations, publishConversations, publishConversationsError, setConversationsRefresher, useUnreadTotal } from '../unread'
import { ChatIcon, FileIcon, GearIcon, MeetingIcon, MusicIcon, PeopleIcon } from './icons'
import { useBackClose } from '../backStack'
import { useOwnPhoto } from './OwnPhoto'

type Tab = 'chats' | 'meetings' | 'contacts' | 'audio' | 'files' | 'settings'
const TABS: { id: Tab; label: string; Icon: () => React.JSX.Element }[] = [
  { id: 'chats', label: 'Chats', Icon: ChatIcon },
  { id: 'meetings', label: 'Meetings', Icon: MeetingIcon },
  { id: 'contacts', label: 'Contacts', Icon: PeopleIcon },
  { id: 'audio', label: 'Audio', Icon: MusicIcon },
  { id: 'files', label: 'Files', Icon: FileIcon },
]

function Shell({
  username,
  avatar,
  onAvatarChange,
  onUsernameChange,
  onLogout: logout,
}: {
  username: string
  avatar: string | null
  onAvatarChange: (url: string) => void
  onUsernameChange: (username: string) => void
  onLogout: () => void
}) {
  const onLogout = () => {
    stop()
    stopReading()
    stopVoice()
    leaveCall()
    logout()
  }
  useEffect(() => void refreshBlocks(), [])
  useEffect(() => void resyncPush(), [])
  useEffect(() => {
    void startRealtime()
    return stopRealtime
  }, [])
  usePolling(() => markDelivered().catch(() => undefined), 10000)

  // The chat list: one refresh loop for the whole app. It feeds the Chats tab and the unread counter on the Chats icon.
  const refreshList = useRef<() => Promise<void>>(async () => {})
  refreshList.current = async () => {
    try {
      publishConversations(await listConversations())
    } catch (e) {
      publishConversationsError(e instanceof ApiError ? e.message : 'Could not load your chats.')
    }
  }
  usePolling(() => refreshList.current(), 8000, true, false, true)
  useEffect(() => {
    setConversationsRefresher(() => void refreshList.current())
    return () => {
      setConversationsRefresher(null)
      clearConversations()
    }
  }, [])
  const unreadTotal = useUnreadTotal()
  const addedUnseen = useAddedMeUnseen()
  usePresenceHeartbeat()
  usePolling(refreshAddedMe, 60000)
  useEffect(() => clearAddedMe, [])
  useEffect(() => {
    // the number on the installed app's icon (where the phone allows it)
    try {
      if (unreadTotal > 0) void navigator.setAppBadge?.(unreadTotal)
      else void navigator.clearAppBadge?.()
    } catch {
      /* not supported */
    }
  }, [unreadTotal])
  // Someone sent me their profile link: show their profile so I can message them.
  const [invited, setInvited] = useState<Person | null>(null)
  const [linkTick, setLinkTick] = useState(0) // a Kinspirit link was tapped while the app was open
  useEffect(() => {
    const u = pendingInvite()
    if (!u) return
    clearInvite()
    void profileByUsername(u)
      .then((p) => p && p.id !== myId() && setInvited(p))
      .catch(() => undefined)
  }, [linkTick])
  // Someone sent me a meeting link: open the Meetings tab on it.
  const [meetingLink, setMeetingLink] = useState<string | null>(() => pendingMeeting())
  useEffect(() => {
    if (!meetingLink) return
    clearPendingMeeting()
  }, [meetingLink])
  // Someone sent me a group link: show the group and let me join it.
  const [groupCode, setGroupCode] = useState<string | null>(() => pendingGroup())
  useEffect(() => {
    if (groupCode) clearPendingGroup()
  }, [groupCode])
  // Someone sent me a call link: show whose call it is and let me join.
  const [callCode, setCallCode] = useState<string | null>(() => pendingCall())
  useEffect(() => {
    if (callCode) clearPendingCall()
  }, [callCode])
  // A page refresh should not end a call: go back into it.
  useEffect(() => {
    void resumeCall()
  }, [])
  const [chat, setChat] = useState<ChatTarget | null>(null)
  // Files shared from the phone's Files / Music / Gallery apps: choose who gets them.
  const [sharing, setSharing] = useState<File[] | null>(null)
  const [handOver, setHandOver] = useState<File[] | null>(null)
  useEffect(() => {
    if (!hasShared()) return
    history.replaceState(null, '', location.pathname)
    void takeShared().then((f) => f.length > 0 && setSharing(f))
  }, [])
  // Android app: files shared from WhatsApp, Files, Music or Gallery. Show "Send to…" even if a chat is open.
  useEffect(
    () =>
      watchNativeShared((f) => {
        setChat(null)
        setSharing(f)
      }),
    [],
  )
  // Tapping a notification opens that chat.
  useEffect(() => {
    const open = async (cid: string) => {
      try {
        const c = (await listConversations()).find((x) => x.id === cid)
        if (!c) return
        setChat({ id: c.id, name: c.kind === 'direct' ? `@${c.other_username ?? 'unknown'}` : (c.title ?? 'Group'), avatar: c.other_avatar, kind: c.kind, ...(c.other_id ? { userId: c.other_id } : {}) })
      } catch {
        /* stay where we are */
      }
    }
    const q = new URLSearchParams(location.search).get('chat')
    if (q) {
      void open(q)
      history.replaceState(null, '', location.pathname)
    }
    const onMsg = (e: MessageEvent) => e.data?.type === 'open-chat' && void open(String(e.data.cid))
    navigator.serviceWorker?.addEventListener('message', onMsg)
    // Android app: a tapped notification.
    const pending = takePendingChat()
    if (pending) void open(pending)
    const onNative = (e: Event) => void open(String((e as CustomEvent).detail))
    window.addEventListener('kin-open-chat', onNative)
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMsg)
      window.removeEventListener('kin-open-chat', onNative)
    }
  }, [])
  useEffect(() => {
    void protectStorage()
  }, [])
  usePolling(() => syncIncomingMedia(), 15000)
  usePolling(() => pollIncoming(), 3000, true, true)
  const [tab, setTab] = useState<Tab>(() => (pendingMeeting() ? 'meetings' : 'chats'))
  // Tapping a meeting reminder opens that meeting.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== 'open-meeting') return
      setChat(null)
      setTab('meetings')
      setMeetingLink(String(e.data.mid))
    }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [])
  // A link tapped (or handed to the Android app) while Kinspirit is open.
  useEffect(() => {
    const onLink = () => {
      showCall(false)
      setLinkTick((n) => n + 1)
      const code = pendingCall()
      if (code) setCallCode(code)
      const group = pendingGroup()
      if (group) setGroupCode(group)
      const meeting = pendingMeeting()
      if (meeting) {
        setChat(null)
        setTab('meetings')
        setMeetingLink(meeting)
      }
    }
    window.addEventListener('kin-link', onLink)
    return () => window.removeEventListener('kin-link', onLink)
  }, [])
  // On the web, fetch the call engine quietly after start-up, so joining is quick later (not in Data saver).
  useEffect(() => {
    if (isNative() || dataSaver() || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
    const t = window.setTimeout(() => warmCall(), 6000)
    return () => window.clearTimeout(t)
  }, [])
  // Profiles and member lists open chats through here.
  useEffect(() => {
    registerChatOpener((c) => {
      setNewGroup(false)
      setChat(c)
    })
    return () => registerChatOpener(null)
  }, [])
  const [newGroup, setNewGroup] = useState(false)
  const [focusSearch, setFocusSearch] = useState(false)
  const ownPhoto = useOwnPhoto(avatar, username, onAvatarChange)

  // The phone's Back button / swipe goes back one screen at a time (see backStack.ts): the open chat, the
  // new-group page, the "send to" picker, then any tab other than Chats. Only from Chats does it start leaving the app.
  useBackClose(!!chat, () => setChat(null))
  useBackClose(newGroup && !chat, () => setNewGroup(false))
  useBackClose(!!sharing && !chat, () => setSharing(null))
  useBackClose(tab !== 'chats', () => setTab('chats'))

  const inviteView = invited && (
    <ProfileView
      person={invited}
      onClose={() => setInvited(null)}
      onMessage={async (p) => {
        const id = await startChat(p.id) // a failure shows on the profile, which stays open
        setInvited(null)
        setChat({ id, name: `@${p.username}`, avatar: p.avatar_url, kind: 'direct', userId: p.id })
      }}
    />
  )
  const callView = callCode && (
    <JoinCallSheet
      code={callCode}
      onClose={() => setCallCode(null)}
      onJoin={(j) => {
        setCallCode(null)
        void joinCall({ id: j.conversation_id, name: j.title, kind: j.kind }, { guest: j.guest })
      }}
    />
  )
  const joinView = groupCode && (
    <JoinGroupSheet
      code={groupCode}
      onClose={() => setGroupCode(null)}
      onJoined={(g) => {
        setGroupCode(null)
        setTab('chats')
        setChat({ id: g.id, name: g.title, avatar: null, kind: 'group' })
      }}
    />
  )
  if (sharing && !chat)
    return (
      <ShareTo
        files={sharing}
        onCancel={() => setSharing(null)}
        onPick={(c) => {
          setHandOver(sharing)
          setSharing(null)
          setChat(c)
        }}
      />
    )
  if (chat) return <>{inviteView}{joinView}{callView}<ChatView key={chat.id} chat={chat} shared={handOver} onSharedUsed={() => setHandOver(null)} onBack={() => setChat(null)} onRenamed={(name) => setChat((c) => (c ? { ...c, name } : c))} onPhoto={(url) => { setChat((c) => (c ? { ...c, avatar: url } : c)); refreshConversations() }} /></>
  if (newGroup)
    return (
      <NewGroup
        onBack={() => setNewGroup(false)}
        onCreated={(c) => {
          setNewGroup(false)
          setTab('chats')
          setChat(c)
        }}
      />
    )

  return (
    <div className="app shell">
      <PatternLayer />
      {inviteView}
      {joinView}
      {callView}
      <header className="topbar">
        <div className="brand" role="img" aria-label="Kinspirit">
          <span className="brand-mark" />
          <span className="brand-word" />
        </div>
        <div className="top-right">
          <button
            type="button"
            className={`top-gear${tab === 'settings' ? ' on' : ''}`}
            aria-label="Settings"
            aria-pressed={tab === 'settings'}
            onClick={() => {
              setFocusSearch(false)
              setTab((t) => (t === 'settings' ? 'chats' : 'settings'))
            }}
          >
            <GearIcon />
          </button>
          <button type="button" className="top-avatar" aria-label="View your profile photo" onClick={ownPhoto.view}>
            {avatar ? <img src={avatar} alt="" /> : <span>{username.slice(0, 1).toUpperCase()}</span>}
          </button>
        </div>
      </header>
      {ownPhoto.node}

      <main className="shell-main">
        {tab === 'chats' && (
          <ChatsTab
            onOpen={setChat}
            onNewGroup={() => setNewGroup(true)}
            onFindPeople={() => {
              setFocusSearch(true)
              setTab('contacts')
            }}
          />
        )}
        {tab === 'meetings' && <MeetingsTab linkId={meetingLink} onLinkDone={() => setMeetingLink(null)} />}
        {tab === 'contacts' && <ContactsTab onOpen={setChat} autoFocus={focusSearch} />}
        {tab === 'audio' && <AudioTab />}
        {tab === 'files' && <FilesTab />}
        {tab === 'settings' && <SettingsTab username={username} avatar={avatar} onAvatarChange={onAvatarChange} onUsernameChange={onUsernameChange} onLogout={onLogout} />}
      </main>

      {tab !== 'audio' && <MiniPlayer onOpen={() => setTab('audio')} />}
      <nav className="bottom-nav" aria-label="Main">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`nav-item${tab === id ? ' on' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              setFocusSearch(false)
              setTab(id)
            }}
          >
            <span className="nav-icon">
              <Icon />
              {id === 'contacts' && addedUnseen > 0 && (
                <span className="nav-badge" aria-label={`${addedUnseen} people added you`}>
                  {addedUnseen > 99 ? '99+' : addedUnseen}
                </span>
              )}
              {id === 'chats' && unreadTotal > 0 && (
                <span className="nav-badge" aria-label={`${unreadTotal} unread messages`}>
                  {unreadTotal > 99 ? '99+' : unreadTotal}
                </span>
              )}
            </span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

export function AppShell(props: {
  username: string
  avatar: string | null
  onAvatarChange: (url: string) => void
  onUsernameChange: (username: string) => void
  onLogout: () => void
}) {
  return (
    <>
      <Shell {...props} />
      <ReadingMini />
      <CallLayer />
      <IncomingLayer />
      <PushPrompt />
      <AppUpdates />
    </>
  )
}
