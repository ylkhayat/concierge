// The rules of the front desk and its ledger (frontDesk.ts), one plain sentence each: this file is their spec.
// frontDesk.rules.test.ts runs generated sequences of everything that can happen (messages from two machines, agents
// that start, ask, are answered, finish and die, machines that go and come back, restarts, the same message twice)
// against the real Desk and ledger, and checks every rule here after every step (`pnpm prove desk`).
// A rule reads what was seen (what a client reads, and what really happened in the world behind the two seams: the
// agent launch and the model call) and answers with what is wrong, or nothing.
import { GRACE_MS, type Journey, type Routed } from '../shared/frontDesk.ts'
import type { Known } from './frontDesk.ts'

/** An agent as the world has it: one run on one piece of work (`on`: its journey's key). */
export type Agent = {
  run: string
  on: string
  state: 'running' | 'queued' | 'done'
  /** a side quest of that run: no agent of its own piece of work */
  side?: string
  worktree?: string
}
/** What happened to the agents, in order: the log the ledger is rebuilt from. */
export type Event =
  | { e: 'started'; run: string; on: string; state: 'running' | 'queued'; side?: string }
  | { e: 'ended'; run: string; asked: boolean }
  | { e: 'gone'; run: string } // no longer listed: its machine went away, or it ended long ago
/** One message a client sent and the desk accepted, with what was true when it arrived and what became of it. */
export type Message = {
  id: string
  text: string
  here?: string
  /** the journey the person chose themselves (Change) */
  to?: string
  at: number
  /** the rules alone were unsure of it */
  unsure: boolean
  /** there was a PR, a ticket or an agent it could have gone to */
  somewhere: boolean
  /** how many times the small model was asked for it */
  asked: number
  /** where the rules allow it to go when the words name work: that work, and the journeys it is part of */
  named: string[]
  /** what the desk decided on arrival, and whether an agent was there to take the words (the world's answer, not the ledger's) */
  first: Routed
  taker?: string
  /** the work it was first sent to had an agent before, whose session is there to continue (the world's answer) */
  session?: boolean
  /** the agents told, by run, each time it was delivered */
  told: string[]
  /** as a client last read it; none once it left the list */
  now?: Routed
  last: Routed
  /** when it was first seen failed */
  failedAt?: number
  /** when it was first seen waiting for a run that is no longer going (the world's answer) */
  freeSince?: number
  /** the agent it was first for was in the middle of a run; it was told while one was; the person said "Send now" */
  midRun: boolean
  interrupted?: boolean
  pressed?: boolean
}
export type Seen = {
  now: number
  /** what a client reads: GET /frontdesk */
  ledger: Journey[]
  routed: Routed[]
  known: Known
  agents: Agent[]
  /** the pieces of work whose agent ended on a question nobody answered yet, by journey key, with that run */
  asking: ReadonlyMap<string, string>
  log: Event[]
  messages: Message[]
}
export type Rule = (s: Seen) => string | undefined

const live = (a: Pick<Agent, 'state'>) => a.state !== 'done'
const first = <T>(xs: T[], f: (x: T) => string | undefined | false) => {
  for (const x of xs) {
    const bad = f(x)
    if (bad) return bad
  }
  return undefined
}
const membersOf = (key: string, known: Known): string[] =>
  key.startsWith('stack:')
    ? (known.stacks.find((s) => `stack:${s.id}` === key)?.prs ?? [])
    : key.startsWith('ticket:')
      ? (known.tickets.find((t) => `ticket:${t.id}` === key)?.prs ?? [])
      : []

/** At most one live agent per PR, per ticket, per stack and per worktree; and one line in the ledger for each of them. */
export const oneAgentPerWork: Rule = (s) => {
  const mains = s.agents.filter((a) => !a.side && live(a))
  for (const a of mains) {
    if (mains.some((b) => b !== a && b.on === a.on)) return `two live agents on ${a.on}`
    if (a.worktree && mains.some((b) => b !== a && b.worktree === a.worktree)) return `two agents in ${a.worktree}`
    const lines = s.ledger.filter((j) => j.run === a.run)
    if (lines.length !== 1) return `the agent ${a.run} has ${lines.length} lines in the ledger`
  }
  const keys = s.ledger.map((j) => j.key)
  if (new Set(keys).size !== keys.length) return 'a journey is in the ledger twice'
  const trees = s.ledger.flatMap((j) => (j.worktree ? [j.worktree] : []))
  if (new Set(trees).size !== trees.length) return 'two journeys hold one worktree'
  return undefined
}

/** A stack's or a ticket's live agent has its PRs: a PR whose own agent is not at work has no line of its own beside it. */
export const aPrOfLiveWorkIsItsPart: Rule = (s) =>
  first(s.ledger, (j) => {
    if (j.kind !== 'pr' || j.state === 'running' || j.state === 'queued') return undefined
    const home = s.ledger.find(
      (h) => h.kind !== 'pr' && (h.state === 'running' || h.state === 'queued') && h.members?.includes(j.id),
    )
    return home && `${j.key} has a line of its own beside ${home.key}, whose agent has it`
  })

/** The ledger a client reads is the ledger rebuilt from the log of what happened to the agents. */
export const ledgerIsTheLog: Rule = (s) => {
  const want = JSON.stringify(ledgerOfLog(s.log, s.known, s.asking))
  const got = JSON.stringify(
    s.ledger.map((j) => ({ key: j.key, state: j.state, run: j.run })).sort((a, b) => a.key.localeCompare(b.key)),
  )
  return want === got ? undefined : `the ledger reads ${got}, the log says ${want}`
}
/** The ledger from the log alone: who is at work on what, who waits for an answer, and whose PR is part of live work. */
export function ledgerOfLog(
  log: Event[],
  known: Known,
  asking: ReadonlyMap<string, string>,
): { key: string; state: Journey['state']; run?: string }[] {
  // the runs still listed, in the order they started (a run that starts again is a new start)
  const runs = new Map<string, { on: string; state: Agent['state']; side: boolean; n: number }>()
  log.forEach((ev, n) => {
    if (ev.e === 'started') runs.set(ev.run, { on: ev.on, state: ev.state, side: !!ev.side, n })
    else if (ev.e === 'ended') {
      const r = runs.get(ev.run)
      if (r) r.state = 'done'
    } else runs.delete(ev.run)
  })
  // one line per piece of work: its live agent, else the run that started last
  const by = new Map<string, { key: string; state: Journey['state']; run?: string; n: number }>()
  for (const [run, r] of runs) {
    if (r.side) continue
    const was = by.get(r.on)
    const better =
      !was ||
      (r.state !== 'done' && was.state === 'idle') ||
      ((r.state !== 'done') === (was.state !== 'idle') && r.n > was.n)
    if (better) by.set(r.on, { key: r.on, state: r.state === 'done' ? 'idle' : r.state, run, n: r.n })
  }
  const on = (j: { state: Journey['state'] }) => j.state === 'running' || j.state === 'queued'
  const home = (pr: string) =>
    [...by.values()].some((h) => !h.key.startsWith('pr:') && on(h) && membersOf(h.key, known).includes(pr))
  for (const j of [...by.values()]) if (j.key.startsWith('pr:') && !on(j) && home(j.key.slice(3))) by.delete(j.key)
  for (const [key, run] of asking) {
    const j = by.get(key)
    if (j) {
      if (!on(j)) j.state = 'asks'
    } else if (!key.startsWith('stack:') && !home(key.replace(/^pr:/, '')))
      by.set(key, { key, state: 'asks', run, n: 0 })
  }
  return [...by.values()].map(({ key, state, run }) => ({ key, state, run })).sort((a, b) => a.key.localeCompare(b.key))
}

/** Every accepted message is in exactly one place: with an agent (told once), on its way (a few seconds, to be changed),
 *  waiting at the front desk with a reason or until its agent's run stops (and no longer), or taken back by the person. */
export const everyMessageInOnePlace: Rule = (s) =>
  first(s.messages, (m) => {
    const r = m.now
    if (!r) return undefined // (left the list: neverLost says when it may)
    const where = `${JSON.stringify(m.text)} (${m.id}, ${r.verdict})`
    switch (r.verdict) {
      case 'sent':
        return m.told.length !== 1 ? `${where} reads sent, and ${m.told.length} agents were told` : undefined
      case 'steer':
      case 'start':
        if (m.told.length) return `${where} is still on its way, and an agent was told`
        if (!r.target) return `${where} is on its way to nowhere`
        if (!r.sendAt) return `${where} is on its way with no time to go`
        return Date.parse(r.sendAt) + 1000 < s.now ? `${where} was due and never went` : undefined
      case 'waits':
        return m.told.length
          ? `${where} waits for its agent, and an agent was told`
          : !r.target
            ? `${where} waits for nobody`
            : m.freeSince !== undefined && m.freeSince + 1000 < s.now
              ? `${where} waits for a run that has stopped`
              : undefined
      case 'held':
        return m.told.length
          ? `${where} waits at the front desk, and an agent was told`
          : !r.why
            ? `${where} waits with no reason`
            : undefined
      case 'failed':
        return !r.error ? `${where} failed with no reason` : undefined
      case 'cancelled':
        return m.told.length ? `${where} was taken back, and an agent was told` : undefined
    }
  })

/** No message is delivered twice, and the same words from the same page within a few seconds are one message. */
export const neverDeliveredTwice: Rule = (s) =>
  first(s.messages, (m) => {
    if (m.told.length > 1) return `${JSON.stringify(m.text)} was delivered ${m.told.length} times`
    const twin = s.messages.find(
      (o) =>
        o !== m &&
        o.text === m.text &&
        o.here === m.here &&
        o.to === m.to &&
        o.at <= m.at &&
        m.at - o.at < TWICE_WITHIN &&
        o.told.length &&
        m.told.length &&
        o.last.by !== 'you' &&
        m.last.by !== 'you',
    )
    return twin && `${JSON.stringify(m.text)} arrived twice within ${m.at - twin.at} ms and was delivered twice`
  })
/** The window in which the same words from the same page are the same message (a double press, a retry, two tabs). */
export const TWICE_WITHIN = 8000

/** No message is lost: one that waits (on its way, held) stays listed until it is sent or the person takes it back;
 *  one that failed keeps the person's words an hour. */
export const neverLost: Rule = (s) =>
  first(s.messages, (m) => {
    if (m.now) return undefined
    const v = m.last.verdict
    if (v === 'sent' || v === 'cancelled') return undefined
    if (v === 'failed' && m.failedAt !== undefined && s.now - m.failedAt >= 3600_000) return undefined
    return `${JSON.stringify(m.text)} (${m.id}) was ${v} and is gone`
  })

/** A message that waits is always reachable by the client: listed, with its reason and with places it can be sent
 *  to (at most four, none twice). */
export const waitingIsReachable: Rule = (s) =>
  first(s.routed, (r) => {
    if (r.verdict !== 'held' && r.verdict !== 'failed') return undefined
    const opts = (r.options ?? []).map((o) => `${o.key}|${o.part ?? ''}`)
    if (opts.length > 4) return `${r.id} offers ${opts.length} places`
    if (new Set(opts).size !== opts.length) return `${r.id} offers a place twice`
    return !(r.verdict === 'held' ? r.why : r.error) ? `${r.id} waits with no reason` : undefined
  })

/** The small model is asked only when the rules were unsure, never for a message the person placed themselves, never
 *  when there is nowhere to send it, and once. */
export const modelOnlyWhenUnsure: Rule = (s) =>
  first(s.messages, (m) => {
    const want = m.unsure && !m.to && m.somewhere ? 1 : 0
    return m.asked !== want
      ? `the model was asked ${m.asked} times for ${JSON.stringify(m.text)} (${m.unsure ? 'unsure' : 'sure'}${m.to ? ', placed by the person' : ''}${m.somewhere ? '' : ', nowhere to go'})`
      : undefined
  })

/** The model's answer never opens a door the rules forbid: where the words name work, it goes to that work or the
 *  journey it is part of, or it waits; and it never goes to something that is not there. */
export const modelNeverForbidden: Rule = (s) =>
  first(s.messages, (m) => {
    const t = m.first.target
    if (m.first.by !== 'model') return undefined
    if (!m.unsure) return `the model decided ${JSON.stringify(m.text)}, which the rules were sure of`
    if (!t) return m.first.verdict === 'held' ? undefined : 'the model sent it nowhere'
    if (!m.named.length) return undefined
    return m.named.includes(t.key) || (t.part && m.named.includes(`pr:${t.part}`))
      ? undefined
      : `${JSON.stringify(m.text)} names ${m.named.join(', ')}, and the model sent it to ${t.key}`
  })

/** A message steers only an agent that is there to take it, and starts a new one only when none is: what the receipt
 *  says on arrival is true of the world. */
export const theReceiptIsTrue: Rule = (s) =>
  first(s.messages, (m) => {
    const r = m.first
    if (r.verdict === 'steer' && m.taker !== r.run)
      return `${JSON.stringify(m.text)} steers ${r.run ?? 'no run'}, and ${m.taker ?? 'nobody'} was there to take it`
    if (r.verdict === 'start' && m.taker)
      return `${JSON.stringify(m.text)} starts a new agent on ${r.target?.key}, and ${m.taker} was there to take it`
    // (what was sent went to the agent the receipt names)
    const now = m.now
    if (now?.verdict === 'sent' && m.told.at(-1) !== now.run)
      return `${JSON.stringify(m.text)} reads sent to ${now.run ?? 'no run'}, and ${m.told.at(-1)} was told`
    return undefined
  })

/** Work that had an agent is continued, never started blank: the receipt of a start says which it is, truly. */
export const continuesBeforeStarting: Rule = (s) =>
  first(s.messages, (m) => {
    const r = m.first
    if (r.verdict !== 'start' || !r.target || r.target.kind === 'new' || r.target.kind === 'stack') return undefined
    return !!r.continues !== !!m.session
      ? `${JSON.stringify(m.text)} reads ${r.continues ? 'continuing its agent' : 'new agent'} on ${r.target.key}, and ${m.session ? 'an agent worked on it before' : 'none ever did'}`
      : undefined
  })

/** A message on its way goes within the grace and a tick, never early. */
export const sentAfterTheGrace: Rule = (s) =>
  first(s.messages, (m) => {
    const r = m.first
    return r.sendAt && Date.parse(r.sendAt) - Date.parse(r.at) !== GRACE_MS
      ? `${m.id} was given ${Date.parse(r.sendAt) - Date.parse(r.at)} ms`
      : undefined
  })

/** Words never reach an agent in the middle of its run unless the person says so ("Send now"): what the receipt says of
 *  that on arrival is true of the world. */
export const heldWhileItWorks: Rule = (s) =>
  first(s.messages, (m) => {
    const r = m.first
    if (r.verdict !== 'steer' && r.verdict !== 'start') return undefined
    if ((r.effect === 'held') !== m.midRun)
      return `${JSON.stringify(m.text)} reads ${r.effect}, and its agent ${m.midRun ? 'is' : 'is not'} in the middle of a run`
    return m.interrupted && !m.pressed
      ? `${JSON.stringify(m.text)} was told to an agent in the middle of its run`
      : undefined
  })

export const RULES: Record<string, Rule> = {
  oneAgentPerWork,
  aPrOfLiveWorkIsItsPart,
  ledgerIsTheLog,
  everyMessageInOnePlace,
  neverDeliveredTwice,
  neverLost,
  waitingIsReachable,
  modelOnlyWhenUnsure,
  modelNeverForbidden,
  theReceiptIsTrue,
  continuesBeforeStarting,
  sentAfterTheGrace,
  heldWhileItWorks,
}
