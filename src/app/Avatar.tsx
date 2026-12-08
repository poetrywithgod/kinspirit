import { GroupIcon } from './icons'

export function Avatar({
  src,
  name,
  size = 48,
  group = false,
  presence,
}: {
  src: string | null | undefined
  name: string
  size?: number
  group?: boolean
  /** a small status dot: green (online) or red (busy) */
  presence?: 'online' | 'busy'
}) {
  const photo = (
    <span
      className={`avatar-s${group ? ' group' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      {src ? <img src={src} alt="" loading="lazy" /> : group ? <GroupIcon /> : <span>{name.replace(/^@/, '').slice(0, 1).toUpperCase()}</span>}
    </span>
  )
  if (!presence) return photo
  return (
    <span className="avatar-presence" style={{ width: size, height: size }}>
      {photo}
      <span className={`presence-dot ${presence}`} role="img" aria-label={presence === 'busy' ? 'Busy' : 'Online'} />
    </span>
  )
}
