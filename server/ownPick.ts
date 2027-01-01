// The account (and model) you picked for one piece of work, in place of what the app's settings choose: a ticket with its
// pull requests (kept in its Work, work.ts), or a plan. Every agent run on it takes the pick until you put it back; a pick
// that can't run when a run starts leaves that run to the app's choice, and stays for the next. Advanced only.
import { levelOf } from './level.ts'
import type { Pick } from './modelChoice.ts'
import { accounts, available, providerFor, type ProviderId, type Work } from './providers.ts'
import { state } from './store.ts'

type Held = { account?: Pick }
// Where the pick of a pull request or a ticket is kept is its Work, and app/works.ts says what is in one (holdsPicks).
// `read` changes nothing: it is asked on every machine, and only a click may write what they share.
type Works = {
  read: (key: string) => Pick | undefined
  hold: (key: string) => Held | undefined
  members: (key: string) => { key: string; label: string }[]
}
let works: Works = { read: () => undefined, hold: () => undefined, members: () => [] }
export const holdsPicks = (w: Works) => {
  works = w
}
const ofWork = (key: string) => /^(pr|ticket):/.test(key)
const planAt = (key: string): Held | undefined => (key.startsWith('plan:') ? state.plans?.[key.slice(5)] : undefined)

/** What is picked for `key` ("pr:<id>", "ticket:<id>", "plan:<id>"); an account removed since is no pick any more. */
export function ownPick(key: string): Pick | undefined {
  if (levelOf() !== 'advanced') return undefined
  const pick = ofWork(key) ? works.read(key) : planAt(key)?.account
  return pick && accounts().some((a) => a.id === pick.account) ? pick : undefined
}

/** All that a pick for `key` is for: a ticket, its pull requests and their stack are one. None: itself alone. */
export const pickedFor = (key: string) => (ofWork(key) ? works.members(key) : [])

/** Keep a pick for a piece of work, or (none) put it back to what the app chooses. What waits to start on it follows. */
export function setOwnPick(key: string, pick: Pick | undefined) {
  const h = ofWork(key) ? works.hold(key) : planAt(key)
  if (!h) throw new Error('There is no such work here')
  const put = (o: { pick?: Pick }) => {
    if (pick) o.pick = pick
    else delete o.pick
  }
  if (pick) h.account = pick
  else delete h.account
  const on = new Set(pickedFor(key).map((m) => m.key))
  for (const k of on) {
    const job = k.startsWith('pr:') ? state.prs[k.slice(3)]?.job : undefined
    if (job?.state === 'queued') put(job)
  }
  for (const run of Object.values(state.execs)) if (run.state === 'queued' && on.has(`ticket:${run.ids[0]}`)) put(run)
}

/** The account and model a run on `key` takes now: its own pick while that can run, else the app's choice. */
export function seatOf(key: string, work: Work, repo?: string): { account: ProviderId; model?: string } {
  const own = ownPick(key)
  return own && available(own.account) ? own : { account: providerFor(work, repo) }
}
