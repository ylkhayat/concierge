// The picture of how a change works: who talks to whom, before and now. The Understanding card may carry one (`flow`).
// Pure, and without Node: the pages import its types and its clamp. A malformed flow is dropped silently, never an
// error: the field is optional everywhere (the fleet runs on three machines, one version behind another).

/** One message of the picture: `from` and `to` index `actors` (the same index is a step the part takes by itself). */
export type Msg = {
  from: number
  to: number
  say: string // at most 4 words, said above the arrow
  mark?: 'bad' | 'new' | 'changed' // bad: where it went wrong (before); new / changed: what the change brought (now)
  end?: string // on the last message: what happened (at most 5 words)
  step?: number // the point of the card it is the picture of (its hover card)
}
export type Picture = { actors: string[]; before?: Msg[]; now: Msg[] }

export const FLOW_MAX = { actors: 4, msgs: 8, actor: 14, say: 4, end: 5 }

const words = (x: unknown, most: number, chars: number): string => {
  if (typeof x !== 'string') return ''
  const w = x
    .replace(/[`*_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, most)
    .join(' ')
  return w.length > chars ? w.slice(0, chars - 1).trimEnd() + '…' : w
}

/** A flow as far as it holds: 2 to 4 actors, each side at most 8 messages whose indexes are in range, their words cut to
 *  their limits, `step` kept only inside `points` (when known), a mark only where it means something. Nothing usable
 *  (no actors, no `now` message) is no flow. */
export function flowOf(raw: unknown, points?: number): Picture | undefined {
  const f = raw as { actors?: unknown; before?: unknown; now?: unknown } | null | undefined
  if (!f || typeof f !== 'object' || !Array.isArray(f.actors)) return undefined
  const actors = f.actors
    .map((a) => words(a, 3, FLOW_MAX.actor))
    .filter(Boolean)
    .slice(0, FLOW_MAX.actors)
  if (actors.length < 2 || new Set(actors.map((a) => a.toLowerCase())).size !== actors.length) return undefined
  const side = (x: unknown, marks: readonly string[]): Msg[] => {
    const out: Msg[] = []
    for (const m of Array.isArray(x) ? x : []) {
      const from = Number(m?.from),
        to = Number(m?.to),
        say = words(m?.say, FLOW_MAX.say, 28)
      if (
        !Number.isInteger(from) ||
        !Number.isInteger(to) ||
        from < 0 ||
        to < 0 ||
        from >= actors.length ||
        to >= actors.length ||
        !say
      )
        continue
      const end = words(m?.end, FLOW_MAX.end, 36),
        step = Number(m?.step)
      out.push({
        from,
        to,
        say,
        ...(marks.includes(m?.mark) && { mark: m.mark }),
        ...(end && { end }),
        ...(Number.isInteger(step) && step >= 0 && (points === undefined || step < points) && { step }),
      })
      if (out.length === FLOW_MAX.msgs) break
    }
    // only the last message says how it ended
    return out.map((m, k) => (k === out.length - 1 || !m.end ? m : (({ end, ...rest }) => rest)(m)))
  }
  const now = side(f.now, ['new', 'changed']),
    before = side(f.before, ['bad'])
  if (!now.length) return undefined
  return { actors, ...(before.length && { before }), now }
}

/** What the agent is asked for, in the prompts that write the Understanding card (both writers say it). */
export const flowAsk = (unit: 'point' | 'step') =>
  `flow (optional, but write it whenever the change moves something between parts): the same change as a sequence picture, for someone who will not read the code. actors: 2 to 4 of the real parts involved, each at most 14 characters, named in the plain words of the domain (a person, a screen, a service: "Caller", "Calendar", "Brain"), function names only when the change is purely internal. now: the messages after the change, in time order, at most 8, each {from, to} the indexes of two actors (the same index for a step a part takes by itself), say at most 4 words ("lists today's meetings"), mark "new" or "changed" on each message the change brought, step the index (from 0) of the ${unit} of this card it shows, and on the last one end: at most 5 words on what ends up true ("meeting prepared"). before: only when there was an old behaviour, the same actors, at most 8 messages, the one message where it went wrong marked "bad", and on the last one end: at most 5 words on how it ended ("came back to the same meeting"). The same actors stay in both; a message that did not change reads the same in both.`
