// QR codes for links (profile, group, meeting, call). The middle of the code holds a photo (or the app logo).
// The code uses the highest error correction, so the covered middle never stops a phone camera reading it.
import qrcode from 'qrcode-generator'

export const QR_DARK = '#2a0610'
const QUIET = 4 // blank border, in squares (the QR standard)
/** The photo disc is this share of the code's width. It hides about 5% of the squares; level H can lose up to 30%. */
export const LOGO_SHARE = 0.24
export const LOGO_FILE = '/icon-512.png' // the app icon: a white shield on wine red (the plain logo is white on clear, so it would vanish)

export type QrLayout = {
  /** true = dark square, as rows of columns */
  modules: boolean[][]
  count: number
  cell: number
  /** the whole picture, in pixels (square) */
  px: number
  quiet: number
  /** the middle disc, in pixels */
  logo: { cx: number; cy: number; r: number }
}

export function qrModules(text: string): boolean[][] {
  const qr = qrcode(0, 'H')
  qr.addData(text, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const out: boolean[][] = []
  for (let r = 0; r < n; r++) {
    const row: boolean[] = []
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c))
    out.push(row)
  }
  return out
}

/** Sizes and positions for a code at least `minPx` wide. Whole-pixel squares keep the edges sharp. */
export function qrLayout(text: string, minPx = 720): QrLayout {
  const modules = qrModules(text)
  const count = modules.length
  const total = count + QUIET * 2
  const cell = Math.max(2, Math.ceil(minPx / total))
  const px = cell * total
  const symbol = cell * count
  return { modules, count, cell, px, quiet: QUIET, logo: { cx: px / 2, cy: px / 2, r: (symbol * LOGO_SHARE) / 2 } }
}

/** True when the square at (row, col) is hidden behind the middle disc. */
export function underLogo(l: QrLayout, row: number, col: number): boolean {
  const x = (l.quiet + col + 0.5) * l.cell
  const y = (l.quiet + row + 0.5) * l.cell
  return Math.hypot(x - l.logo.cx, y - l.logo.cy) <= l.logo.r
}

/** Loads a picture. A picture the page may not read back (no CORS) fails here, which is how the logo fallback is chosen. */
export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) return resolve(null)
    const img = new Image()
    if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** The person's or group's photo, else the app logo, else nothing. */
export async function loadCenterImage(photo: string | null | undefined): Promise<HTMLImageElement | null> {
  return (photo ? await loadImage(photo) : null) ?? (await loadImage(LOGO_FILE))
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

export type CardOptions = { link: string; title: string; caption: string; photo?: string | null }

/** Draws the finished card: the title, the code with the photo in the middle, and a line saying what it is for. */
export async function drawQrCard(canvas: HTMLCanvasElement, o: CardOptions): Promise<void> {
  const l = qrLayout(o.link)
  const center = await loadCenterImage(o.photo)
  const pad = Math.round(l.px * 0.06)
  const titleH = Math.round(l.px * 0.13)
  const footH = Math.round(l.px * 0.11)
  const W = l.px + pad * 2
  const H = titleH + l.px + footH + pad
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = QR_DARK
  ctx.font = `700 ${Math.round(titleH * 0.5)}px Fredoka, Nunito, system-ui, sans-serif`
  ctx.fillText(fitText(ctx, o.title, W - pad * 2), W / 2, pad / 2 + titleH / 2)

  const ox = pad
  const oy = titleH
  ctx.fillStyle = QR_DARK
  for (let r = 0; r < l.count; r++) {
    for (let c = 0; c < l.count; c++) {
      if (l.modules[r][c]) ctx.fillRect(ox + (l.quiet + c) * l.cell, oy + (l.quiet + r) * l.cell, l.cell, l.cell)
    }
  }

  // The middle: a white ring, then the photo cut into a circle.
  const cx = ox + l.logo.cx
  const cy = oy + l.logo.cy
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(cx, cy, l.logo.r, 0, Math.PI * 2)
  ctx.fill()
  if (center) {
    const inner = l.logo.r * 0.86
    const side = Math.min(center.naturalWidth, center.naturalHeight)
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, inner, 0, Math.PI * 2)
    ctx.clip()
    ctx.drawImage(center, (center.naturalWidth - side) / 2, (center.naturalHeight - side) / 2, side, side, cx - inner, cy - inner, inner * 2, inner * 2)
    ctx.restore()
  }

  ctx.fillStyle = QR_DARK
  ctx.font = `600 ${Math.round(footH * 0.36)}px Nunito, system-ui, sans-serif`
  ctx.fillText(fitText(ctx, o.caption, W - pad * 2), W / 2, oy + l.px + footH / 2)
}

/** The card as a PNG file, or null if the browser would not let the page read the picture back. */
export function cardToFile(canvas: HTMLCanvasElement, name: string): Promise<File | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b ? new File([b], name, { type: 'image/png' }) : null), 'image/png')
    } catch {
      resolve(null)
    }
  })
}

/** A file name with only safe characters. */
export const qrFileName = (label: string) =>
  `Kinspirit QR ${label}`.replace(/[^A-Za-z0-9 _.-]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 60) + '.png'
