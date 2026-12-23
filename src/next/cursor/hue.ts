// Each agent's cursor has a colour of its own, so two are never mistaken: the theme's accent turned to another hue (its
// lightness and strength stay the theme's, light and dark). The front desk's own cursor is the accent itself. Pure (hue.test.ts).

/** The hues a cursor may take, far enough apart to tell at a glance, and none near red: a cursor is never read as a failure (the accent, violet 293, is the front desk's). */
export const HUES = [205, 250, 165, 330, 110, 55] as const

/** The hue of an agent's cursor, by the item it works on: the same item, the same colour, on every machine and every day. */
export function hueOf(key: string): number {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return HUES[h % HUES.length]
}

/** The style that gives a subtree its cursor colour (cursor.css reads --cur-h). */
export const hueStyle = (key: string | undefined): Record<string, string> =>
  key ? { '--cur-h': String(hueOf(key)) } : {}
