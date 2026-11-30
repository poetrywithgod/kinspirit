/** A steady colour (0-359) for each person, from their name. */
export const hueOf = (name: string): number => {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
