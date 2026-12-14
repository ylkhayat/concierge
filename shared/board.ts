// What the agent may draw on the Board slide (src/next/work/Board.tsx), one place for the server and the page.
// The page asks from the Board with `board: { keys }` on its words (POST …/reply, …/steer): the server adds BOARD_HINT
// (built by boardHint) to what the agent reads, and the agent may end its answer with one ```board block, a JSON array of
// the operations below. The server cuts the block out of the text everyone reads (withoutBoard: an old page never sees
// it) and serves the operations beside the text, on the feed line (Activity.board). Which keys exist is the page's to
// judge: an operation naming one it does not know is dropped there (src/next/work/whiteboard.ts).
import * as v from 'valibot'

const key = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200))
const words = (n: number) => v.pipe(v.string(), v.trim(), v.maxLength(n))
const keep = v.optional(v.boolean())

export const BoardOp = v.variant('op', [
  v.object({ op: v.picklist(['focus', 'expand', 'collapse']), at: key }),
  v.object({ op: v.literal('box'), id: key, in: key, title: v.pipe(words(80), v.minLength(1)), text: v.optional(words(240)), keep }),
  v.object({ op: v.literal('note'), at: key, text: v.pipe(words(200), v.minLength(1)), keep }),
  v.object({ op: v.literal('link'), from: key, to: key, label: v.optional(words(60)), keep }),
  v.object({ op: v.literal('remove'), id: key }),
])
export type BoardOp = v.InferOutput<typeof BoardOp>
export const MAX_OPS = 8

/** What the page sends beside its words when they are said on the Board: the keys of what is drawn now. Anything else
 *  there is ignored (never refused: a page newer than this server must still be heard). */
const Ask = v.object({ keys: v.pipe(v.array(v.pipe(v.string(), v.maxLength(200))), v.maxLength(400)) })

// the block: a fence named board, anywhere in the message (before or after the deck-next block)
const BLOCK = /\n?```board[ \t]*\n([\s\S]*?)\n```[ \t]*(?=\n|$)/g

/** The message without its board block(s): what every reader shows. */
export const withoutBoard = (text: string) => (text.includes('```board') ? text.replace(BLOCK, '') : text)

/** The operations a message's board block holds, each checked: what is malformed is dropped, the rest kept in order (at
 *  most MAX_OPS). None when there is no block or it does not parse. */
export function boardOps(text: string): BoardOp[] | undefined {
  if (!text.includes('```board')) return undefined
  const out: BoardOp[] = []
  for (const m of text.matchAll(BLOCK)) {
    let raw: unknown
    try { raw = JSON.parse(m[1]) } catch { continue }
    for (const x of Array.isArray(raw) ? raw : []) {
      const r = v.safeParse(BoardOp, x)
      if (r.success && out.length < MAX_OPS) out.push(r.output)
    }
  }
  return out.length ? out : undefined
}

// the note's first and last words, so a reader of your words (the feed) can take it off again (dropBoardHint)
const HEAD = '(Asked from Concierge\'s Board.', TAIL = 'End of the Board note.)'
/** The note added to your words when they are said on the Board: how the agent may draw, and with which keys. Empty
 *  when the body carries no (valid) board field: the words go as they always did. */
export function boardHint(board: unknown): string {
  const r = v.safeParse(Ask, board)
  if (!r.success) return ''
  const keys = [...new Set(r.output.keys.map((k) => k.trim()).filter(Boolean))].slice(0, 120)
  return `\n\n${HEAD} Answer as you would anyway. After your answer you may add one fenced block \`\`\`board holding a JSON array of at most ${MAX_OPS} operations that show on the board what your answer is about: `
    + '{"op":"focus","at":K} {"op":"expand","at":K} {"op":"collapse","at":K} {"op":"box","id":NEW,"in":K,"title":…,"text":…,"keep":bool} {"op":"note","at":K,"text":…,"keep":bool} {"op":"link","from":K,"to":K,"label":…,"keep":bool} {"op":"remove","id":ID}. '
    + 'K is one of these keys (or an id you made earlier): ' + (keys.length ? keys.join(', ') : '(none)') + '. '
    + 'Draw a box or a link only where it explains the answer, inside the part it belongs to; keep:true only for what stays true. Put the block before any deck-next block. '
    + TAIL
}
/** Your words as you wrote them: without the Board note (it is for the agent, not for the feed). */
export const dropBoardHint = (text: string) => {
  const i = text.indexOf(`\n\n${HEAD}`)
  if (i < 0) return text
  const j = text.indexOf(TAIL, i)
  return j < 0 ? text : text.slice(0, i) + text.slice(j + TAIL.length)
}
