// --- Concierge checks itself (audit.ts): what must never be true is found, said once on the PR or run it is about, and
import { type Context } from 'hono'
import { scanSkills } from '../skillScan.ts'
import { asRun } from '../work.ts'
import { ops, landStack, runAction, setAlignGate } from '../actions.ts'
import { ghSend, gh } from '../github.ts'
import { cachedStackTour, makeStackTour, writingStackTour } from '../stackTour.ts'
import { fleet } from '../fleet.ts'
import { heldWhy } from '../machines.ts'
import {
  bareRuns,
  bus,
  note,
  cancelExec,
  cancelExplain,
  enqueueExplain,
  explainAfterBase,
  pickUpBare,
} from '../runner.ts'
import { loadBase, loadNodes, loadOverlay, loadSkeleton } from '../explain.ts'
import { restsOn, sigOf, source, watchRests } from '../deps.ts'
import { stale } from '../live.ts'
import { git } from '../atlas.ts'
import { audit, type Facts as AuditFacts } from '../audit.ts'
import { busyNow } from '../load.ts'
import { ciRed } from '../flow.ts'
import { ciAsk } from '../ci.ts'
import { DOMAIN_MOST_USD, domainFailed, domainOf, mayWrite, writeDomain, writingDomain } from '../domain.ts'
import { pendingFor } from '../worktree/fixes.ts'
import { groupBy, perPass } from '../onePass.ts'
import { draftsFor, postReplies } from '../replies.ts'
import { tick as graphTick } from '../codeGraph.ts'
import { baseSlots, ownerOf, roles, setOwner, setRoles, type Owner } from '../roles.ts'
import { checkedOut } from '../setup.ts'
import { config, heldOnCopy, save, state, type ExecRun, type StackRef, type Pr, addSpend } from '../store.ts'
import { cachedStackCheck, checkingStack, checkStack } from '../stackCheck.ts'
import { directionOf, setDirection } from '../stackDirection.ts'
import { askedOnce } from '../planOps.ts'
import { planStack, type PlanItem } from '../stackPlan.ts'
import { plansRoutes } from '../routes/plans.ts'
import { boardVisualsRoutes } from '../routes/boardVisuals.ts'
import { assistantRoutes } from '../routes/assistant.ts'
import { conductorRoutes } from '../routes/conductor.ts'
import { flowTick, planWorking, resumeCut } from '../plans.ts'
import { every } from '../every.ts'
import { publishWhenDone } from '../publish.ts'
import { endWatch, once } from './alertsFeed.ts'
import { planOf } from './drive.ts'
import { branchRuns } from './drivers.ts'
import { driveKey, driveOf } from './handoff.ts'
import { ticketsOf } from './linked.ts'
import { rerequestReviews } from './logins.ts'
import { pr } from './scopeView.ts'
import { endLoose, looseRecords } from '../run/records.ts'
import { driveStack, sendReply, stackRunOf } from './stackMoves.ts'
import { ticketViews } from './ticketBoard.ts'
import { views } from './core.ts'
import { entriesOf } from '../../shared/inbox.ts'
import { explainedOf } from './webhookSetup.ts'
import { app } from './works.ts'

/** The runs that need you to know, with where the Inbox lists their work: its own line, or a ticket's pull request's. */
function troubleNow(): AuditFacts['trouble'] {
  // (read as they are now: what the pages have is as old as the last page that was open)
  const prs = views(),
    tickets = ticketViews()
  const at = new Map(entriesOf(prs, tickets).map((e) => [e.key, e.group]))
  return [
    ...prs
      .filter((p) => !p.closed && !p.dismissed)
      .flatMap((p) => {
        // (its own run, unless its stack's agent spoke of it since; or its stack's pass, unless it waits on nothing more)
        const own = broke(p.job?.state) && !((p.byStack?.at ?? '') > (p.job?.endedAt ?? ''))
        const how = howOf(p.silent, p.flow.state === 'asks', own || (!!p.stackEnded && p.status !== 'approved'))
        return how && !atWork(how, at.get(`pr:${p.id}`))
          ? [{ key: p.id, work: `#${p.number}`, how, group: at.get(`pr:${p.id}`) }]
          : []
      }),
    // (one handed over is someone else's now)
    ...tickets
      .filter((t) => t.run && !['closed', 'handed'].includes(t.bucket))
      .flatMap((t) => {
        const how = howOf(t.silent, t.bucket === 'needs-you', !t.busy && !t.pr?.merged && broke(t.run!.state))
        const group =
          at.get(`ticket:${t.id}`) ?? t.prs.map((p) => at.get(`pr:${p.repo}#${p.number}`)).find((g) => g !== undefined)
        return how && !atWork(how, group) ? [{ key: `exec:${t.run!.id}`, work: t.id, how, group }] : []
      }),
  ]
}
/** Something goes on with it, a command or a check its agent waits on: that end is told, not the run before it. */
const atWork = (how: string, group?: string) => how !== 'silent' && group === 'Working'
const broke = (s?: string) => s === 'failed' || s === 'interrupted'
const howOf = (silent: unknown, asks: boolean, failed: boolean) =>
  silent ? ('silent' as const) : asks ? ('asks' as const) : failed ? ('failed' as const) : undefined

// put right where one answer is safe (a step with nothing behind it fails, so it can be retried; an orphan watch, job
// or side quest ends). GET /api/audit lists what it finds now, changing nothing
export const auditFacts = (): AuditFacts => ({
  goes: state.goes ?? {},
  watches: state.watches ?? {},
  replies: state.replies ?? {},
  holder: (key) => {
    if (key.startsWith('exec:')) {
      const r = state.execs[key.slice(5)]
      return r && { state: r.state }
    }
    const p = state.prs[key]
    return p && { state: p.job?.state ?? 'none', closed: !!p.closed }
  },
  running: (id) => ['running', 'queued'].includes(state.execs[id]?.state ?? '') || ops.get(id)?.state === 'running',
  sides: Object.values(state.execs)
    .filter((r) => r.role === 'side')
    .map((r) => ({ id: r.id, parent: r.parent, state: r.state })),
  // (only where the state is written: on a follower the planner is behind it on another machine)
  plans: fleet.elsewhere()
    ? []
    : Object.values(state.plans ?? {})
        .filter((p) => p.busy || p.challenge?.state === 'running')
        .map((p) => ({ id: p.id, title: p.title, working: planWorking(p.id) })),
  asked: fleet.elsewhere()
    ? []
    : Object.values(state.plans ?? {}).map((p) => ({
        id: p.id,
        title: p.title,
        questions: (p.asks ?? []).map((a) => a.q),
      })),
  // (only on the machine that may write the state: elsewhere a run's process is on another machine's side)
  runs: fleet.mayWrite() ? bareRuns() : [],
  records: fleet.mayWrite() ? looseRecords() : [],
  unhelped: !fleet.mayWrite()
    ? []
    : Object.values(state.execs).filter(
        (r) =>
          r.helpers?.length &&
          r.state === 'done' &&
          driveOf(r.ids[0]) === r &&
          Date.now() - Date.parse(r.endedAt ?? '') > 120_000 &&
          !state.goes?.[`exec:${r.id}`] &&
          !Object.values(state.execs).some((x) => x.helps && x.parent === `exec:${r.id}`),
      ),
  trouble: troubleNow(),
  // per branch, not per whole Work: each of your open PRs with its tickets' runs and its stack's run. Tickets of one
  // stack built at the same time, each by its own run on its own branch, are one Work with several runs by design.
  // Only what is really running: a queued run has no session at work yet (a PR run queued behind its ticket's or its
  // stack's is held, which is the rule working)
  works: Object.values(state.prs)
    .filter((p) => p.mine && !p.closed && p.job?.state === 'running')
    .map((p) => {
      const sr = stackRunOf(p)
      return [...branchRuns(p.id), ...(sr ? [asRun(`exec:${sr.id}`, `pr:${p.id}`, sr, true)] : [])].filter(
        (r) => r.state === 'running',
      )
    }),
})
// a go two minutes old at least: one just pressed is still starting its steps
export const auditFind = () =>
  audit(auditFacts()).filter(
    (f) => f.fix?.kind !== 'fail-step' || Date.now() - Date.parse(state.goes![f.fix.go].at) > 120_000,
  )
export async function auditTick() {
  let changed = false
  for (const f of auditFind()) {
    if (f.fix?.kind === 'resume-plan') {
      resumeCut(f.fix.plan) // (it says so in the plan's own conversation, and saves)
      console.log(`audit: ${f.what}; run again`)
      continue
    }
    if (f.fix?.kind === 'ask-once') {
      const p = state.plans![f.fix.plan]
      p.asks = askedOnce(p.asks!)
      changed = true
      console.log(`audit: ${f.what}; asked once`)
      continue
    }
    if (f.fix?.kind === 'end-record') {
      endLoose(f.fix.record) // (nothing of the work changed: no line in its feed)
      console.log(`audit: ${f.what}; closed`)
      continue
    }
    const where = f.key.startsWith('exec:') ? f.key : `pr:${f.key}`
    // what can't be put right stays true at every check: said once (a week), not every five minutes
    if (!f.fix && !once(`audit:${f.rule}:${f.key}:${f.what}`, 7 * 86_400_000)) continue
    if (f.fix?.kind === 'fail-step') {
      const st = state.goes![f.fix.go].steps.find((x) => x.i === (f.fix as { step: number }).step)
      if (st) {
        st.state = 'failed'
        st.note = 'what ran it is gone (a restart, or it was stopped): run it again'
        changed = true
      }
    } else if (f.fix?.kind === 'end-watch') {
      const w = state.watches?.[f.fix.watch]
      if (w) {
        await endWatch(w)
        changed = true
      }
    } else if (f.fix?.kind === 'cancel-run') {
      cancelExec(f.fix.run)
      changed = true
    } else if (f.fix?.kind === 'drop-helpers') {
      delete state.execs[f.fix.run]?.helpers
      changed = true
    } else if (f.fix?.kind === 'pick-up' && !(await pickUpBare(f.fix.run))) continue // it ended meanwhile, or its process is back
    note(where, {
      at: new Date().toISOString(),
      kind: f.fix ? 'event' : 'error',
      text: `Concierge's own check: ${f.what}${f.fix ? '. Put right' : ''}`,
    })
  }
  if (changed) {
    save()
    bus.emit('change')
  }
}
// Publish: from the bottom of the stack up to the first PR that isn't ready, land their fixes (one push) and then post each
// ready one's drafted replies. A PR above keeps working meanwhile: its side branch lands with a later Publish
export const publishing = new Set<string>() // stacks landing now: a second Publish (yours or the automatic one) waits for it
/** Land the ready PRs from the bottom up to the first one that isn't, then post their drafted replies. */
// ready: replies drafted, to post. landable too: one whose replies are out (or that had none) but whose fixes still sit on
// its side branch: they must land, or a reply says "fixed" over code the PR doesn't have
export const posting = new Set<string>() // PRs whose drafted replies Concierge is posting now (publishStack)
/** The drafted replies of these PRs, posted by Concierge: paced, one PR after another, each saved as it lands. The one poster (replies.ts). */
export async function postHeld(held: Pr[]) {
  for (const m of held) {
    try {
      const r = await postReplies(state.replies!, m, ghSend, undefined, undefined, (path) => gh(path), save)
      note(`pr:${m.id}`, {
        at: new Date().toISOString(),
        kind: r.failed ? 'error' : 'event',
        text: `Concierge posted ${r.posted} drafted repl${r.posted === 1 ? 'y' : 'ies'}${r.failed ? `; ${r.failed} failed (their drafts say why)` : ''}`,
      })
    } finally {
      posting.delete(m.id)
      save()
      bus.emit('change')
    }
  }
}
export async function publishStack(p: Pr): Promise<{ landing: number[]; posting: number[] } | { error: string }> {
  const key = driveKey(p)
  if (heldOnCopy())
    return {
      error:
        'This machine runs on an older copy of its state and asks the others for the newest: try again in a moment',
    }
  if (publishing.has(key)) return { error: 'The stack is publishing already' }
  publishing.add(key) // a land being planned: its locks are taken the moment it starts (landStack), this covers the look before
  const { plan } = planOf(p)
  if (!plan.land) {
    publishing.delete(key)
    return {
      error: plan.landing.length
        ? 'The stack is landing already'
        : 'Nothing is ready to publish yet: the PRs at the bottom are still working or wait on you',
    }
  }
  const upTo = plan.land.ids.map((id) => state.prs[id]),
    ready = plan.land.post.map((id) => state.prs[id])
  const began = new Date().toISOString()
  void landStack(upTo)
    .then((op) => {
      if (op.state !== 'done') return
      // a fix that couldn't go on (the PR changed under it) was left out, so the push never waited: its PR's agent redoes
      // it on the PR as it is now, and the next Publish lands that
      // all to the stack's pass, in one message (one engine): each PR's own agent was woken before, a run per PR
      const left = upTo.flatMap((m) =>
        Object.values(state.fixes ?? {})
          .filter((f) => f.pr === m.id && f.state === 'failed' && (f.endedAt ?? '') >= began)
          .map(
            (f) => `- #${m.number} (${m.head}): ${f.subjects.join('; ').slice(0, 200)}: ${f.why ?? "it doesn't apply"}`,
          ),
      )
      if (left.length && treeChain(upTo[0]).length > 1)
        void driveStack(
          upTo[0],
          `Publish left out these fixes: redo each on its PR as it is now (\`wt=$(concierge-wt origin/<branch>)\`, the same change, commit, \`concierge-wt submit --done "$wt"\`), or skip one whose change is already there. Don't push.\n${left.join('\n')}`,
          `Concierge: ${left.length} fix${left.length === 1 ? '' : 'es'} Publish left out`,
        )
      else if (left.length)
        sendReply(
          upTo[0],
          `Publish left out your fix: ${left[0].slice(2)}. Redo it on the PR as it is now: \`wt=$(concierge-wt origin/${upTo[0].head})\`, make the same change there, commit, then \`concierge-wt submit --done "$wt"\`. Don't push.`,
        )
      // once per head: a Publish again over the same commit posts nothing again (its replies went the first time)
      // drafted replies Concierge holds: posted by it, paced, one PR after another (no agent woken to post them)
      const held = upTo.filter((m) => draftsFor(state.replies, m.id).length)
      // while they post, those PRs read as landing (planOf), never as still ready: the count drops once, not one by one
      for (const m of held) posting.add(m.id)
      bus.emit('change')
      void postHeld(held)
      // no agent is woken to post: what a stack publishes is the ledger (fixes, drafts), nothing else. One woken per PR
      // found nothing to post, a run each, minutes and tokens for nothing
      // and, ticked on the stack, who hasn't approved is asked to look again now that the fixes are on the branch
      if (state.rerequest?.[key])
        for (const m of upTo)
          void rerequestReviews(m).catch((e: Error) =>
            note(`pr:${m.id}`, {
              at: new Date().toISOString(),
              kind: 'error',
              text: `Couldn't ask the reviewers again: ${e.message}`,
            }),
          )
      save()
      bus.emit('change')
    })
    .finally(() => publishing.delete(key))
  // what it really posts: the held drafts of every PR it lands (not only the ones that read ready)
  return {
    landing: upTo.map((m) => m.number),
    posting: [
      ...new Set([...ready, ...upTo.filter((m) => draftsFor(state.replies, m.id).length)].map((m) => m.number)),
    ],
  }
}
/**
 * Publishing is on and a run you started by talking ended with fixes marked or replies drafted: Publish them now, by the
 * same path as your click (publish.ts publishWhenDone). Anything that stops it (a red gate, a conflict, the switch
 * turned off meanwhile) leaves it ready to publish, with the reason in the feed, as a click would.
 */
export function autoPublish(p: Pr, key: string, run: { done: boolean; byYou: boolean; clicked?: boolean }) {
  const ids = () => (p.stack && p.stack.length > 1 ? p.stack.map((s) => `${s.repo}#${s.number}`) : [p.id])
  publishWhenDone({ mine: !!p.mine && !p.closed, ...run }, key, {
    repo: p.repo,
    once: (k) => once(k, 6 * 3600_000),
    ready: () =>
      !p.closed && ids().some((id) => pendingFor(state.fixes, id).length || draftsFor(state.replies, id).length),
    publish: () =>
      publishStack(p).then(
        (r) =>
          note(`pr:${p.id}`, {
            at: new Date().toISOString(),
            kind: 'error' in r ? 'error' : 'event',
            text:
              'error' in r
                ? `Publishing is on, but this stays ready to publish: ${r.error}`
                : `Published by Concierge because publishing is on${r.landing.length ? `: landing ${r.landing.map((n) => `#${n}`).join(', ')}` : ''}${r.posting.length ? `, posting the replies on ${r.posting.map((n) => `#${n}`).join(', ')}` : ''}`,
          }),
        (e: Error) =>
          note(`pr:${p.id}`, {
            at: new Date().toISOString(),
            kind: 'error',
            text: `Publishing is on, but this stays ready to publish: ${e.message}`,
          }),
      ),
  })
}
// Fix CI: a stack's red PRs go to its one pass in one message (a failure inherited from below is fixed once, where it
// starts); a single PR's to its own agent. Either way the fix is a marked commit, so the PR turns ready to publish and
// stays so across syncs; the red it took is noted (its signature, ci.ts), so the same red isn't offered again
export async function fixCi(
  p: Pr,
  ids?: string[],
): Promise<{ status: 200 | 400 | 409; body: Record<string, unknown> }> {
  const stacked = treeChain(p).length > 1
  const chain = stacked
    ? treeChain(p)
        .map((x) => state.prs[`${x.repo}#${x.number}`])
        .filter((x): x is Pr => !!x && !x.closed && !!x.mine)
    : [p]
  const reds = chain.filter((x) => (!ids || ids.includes(x.id)) && ciRed(x))
  if (!reds.length)
    return {
      status: 400,
      body: { error: 'No red CI to fix: its checks pass, still run, or a fix of this red already ran' },
    }
  const was = reds.map((x) => [x, x.ciFixedFor, x.ciFixAt] as const)
  const at = new Date().toISOString()
  for (const x of reds) {
    x.ciFixedFor = x.ci!.sig
    x.ciFixAt = at
  }
  save()
  const r = stacked
    ? await driveStack(
        chain[0],
        ciAsk(
          p.repo,
          reds.map((x, i) => ({
            number: x.number,
            head: x.head,
            failing: x.ci?.failing,
            again: was[i][1] === x.ci?.sig,
          })),
          true,
        ),
        `Concierge: CI fails on ${reds.length === 1 ? `#${reds[0].number}` : `${reds.length} PRs`}`,
      )
    : await runAction(p, 'fix-ci', 'this').then(
        (b) => ({ status: 200 as const, body: b as unknown as Record<string, unknown> }),
        (e: Error) => ({ status: 400 as const, body: { error: e.message } }),
      )
  if (r.status !== 200) {
    for (const [x, f, a] of was) {
      x.ciFixedFor = f
      x.ciFixAt = a
    }
    save()
  } // it didn't start: the red is still yours
  bus.emit('change')
  return { status: r.status, body: { ...r.body, prs: reds.map((x) => x.number) } }
}
// what a ticket's lens was written from: its PRs' heads (none: the ticket alone)
export const ticketVersion = (t: { prs: { repo: string; number: number }[] }) =>
  t.prs.map((x) => state.prs[`${x.repo}#${x.number}`]?.headSha.slice(0, 7) ?? x.number).join(',') || 'ticket'
/** Every PR of the tree `p` sits in, as refs, each after the one it is built on (PRs built on the same one are one stack). */
export function treeChain(p: Pr): StackRef[] {
  const tree = treeOf(p)
  return perPass('treeChain', tree, () => {
    const open = perPass('openByTree', '', () =>
      groupBy(
        Object.values(state.prs).filter((x) => !x.closed),
        treeOf,
      ),
    )
    return chainOf(open.get(tree) ?? [])
  })
}
const treeOf = (p: Pr) => `${p.repo}#${p.stack?.[0].number ?? p.number}`
function chainOf(tree: Pr[]): StackRef[] {
  const refs = new Map<number, StackRef>()
  for (const x of tree) for (const r of x.stack ?? []) if (!refs.has(r.number)) refs.set(r.number, r)
  const byHead = new Map([...refs.values()].map((r) => [r.head, r])),
    out: StackRef[] = [],
    seen = new Set<number>()
  const walk = (r: StackRef) => {
    if (seen.has(r.number)) return
    seen.add(r.number)
    out.push(r)
    for (const k of [...refs.values()].filter((x) => x.base === r.head).sort((a, b) => a.number - b.number)) walk(k)
  }
  for (const r of [...refs.values()].filter((x) => !byHead.has(x.base)).sort((a, b) => a.number - b.number)) walk(r)
  for (const r of refs.values()) walk(r)
  return out
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startSelfCheck() {
  setTimeout(() => void auditTick().catch((e) => console.error('audit:', e.message)), 90_000)
  every('audit', () => auditTick().catch((e) => console.error('audit:', e.message)), 5 * 60_000)
  // the code graphs follow the default branches (codeGraph.ts): a head a fetch moved is built, on every machine for itself
  every(
    'code graph',
    () => graphTick(() => stale('/codegraph')).catch((e) => console.error('code graph:', e.message)),
    3 * 60_000,
  )
  app.get('/audit', (c) => c.json({ findings: auditFind() }))
  setAlignGate(async (chain) => planOf(chain[0]).plan.alignable)
  busyNow.push(() => publishing.size + posting.size)
  // a stack's run you started (your words, Resolve, a Go): the same, for its stack
  bus.on('exec-finished', (run: ExecRun) => {
    // one that gave PRs to helpers isn't through: it is woken with what they did, and that run's end counts
    if (run.role !== 'stack' || run.helpers?.length || fleet.elsewhere()) return
    const anchor = Object.values(state.prs).find((p) => p.mine && !p.closed && driveKey(p) === run.ids[0])
    if (anchor)
      autoPublish(anchor, `exec:${run.id}`, { done: run.state === 'done', byYou: !!run.byYou, clicked: !!run.publish })
  })
  app.post('/prs/:id/fix-ci', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    const { ids } = await c.req.json<{ ids?: string[] }>().catch(() => ({}) as { ids?: string[] })
    const r = await fixCi(p, ids)
    return c.json(r.body, r.status)
  })
  app.post('/stacks/publish', async (c) => {
    const { pr: id } = await c.req.json<{ pr?: string }>().catch(() => ({}) as { pr?: string })
    const p = id ? pr(id) : undefined
    if (!p) return c.json({ error: 'Unknown pull request' }, 400)
    const r = await publishStack(p)
    return 'error' in r ? c.json(r, 409) : c.json({ ok: true, ...r })
  })
  // publish by itself once every driven PR of the stack is ready (or has nothing left): your tick on the stack page
  app.post('/stacks/rerequest', async (c) => {
    const { pr: id, on } = await c.req
      .json<{ pr?: string; on?: boolean }>()
      .catch(() => ({}) as { pr?: string; on?: boolean })
    const p = id ? pr(id) : undefined
    if (!p) return c.json({ error: 'Unknown pull request' }, 400)
    state.rerequest ??= {}
    if (on) state.rerequest[driveKey(p)] = true
    else delete state.rerequest[driveKey(p)]
    save()
    bus.emit('change')
    return c.json({ ok: true })
  })
  // The PR overlay plus only the slice of the repo map it references.
  // pages showing something written are told when what it rests on moves (deps.ts)
  watchRests(stale, (f) => bus.on('change', f))
  source('pr-head', (id) => {
    const x = pr(id)
    return (
      x && {
        label: 'The pull request’s code',
        value: x.headSha.slice(0, 9),
        sig: sigOf(x.headSha),
        where: { url: x.url },
      }
    )
  })
  source('pr-text', (id) => {
    const x = pr(id)
    return x && { label: 'Its title and description', sig: sigOf([x.title, x.body ?? '']), where: { url: x.url } }
  })
  app.get('/prs/:id/explain', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    const overlay = loadOverlay(p)
    const all = loadNodes(p.repo)
    const paths = new Set(
      Object.entries(overlay?.facts.views ?? {}).flatMap(([d, v]) => [
        d,
        ...v.children.map((k) => k.drill ?? k.path),
        ...v.children.map((k) => k.path),
      ]),
    )
    const nodes = Object.fromEntries(
      [...paths]
        .filter((x) => all[x])
        .map((x) => [
          x,
          { summary: all[x].summary, responsibilities: all[x].responsibilities, businessRole: all[x].businessRole },
        ]),
    )
    return c.json({
      task: p.explain,
      overlay,
      skeleton: loadSkeleton(p.repo),
      nodes,
      // what it was written from, each as it stands now (deps.ts): one written before that was kept knows its head
      ...(await restsOn(
        overlay && (overlay.rests ?? { [`pr-head:${p.id}`]: sigOf(overlay.headSha) }),
        [],
        `/prs/${encodeURIComponent(p.id)}/explain`,
      )),
      base: { meta: loadBase(p.repo), waiting: !!p.explainAfterBase },
    })
  })
  // roles: the setups you joined, and who each skill belongs to (roles.ts)
  app.get('/roles', async (c) => {
    const names = [...new Set([...(await scanSkills()).map((x) => x.name), ...Object.keys(roles().skills)])]
    return c.json({ ...roles(), base: baseSlots(), owners: Object.fromEntries(names.map((n) => [n, ownerOf(n)])) })
  })
  app.post('/roles', async (c) => {
    try {
      return c.json(setRoles(await c.req.json()))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  app.post('/roles/skill', async (c) => {
    const { name, owner } = await c.req.json<{ name: string; owner: Owner }>()
    try {
      setOwner(String(name), owner)
      return c.json({ ok: true, owner: ownerOf(name) })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 403)
    }
  })
  // the plans routes: server/routes/plans.ts
  plansRoutes(app)
  // the Board's visuals: server/routes/boardVisuals.ts
  boardVisualsRoutes(app)
  // the read-only assistant: server/routes/assistant.ts
  assistantRoutes(app)
  conductorRoutes(app)
  // the plans' tickets, read from their trackers every ten minutes: how far each plan is, which waits for which
  // (plans.ts flowTick); only where the state is written (one machine of a fleet)
  every('plan flow', () => (fleet.elsewhere() ? undefined : flowTick().catch(() => {})), 10 * 60_000)
  // the product lens (Product and Design roles): kept per PR, written on request from what is already known
  const domainRead = async (key: string, sha: string) => {
    const d = await domainOf(key),
      why = await domainFailed(key, sha)
    return {
      domain: d ?? null,
      stale: !!d && d.headSha !== sha,
      writing: writingDomain(key),
      most: DOMAIN_MOST_USD,
      ...(why && { failed: why }),
    }
  }
  // (`auto`: the page asks because it was opened on it, not the person with its button)
  const askedBy = async (c: Context) => {
    const b = (await c.req.json().catch(() => ({}))) as { pr?: string; auto?: unknown } | null
    return { pr: b?.pr, auto: b?.auto === true }
  }
  const writeRecord = (key: string, sha: string, path: string, context: string) =>
    writeDomain(
      key,
      sha,
      context,
      (r) => {
        addSpend(r.costUsd, r.provider, r.tokens)
        save()
        bus.emit('health')
        stale(path)
      },
      (e) => {
        console.error(`domain ${key}: ${e.message}`)
        stale(path)
      },
    )
  app.get('/prs/:id/domain', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    return c.json({ ...(await domainRead(p.id, p.headSha)), explained: !!loadOverlay(p) })
  })
  app.post('/prs/:id/domain', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    const { auto } = await askedBy(c)
    if (!(await mayWrite(p.id, p.headSha, auto))) return c.json({ ok: true, writing: writingDomain(p.id) })
    const tickets =
      ticketsOf(p)
        .map((t) => `- ${t.id} ${t.title}\n${t.description.slice(0, 2000)}`)
        .join('\n') || '(none)'
    const context =
      `The change: "${p.title}" in ${p.repo}.\n\nIts description:\n${(p.body ?? '').slice(0, 4000) || '(none)'}\n\nThe tickets it names:\n${tickets}` +
      `\n\nWhat an engineer's explanation of it says:\n${await explainedOf(p.id)}`
    writeRecord(p.id, p.headSha, `/prs/${encodeURIComponent(p.id)}/domain`, context)
    return c.json({ ok: true, writing: true })
  })
  // a whole stack's product lens: one, written from all its PRs (the key is its bottom's: `stack:<repo>#<n>`)
  const stackOf = (id: string) => {
    const p = pr(id)
    if (!p) return undefined
    const line = p.stack && p.stack.length > 1 ? p.stack : [p]
    const ps = line.flatMap((s) => {
      const q = Object.values(state.prs).find((x) => x.repo === s.repo && x.number === s.number)
      return q ? [q] : []
    })
    return { key: `stack:${line[0].repo}#${line[0].number}`, ps, sha: ps.map((q) => q.headSha.slice(0, 12)).join('.') }
  }
  // each PR's changed files, for the board to say which part of the work each PR serves; read once per head commit
  const filesKept = new Map<string, string[]>()
  app.get('/stacks/files', async (c) => {
    const s = stackOf(c.req.query('pr') ?? '')
    if (!s) return c.json({ error: 'unknown PR' }, 404)
    const out = await Promise.all(
      s.ps.map(async (p) => {
        const k = `${p.id}@${p.headSha}`
        if (!filesKept.has(k)) {
          const fs = await gh<{ filename: string }[]>(`/repos/${p.repo}/pulls/${p.number}/files?per_page=100`).catch(
            () => undefined,
          )
          if (!fs) return { number: p.number, files: undefined }
          filesKept.set(
            k,
            fs.map((f) => f.filename),
          )
        }
        return { number: p.number, files: filesKept.get(k) }
      }),
    )
    return c.json(out)
  })
  app.get('/stacks/domain', async (c) => {
    const s = stackOf(c.req.query('pr') ?? '')
    if (!s) return c.json({ error: 'unknown PR' }, 404)
    return c.json(await domainRead(s.key, s.sha))
  })
  app.post('/stacks/domain', async (c) => {
    const { pr: of, auto } = await askedBy(c)
    const s = stackOf(of ?? '')
    if (!s) return c.json({ error: 'unknown PR' }, 404)
    if (!(await mayWrite(s.key, s.sha, auto))) return c.json({ ok: true, writing: writingDomain(s.key) })
    const parts = await Promise.all(
      s.ps.map(async (p, i) => {
        const tickets = ticketsOf(p)
          .map((t) => `- ${t.id} ${t.title}\n${t.description.slice(0, 1200)}`)
          .join('\n')
        return (
          `${i + 1}. "${p.title}" (#${p.number})\n${(p.body ?? '').slice(0, 2000) || '(no description)'}` +
          `${tickets ? `\nTickets:\n${tickets}` : ''}\nExplained:\n${(await explainedOf(p.id)).slice(0, 2500)}`
        )
      }),
    )
    const context = `A stack of ${s.ps.length} changes in ${s.ps[0]?.repo}, bottom first, read as one piece of work:\n\n${parts.join('\n\n')}`
    writeRecord(s.key, s.sha, '/stacks/domain', context)
    return c.json({ ok: true, writing: true })
  })
  app.get('/exec/tickets/:id/domain', async (c) => {
    const t = ticketViews().find((x) => x.id === c.req.param('id'))
    if (!t) return c.json({ error: 'No such ticket' }, 404)
    return c.json({
      ...(await domainRead(`ticket:${t.id}`, ticketVersion(t))),
      explained: t.prs.some((x) => {
        const p = state.prs[`${x.repo}#${x.number}`]
        return !!p && !!loadOverlay(p)
      }),
    })
  })
  app.post('/exec/tickets/:id/domain', async (c) => {
    const t = ticketViews().find((x) => x.id === c.req.param('id'))
    if (!t) return c.json({ error: 'No such ticket' }, 404)
    const { auto } = await askedBy(c)
    if (!(await mayWrite(`ticket:${t.id}`, ticketVersion(t), auto)))
      return c.json({ ok: true, writing: writingDomain(`ticket:${t.id}`) })
    const explained = await Promise.all(
      t.prs.map(async (x) => `#${x.number}: ${await explainedOf(`${x.repo}#${x.number}`)}`),
    )
    const context =
      `The change: the ticket ${t.id} "${t.title}".\n\nThe ticket:\n${t.description.slice(0, 5000) || '(no description)'}` +
      `\n\nIts pull requests, as an engineer's explanation describes them:\n${explained.join('\n\n') || '(none yet: read only the ticket)'}`
    writeRecord(`ticket:${t.id}`, ticketVersion(t), `/exec/tickets/${encodeURIComponent(t.id)}/domain`, context)
    return c.json({ ok: true, writing: true })
  })
  app.get('/prs/:id/turns', (c) => {
    const p = pr(c.req.param('id'))
    return c.json({ turns: (p && state.turns?.[p.id]?.list) ?? [] })
  })
  // the stack's tour: cached (and whether it still matches the stack), or written on request (about a cent)
  app.get('/prs/:id/stack-tour', (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
    return c.json({ tour: cachedStackTour(p.stack) ?? null, writing: writingStackTour(p.stack) })
  })
  app.post('/prs/:id/stack-tour', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
    return makeStackTour(p.stack).then(
      (t) => {
        addSpend(t.costUsd, t.provider, t.tokens)
        save()
        bus.emit('health')
        return c.json({ tour: t })
      },
      (e: Error) => c.json({ error: e.message }, 502),
    )
  })
  // across a stack: where its PRs disagree with each other (stackCheck.ts). A PR in no stack has nothing to compare
  app.get('/prs/:id/stack-check', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.stack) return c.json({ check: null, checking: false, direction: null })
    return c.json({
      check: (await cachedStackCheck(treeChain(p))) ?? null,
      checking: checkingStack(treeChain(p)),
      direction: directionOf(p) ?? null,
    })
  })
  app.post('/prs/:id/stack-check', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
    const chain = treeChain(p),
      had = directionOf(p)
    return checkStack(chain, had?.by === 'you' ? had.text : '').then(
      (t) => {
        addSpend(t.costUsd, t.provider, t.tokens)
        // the check's reading becomes the stack's direction unless you wrote one yourself: yours stands until you change it
        if (t.direction && had?.by !== 'you') setDirection(chain, t.direction, 'check')
        save()
        bus.emit('health')
        return c.json({ check: { ...t, stale: false }, direction: directionOf(p) ?? null })
      },
      (e: Error) => c.json({ error: e.message }, 400),
    )
  })
  // the stack's direction in your own words (none: it is dropped, and the next check writes one again)
  app.post('/prs/:id/stack-direction', async (c) => {
    const p = pr(c.req.param('id'))
    const { text, append } = await c.req.json<{ text?: string; append?: string }>()
    if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
    // append: what you just decided for the stack, kept on top of the direction it had, so no agent of it asks again
    const had = directionOf(p)?.text ?? ''
    const next =
      append !== undefined
        ? [
            had,
            ...String(append)
              .split('\n')
              .map((l) => l.trim())
              .filter((l) => l && !had.includes(l)),
          ]
            .filter(Boolean)
            .join('\n')
        : String(text ?? '')
    setDirection(treeChain(p), next, 'you')
    return c.json({ direction: directionOf(p) ?? null })
  })
  // what a stack's agents wait on, boiled down to a few decisions and steps (stackPlan.ts); `again`: read afresh
  app.post('/stacks/plan', async (c) => {
    const b = await c.req
      .json<{ items?: PlanItem[]; steer?: string; again?: boolean; pr?: string }>()
      .catch(() => ({}) as { items?: PlanItem[]; steer?: string; again?: boolean; pr?: string })
    const items = b.items
    if (
      !Array.isArray(items) ||
      items.length < 2 ||
      items.length > 200 ||
      items.some(
        (x) => typeof x?.id !== 'string' || typeof x.text !== 'string' || !['decide', 'do', 'publish'].includes(x.kind),
      )
    )
      return c.json({ error: 'items: the steps, each with an id, a kind and its text' }, 400)
    const of = b.pr ? pr(b.pr) : undefined
    return planStack(items, String(b.steer ?? '').slice(0, 4000), (of && directionOf(of)?.text) || '', !!b.again).then(
      ({ costUsd, provider, tokens, ...plan }) => {
        if (costUsd) {
          addSpend(costUsd, provider, tokens)
          save()
          bus.emit('health')
        }
        return c.json(plan)
      },
      (e: Error) => c.json({ error: e.message }, 502),
    )
  })
  app.get('/prs/:id/diff', async (c) => {
    const p = pr(c.req.param('id'))
    const path = c.req.query('path') ?? ''
    const o = p && loadOverlay(p)
    const repo = p && config.repos[p.repo]
    if (p && !checkedOut(p.repo))
      return c.json(
        {
          error: `${p.repo} isn't checked out on this machine: ${heldWhy(p.repo) ?? 'its diff is read where it is'}`,
          code: 'held',
        },
        409,
      )
    if (!o || !repo || !o.facts.changes.some((x) => x.path === path))
      return c.json({ error: 'not a file this PR changes' }, 404)
    const diff = await git(repo, 'diff', '--no-color', '-U3', o.baseSha, o.headSha, '--', path).catch(
      (e: Error) => `could not read the diff: ${e.message}`,
    )
    return c.json({
      diff: diff.length > 60_000 ? diff.slice(0, 60_000) + '\n… (cut: open it on GitHub for the rest)' : diff,
    })
  })
  // explain a stacked PR with everything below it: the missing or outdated ones first, bottom up (enqueueExplain orders it)
  app.post('/prs/:id/explain-stack', (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    enqueueExplain(p)
    return c.json({ ok: true })
  })
  app.post('/prs/:id/explain-follow', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    const { on } = await c.req.json<{ on?: boolean }>()
    p.explainFollow = on === true
    // switched on behind the latest commit: catch up now
    if (
      p.explainFollow &&
      p.explain &&
      p.explain.headSha !== p.headSha &&
      (p.explain.state === 'done' || p.explain.state === 'failed')
    )
      enqueueExplain(p)
    save()
    bus.emit('change')
    return c.json({ ok: true })
  })
  app.post('/prs/:id/explain', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    if (!config.repos[p.repo]) return c.json({ error: `no local checkout for ${p.repo} in config.json` }, 400)
    const {
      fresh,
      cancel: stop,
      afterBase,
    } = (await c.req.json().catch(() => ({}))) as { fresh?: boolean; cancel?: boolean; afterBase?: boolean }
    if (stop) {
      cancelExplain(p)
      p.explainAfterBase = false
      save()
      bus.emit('change')
    } else if (afterBase) explainAfterBase(p, true)
    else enqueueExplain(p, !!fresh)
    return c.json({ ok: true })
  })
}
