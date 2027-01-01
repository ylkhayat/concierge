// The front desk bound to the app (server/frontDesk.ts has the ledger, the rules and the routed messages; the contract
// is dev/overhaul/front-desk.md). Three routes, and one `send` that puts a routed message where the pages' own boxes
// put theirs, by calling what their routes call: a PR's words through sayPr (POST /prs/:id/reply), a ticket's through
// sayTicket (POST /exec/tickets/:id/steer), a stack's through driveStack (POST /stacks/drive), a fresh review or
// revision through runPr (POST /prs/:id/run), a ticket never worked on through pickedTickets and startBatch (POST
// /exec with its one-ticket plan). So what those paths already hold to holds here: one agent per piece of work (a
// running one is told, never doubled), the queue's budget, the publish switch at the spawn, a repository no machine
// can work on now. Nothing here calls this server over HTTP.
import { newTask } from './newTask.ts'
import { DeskMove, DeskSay } from '../../shared/api.ts'
import type { FrontDesk, Journey, Routed } from '../../shared/frontDesk.ts'
import { ask } from '../ask.ts'
import { every } from '../every.ts'
import { fleet } from '../fleet.ts'
import {
  Desk,
  addressOf,
  bare,
  choicesOf,
  ledgerOf,
  modelStep,
  target,
  type DeskRun,
  type Known,
  type Sent,
} from '../frontDesk.ts'
import { runTag } from '../gate.ts'
import { levelOf } from '../level.ts'
import { heldWhy } from '../machines.ts'
import { resolve, type Choice, type Pick } from '../modelChoice.ts'
import { planHold } from '../plans.ts'
import { poolAll } from '../worktree/slots.ts'
import { available, providerFor } from '../providers.ts'
import { pendingOf } from '../reply.ts'
import { bodyOf } from '../routes/validate.ts'
import { realDeps as models } from '../routes/models.ts'
import { bus } from '../runner.ts'
import { addSpend, config, heldOnCopy, overBudget, save, state, type Pr } from '../store.ts'
import { ratesNow } from '../telemetry.ts'
import { startBatch } from './alertsFeed.ts'
import { sayPr } from './handoff.ts'
import { runPr } from './logins.ts'
import { treeChain } from './selfCheck.ts'
import { driveStack, sayTicket } from './stackMoves.ts'
import { noteOf, pickedTickets, runningRuns, ticketViews } from './ticketBoard.ts'
import { app } from './works.ts'

const live = (s?: string) => s === 'running' || s === 'queued'
const idOf = (x: { repo: string; number: number }) => `${x.repo}#${x.number}`

/** The runs GET /running lists, as the ledger reads them: an exec run's tickets by id (that list has them only in its label). */
export const deskRuns = (): DeskRun[] =>
  runningRuns().map((r) => ({
    ...r,
    ...(r.kind === 'exec' && { tickets: state.execs[r.key.slice(5)]?.ids.filter((i) => !i.startsWith('STACK-')) }),
  }))

/** The open PRs and tickets by id and title, and which belong together: a ticket's PRs, your stacks (the ones one agent can drive). */
export function knownNow(): Known {
  const open = Object.values(state.prs).filter((p) => !p.closed)
  const stacks = new Map<string, Known['stacks'][number]>()
  const stackOf = (p: Pr) => {
    if (!p.mine || (p.stack?.length ?? 0) < 2) return undefined
    const id = `${p.repo}#${p.stack![0].number}`
    if (!stacks.has(id))
      stacks.set(id, {
        id,
        key: `STACK-${p.repo.split('/')[1]}-${p.stack![0].number}`, // (app/handoff.ts driveKey)
        prs: treeChain(p)
          .map(idOf)
          .filter((x) => state.prs[x] && !state.prs[x].closed),
      })
    return id
  }
  const prs = open.map((p) => {
    const stack = stackOf(p)
    // (an agent worked on it before: words for it continue that session, run/sessions.ts sessionOf)
    const session = !!(p.job?.sessionId || state.sessions[p.id])
    return {
      id: p.id,
      title: p.title,
      ...(p.mine && { mine: true }),
      ...(stack && { stack }),
      ...(session && { session, ...(p.job?.endedAt && { ended: p.job.endedAt }) }),
    }
  })
  const tickets = ticketViews().map((t) => {
    const mine = [...new Set([...t.prs.map(idOf), ...(t.run?.prs ?? []).map(idOf)])].filter(
      (x) => state.prs[x] && !state.prs[x].closed,
    )
    const session = !!(t.run || state.sessions[t.id])
    return {
      id: t.id,
      title: t.title,
      ...(mine.length && { prs: mine }),
      ...(session && { session, ...(t.run?.endedAt && { ended: t.run.endedAt }) }),
    }
  })
  // where new work can start: the repositories a machine can work on now
  const repos = Object.keys(config.repos).filter((r) => !heldWhy(r))
  return { prs, tickets, stacks: [...stacks.values()], repos }
}

/** The targets whose agent ended on a question for the person (what the lists show as "asked you a question"). */
// (for a day after it ended, the horizon of GET /running: older questions are the Inbox's, not agents at work)
const ASKS_FOR = 86400_000
function asksNow() {
  const all = asksEver(),
    now = Date.now()
  return all.filter((a) => !!a.since && now - Date.parse(a.since) < ASKS_FOR)
}
function asksEver() {
  const out: { key: string; since?: string; run?: string }[] = []
  for (const p of Object.values(state.prs))
    if (!p.closed && p.job?.state === 'done' && pendingOf(p.job.next) > 0)
      out.push({ key: `pr:${p.id}`, since: p.job.endedAt, run: p.id })
  for (const t of ticketViews())
    if (!t.busy && (t.agentWaiting || pendingOf(t.run?.next) > 0))
      out.push({ key: `ticket:${t.id}`, since: t.run?.endedAt, ...(t.run && { run: `exec:${t.run.id}` }) })
  return out
}

/** The ledger now. With `worktrees` (GET asks the pool; the rules need none) each journey says which one its run holds. */
export function ledgerNow(worktrees?: ReadonlyMap<string, string>): Journey[] {
  const rates = new Map([...ratesNow()].map(([k, v]) => [k, v.tokens]))
  return ledgerOf(deskRuns(), knownNow(), { asks: asksNow(), rates, worktrees })
}
// each run's worktree, by the lease that names it (gate.ts runTag), as GET /running reads its slots
async function worktreesNow(): Promise<Map<string, string>> {
  const byTag = new Map(runningRuns().map((r) => [runTag(r.key), r.key]))
  const out = new Map<string, string>()
  for (const x of await poolAll().catch(() => [])) {
    const run = x.who && !x.who.startsWith('side-') ? byTag.get(x.who.replace(/\.[^.]*$/, '')) : undefined
    if (run) out.set(run, x.path)
  }
  return out
}

// --- the small model: the account small work goes to, one bare call, counted against the day
const model = modelStep(async (q) => {
  const account = models.auto('small').account
  if (overBudget() || !available(account)) throw new Error('no model to ask')
  const got = await ask<unknown>({ ...q, provider: providerFor('small') })
  if (got.costUsd > 0) {
    addSpend(got.costUsd, got.provider, got.tokens)
    save()
    bus.emit('health')
  }
  return got
})

// --- sending
/** The model picked by hand for the run these words start (Advanced only; Basic is always Auto), checked like a reply's. */
async function pickFor(
  choice: unknown,
  work: 'review' | 'revise' | 'exec',
  repo: string,
): Promise<{ pick?: Pick } | { error: string }> {
  if (!choice || levelOf() !== 'advanced') return {}
  const r = resolve(models.auto(work, repo), choice as Choice, await models.accounts(false, repo))
  if (!r.ok) return { error: r.error }
  return r.auto ? {} : { pick: { account: r.account, ...(r.model && { model: r.model }) } }
}
const fail = (error: string): Sent => ({ ok: false, error })
const done = (x: { body: Record<string, unknown>; status: number }, run?: string): Sent => {
  if (x.status !== 200 || x.body.error) return fail(String(x.body.error ?? 'It could not be sent'))
  const started = (x.body.run as { id?: string } | undefined)?.id,
    driver = (x.body.driver as { key?: string } | undefined)?.key
  const key = started ? `exec:${started}` : (driver ?? run)
  return { ok: true, ...(key && { run: key }) }
}

/**
 * Send a routed message. A steer and a start take the same road on purpose: the page's own path knows whether an agent
 * is there (it is told between its steps, or its queue holds the words) or one must start, so a steer whose agent ended
 * during the grace still arrives, as a start.
 */
export async function send(r: Routed, choice?: unknown): Promise<Sent> {
  const t = r.target
  if (!t) return fail('It has nowhere to go yet')
  if (!fleet.mayWrite() || fleet.elsewhere())
    return fail(`${fleet.elsewhere() ?? 'Another machine'} runs Concierge now: send it again`)
  const held = (repo?: string) => {
    const why = repo && heldWhy(repo)
    return why ? fail(`No machine can work on this now: ${why}`) : undefined
  }
  // work nobody has yet: its ticket is made and an agent starts on it (app/newTask.ts); the receipt then names the ticket
  if (t.kind === 'new') {
    const no = held(t.id)
    if (no) return no
    const made = await newTask(t.id, r.text)
    return made.ok
      ? { ok: true, ...(made.run && { run: made.run }), target: target('ticket', made.id) }
      : fail(made.error)
  }
  // a PR, or one PR of a stack's or a ticket's journey: its own words path, which hands them to whoever drives it
  const prId = t.kind === 'pr' ? t.id : t.part
  if (prId) {
    const p = state.prs[prId]
    if (!p) return fail('Unknown PR')
    const no = held(p.repo)
    if (no) return no
    // "review PR 102" with no agent on it: its own review (or revision), started the way its page starts it
    if (
      r.verdict === 'start' &&
      t.kind === 'pr' &&
      (r.intent === 'review' || r.intent === 'revise') &&
      !live(p.job?.state) &&
      bare(r.text)
    ) {
      const x = runPr(p)
      return 'error' in x ? fail(x.error) : { ok: true, run: p.id }
    }
    const picked = await pickFor(choice, p.mine ? 'revise' : 'review', p.repo)
    if ('error' in picked) return fail(picked.error)
    return done(await sayPr(p, r.text, { pick: picked.pick }), p.id)
  }
  if (t.kind === 'ticket') {
    const v = ticketViews().find((x) => x.id === t.id)
    if (!v) return fail('Unknown ticket')
    if (!v.repo) return fail(`No repository mapped for ${v.team}`)
    const no = held(v.repo)
    if (no) return no
    // never worked on here: it starts as picking it on the Ship page does, with the words as its note
    if (r.verdict === 'start' && !v.run && !v.handed && !v.pr) {
      const picked = pickedTickets([v.id])
      if ('error' in picked) return fail(picked.error)
      const waits = planHold([v.id])
      if (waits) return fail(waits)
      const runs = startBatch([[v.id]], bare(r.text) ? '' : noteOf(r.text))
      return runs[0] ? { ok: true, run: `exec:${runs[0].id}` } : fail('Could not start the run')
    }
    const picked = await pickFor(choice, 'exec', v.repo)
    if ('error' in picked) return fail(picked.error)
    return done(await sayTicket(v, r.text, { pick: picked.pick }), v.run && `exec:${v.run.id}`)
  }
  // the stack as a whole: its one agent (told while it runs, else a pass starts with the words)
  const p = state.prs[t.id]
  if (!p || !config.repos[p.repo]) return fail('Unknown pull request, or no local checkout for its repository')
  const no = held(p.repo)
  if (no) return no
  return done(await driveStack(p, r.text), r.run)
}

// what the front desk decided lately, newest last (GET /debug/desk): a message that went somewhere odd can be looked up after
// its receipt is gone. In memory: a restart starts it empty; the console has the same lines
const LOG_MAX = 100
const deskLog: Record<string, unknown>[] = []
export const deskLogNow = () => [...deskLog]
function logged(what: string, r: Routed) {
  const line = {
    at: new Date().toISOString(),
    what,
    id: r.id,
    verdict: r.verdict,
    by: r.by,
    why: r.why,
    ...(r.intent && { intent: r.intent }),
    ...(r.target && { to: r.target.key + (r.target.part ? ` (${r.target.part})` : '') }),
    ...(r.run && { run: r.run }),
    ...(r.error && { error: r.error }),
    ...(r.options && { options: r.options.map((o) => o.key) }),
    text: r.text.slice(0, 200),
  }
  deskLog.push(line)
  if (deskLog.length > LOG_MAX) deskLog.shift()
  console.log(
    `front desk: ${what} ${r.id} ${line.verdict} by ${r.by}${line.to ? ` to ${line.to}` : ''}${r.error ? `: ${r.error}` : ''} (${r.why})`,
  )
}

export const desk = new Desk({
  now: () => Date.now(),
  ledger: () => ledgerNow(),
  known: knownNow,
  model,
  send,
  may: () => fleet.mayWrite() && !fleet.elsewhere() && !heldOnCopy(),
  load: () => state.desk ?? [],
  keep: (all) => {
    if (all.length) state.desk = all
    else delete state.desk
    save('desk')
  },
  changed: () => bus.emit('change'),
  logged,
})

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startFrontDesk() {
  app.get('/frontdesk', async (c) => {
    const ledger = ledgerNow(await worktreesNow())
    const rates = [...ratesNow().values()]
    const view: FrontDesk = {
      ledger,
      routed: desk.list(),
      repos: knownNow().repos ?? [],
      rate: {
        tokensPerMin: ledger.reduce((s, j) => s + (j.tokensPerMin ?? 0), 0),
        // dollars only where an agent reports them (Claude): none known, none said
        ...(rates.length && { usdPerHour: Math.round(rates.reduce((s, x) => s + x.usd, 0) * 60 * 100) / 100 }),
      },
    }
    return c.json(view)
  })
  // who gets the words being typed, what sending does and why; asked while the person types, so by the rules alone
  app.get('/frontdesk/to', (c) =>
    c.json(
      addressOf(
        {
          text: c.req.query('text') ?? '',
          here: c.req.query('here'),
          open: c.req.query('open') === '1',
          to: c.req.query('to'),
        },
        ledgerNow(),
        knownNow(),
      ),
    ),
  )
  app.get('/frontdesk/choices', (c) => c.json(choicesOf(ledgerNow(), knownNow(), Date.now())))
  app.post('/frontdesk', async (c) => {
    const b = await bodyOf(c, DeskSay)
    if (!b.ok) return b.res
    // (`to`: the person chose the journey themselves, Change on the page's own guess: src/next/dock/wheel.ts)
    const to = (b.body as { to?: unknown }).to
    const r = await desk.say(
      b.body.text ?? '',
      b.body.here || undefined,
      b.body.model,
      typeof to === 'string' && to ? to : undefined,
    )
    return 'status' in r ? c.json({ error: r.error, code: r.code }, r.status) : c.json(r)
  })
  app.post('/frontdesk/:id', async (c) => {
    const b = await bodyOf(c, DeskMove)
    if (!b.ok) return b.res
    const r = await desk.move(c.req.param('id'), b.body)
    return 'status' in r ? c.json({ error: r.error, code: r.code }, r.status) : c.json(r)
  })
  // a grace whose timer was missed (a busy second, a clock that jumped) still ends
  every('front desk', () => desk.due(), 1000, 0)
}
