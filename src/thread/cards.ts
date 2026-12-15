// What a card's tile says. A tile is in one of five states, and each is said once, on the tile:
//   not written · being written · ready · out of date · failed
// It had about ten (asked before cards, catching up, answering, reading, concluded, has something to send, Explain
// being written…), each a little different to look at, and a failure showed only inside the opened card.
// A question being answered is not a state of the card: it is said in the chat, where the answer comes.
import type { CardView } from '../../server/discussions.ts'

export type TileState = 'unwritten' | 'writing' | 'ready' | 'stale' | 'failed'
export type Tile = { state: TileState; text: string; mark?: string; why?: string }

// a card written for an earlier version of the work, in the words of what moved since
const BEFORE = {
  push: 'It is from before the last push.',
  comments: 'It is from before the new comments.',
  change: 'It is from before the latest change.',
}
/** What writing costs, said wherever a click starts it. Both cards are written together: one short call each. */
export const COST = 'a few cents'

export function tileOf(d: CardView | undefined): Tile {
  const b = d?.brief
  if (d?.busy && d.phase === 'refreshing')
    return { state: 'writing', text: d.draft?.status || b?.status || 'Writing…', mark: 'writing' }
  // (an error from a machine before `failed` was said is taken as the card's own)
  if (d?.error && !d.busy && (d.failed ?? 'card') === 'card')
    return {
      state: 'failed',
      text: b?.status ?? 'Couldn’t be written',
      ...(b && { mark: 'update failed' }),
      why: d.error,
    }
  if (!b) return { state: 'unwritten', text: 'Not written yet' }
  if (d.stale) return { state: 'stale', text: b.status, mark: 'out of date', why: BEFORE[d.staleWhy ?? 'change'] }
  return { state: 'ready', text: b.status }
}

/** What the card's one button does, for the pair (both cards are written together): nothing while one is being written. */
export function pairAction(
  a: CardView | undefined,
  b: CardView | undefined,
): 'write' | 'refresh' | 'retry' | 'over' | undefined {
  const s = [tileOf(a).state, tileOf(b).state]
  if (s.includes('writing')) return undefined
  if (s.includes('failed')) return 'retry'
  if (s.every((x) => x === 'unwritten')) return 'write'
  if (s.includes('unwritten') || s.includes('stale')) return 'refresh'
  return 'over'
}
