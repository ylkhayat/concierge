// What each field of the closing block may hold (next.ts DECIDE_NOTE says it to the agents). Each field is checked on
// its own, a list entry by entry, so one that is wrong costs only itself; what is left out is said, with why.
import * as v from 'valibot'
import { DOMAINS } from './corrections.ts'
import { NOTE_WORDS } from './notes.ts'
import { THREAD_WORDS } from './threads.ts'

const text = v.pipe(v.string(), v.trim(), v.minLength(1, 'it is empty'))
// a number, or the same number written as text
const id = v.pipe(
  v.union([v.number(), v.pipe(v.string(), v.trim(), v.digits(), v.toNumber())]),
  v.integer(),
  v.minValue(1),
)
const word = <const T extends readonly string[]>(words: T) =>
  v.pipe(
    v.string(),
    v.trim(),
    v.toLowerCase(),
    v.transform((x) => x.replace(/[\s_]+/g, '-')),
    v.picklist(words),
  )
const has = (x: unknown) => typeof x === 'string' && !!x.trim()

type Check = v.GenericSchema<unknown, unknown>
// yours, blocked, failed: words older answers use for the same states
const ONE: Record<string, Check> = {
  state: word(['done', 'needs-you', 'failed', 'yours', 'blocked']),
  why: text,
  prep: text,
  question: text,
  cards: v.looseObject({}),
}
/** needs: without it the entry says nothing, so it goes; may: a wrong one is left out and the entry stays. */
const LISTS: Record<string, { needs: Check; may?: Record<string, Check> }> = {
  directions: { needs: v.unknown() }, // each step is checked against its action (moves.ts directionsOf)
  prs: {
    needs: v.pipe(
      v.looseObject({
        n: v.nullish(id),
        pr: v.nullish(id),
        state: word(['working', 'marked', 'checked', 'check-failed', 'failed', 'clean', 'needs-you', 'yours']),
      }),
      v.check((x) => !!(x.n ?? x.pr), 'it names no pull request (n)'),
    ),
    may: { sha: text, note: text, why: text },
  },
  tickets: {
    needs: v.looseObject({ id: text, state: word(['shipped', 'ready', 'refined', 'failed']) }),
    may: { branch: text, sha: text, why: text, note: text },
  },
  // (a comment that can't be read drops the reply: without it, it would be posted on the PR itself)
  replies: {
    needs: v.pipe(
      v.looseObject({ pr: id, comment: v.nullish(id) }),
      v.check((x) => x.skip === true || has(x.body), 'it has no body'),
    ),
  },
  watches: {
    needs: v.pipe(
      v.looseObject({ then: text }),
      v.check((x) => has(x.run) || has(x.check), 'it has no command (run)'),
    ),
  },
  handovers: { needs: v.looseObject({ to: text, brief: text }) },
  helpers: { needs: v.looseObject({ pr: id, brief: text }) },
  decided: { needs: text },
  corrections: { needs: v.looseObject({ quote: text, rule: text, domain: word(DOMAINS) }), may: { why: text } },
  threads: {
    needs: v.pipe(
      v.looseObject({ id: v.nullish(id), thread: v.nullish(id), state: word(THREAD_WORDS) }),
      v.check((x) => !!(x.id ?? x.thread), 'it names no thread (id)'),
    ),
    may: { pr: id, summary: text, follows: id },
  },
  notes: {
    needs: v.union(
      [
        v.looseObject({ id: text, state: word(NOTE_WORDS) }),
        v.looseObject({ box: text, text }),
        v.looseObject({ box: text, summary: text }),
      ],
      'it needs an id with a state, or a box with a text',
    ),
    may: { pr: id },
  },
  // hand-backs from before directions
  steps: { needs: v.looseObject({ text }) },
  decisions: { needs: v.looseObject({ question: text, options: v.pipe(v.array(v.unknown()), v.minLength(1)) }) },
  actions: { needs: v.looseObject({ label: text }) },
}

const absent = (x: unknown) => x === undefined || x === null || x === ''
const whyNot = (issue: v.BaseIssue<unknown>) => {
  const at = v.getDotPath(issue)
  return at ? `${at}: ${issue.message}` : issue.message
}

/** The block's fields that hold, and what was left out of it: which part, and why. */
export function checkFields(raw: Record<string, unknown>): { fields: Record<string, any>; dropped: string[] } {
  const fields: Record<string, unknown> = {},
    dropped: string[] = []
  const take = (at: string, schema: Check, x: unknown) => {
    const r = v.safeParse(schema, x)
    if (r.success) return { out: r.output }
    dropped.push(`${at}: ${whyNot(r.issues[0])}`)
    return undefined
  }
  for (const [name, value] of Object.entries(raw)) {
    if (absent(value)) continue
    const list = Object.hasOwn(LISTS, name) ? LISTS[name] : undefined
    if (list) {
      const all = take(name, v.array(v.unknown()), value) as { out: unknown[] } | undefined
      if (!all) continue
      fields[name] = all.out.flatMap((x, i) => {
        const at = `${name}[${i}]`,
          got = take(at, list.needs, x)
        if (!got) return []
        if (!list.may) return [got.out]
        const entry = { ...(got.out as Record<string, unknown>) }
        for (const [key, schema] of Object.entries(list.may)) {
          if (!(key in entry)) continue
          const held = absent(entry[key]) ? undefined : take(`${at}.${key}`, schema, entry[key])
          if (held) entry[key] = held.out
          else delete entry[key]
        }
        return [entry]
      })
    } else if (Object.hasOwn(ONE, name)) {
      const got = take(name, ONE[name], value)
      if (got) fields[name] = got.out
    } else dropped.push(`${name}: not a field of the block`)
  }
  return { fields, dropped }
}
