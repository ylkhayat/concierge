// The product lens of a change, for the Product and Design roles: nothing technical. What it means in the domain's own
// terms (domain-driven design): the bounded contexts it touches, the entities and rules that change, the user's journey
// before and after, the screens and states people see, and the words the business uses. Written once per commit from
// what is already known (the explanation, the description, the tickets), so it costs one short call, and is kept.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { method } from './method.ts'
import { haiku } from './next.ts'
import type { ProviderId } from './providers.ts'
import { STATE_DIR } from './store.ts'

type Change = 'added' | 'changed' | 'removed'
export type Domain = {
  headSha: string
  at: string
  costUsd: number
  headline: string // the change in one sentence a customer would understand
  outcome: string // what gets better for whom, and how you'd notice (a metric, a behaviour)
  contexts: { name: string; meaning: string; touched: boolean }[] // bounded contexts: the parts of the business, touched or next to it
  entities: { name: string; context: string; change: Change; meaning: string }[] // the things of the domain, and what changed about them
  rules: { rule: string; change: Change }[] // business rules and invariants
  journey: { actor: string; step: string; change: Change | 'same' }[] // the user's path through it, in order, as it is after
  events: { name: string; when: string }[] // domain events: things that happen that the business cares about
  screens: { name: string; change: string; states?: string }[] // what people see: screens, copy, empty, loading and error states
  glossary: { term: string; meaning: string }[] // the ubiquitous language: the business's words, as this change uses them
  questions: string[] // what product or design should decide or check
}

const str = { type: 'string' },
  chg = { enum: ['added', 'changed', 'removed'] }
const arr = (props: Record<string, unknown>, req: string[]) => ({
  type: 'array',
  items: { type: 'object', additionalProperties: false, required: req, properties: props },
})
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'headline',
    'outcome',
    'contexts',
    'entities',
    'rules',
    'journey',
    'events',
    'screens',
    'glossary',
    'questions',
  ],
  properties: {
    headline: str,
    outcome: str,
    contexts: arr({ name: str, meaning: str, touched: { type: 'boolean' } }, ['name', 'meaning', 'touched']),
    entities: arr({ name: str, context: str, change: chg, meaning: str }, ['name', 'context', 'change', 'meaning']),
    rules: arr({ rule: str, change: chg }, ['rule', 'change']),
    journey: arr({ actor: str, step: str, change: { enum: ['added', 'changed', 'removed', 'same'] } }, [
      'actor',
      'step',
      'change',
    ]),
    events: arr({ name: str, when: str }, ['name', 'when']),
    screens: arr({ name: str, change: str, states: str }, ['name', 'change']),
    glossary: arr({ term: str, meaning: str }, ['term', 'meaning']),
    questions: { type: 'array', items: str },
  },
}

const dir = join(STATE_DIR, 'domain')
const file = (id: string) => join(dir, `${id.replace(/[^\w.-]+/g, '_')}.json`)
const kept = new Map<string, Domain>()
/** The most one write may cost: it is stopped there. */
export const DOMAIN_MOST_USD = 0.6
// a write that failed, and for which commit: said on the page, and not tried again by opening it (a file: past a restart)
type Failed = { headSha: string; why: string }
const failed = new Map<string, Failed | undefined>()
const failFile = (id: string) => file(id).replace(/\.json$/, '.failed.json')
/** Why the last write for this commit failed; none once it is written, or for another head. */
export async function domainFailed(id: string, headSha: string): Promise<string | undefined> {
  if (!failed.has(id))
    failed.set(
      id,
      await readFile(failFile(id), 'utf8').then(
        (t) => JSON.parse(t) as Failed,
        () => undefined,
      ),
    )
  const f = failed.get(id)
  return f?.headSha === headSha ? f.why : undefined
}
/** Whether a write starts: not beside one at work, nor over a record of this commit. `auto`: the page asks because it was
 *  opened, not the person: then neither over an older record nor again after a failure. */
export async function mayWrite(id: string, headSha: string, auto: boolean): Promise<boolean> {
  if (writing.has(id)) return false
  const d = await domainOf(id)
  if (d && (auto || d.headSha === headSha)) return false
  return !auto || !(await domainFailed(id, headSha))
}
const writing = new Set<string>()

/** The kept lens of a PR (any commit: `stale` when it was written for an older one). */
export async function domainOf(id: string): Promise<Domain | undefined> {
  if (!kept.has(id)) {
    const d = await readFile(file(id), 'utf8').then(
      (t) => JSON.parse(t) as Domain,
      () => undefined,
    )
    if (d) kept.set(id, d)
  }
  return kept.get(id)
}
export const writingDomain = (id: string) => writing.has(id)

/** Write the lens in the background from `context` (what the change is); `done` gets its cost. */
export function writeDomain(
  id: string,
  headSha: string,
  context: string,
  done: (r: { costUsd: number; provider: ProviderId; tokens?: { input: number; output: number } }) => void,
  fail: (e: Error) => void,
) {
  if (writing.has(id)) return
  writing.add(id)
  method('explainDomain', 'Return only the structured output.')
    .then((system) =>
      haiku<Omit<Domain, 'headSha' | 'at' | 'costUsd'>>(context, SCHEMA, system, DOMAIN_MOST_USD, 'sonnet'),
    )
    .then(async (r) => {
      const d: Domain = { ...r.out, headSha, at: new Date().toISOString(), costUsd: r.costUsd }
      kept.set(id, d)
      failed.set(id, undefined)
      await mkdir(dir, { recursive: true })
      await writeFile(file(id), JSON.stringify(d))
      await rm(failFile(id), { force: true })
      writing.delete(id) // (before it is said: the page that is told reads it again at once)
      done(r)
    })
    .catch(async (e: Error) => {
      const f = { headSha, why: e.message.trim().slice(0, 300) || 'The run failed' }
      failed.set(id, f)
      // (kept in memory whatever the disk says)
      await mkdir(dir, { recursive: true })
        .then(() => writeFile(failFile(id), JSON.stringify(f)))
        .catch(() => {})
      writing.delete(id)
      fail(e)
    })
}
