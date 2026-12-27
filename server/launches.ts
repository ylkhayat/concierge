// Every model run of this process, from the moment its agent is started to the moment it ends (providers.ts spawnAgent
// writes both): the one place that knows what is at work, whoever started it. The list of what runs (app/ticketBoard.ts
// runningRuns) reads it, so nothing works without showing: a run its own engine already lists (a PR's, a ticket's, a
// plan's) is found by what it works for and not listed twice; the rest are listed by what they are for.
//
// What a run works for is said where the work starts, not where the agent is spawned: `forWork(work, fn)` gives every
// run started inside `fn` that work (through awaits too), so a call ten functions down needs no new parameter.
import { AsyncLocalStorage } from 'node:async_hooks'
import { stale } from './live.ts'

/** What a run works for: `key` names the thing as the list of runs does (a PR's id, exec:<run>, plan:<id>), `label` says it. */
export type Work = { key?: string; label?: string }
export type Launch = { id: string; purpose: string; provider: string; at: string; work?: Work }

const live = new Map<string, Launch>()
const ctx = new AsyncLocalStorage<Work>()
let n = 0

/** Run `fn` with every model run it starts marked as working for `work`. */
export const forWork = <T>(work: Work, fn: () => T): T => ctx.run(work, fn)

/** A quick structured call (a summary, a verdict, a sign-in probe) that nobody named: counted, never listed as an agent at work. */
export const listed = (l: Launch) => l.purpose !== 'small' || !!l.work

/** A run started: returns what to call when it ends. `key`: what it works for, when the caller knows it itself. A
 *  caller that says no purpose is a probe or a quick call (`small`). */
export function launched(l: { purpose?: string; provider: string; key?: string }): () => void {
  const id = `l${++n}`,
    said = ctx.getStore(),
    key = l.key ?? said?.key,
    work = said || key ? { ...(key && { key }), ...(said?.label && { label: said.label }) } : undefined
  const row: Launch = {
    id,
    purpose: l.purpose ?? 'small',
    provider: l.provider,
    at: new Date().toISOString(),
    ...(work && { work }),
  }
  live.set(id, row)
  if (listed(row)) stale('/running', '/frontdesk')
  return () => {
    if (live.delete(id) && listed(row)) stale('/running', '/frontdesk')
  }
}

/** The runs at work now, oldest first. */
export const launchesNow = (): Launch[] => [...live.values()]

/** What a run with no words of its own is doing, by its purpose. */
export const PURPOSE_DOING: Record<string, string> = {
  agent: 'Working',
  discussion: 'Discussing',
  planner: 'Planning',
  explain: 'Reading the code',
  small: 'Working',
  assistant: 'Answering',
  conductor: 'Conducting',
  chore: 'Working',
}
