// Phones cannot mirror their own screen to a web page (the phone's system blocks it), so on a phone "Share"
// offers the next best thing: present photos as slides, or show something with the back camera.
import { loadImage, type Loaded } from './imageLoad'

export const SLIDE_W = 1280
export const SLIDE_H = 720
export const MAX_SLIDES = 30

/** Where a picture goes on the slide so all of it shows (no cropping), centred. */
export function fitRect(iw: number, ih: number, cw = SLIDE_W, ch = SLIDE_H) {
  if (iw <= 0 || ih <= 0) return { x: 0, y: 0, w: 0, h: 0 }
  const k = Math.min(cw / iw, ch / ih)
  const w = Math.round(iw * k)
  const h = Math.round(ih * k)
  return { x: Math.round((cw - w) / 2), y: Math.round((ch - h) / 2), w, h }
}

/** Next/previous slide number, stopping at both ends. */
export const stepIndex = (i: number, dir: 1 | -1, count: number) => Math.max(0, Math.min(count - 1, i + dir))

export type Slideshow = {
  track: MediaStreamTrack
  count: number
  index: () => number
  go: (dir: 1 | -1) => number
  stop: () => void
}

export const canPresentSlides = () =>
  typeof document !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype

/** Turns pictures into one live video track that shows the current slide. */
export async function makeSlideshow(files: File[]): Promise<Slideshow> {
  const pics: Loaded[] = []
  for (const f of files.slice(0, MAX_SLIDES)) {
    try {
      pics.push(await loadImage(f))
    } catch {
      /* skip a picture the phone cannot read */
    }
  }
  if (pics.length === 0) throw new Error('no readable pictures')
  const canvas = document.createElement('canvas')
  canvas.width = SLIDE_W
  canvas.height = SLIDE_H
  const g = canvas.getContext('2d')
  if (!g) throw new Error('no canvas')
  let i = 0
  const draw = () => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, SLIDE_W, SLIDE_H)
    const p = pics[i]!
    const r = fitRect(p.width, p.height)
    g.drawImage(p.source, r.x, r.y, r.w, r.h)
  }
  draw()
  // A canvas only sends a frame when it changes, so repaint a few times a second to keep the picture alive.
  const timer = setInterval(draw, 400)
  const stream = canvas.captureStream(4)
  const track = stream.getVideoTracks()[0]!
  return {
    track,
    count: pics.length,
    index: () => i,
    go: (dir) => {
      i = stepIndex(i, dir, pics.length)
      draw()
      return i
    },
    stop: () => {
      clearInterval(timer)
      track.stop()
      pics.forEach((p) => p.close())
    },
  }
}
