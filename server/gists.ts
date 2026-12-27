// A long review comment in one sentence, for the thread read on the Board: a peer's comment (often an agent's, pages
// long) is summarised once by the small model and kept by its text's signature, so the same words are never paid for
// twice and an edited comment is summarised again. Short comments are their own summary. What could not be
// summarised has none: the page then shows the comment itself.
import { tmpdir } from 'node:os'
import { sigOf } from './deps.ts'
import { callClaude } from './explain.ts'
import { restAfter, resting } from './judge.ts'
import { addSpend, save, state } from './store.ts'

export const LONG = 240 // a comment up to this long is read as it is
const KEEP = 3000

export const isLong = (text?: string) => !!text && text.length > LONG
/** The kept summary of a long comment, by its words. */
export const gistOf = (text?: string, kept: Record<string, string> = state.gists ?? {}): string | undefined =>
  isLong(text) ? kept[sigOf(text)] : undefined
/** The long comments with no summary yet, each once. */
export const todoOf = (texts: (string | undefined)[], kept: Record<string, string> = state.gists ?? {}): string[] => [
  ...new Set(texts.filter((t): t is string => isLong(t) && !kept[sigOf(t)])),
]

const SCHEMA = {
  type: 'object',
  properties: {
    gists: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, gist: { type: 'string' } },
        required: ['id', 'gist'],
      },
    },
  },
  required: ['gists'],
}
const SYSTEM = `You read comments left in a code review thread. For each, write what it says in one or two plain sentences, at most 40 words: the point it makes and what it asks for or concludes, with the concrete names and numbers it uses. Write it as the comment's own statement ("The window is read once, so the second pause is billed in full; read it per pause"), never "the reviewer says". No greeting, no praise, no markup. Answer for every id you were given.`

let busy: Promise<void> = Promise.resolve()
/** Summarise the long comments that have no summary yet, in one small call; one at a time. A failure leaves them
 *  without one (the page shows the comment itself) and is tried again at the next sync. */
export function summarise(texts: (string | undefined)[]): Promise<void> {
  busy = busy.then(async () => {
    const todo = todoOf(texts).slice(0, 20)
    if (!todo.length || resting()) return
    try {
      const input = JSON.stringify(todo.map((t) => ({ id: sigOf(t), comment: t.slice(0, 2000) })))
      const { result, cost, provider, tokens } = await callClaude<{ gists: { id: string; gist: string }[] }>(
        input,
        tmpdir(),
        undefined,
        () => {},
        SCHEMA,
        0.2,
        SYSTEM,
        'haiku',
      )
      addSpend(cost, provider, tokens)
      const ids = new Set(todo.map((t) => sigOf(t)))
      const all = { ...state.gists }
      for (const g of result.gists)
        if (ids.has(g.id) && typeof g.gist === 'string' && g.gist.trim()) all[g.id] = g.gist.trim().slice(0, 320)
      state.gists = Object.fromEntries(Object.entries(all).slice(-KEEP))
      save()
    } catch (e) {
      restAfter(e)
      console.warn(`gists: ${(e as Error).message.split('\n')[0]}`)
    }
  })
  return busy
}
