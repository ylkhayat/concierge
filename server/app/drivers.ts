// --- one driver per Work (work.ts driverOf): a ticket's run and each of its PRs kept their own next steps, session and
import { gitAsk, stackWordHolds } from '../side.ts'
import { type Context } from 'hono'
import { asRun, driverOf, liveOther, teamNote, teamOf, type WorkRun } from '../work.ts'
import { ops } from '../actions.ts'
import { decisionsOnly, noPublish, stepHash, type NextSteps } from '../next.ts'
import { stackChoices } from '../reply.ts'
import { fleet } from '../fleet.ts'
import { machines, token as machineToken } from '../machines.ts'
import { call } from '../worker.ts'
import { runRight } from '../runner.ts'
import { tell, tellNow, bus, note, ticketBusy, enqueue } from '../runner.ts'
import { steersOf } from '../discussions.ts'
import type { Offered } from '../contract.ts'
import { draftsFor } from '../replies.ts'
import { pastBlocked } from '../conds.ts'
import { sigOf } from '../facts.ts'
import { offerOf } from '../offer.ts'
import { nowOf } from '../now.ts'
import { stageOf } from '../startTimes.ts'
import { queuedLine } from '../run/orchestrator.ts'
import type { Now, Replan } from '../contract.ts'
import { changed } from '../facts.ts'
import { decide, due, replanPrompt, spend } from '../replan.ts'
import { MOVES_REMINDER, withDirections } from '../moves.ts'
import { save, state, timed, type ExecRun, type Pr } from '../store.ts'
import { every } from '../every.ts'
import { stale } from '../live.ts'
import { gateOn, publishOn } from '../publish.ts'
import { checkWatches, goWith, jobTail, liveGo, once, settleGo, startWait } from './alertsFeed.ts'
import { ASK, type Offer, REPLY_NOTE, continueExec, factsOn, stepsFor, stepsKnown } from './answers.ts'
import { answered, driveKey, driveOf, holdWords } from './handoff.ts'
import { onePass } from '../onePass.ts'
import { pr } from './scopeView.ts'
import { posting, publishing } from './selfCheck.ts'
import { resumeRun, runOffer } from './stackMoves.ts'
import { latestRun } from './ticketBoard.ts'
import { app, workEdges, workOfMember } from './works.ts'

// conversation, and the two drifted (the ticket still offered its old steps after its PR's agent had moved on; a reply
// on the ticket resumed its session on the PR's branch while the PR's agent worked there). Now one of them holds
// "what's next" for the whole Work: every member's page shows its offer and its now, and sends Go and words to it.
export type Driver = { kind: 'pr'; p: Pr } | { kind: 'run'; run: ExecRun }
export const driverKey = (d: Driver) => (d.kind === 'pr' ? d.p.id : `exec:${d.run.id}`)
export const feedOf = (d: Driver) => (d.kind === 'pr' ? `pr:${d.p.id}` : `exec:${d.run.id}`)
export const holderOf = (d: Driver) => (d.kind === 'pr' ? d.p.job : d.run)
export const isLive = (d: Driver) => {
  const s = holderOf(d)?.state
  return s === 'running' || s === 'queued'
}
export const atOf = (d: Driver): { p?: Pr; run?: ExecRun } => (d.kind === 'pr' ? { p: d.p } : { run: d.run })
/** What a /next, a go and a reply answer with, so a page can say "driven from #12" and knows whether that is itself. */
export const driverTag = (d: Driver, self?: string) => ({
  kind: d.kind,
  key: driverKey(d),
  label: d.kind === 'pr' ? `#${d.p.number}` : d.run.role === 'stack' ? 'the stack' : d.run.ids.join(', '),
  self: driverKey(d) === self,
})
export const toDriver = (key: string): Driver | undefined => {
  if (key.startsWith('exec:')) {
    const run = state.execs[key.slice(5)]
    return run && { kind: 'run', run }
  }
  if (key.startsWith('ticket:')) {
    const run = latestRun(key.slice(7))
    return run && { kind: 'run', run }
  }
  const p = state.prs[key]
  return p && { kind: 'pr', p }
}
/** The Work member a holder is: a PR; a ticket's run, its first ticket; a stack's run, its bottom PR (its id names it). A side quest is nobody's member. */
export function memberOf(key: string): string | undefined {
  if (key.startsWith('ticket:')) return key
  if (!key.startsWith('exec:')) return state.prs[key] ? `pr:${key}` : undefined
  const run = state.execs[key.slice(5)],
    sk = /^STACK-(.+)-(\d+)$/.exec(run?.ids[0] ?? '')
  if (!run?.ids.length || run.role === 'side') return undefined
  if (!sk) return `ticket:${run.ids[0]}`
  const b = Object.values(state.prs).find(
    (x) => !x.closed && x.number === Number(sk[2]) && x.repo.split('/')[1] === sk[1],
  )
  return b && `pr:${b.id}`
}
/** These members' runs as driverOf reads them, keyed as a holder is (a PR's id, exec:<run>): each ticket's newest run, each of your open PRs' job, and with `stacks` a stack's own run (marked: it speaks for every PR of it). */
export function runsOver(keys: string[], stacks: boolean): WorkRun[] {
  const by = new Map<string, WorkRun>()
  for (const k of keys) {
    if (k.startsWith('ticket:')) {
      const r = latestRun(k.slice(7))
      if (r && r.role !== 'side' && !by.has(`exec:${r.id}`)) by.set(`exec:${r.id}`, asRun(`exec:${r.id}`, k, r))
    } else {
      const p = state.prs[k.slice(3)]
      if (!p?.mine || p.closed) continue // a PR you review has a reviewer, not a driver of your work
      if (p.job) by.set(p.id, asRun(p.id, k, p.job))
      const sr = stacks && (p.stack?.length ?? 0) > 1 ? driveOf(driveKey(p)) : undefined
      if (sr && !by.has(`exec:${sr.id}`)) by.set(`exec:${sr.id}`, asRun(`exec:${sr.id}`, k, sr, true))
    }
  }
  return [...by.values()]
}
/**
 * The runs of a member's Work that can own what's next. A Work of more than a dozen members has none (as factsOn): a
 * repo without tickets makes every PR of it one Work, and there each PR drives itself.
 */
export function workRuns(member: string): WorkRun[] {
  const keys = workOfMember(member).members.map((m) => m.key)
  return keys.length > 12 ? [] : runsOver(keys, true)
}
/**
 * Who drives the Work this PR (its id), run (exec:<id>) or ticket (ticket:<id>) is part of. Itself when its Work has
 * no run at all, when it is a PR that isn't yours or is merged or closed (workEdges leaves those out of a Work: words
 * on one are new work that follows it), or a side quest. And itself while its own run is at work or waits to: words
 * on the page of an agent that is working are for that agent (tickets of one stack built at the same time, each by
 * its own run, are one Work with several runs going: none of them speaks for the others meanwhile).
 */
export function driverFor(key: string): Driver | undefined {
  const self = toDriver(key),
    member = memberOf(key)
  if (!member || (self && isLive(self)) || (self?.kind === 'pr' && (!self.p.mine || self.p.closed))) return self
  // its own branch decides: a PR with its tickets' runs, a ticket with its PRs' jobs. A sibling PR of the same Work is
  // another branch with its own agent (words typed on #12 went to #13's), and a stack's run drives its PRs only while
  // it is at work (one that ever ran took every PR's page for good)
  const d = driverOf([
    ...branchRuns(key),
    ...workRuns(member).filter((r) => r.stack && (r.state === 'running' || r.state === 'queued')),
  ])
  return (d && toDriver(d.key)) ?? self
}
/**
 * The runs on this one's branch: a PR's job and its tickets' runs, a ticket's run and its PRs' jobs. Never two PRs or
 * two tickets of a Work (each has its own branch, and a batch builds them at the same time by design), nor a stack's
 * run (stackRunOf holds its PRs already).
 */
export function branchRuns(key: string): WorkRun[] {
  const run = key.startsWith('exec:') ? state.execs[key.slice(5)] : undefined
  if (run && (run.role === 'side' || run.role === 'stack')) return []
  const own = run
    ? run.ids.map((id) => `ticket:${id}`)
    : key.startsWith('ticket:')
      ? [key]
      : state.prs[key]?.mine && !state.prs[key].closed
        ? [`pr:${key}`]
        : []
  const other = own[0]?.startsWith('pr:') ? 'ticket:' : 'pr:'
  const runs = runsOver(
    [
      ...new Set([
        ...own,
        ...own.flatMap(workEdges).filter((k) => k.startsWith(other)),
        ...(run?.prs ?? []).map((x) => `pr:${x.repo}#${x.number}`),
      ]),
    ],
    false,
  )
  return run && !runs.some((r) => r.key === key) ? [...runs, asRun(key, own[0], run)] : runs
}
/** A run on this one's branch that is at work now and is not this one (work.ts liveOther): it is told, and this one is not started beside it. */
export function liveFor(key: string): Driver | undefined {
  const self = toDriver(key),
    d = liveOther(branchRuns(key), self ? driverKey(self) : '')
  return d && toDriver(d.key)
}
/** Words for a run that is at work: told between its steps, or held for it while it is queued. 'idle': no agent was there to tell. */
export function tellLive(d: Driver, text: string): 'now' | 'after' | 'queued' | 'idle' {
  const j = holderOf(d),
    key = driverKey(d)
  if (j?.state === 'queued') {
    holdWords(j, key, text)
    return 'queued'
  }
  return d.kind === 'pr'
    ? tell(key, text, (t) => enqueue(d.p, 'reply', t + REPLY_NOTE, t))
    : tell(key, text, continueExec(d.run))
}
export const driverOfferRaw = (d: Driver, pay: boolean) => (d.kind === 'pr' ? prOffer(d.p, pay) : runOffer(d.run, pay))
/**
 * The latest agent's word wins. A PR's or ticket's agent answered, and then the stack's agent worked the same PRs and
 * ended: what the first one proposed was for the stack as it was before (the same fix, the same replies, offered again
 * after they were done, round after round). Its directions go under "No longer applies"; Concierge's own, read from
 * how things are now, stay.
 */
export function afterStack(d: Driver, o: Offer | typeof ASK): Offer | typeof ASK {
  if (o === ASK || isLive(d) || (d.kind === 'run' && d.run.role === 'stack')) return o
  const ps =
    d.kind === 'pr'
      ? [d.p]
      : (d.run.prs ?? []).map((x) => state.prs[`${x.repo}#${x.number}`]).filter((x): x is Pr => !!x)
  const sr = ps
    .map((x) => (x.stack && x.stack.length > 1 ? driveOf(driveKey(x)) : undefined))
    .find((r) => r?.state === 'done' && (r.endedAt ?? '') > (holderOf(d)?.endedAt ?? ''))
  const ds = (o.steps as { directions?: Offered[] } | null)?.directions ?? []
  const old = ds.filter((x) => x.by !== 'concierge')
  if (!sr || !old.length) return o
  const kept = ds.filter((x) => x.by === 'concierge')
  const why = `outdated: the stack's agent worked this stack after it was proposed (${new Date(sr.endedAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
  return {
    ...o,
    steps: kept.length ? ({ ...o.steps!, directions: kept } as NextSteps) : null,
    gone: [
      ...(o.gone ?? []),
      ...old.flatMap((x) => x.steps.map((m) => ({ dir: x.title, act: m.act, text: m.text, why }))),
    ],
    now: kept.length
      ? {
          who: 'you',
          state: 'ready',
          line: `Ready for you: ${kept.length} ${kept.length === 1 ? 'way' : 'ways'} forward`,
          tone: 'wait',
        }
      : {
          who: 'nobody',
          state: 'done',
          line: "Nothing waits on you here: the stack's agent took it from there",
          tone: 'ok',
        },
  }
}
/**
 * What your remarks on the cards put into the plan (an answer there said the work should change): one step each, for
 * this work's agent, offered until that agent has run again (it was told, or the work moved on).
 */
export function steered(d: Driver, o: Offer | typeof ASK): Offer | typeof ASK {
  if (o === ASK || isLive(d)) return o
  const ps =
    d.kind === 'pr'
      ? [d.p]
      : (d.run.prs ?? []).map((x) => state.prs[`${x.repo}#${x.number}`]).filter((x): x is Pr => !!x)
  const keys = [...ps.map((x) => `pr:${x.id}`), ...(d.kind === 'run' ? d.run.ids.map((id) => `ticket:${id}`) : [])]
  const targets = [
    ...new Set([
      ...keys,
      ...keys
        .map((k) => state.workOf?.[k])
        .filter(Boolean)
        .map((id) => `work:${id}`),
      ...ps.filter((x) => x.stack?.length).map((x) => `stack:${x.repo}#${x.stack![0].number}`),
    ]),
  ]
  const steers = steersOf(targets, holderOf(d)?.endedAt ?? '')
  if (!steers.length) return o
  const had = (o.steps as { directions?: Offered[] } | null)?.directions ?? []
  const mine: Offered[] = steers
    .filter((x) => !had.some((h) => h.steps.some((m) => m.text === x.text)))
    .map((x) => ({
      title: `From your remark: ${x.text.length > 70 ? `${x.text.slice(0, 69)}…` : x.text}`,
      why: `You remarked on "${x.on.slice(0, 120)}", and the answer was that the work should change`,
      by: 'concierge' as const,
      steps: [{ id: `steer-${stepHash(x.text)}`, act: 'agent' as const, need: 'must' as const, text: x.text }],
    }))
  if (!mine.length) return o
  const ds = [...mine, ...had]
  return {
    ...o,
    steps: {
      ...(o.steps ?? { steps: [], decisions: [], actions: [], costUsd: 0 }),
      directions: ds,
    } as unknown as NextSteps,
    now: {
      who: 'you',
      state: 'ready',
      line: `Ready for you: ${ds.length} ${ds.length === 1 ? 'way' : 'ways'} forward`,
      tone: 'wait',
    },
  }
}
export const driverOffer = (d: Driver, pay: boolean) => driverOfferRaw(d, pay).then((o) => steered(d, afterStack(d, o)))
/** Words typed on a member that another one drives: shown where they were typed, with where they went. */
export function sentOn(feed: string, msg: string, d: Driver) {
  const at = new Date().toISOString()
  note(feed, { at, kind: 'you', text: msg })
  note(feed, {
    at,
    kind: 'event',
    text: `Sent to ${d.kind === 'pr' ? `#${d.p.number}'s agent` : d.run.role === 'stack' ? "the stack's agent" : `${d.run.ids.join(', ')}'s agent`}, which drives this piece of work.`,
  })
  bus.emit('change')
  bus.emit('exec')
}
/** A driver's re-planning as the card says it: about to start, running, or held by the day's cap (with a button). */
export const replanOf = (at: { p?: Pr; run?: ExecRun }): Replan | undefined => {
  const j = at.p ? at.p.job : at.run,
    st = (at.p || at.run) && state.replans?.[at.p ? at.p.id : `exec:${at.run!.id}`]
  if (!st?.why) return
  if (st.runAt && (j?.state === 'running' || j?.state === 'queued')) return { state: 'running', why: st.why }
  return st.dueAt
    ? { state: 'due', why: st.why, at: st.dueAt }
    : !st.runAt
      ? { state: 'capped', why: st.why }
      : undefined
}
/** Why a PR's or a run's plan is being read again right now, for its row in the list (it was said only on the opened page). */
export function replanningWhy(at: { p?: Pr; run?: ExecRun }) {
  const r = replanOf(at)
  return r?.state === 'running' ? r.why : undefined
}
export const shown = (o: Offer, at: { p?: Pr; run?: ExecRun }): Offer => onePass(() => readOffer(o, at))
function readOffer(o: Offer, at: { p?: Pr; run?: ExecRun }): Offer {
  const { p, run } = at
  if (!p && !run) return o
  const key = p ? p.id : `exec:${run!.id}`
  // the facts read: this PR and its stack, and the rest of its Work when that is a handful (a repo with no tickets
  // makes every PR of it one Work: fifty PRs' rebases are not this page's to offer)
  const facts = factsOn(at),
    sig = sigOf(facts)
  const pk = p ? `pr:${p.id}` : run!.prs.length === 1 ? `pr:${run!.prs[0].repo}#${run!.prs[0].number}` : undefined
  const go = liveGo(key),
    holder = p ? p.job : run
  const idle: Now = { who: 'nobody', state: 'done', line: '', tone: 'idle' }
  const view = offerOf({
    facts,
    sig,
    pr: pk,
    answer: o.steps?.directions?.length ? { id: o.turn ?? '', directions: o.steps.directions } : undefined,
    go,
    now: idle,
  })
  if (p?.closed) view.directions.length = 0 // a merged or closed PR offers nothing, its Work's other PRs' rebases included
  const asks = view.directions.flatMap((d) => d.steps).find((m) => m.act === 'decide' && m.blocking)?.text
  // a Publish under way counts as Concierge running until its last reply is posted: the push's own op ends first, and
  // the replies then go out one by one. The card offered "Publish: … post 5 replies", then 2, then none, each with a Go
  const left = p ? draftsFor(state.replies, p.id).length : 0
  const pub = !!p && (posting.has(p.id) || publishing.has(driveKey(p)))
  const op = p
    ? pub && ops.get(p.id)?.state !== 'running'
      ? {
          action: 'publish',
          label: `Publish${left ? `, ${left} ${left === 1 ? 'reply' : 'replies'} still to post` : ''}`,
          state: 'running' as const,
          at: '',
        }
      : ops.get(p.id)
    : undefined
  if (op?.state === 'running') view.directions = view.directions.filter((d) => d.by !== 'concierge')
  // (what the agent left running waits behind anything Concierge itself offers: a watch for "the push landed" must not
  // lock the Publish that lands it)
  const held = view.directions.some((d) => d.by === 'concierge')
    ? undefined
    : Object.values(state.watches ?? {}).find((w) => w.key === key)
  const now = nowOf({
    run: holder
      ? {
          state: holder.state as 'running',
          phase: (holder as { phase?: string }).phase,
          since: holder.state === 'queued' ? (holder as ExecRun).queuedAt : holder.startedAt,
          error: holder.error,
          start: stageOf(key),
          ...(holder.state === 'queued' && {
            why: queuedLine(holder as ExecRun, p ? (p.mine ? 'revise' : 'review') : 'exec', key, (p ?? run)?.repo),
          }),
        }
      : { state: 'none' },
    go,
    op: op && { label: op.label, state: op.state, error: op.error },
    waits: held && { what: held.job ? `the job "${held.job.cmd.slice(0, 60)}"` : 'a watch', since: held.at },
    facts,
    pr: pk,
    asks,
    offered: view.directions.length,
    replan: replanOf(at),
  })
  const replan = replanOf(at)
  if (replan) o = { ...o, replan }
  // what Concierge last ran here failed in a way that has a remedy (errors.ts): the remedy is the first thing offered,
  // never the same run again (a .git that can't be written was retried five times as a conflict)
  if (op?.state === 'failed' && op.remedy && p) {
    const r = op.remedy,
      text = r.text
    view.directions.unshift({
      title: text,
      why: `${op.label} failed: ${(op.error ?? '').slice(0, 200)}`,
      by: 'concierge',
      recommended: !view.directions.some((d) => d.recommended),
      steps: [
        {
          act: r.act,
          need: 'must',
          text,
          ...(r.brief && { brief: r.brief }),
          ...(r.action && { action: r.action, pr: p.number }),
          id: stepHash(`remedy:${text}`),
        },
      ],
    })
  }
  if (!view.directions.length && !o.steps) return { ...o, gone: view.gone, now }
  const base: NextSteps = o.steps ?? { steps: [], decisions: [], actions: [], for: 'rules', costUsd: 0 }
  return {
    ...o,
    steps: { ...base, directions: view.directions },
    turn: `${view.epoch}:${stepHash(view.directions.map((d) => d.title + d.steps.map((m) => m.id).join()).join('|'))}`,
    gone: view.gone,
    now,
  }
}
export const turnOf = (
  holder: { startedAt?: string; queuedAt?: string } | undefined,
  n: NextSteps | null | undefined,
) => (n ? `${holder?.startedAt ?? holder?.queuedAt ?? ''}:${n.for}` : undefined)
/** What an agent offers, checked against the PRs as GitHub has them (conds.ts pastBlocked): the card and Go read this. */
export const factsChecked = <T extends NextSteps | null | undefined>(n: T, repo?: string, pr?: number): T =>
  n?.directions && repo ? { ...n, directions: pastBlocked(n.directions, (k) => state.prs[`${repo}#${k}`], pr) } : n
export async function prOffer(p: Pr | undefined, pay: boolean): Promise<Offer | typeof ASK> {
  {
    // the stack's agent's word on it is its latest state: what it asks is this PR's ask, anything else asks nothing
    if (p?.mine && stackWordHolds(p)) {
      const b = p.byStack!
      const st =
        b.state === 'yours'
          ? ({
              steps: [
                {
                  kind: 'decide',
                  text:
                    (b.note ?? "The stack's agent needs you on this PR").replace(
                      /\s*\(?\b(?:recommended|my pick)\b.*$/is,
                      '',
                    ) ||
                    (b.note ?? ''),
                  why: "The stack's agent asks",
                  blocking: true,
                  options: stackChoices(b.note ?? ''),
                },
              ],
              decisions: [],
              actions: [],
              for: `stack:${b.run}:${b.at}`,
              costUsd: 0,
            } satisfies NextSteps)
          : null
      return shown({ steps: st, turn: st?.for }, { p })
    }
    if (p && answered(p)) return shown({ steps: null }, { p }) // answered with the whole stack: its agent took them up
    const n = pay ? await stepsFor(p?.job, p?.id ?? '') : await stepsKnown(p?.job, p?.id ?? '')
    if (n === ASK) return ASK
    // a step already handed over isn't offered again: the same wording, compared by hash (case, punctuation and spacing
    // aside), so a new suggestion worded the same is recognised and one worded differently is shown
    const gone = new Set((p?.handoffs ?? []).map((h) => stepHash(h.text)))
    const handed = (text: string) => gone.has(stepHash(text))
    // in a stack, pushing, rebasing and restacking are Publish's (it pushes the stack together): an agent's "push X" or
    // "rebase X" isn't put to you. Its marked fixes show in the pipeline as waiting for Publish
    const stacked = !!p?.stack && p.stack.length > 1
    // yours: pushing and posting are Publish's, here as in the PR's own view (asksOf): the stack's card and Answer
    // the stack read this, and offered "Post the drafted reply" that the view had dropped
    const m = n && p?.mine ? (p.stack && p.stack.length > 1 ? decisionsOnly(n) : noPublish(n)) : n
    const out = factsChecked(
      withDirections(
        m && (gone.size || stacked)
          ? { ...m, steps: (m.steps ?? []).filter((x) => !handed(x.text) && !(stacked && gitAsk(x.text))) }
          : m,
      ),
      p?.repo,
      p?.number,
    )
    return shown({ steps: out ?? null, turn: turnOf(p?.job, out) }, { p })
  }
}
/**
 * What a member's page shows: its Work's driver's offer, now and go, never a second set of its own (`driver` says
 * whose, and `self` whether that is this page). `ask` stays the page's own URL: asking there asks the driver.
 */
export async function nextOf(
  c: Context,
  self: string | undefined,
  ask: string,
  none: () => Promise<Offer | typeof ASK>,
  pay: boolean,
) {
  const d = self ? driverFor(self) : undefined
  try {
    const o = await (d ? driverOffer(d, pay) : none())
    // board: this server takes `board` on words and serves what the agent drew (shared/board.ts): the page sends it only then;
    // 2: it also takes `tour: true` there and serves the answer as a tour
    if (o === ASK) return c.json({ pending: true, ask, board: 2 })
    const key = d && driverKey(d),
      j = d && holderOf(d)
    if (key) await settleGo(key, o.steps?.directions, j?.state === 'done' ? j.endedAt : undefined)
    // publish: the switch, and whether this item's last run could publish (publish.ts), so the page can say so
    return c.json({
      steps: o.steps,
      turn: o.turn,
      gone: o.gone,
      now: o.now,
      replan: o.replan,
      go: key && liveGo(key),
      board: 2,
      ...(d && { driver: driverTag(d, self) }),
      publish: {
        on: publishOn(),
        enforced: gateOn(),
        ...(key && runRight(key) !== undefined && { run: runRight(key) }),
      },
    })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502)
  }
}
export const prNext = (pay: boolean) => (c: Context) => {
  const p = pr(c.req.param('id') ?? '')
  return nextOf(c, p?.id, `/prs/${encodeURIComponent(p?.id ?? '')}/next`, () => prOffer(p, pay), pay)
}
// what the agent's last message asks of you. Read: what is known (it is read when a run ends). Not read yet: the page
// is told to ask, and asking (POST) is what may cost a small model call
// go with one of the agent's directions (moves.ts): { dir, ticked, picks, text }
export type GoBody = {
  turn?: string
  dir?: number
  direction?: unknown
  ticked?: Record<number, boolean>
  picks?: Record<number, number>
  text?: string
}
export const goBody = async (c: Context) => c.req.json<GoBody>().catch(() => ({}) as GoBody)
// a go runs a direction of the offer as it stands (prOffer, runOffer): the one the card showed. For another turn (the
// agent answered since, a head moved): refused, with the offer as it is now, so the card shows that instead of failing
export const offered = (o: Offer | typeof ASK, b: GoBody) => {
  // only what the offer holds now is ever run: the card's turn must be this one, and a caller that names none must
  // name the direction by its title (what the page sent was run as it came before, past every check made here)
  const ds = (o === ASK ? null : o.steps)?.directions ?? [],
    title = (b.direction as { title?: unknown } | undefined)?.title
  const d = b.turn
    ? o !== ASK && b.turn === o.turn
      ? ds[Number(b.dir) || 0]
      : undefined
    : ds.find((x) => x.title === title)
  return { d, now: o === ASK ? undefined : o }
}
export const GONE = 'That direction is gone: things changed since the card was shown. These are the moves now'
// (from any member's page: the go is its Work's driver's, the card it was shown being that one's offer)
export async function goOf(c: Context, self: string | undefined, none: () => Promise<Offer | typeof ASK>) {
  const h = self ? driverFor(self) : undefined,
    b = await goBody(c)
  const { d, now } = offered(await (h ? driverOffer(h, false) : none()), b)
  if (!h || !d)
    return c.json(
      {
        error: GONE,
        steps: now?.steps,
        turn: now?.turn,
        gone: now?.gone,
        now: now?.now,
        ...(h && { driver: driverTag(h, self) }),
      },
      409,
    )
  // answered at once: the go shows its steps starting, and runs on (a publish or a job's start takes seconds)
  const key = driverKey(h)
  void goWith(
    key,
    h.kind === 'pr' ? h.p.repo : h.run.repo,
    h.kind === 'pr' ? h.p : undefined,
    d,
    b.ticked ?? {},
    b.picks ?? {},
    String(b.text ?? '').slice(0, 6000),
  ).catch((e: Error) =>
    note(feedOf(h), { at: new Date().toISOString(), kind: 'error', text: `The go stopped: ${e.message}` }),
  )
  return c.json({ go: liveGo(key), driver: driverTag(h, self) })
}
/**
 * The environment changed under an answer: Concierge's own rules already show what they cover (the card is read from
 * the facts); what needs thought runs the agent again with what changed, after a quiet spell, within the day's spend
 * for that PR (replan.ts). New comments on your own PR woke nobody before, and a plan whose steps had all stopped
 * applying stayed on the card until someone asked again.
 * One loop per Work, its driver's: a PR's job, or the ticket's (or the stack's) run that drives it, re-run the way a
 * reply continues it. Before, every PR had its own loop and a ticket's run was never re-run.
 * ponytail: found from your open PRs (a Work with none has no PR fact to change), and the day's spend is kept per
 * driver: a Work whose driver changes starts a new count. Carry it on the Work if that ever lets a cap slip.
 */
export const replanTick = (force?: string) => timed('re-plan tick', () => replan(force))
async function replan(force?: string) {
  const now = new Date(),
    all = (state.replans ??= {})
  // every driver and its facts in one pass, before anything below is awaited or started: a fact that moves meanwhile is
  // a change the next tick finds
  const drivers = onePass(() => {
    const by = new Map<string, Driver>()
    for (const p of Object.values(state.prs))
      if (p.mine && !p.closed && !p.dismissed) {
        const d = driverFor(p.id)
        if (d) by.set(driverKey(d), d)
      }
    return new Map([...by].map(([key, d]) => [key, { d, facts: factsOn(atOf(d)) }]))
  })
  for (const k of Object.keys(all)) if (!drivers.has(k)) delete all[k]
  for (const [key, { d, facts }] of drivers) {
    const j = holderOf(d),
      st = all[key],
      live = isLive(d)
    // its re-plan run ended: what it cost counts against the day
    if (st?.runAt && !live) {
      Object.assign(st, spend(st, j?.endedAt && j.endedAt > st.runAt ? (j.costUsd ?? 0) : 0, now))
      delete st.runAt
      delete st.why
    }
    const before = st?.facts
    if (!before) {
      all[key] = { ...(st ?? { day: '', spent: 0, runs: 0 }), facts }
      continue
    }
    // a head Concierge moved itself (its publish, its rebase) is not news to its agent
    const ours = (k: string) => {
      const op = ops.get(k.replace(/^pr:/, ''))
      return !!op?.endedAt && now.getTime() - Date.parse(op.endedAt) < 10 * 60_000
    }
    const changes = changed(before, facts).filter((c) => !(c.kind === 'push' && (ours(key) || ours(c.key) || live)))
    const o = j?.next ? await driverOffer(d, false).catch(() => undefined) : undefined
    const offer = o && o !== ASK ? o : undefined
    // the member its answer is about: the PR, or the one PR a ticket's run opened (as shown reads it)
    const pk =
      d.kind === 'pr'
        ? `pr:${d.p.id}`
        : d.run.prs.length === 1
          ? `pr:${d.run.prs[0].repo}#${d.run.prs[0].number}`
          : undefined
    const dec = decide({
      changes,
      facts,
      pr: pk,
      answered: !!j?.next,
      mine: true,
      running: live,
      directions: offer?.steps?.directions?.filter((x) => (x as { by?: string }).by !== 'concierge').length ?? 0,
      gone: offer?.gone?.length ?? 0,
      st,
      cap: state.settings.replanCapUsd ?? 3,
      cost: 0.5,
      now,
    })
    const next = (all[key] = { ...dec.st, facts, ...(st?.runAt && { runAt: st.runAt }) })
    if (dec.action === 'tell' && changes.length)
      tell(
        key,
        `Things changed while you work (from Concierge, not the developer): ${dec.why}.${changes.some((c) => c.kind === 'push') ? ' Put each worktree you have on such a branch on its new head: `concierge-wt sync <path>`, your commits and open changes come along.' : ''} Take it into account in what you do and in your closing block.`,
        () => {},
        false,
      )
    if ((due(next, now) || force === key) && !live && next.why) {
      const why = next.why
      delete next.dueAt
      next.runAt = now.toISOString()
      note(feedOf(d), { at: next.runAt, kind: 'event', text: `Re-planning: ${why}` })
      const prompt =
        replanPrompt(
          why.split('; ').map((text) => ({ key: pk ?? memberOf(key) ?? key, kind: 'feedback' as const, text })),
          (offer?.gone ?? []).map((g) => `${g.text}: ${g.why}`),
        ) + MOVES_REMINDER
      if (d.kind === 'pr') enqueue(d.p, 'reply', prompt)
      else {
        // its session goes on as a new run, which is the driver from here: the day's count moves to it
        const run = resumeRun(
          d.run,
          d.run.ids.filter((id) => !ticketBusy(id)),
          prompt,
          { label: 'Re-plan' },
        )
        if (run) {
          all[`exec:${run.id}`] = next
          delete all[key]
        } else {
          delete next.runAt
          next.dueAt = new Date(now.getTime() + 60_000).toISOString()
        } // its ticket is busy elsewhere: tried again in a minute
      }
    }
  }
  save('replans', 'works', 'workOf') // (which Work each driver's PRs are in is written as it is read: works.ts)
  bus.emit('change')
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startDrivers() {
  // a job's output so far, wherever it runs (the go card's terminal): its log here, or the machine it runs on asked
  app.get('/jobs/tail', async (c) => {
    const log = c.req.query('log') ?? '',
      on = c.req.query('on')
    const m = on && on !== fleet.machine ? machines.get(on) : undefined
    const tail = m
      ? await call<string>(m.base, machineToken(), 'POST', '/x/job-tail', { log }, 15_000).catch(
          () => `${on} can't be reached`,
        )
      : await jobTail(log)
    return c.json({ tail })
  })
  // a failed job or watch of a go, run again as it was: its end wakes the agent with the new result
  app.post('/go/retry', async (c) => {
    const { key, text } = await c.req.json<{ key?: string; text?: string }>()
    const g = key ? state.goes?.[key] : undefined,
      st = g?.steps.find((x) => x.text === text && x.state === 'failed')
    const run = key?.startsWith('exec:') ? state.execs[key.slice(5)] : undefined,
      p = key && !run ? state.prs[key] : undefined
    const m =
      st?.move ??
      withDirections(run?.next ?? p?.job?.next)
        ?.directions?.flatMap((d) => d.steps)
        .find((x) => x.text === text)
    if (!g || !st || !m || (m.act !== 'job' && m.act !== 'watch'))
      return c.json({ error: 'Nothing to retry: only a failed job or watch runs again' }, 404)
    try {
      startWait(key!, run?.repo ?? p!.repo, p, g, st, m)
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
    delete g.woke
    save()
    bus.emit('change')
    void checkWatches()
    return c.json({ go: liveGo(key!) })
  })
  app.post('/prs/:id/go', (c) => {
    const p = pr(c.req.param('id'))
    return goOf(c, p?.id, () => prOffer(p, false))
  })
  app.post('/exec/:run/go', (c) => {
    const run = state.execs[c.req.param('run')] as ExecRun | undefined
    return goOf(c, run && `exec:${run.id}`, () => runOffer(run, false))
  })
  every('replan', () => replanTick().catch((e: Error) => console.error('replan', e.message)), 30_000)
  // re-plan now, past the day's cap: yours to press when the card says it is held
  app.post('/prs/:id/replan', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine) return c.json({ error: 'Not a PR of yours' }, 404)
    const d = driverFor(p.id),
      key = d ? driverKey(d) : p.id // its Work's driver is the one that re-plans
    const st = state.replans?.[key]
    if (!st?.why) return c.json({ error: 'Nothing changed since the agent last answered' }, 409)
    await replanTick(key)
    return c.json({ ok: true })
  })
  app.get('/prs/:id/next', prNext(false))
  app.post('/prs/:id/next', prNext(true))
}

// ── Working together: the runs at work on one Work know of each other, and its pages say who they are ────────────────
/** The agents at work on the Work a page shows (a PR's id, a ticket's id or its key): who, on which part, how each stands. */
export function teamFor(on: string) {
  const member = memberOf(on) ?? (state.prs[on] ? `pr:${on}` : on.includes(':') ? on : `ticket:${on}`)
  const { members } = workOfMember(member)
  const of = (k: string) => members.find((m) => m.key === k)
  return teamOf(workRuns(member)).map((r) => ({
    key: r.key,
    member: r.member,
    label: r.stack ? 'the stack' : (of(r.member)?.label ?? r.member.replace(/^\w+:/, '')),
    title: r.stack ? '' : (of(r.member)?.title ?? ''),
    state: r.state as 'running' | 'queued',
    since: r.at,
    here: r.member === member,
  }))
}
app.get('/works/team', (c) => c.json({ team: teamFor(c.req.query('on') ?? '') }))
/** A run started (`key`: a PR's id or exec:<run>): each other agent at work on its Work is told, between its steps, once a day for the two of them. */
function joined(key: string) {
  const member = memberOf(key)
  if (!member) return
  const team = teamFor(member)
  const me = team.find((r) => r.key === key)
  if (!me || team.length < 2) return
  for (const r of team) {
    if (r.key === key || r.state !== 'running') continue
    const others = [me, ...team.filter((x) => x.key !== key && x.key !== r.key)]
    if (!once(`team:${key}>${r.key}`)) continue
    tellNow(r.key, teamNote(r.label, others), `Told that an agent started on ${me.label}: they work together on this.`)
  }
  stale('/works/team')
}
bus.on('started', (id: string) => joined(id))
bus.on('exec-started', (run: ExecRun) => joined(`exec:${run.id}`))
bus.on('finished', () => stale('/works/team'))
