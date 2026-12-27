const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export const ChatIcon = () => (
  <svg {...base}>
    <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
  </svg>
)
export const MeetingIcon = () => (
  <svg {...base}>
    <rect x="3" y="6" width="12" height="12" rx="2.5" />
    <path d="M15 10.5l6-3.5v10l-6-3.5z" />
  </svg>
)
export const PeopleIcon = () => (
  <svg {...base}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
    <path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.8c1.8.7 3 2.4 3.4 5.2" />
  </svg>
)
export const GearIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
)
export const PlusIcon = () => (
  <svg {...base} strokeWidth={2.4}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)
export const SendIcon = () => (
  <svg {...base} strokeWidth={2.1}>
    <path d="M3.5 11.5L20.5 4l-4 16-5-6.5z" />
    <path d="M11.5 13.5L20.5 4" />
  </svg>
)
export const BackIcon = () => (
  <svg {...base} strokeWidth={2.2}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
)
export const SearchIcon = () => (
  <svg {...base}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
)

const fill = { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true }
export const PlayIcon = () => (
  <svg {...fill}>
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
  </svg>
)
export const PauseIcon = () => (
  <svg {...fill}>
    <rect x="6" y="5" width="4.2" height="14" rx="1.2" />
    <rect x="13.8" y="5" width="4.2" height="14" rx="1.2" />
  </svg>
)
export const NextIcon = () => (
  <svg {...fill}>
    <path d="M6 6.4v11.2a.9.9 0 0 0 1.4.75l8.2-5.6a.9.9 0 0 0 0-1.5L7.4 5.65A.9.9 0 0 0 6 6.4z" />
    <rect x="16.6" y="5.5" width="2.6" height="13" rx="1.1" />
  </svg>
)
export const PrevIcon = () => (
  <svg {...fill} style={{ transform: 'scaleX(-1)' }}>
    <path d="M6 6.4v11.2a.9.9 0 0 0 1.4.75l8.2-5.6a.9.9 0 0 0 0-1.5L7.4 5.65A.9.9 0 0 0 6 6.4z" />
    <rect x="16.6" y="5.5" width="2.6" height="13" rx="1.1" />
  </svg>
)
export const ShuffleIcon = () => (
  <svg {...base}>
    <path d="M3 7h3.5c5 0 6 10 11 10H21M3 17h3.5c1.8 0 3-1.2 4-2.6M21 7h-3.5c-1.8 0-3 1.2-4 2.6M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5" />
  </svg>
)
export const RepeatIcon = ({ one }: { one?: boolean }) => (
  <svg {...base}>
    <path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3" />
    {one && <path d="M11.5 10.5l1.2-.8v5" strokeWidth={1.6} />}
  </svg>
)
export const DotsIcon = () => (
  <svg {...fill}>
    <circle cx="12" cy="5.5" r="1.9" />
    <circle cx="12" cy="12" r="1.9" />
    <circle cx="12" cy="18.5" r="1.9" />
  </svg>
)
export const MusicIcon = () => (
  <svg {...base}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </svg>
)
export const DownloadIcon = () => (
  <svg {...base}>
    <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
  </svg>
)
export const ClipIcon = () => (
  <svg {...base}>
    <path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7" />
  </svg>
)
export const GroupIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="8.5" r="3.2" />
    <path d="M5.5 19c.5-3.2 3-4.8 6.5-4.8s6 1.6 6.5 4.8" />
    <circle cx="5" cy="10" r="2.1" />
    <circle cx="19" cy="10" r="2.1" />
  </svg>
)
export const CheckIcon = () => (
  <svg {...base} strokeWidth={2.6}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)
export const MicIcon = () => (
  <svg {...base}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
  </svg>
)
export const TrashIcon = () => (
  <svg {...base}>
    <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
  </svg>
)
export const PhoneIcon = () => (
  <svg {...base}>
    <path d="M5 4h3.5l1.7 4.3-2.1 1.4a11 11 0 0 0 5.2 5.2l1.4-2.1L19 14.5V18a2 2 0 0 1-2 2A13 13 0 0 1 3 6a2 2 0 0 1 2-2z" />
  </svg>
)
export const HangupIcon = () => (
  <svg {...base} strokeWidth={2}>
    <path d="M3 14.5c5-4.6 13-4.6 18 0l-2.2 2.6-3.3-1.2v-2.8a11 11 0 0 0-3 0v2.8l-3.3 1.2z" />
  </svg>
)
export const MicOffIcon = () => (
  <svg {...base}>
    <path d="M4 4l16 16M9 9v2a3 3 0 0 0 5 2.2M15 9.5V6a3 3 0 0 0-5.7-1.3M5.5 11a6.5 6.5 0 0 0 10.3 5.3M18.5 11a6.4 6.4 0 0 1-.7 2.9M12 17.5V21M8.5 21h7" />
  </svg>
)
export const LockIcon = () => (
  <svg {...base}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
)
export const RecordIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="3.2" fill="currentColor" />
  </svg>
)
export const DownIcon = () => (
  <svg {...base} strokeWidth={2.2}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)

export const AnswerIcon = () => (
  <svg {...base}>
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
  </svg>
)
export const ImageIcon = () => (
  <svg {...base}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="M4 18l5-5 4 4 3-3 4 4" />
  </svg>
)
export const FileIcon = () => (
  <svg {...base}>
    <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
    <path d="M14 3v5h5" />
  </svg>
)
export const ReplyIcon = () => (
  <svg {...base}>
    <path d="M9 7L4 12l5 5" />
    <path d="M4 12h9a7 7 0 0 1 7 7v0" />
  </svg>
)
export const EditIcon = () => (
  <svg {...base}>
    <path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
)
export const CopyIcon = () => (
  <svg {...base}>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </svg>
)
export const CloseIcon = () => (
  <svg {...base}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)
export const ChevronDownIcon = () => (
  <svg {...base}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)

/** Message ticks: one = sent, two = delivered, two blue = read. */
export const TicksIcon = ({ level }: { level: 'sent' | 'delivered' | 'read' }) => (
  <svg
    className={`ticks ${level}`}
    viewBox="0 0 20 12"
    width="17"
    height="11"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    role="img"
    aria-label={level === 'sent' ? 'Sent' : level === 'delivered' ? 'Delivered' : 'Read'}
  >
    <path d="M1.5 6.5 5 10 12 2" />
    {level !== 'sent' && <path d="M8 8.5 9 10l7-8" />}
  </svg>
)
export const SpeakerIcon = () => (
  <svg {...base}>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" />
    <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" />
  </svg>
)
export const AddPersonIcon = () => (
  <svg {...base}>
    <circle cx="10" cy="8.5" r="3.5" />
    <path d="M3.5 19c.6-3.4 3-5 6.5-5s5.9 1.6 6.5 5M19 8v6M16 11h6" />
  </svg>
)
export const ScreenShareIcon = () => (
  <svg {...base}>
    <rect x="3" y="4.5" width="18" height="12" rx="2" />
    <path d="M12 14V8.5M9.5 10.5L12 8l2.5 2.5M8 20h8" />
  </svg>
)
export const VideoIcon = () => (
  <svg {...base}>
    <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
    <path d="M15.5 11l5-3v8l-5-3z" fill="currentColor" />
  </svg>
)

export const FlipIcon = () => (
  <svg {...base}>
    <path d="M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4" />
  </svg>
)

export const ForwardIcon = () => (
  <svg {...base}>
    <path d="M15 7l5 5-5 5" />
    <path d="M20 12h-9a7 7 0 0 0-7 7v0" />
  </svg>
)

export const PinIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6Z" />
    <path d="M12 14v7" />
  </svg>
)

export const BookIcon = () => (
  <svg {...base}>
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
    <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />
    <path d="M12 7v7M9.5 9.5h5" />
  </svg>
)

export const LibraryIcon = () => (
  <svg {...base}>
    <path d="M4 4h4v16H4zM10 4h4v16h-4zM16.2 4.8l3.8-.9 3 15.2-3.9.8z" transform="translate(-1.2 0)" />
  </svg>
)

export const GlobeIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  </svg>
)
