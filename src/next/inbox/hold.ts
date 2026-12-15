// The inbox holds still while you read it. The live list may add rows, drop them or change their order at any moment;
// what is on screen keeps its order until you say so (the "2 new" pill) or look away. Pure: the rows shown and the live
// rows in, what to draw and what is waiting out (hold.test.ts).
export type Keyed = { key: string }
export type Held<T> = {
  rows: (T & { gone?: boolean })[] // what to draw, in the order it was last shown; `gone`: it stopped waiting, kept in place dimmed
  added: number // live rows not on screen yet
  moved: boolean // the live order of the rows on screen differs from what is shown
  pending: boolean // applying the live list would change what is drawn
}

/** What to draw while holding `shown` (the keys on screen, in order) against the `live` list. A row still live is
 *  drawn as it is now (its words may change in place); one that left stays where it was, marked gone. */
export function hold<T extends Keyed>(shown: T[], live: T[]): Held<T> {
  const now = new Map(live.map((r) => [r.key, r])),
    on = new Set(shown.map((r) => r.key))
  const rows = shown.map((r) => now.get(r.key) ?? { ...r, gone: true as const })
  const added = live.filter((r) => !on.has(r.key)).length
  const kept = rows.filter((r) => !('gone' in r && r.gone)).map((r) => r.key),
    order = live.filter((r) => on.has(r.key)).map((r) => r.key)
  const moved = kept.join('\n') !== order.join('\n')
  return { rows, added, moved, pending: added > 0 || moved || rows.length !== kept.length }
}

/** The pill's words: what pressing it brings. Nothing to say when nothing waits out. */
export const pillOf = (h: Pick<Held<Keyed>, 'added' | 'moved' | 'pending'>) =>
  !h.pending ? '' : h.added ? `${h.added} new` : h.moved ? 'New order' : 'Clear done'
