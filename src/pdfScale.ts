// How big to draw one PDF page, so a big zoom cannot run a phone out of memory.
/** Largest canvas (in pixels) one page may use, so a big zoom cannot run a phone out of memory. */
export const MAX_PAGE_PIXELS = 16_000_000

export function pageScale(cssWidth: number, pageWidth: number, dpr: number, pageHeight: number): number {
  let k = (cssWidth / pageWidth) * Math.min(Math.max(dpr, 1), 2)
  const px = pageWidth * k * pageHeight * k
  if (px > MAX_PAGE_PIXELS) k *= Math.sqrt(MAX_PAGE_PIXELS / px)
  return k
}
