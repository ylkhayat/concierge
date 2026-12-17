// The composer's key hints, said short and fitted to the room: at most two stand beside the box (a key and one word),
// the rest are in the tip behind them. Never cut mid-word: a hint that does not fit goes to the tip whole. Pure.
export type Hint = { keys: string; word: string; long: string }

/** The hints that apply: "c" only when the box is a question's answer; "/" and "@" where actions and links are. */
export function hintsOf(o: { answering?: boolean; commands?: boolean }): Hint[] {
  return [
    ...(o.answering ? [{ keys: 'c', word: 'write', long: 'c to write here' }] : []),
    ...(o.commands
      ? [
          { keys: '/', word: 'actions', long: '/ for actions' },
          { keys: '@', word: 'link', long: '@ to link a ticket or PR' },
        ]
      : []),
    { keys: 'Enter', word: 'send', long: 'Enter to send' },
  ]
}

/** Which hints stand (in order, at most `most`) and which wait in the tip, for `room` characters (a key chip counts its
 *  letters plus 2, a word its letters, a gap 2). A hint standing never pushes the first out. */
export function fitHints(hints: Hint[], room: number, most = 2): { shown: Hint[]; more: Hint[] } {
  const cost = (h: Hint) => h.keys.length + 2 + 1 + h.word.length + 2
  // (the last, Enter, is the least useful beside the box: the send button says it)
  const pool = hints.filter((h) => h.keys !== 'Enter')
  const shown: Hint[] = []
  let used = 0
  for (const h of pool) {
    if (shown.length >= most || used + cost(h) > room) break
    shown.push(h)
    used += cost(h)
  }
  return { shown, more: hints.filter((h) => !shown.includes(h)) }
}
