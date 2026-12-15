// Where the keyboard goes in a list it moves through with the arrows (a menu, a list of options, a row of tabs):
// one place holds the focus, the arrows move it and wrap, Home and End jump, and typing a few letters goes to the
// next row that starts with them. Pure, so it is tested without a browser; Menu.tsx and Tabs.tsx give it the keys.
export type NavKey = 'next' | 'prev' | 'first' | 'last'

/** The key a keydown means in a list laid out `dir`: down/up in a column, right/left in a row (both, for a row). */
export const navKey = (key: string, dir: 'column' | 'row' = 'column'): NavKey | undefined =>
  key === 'Home'
    ? 'first'
    : key === 'End'
      ? 'last'
      : key === (dir === 'column' ? 'ArrowDown' : 'ArrowRight') || (dir === 'row' && key === 'ArrowDown')
        ? 'next'
        : key === (dir === 'column' ? 'ArrowUp' : 'ArrowLeft') || (dir === 'row' && key === 'ArrowUp')
          ? 'prev'
          : undefined

/** The row the focus moves to from `at` (-1: none yet) among `count` rows, wrapping at the ends. */
export const move = (key: NavKey, at: number, count: number): number =>
  count <= 0
    ? -1
    : key === 'first'
      ? 0
      : key === 'last'
        ? count - 1
        : key === 'next'
          ? (at + 1) % count
          : (at <= 0 ? count : at) - 1

/** The row typing goes to: the next one after `at` whose text starts with what was typed (`typed`, lower case). The
 *  same letter typed again walks through the rows that start with it. -1 when none does. */
export function typeTo(typed: string, at: number, texts: string[]): number {
  const same = typed.length > 1 && [...typed].every((c) => c === typed[0])
  const want = same ? typed[0] : typed
  // typing on (a second, different letter) may stay on the row it is on; a first or repeated letter moves on
  const from = typed.length > 1 && !same ? at : at + 1
  for (let i = 0; i < texts.length; i++) {
    const k = (Math.max(0, from) + i) % texts.length
    if (texts[k].trim().toLowerCase().startsWith(want)) return k
  }
  return -1
}
