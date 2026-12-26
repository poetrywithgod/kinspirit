import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { videoTrackOf, type Row } from '../call'
import { Avatar } from './Avatar'
import { MicOffIcon } from './icons'
import { VideoTile } from './VideoTile'

type Tile = { key: string; name: string; track?: MediaStreamTrack; person?: Row; mirror?: boolean; screen?: boolean; content?: ReactNode }

/**
 * The pictures of a video call. Two people: one fills the screen and the other floats; tap the small one to swap.
 * More, or a shared screen: tap any picture to make it big, tap the others along the bottom to switch.
 */
export function VideoStage({ people, screen, camBack, immersive, onImmersive, onPerson }: {
  people: Row[]
  screen?: { track: MediaStreamTrack; name: string; content?: ReactNode }
  camBack: boolean
  immersive: boolean
  onImmersive: (on: boolean) => void
  onPerson: (id: string) => void
}) {
  const [focus, setFocus] = useState('')
  const [grid, setGrid] = useState(false) // I chose to see everyone side by side while a screen is shared
  const [fit, setFit] = useState(false) // show the whole picture instead of filling the tile
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null) // where I dragged the small picture
  const drag = useRef<{ dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null)

  const faces: Tile[] = people
    .map((p) => ({ key: p.id, name: p.me ? 'You' : `@${p.name}`, track: p.video ? videoTrackOf(p.id) : undefined, person: p, mirror: p.me && !camBack }))
    // in a big call only the cameras get a picture
    .filter((t) => people.length <= 8 || t.track)
  const tiles: Tile[] = screen ? [{ key: 'screen', name: screen.name, track: screen.track, screen: true, content: screen.content }, ...faces] : faces
  const hidden = people.length - faces.length

  const has = (k: string) => tiles.some((t) => t.key === k)
  const duo = tiles.length === 2 && !screen
  let big = has(focus) ? focus : ''
  if (!big && duo) big = tiles.find((t) => !t.person?.me)?.key ?? tiles[0].key
  if (!big && screen && !grid) big = 'screen'
  if (tiles.length === 1) big = tiles[0].key
  const mode = duo ? 'duo' : big ? 'spot' : 'grid'

  const tap = (key: string) => {
    if (drag.current?.moved) return
    if (key === big) return onImmersive(!immersive)
    setGrid(false)
    setFocus(key)
    setPos(null)
  }
  const dragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    drag.current = { dx: e.clientX - el.offsetLeft, dy: e.clientY - el.offsetTop, x: e.clientX, y: e.clientY, moved: false }
    el.setPointerCapture?.(e.pointerId)
  }
  const dragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const el = e.currentTarget
    const box = el.parentElement
    if (!d || !box || !e.buttons) return
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return
    d.moved = true
    setPos({
      x: Math.max(8, Math.min(e.clientX - d.dx, box.clientWidth - el.offsetWidth - 8)),
      y: Math.max(8, Math.min(e.clientY - d.dy, box.clientHeight - el.offsetHeight - 8)),
    })
  }

  const thumbs = mode === 'spot' ? tiles.filter((t) => t.key !== big).map((t) => t.key) : [] // the row along the bottom
  return (
    <div className={`vstage ${mode} n${Math.min(tiles.length, 9)}${fit ? ' fit' : ''}`} aria-label="Video">
      <div className="vstage-tiles">
        {tiles.map((t) => {
          const role = mode === 'grid' ? 'cell' : t.key === big ? 'big' : mode === 'duo' ? 'pip' : 'thumb'
          const style: CSSProperties =
            role === 'thumb' ? { left: 8 + thumbs.indexOf(t.key) * 86 } : role === 'pip' && pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : {}
          const p = t.person
          return (
            <div
              key={t.key}
              className={`vtile ${role}${p?.speaking ? ' speaking' : ''}${t.screen ? ' screen' : ''}`}
              style={style}
              role="button"
              tabIndex={0}
              aria-label={role === 'big' ? `${t.name}: show or hide the buttons` : `Make ${t.name} big`}
              onClick={() => tap(t.key)}
              onKeyDown={(e) => e.key === 'Enter' && tap(t.key)}
              {...(role === 'pip' ? { onPointerDown: dragStart, onPointerMove: dragMove } : { onPointerDown: () => (drag.current = null) })}
            >
              {t.content ?? (t.track ? (
                <VideoTile track={t.track} name={t.name} mirror={t.mirror} className={t.screen ? 'screen' : ''} />
              ) : (
                <div className="vtile-off">
                  <Avatar src={p?.avatar ?? null} name={p?.name ?? t.name} size={role === 'big' || role === 'cell' ? 88 : 40} />
                  <span className="video-name">{t.name}</span>
                </div>
              ))}
              {p?.muted && (
                <span className="vtile-muted" aria-label="Muted">
                  <MicOffIcon />
                </span>
              )}
              {p && (role === 'big' || role === 'cell') && (
                <button
                  type="button"
                  className="vtile-more"
                  aria-label={`${t.name}: profile and options`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onPerson(p.id)
                  }}
                >
                  ⋯
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div className="vstage-tools">
        {mode === 'spot' && tiles.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setFocus('')
              setGrid(true)
              onImmersive(false)
            }}
          >
            Show all
          </button>
        )}
        <button type="button" aria-pressed={fit} onClick={() => setFit((v) => !v)}>
          {fit ? 'Fill screen' : 'Whole picture'}
        </button>
        {hidden > 0 && <span>+{hidden} without video</span>}
      </div>
    </div>
  )
}
