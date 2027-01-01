// --- a stack's next moves as one offer (stackOffer.ts): the same answer shape as a PR's /next, so the same card shows it
import { markNotWaiting } from '../judge.ts'
import { type Context } from 'hono'
import { brief as workBrief } from '../work.ts'
import { actionsFor, ops, runAction, type Scope } from '../actions.ts'
import { refreshOne } from '../github.ts'
import { execCommand, POST_REFUSED } from '../exec.ts'
import { haiku, stepHash, type NextSteps } from '../next.ts'
import { ROUTE_SCHEMA, routeInstruction, routePrompt, stackedPrompt, type RouteTo, type Routed } from '../handover.ts'
import { randomUUID } from 'node:crypto'
import { SUBAGENTS_RESUME, STOPPED, setStackHolds } from '../runner.ts'
import { tell, bus, cancel, note, enqueueExec, ticketBusy, enqueue } from '../runner.ts'
import { providerFor } from '../providers.ts'
import {
  build as stackBuild,
  movesOf as stackMoves,
  outdated as stackOutdated,
  plain as stackPlain,
  promptOf as stackPrompt,
  SCHEMA as STACK_SCHEMA,
  sigOf as stackSig,
  startable,
  SYSTEM as STACK_SYSTEM,
  type Combined,
  type Member as StackMember,
  type StackGo,
  type StackStep,
} from '../stackOffer.ts'
import type { Offered } from '../contract.ts'
import { repair } from '../worktree/fixes.ts'
import type { Now } from '../contract.ts'
import { withDirections, type Go } from '../moves.ts'
import { slot } from '../roles.ts'
import { config, heldOnCopy, save, state, type ExecRun, type Pr, addSpend } from '../store.ts'
import { sendHeld } from '../threads.ts'
import { cachedStackCheck, partOf } from '../stackCheck.ts'
import { directionOf } from '../stackDirection.ts'
import { shq } from '../shell.ts'
import { every } from '../every.ts'
import { stackContract, stackSkillLine } from '../stackSkill.ts'
import { bodyOf } from '../routes/validate.ts'
import { boardHint } from '../../shared/board.ts'
import { scoped, type Pick } from '../modelChoice.ts'
import { modelNote, pickOf } from '../routes/models.ts'
import { TicketWords, Words } from '../../shared/api.ts'
import { dropLeases, goWith, liveGo } from './alertsFeed.ts'
import { ASK, OWN_PR, type Offer, REPLY_NOTE, continueExec, stepsFor, stepsKnown } from './answers.ts'
import { tookDirection } from '../run/records.ts'
import { busyPr } from './drive.ts'
import {
  GONE,
  driverFor,
  driverKey,
  driverOffer,
  driverTag,
  factsChecked,
  goBody,
  isLive,
  liveFor,
  nextOf,
  prOffer,
  sentOn,
  shown,
  tellLive,
  turnOf,
} from './drivers.ts'
import { driveKey, driveOf, followUp, holdWords, replyPr } from './handoff.ts'
import { pr } from './scopeView.ts'
import { posting, treeChain } from './selfCheck.ts'
import { type TicketView, execBoard, ticketViews } from './ticketBoard.ts'
import { carriedTo } from './ticketHandover.ts'
import { logged, resume } from './webhookIntake.ts'
import { app, linkMentions, rememberSaid, workOfMember } from './works.ts'

export const stackRead = new Map<string, { sig: string; dirs: Offered[]; reading?: boolean }>()
export const stackMembers = (p: Pr) =>
  treeChain(p)
    .map((r) => state.prs[`${r.repo}#${r.number}`])
    .filter((x): x is Pr => !!x && !x.closed && !!x.mine && !x.dismissed)
/** Each PR's own offer as its page shows it (its driver's, when a ticket's or the stack's run drives it). */
export async function stackOffers(ps: Pr[]): Promise<StackMember[]> {
  // the stack's own agent offers too (a rebase of the whole stack, what it asks): read with the PRs' offers into the one
  // card, as "pr 0". It had a card and a Go of its own beside the combined one
  const sr = ps[0] && driveOf(driveKey(ps[0]))
  const own = sr
    ? await runOffer(sr, false).then(
        (o) => (o === ASK ? [] : (((o as Offer).steps?.directions ?? []) as Offered[])),
        () => [] as Offered[],
      )
    : []
  const mine: StackMember[] =
    sr && own.length
      ? [
          {
            pr: 0,
            id: `exec:${sr.id}`,
            title: "The stack's own agent (its steps are for the whole stack)",
            directions: own,
          },
        ]
      : []
  return [...mine, ...(await stackOffersOf(ps))]
}
export async function stackOffersOf(ps: Pr[]): Promise<StackMember[]> {
  return Promise.all(
    ps.map(async (m) => {
      const d = driverFor(m.id),
        o = await (d ? driverOffer(d, false) : prOffer(m, false)).catch(() => ASK)
      return {
        pr: m.number,
        id: m.id,
        title: m.title,
        directions: o === ASK ? [] : (((o as Offer).steps?.directions ?? []) as Offered[]),
      }
    }),
  )
}
export async function stackView(p: Pr) {
  const ps = stackMembers(p),
    key = `stack:${driveKey(p)}`,
    go = liveGo(key) as StackGo | undefined
  // read from the PRs as the app's own sync last brought them from GitHub: nothing is fetched here
  const members = await stackOffers(ps),
    sig = stackSig(members),
    had = stackRead.get(key)
  const offering = members.filter((m) => m.directions.length)
  // read together by the small model only when the PRs' offers changed, and only when there is something to arrange
  // (two PRs offering, or one with several ways); one PR with one way is shown as it is
  // the PRs' offers moved under the plan (GitHub changed, an agent answered): the plan stays, each step a PR no longer
  // offers marked outdated with why, while the model reads the new offers
  const fresh = stackPlain(members),
    old = stackOutdated(members, had?.dirs ?? fresh)
  let dirs = old.dirs.length ? old.dirs : fresh
  const arrange = offering.length > 1 || offering.some((m) => m.directions.length > 1)
  // (not while its plan runs: every step moves the PRs' offers, and the card shows the go, not a new plan)
  const underWay = !!go?.steps.some((x) => x.state === 'running' || x.state === 'held')
  if (had?.sig !== sig && !underWay) {
    stackRead.set(key, { sig, dirs: arrange ? dirs : fresh, reading: arrange })
    if (!arrange) dirs = fresh
    if (arrange)
      void haiku<Combined>(
        stackPrompt(members),
        STACK_SCHEMA,
        STACK_SYSTEM,
        0.05,
        'haiku',
        providerFor('small', p.repo),
      )
        .then(
          ({ out, costUsd, provider, tokens }) => {
            if (costUsd) addSpend(costUsd, provider, tokens)
            const built = stackBuild(members, out)
            if (stackRead.get(key)?.sig === sig) stackRead.set(key, { sig, dirs: built.length ? built : fresh })
          },
          () => {
            if (stackRead.get(key)?.sig === sig) stackRead.set(key, { sig, dirs: fresh })
          },
        )
        .finally(() => {
          save()
          bus.emit('change')
        })
  }
  const reading = !underWay && !!stackRead.get(key)?.reading
  const running = underWay,
    done = go?.steps.filter((x) => x.state === 'done').length ?? 0
  const working = ps.filter((m) => m.job?.state === 'running' || m.job?.state === 'queued')
  if (running) dirs = dirs.filter((d) => d.title === go!.dir)
  const now: Now = running
    ? {
        who: 'concierge',
        state: 'running',
        line: `Concierge runs the stack's plan: ${done} of ${go!.steps.length} steps done`,
        since: go!.at,
        stop: false,
        tone: 'run',
      }
    : reading
      ? {
          who: 'concierge',
          state: 'replanning',
          line: `Reading the next moves of ${offering.filter((m) => m.pr).length} PRs together`,
          stop: false,
          tone: 'run',
        }
      : dirs.length
        ? {
            who: 'you',
            state: 'ready',
            line: `Ready for you: ${dirs.length} ${dirs.length === 1 ? 'way' : 'ways'} forward`,
            tone: 'wait',
          }
        : working.length
          ? {
              who: 'agent',
              state: 'working',
              line: `${working.length === 1 ? `#${working[0].number}'s agent is` : `${working.length} agents are`} working`,
              stop: false,
              tone: 'run',
            }
          : { who: 'nobody', state: 'done', line: 'Nothing waits on you here', tone: 'ok' }
  const steps: NextSteps | null = dirs.length
    ? ({ steps: [], decisions: [], actions: [], for: 'stack', costUsd: 0, directions: dirs } as unknown as NextSteps)
    : null
  return {
    members,
    key,
    view: {
      steps,
      turn: stepHash(sig + dirs.map((d) => d.title + d.steps.map((m) => m.text).join()).join('|')),
      gone: old.gone,
      now,
      go,
      ...(reading && {
        replan: {
          state: 'running' as const,
          why: `reading the next moves of ${offering.filter((m) => m.pr).length} PRs together`,
        },
      }),
    },
  }
}
/**
 * A stack go, moved on: steps whose turn has come start (each PR's moves as one go on that PR, by the road a Go pressed
 * there takes; a step of the plan's own as words to the stack's agent), and a running step ends when every PR it went
 * to has nothing of it left running. One pass at a time; called on a Go and every few seconds while one runs.
 */
export let stackAdvancing = false
export async function stackAdvance() {
  // (on an older copy of the state, the newest asked for: what waits here may be done already)
  if (stackAdvancing || heldOnCopy()) return
  stackAdvancing = true
  try {
    for (const [key, raw] of Object.entries(state.goes ?? {})) {
      if (!key.startsWith('stack:')) continue
      const g = raw as unknown as StackGo,
        anchor = state.prs[g.anchor]
      if (!g.steps.some((x) => x.state === 'running' || x.state === 'held')) continue
      let changed = false
      // what runs: has it ended on every PR it went to?
      for (const st of g.steps.filter((x) => x.state === 'running')) {
        if (st.own) {
          if (!anchor || !ticketBusy(driveKey(anchor))) {
            st.state = 'done'
            changed = true
          }
          continue
        }
        const ends = Object.entries(st.went ?? {}).map(([k, id]) => {
          const pg = state.goes?.[k],
            p = state.prs[k],
            xr = k.startsWith('exec:') ? state.execs[k.slice(5)] : undefined,
            d = xr ? undefined : driverFor(p?.id ?? k)
          if (!pg || pg.id !== id) return 'done' // another go took its place there: no longer this step's
          // Publish found nothing of its own to push or post: the step before did it already (its agent pushed, or a
          // stack's one Publish took it along). Done, not a failure that takes the rest of the plan down with it
          const bad = pg.steps.find(
            (x) =>
              x.state === 'failed' &&
              !/nothing is ready|nothing to (publish|land)|run revise before publishing/i.test(x.note ?? ''),
          )
          if (bad) return bad.note ?? 'failed'
          if (pg.steps.some((x) => x.state === 'failed')) return 'done'
          const busy =
            pg.steps.some((x) => x.state === 'started' || x.state === 'running') ||
            Object.values(state.watches ?? {}).some((w) => w.key === k && w.group === pg.id) ||
            (d ? isLive(d) : false) ||
            xr?.state === 'running' ||
            xr?.state === 'queued' ||
            (p ? ops.get(p.id)?.state === 'running' || posting.has(p.id) : false)
          return busy ? 'busy' : 'done'
        })
        if (ends.includes('busy')) continue
        const why = ends.find((x) => x !== 'done')
        Object.assign(st, why ? { state: 'failed', note: String(why).slice(0, 300) } : { state: 'done' })
        changed = true
      }
      // (a failure runs down the whole chain at once: what waited on a step that just failed for that fails too)
      let { start, fail } = startable(g)
      while (fail.length) {
        for (const n of fail) {
          Object.assign(g.steps[n], { state: 'failed', note: 'not run: a step it comes after failed' })
          changed = true
        }
        ;({ start, fail } = startable(g))
      }
      // the plan's own steps go to the stack's agent in one message
      const own = start.filter((n) => g.steps[n].own)
      if (own.length) {
        const r = anchor
          ? await driveStack(anchor, own.map((n) => `- ${g.steps[n].text}`).join('\n')).catch((e: Error) => ({
              status: 400 as const,
              body: { error: e.message },
            }))
          : { status: 400 as const, body: { error: 'the stack is gone' } }
        for (const n of own)
          Object.assign(
            g.steps[n],
            r.status === 200
              ? { state: 'running' }
              : { state: 'failed', note: String(r.body.error ?? 'the stack agent could not start').slice(0, 300) },
          )
        changed = true
      }
      for (const n of start.filter((x) => !g.steps[x].own)) {
        const st = g.steps[n],
          by = new Map<string, NonNullable<typeof st.moves>[number]['m'][]>()
        // a rebase with a Publish still to come in the plan is made here and not pushed: pushing it moved every PR's head,
        // and the plan's other steps (made for the PRs as they were) no longer applied
        const hold = g.steps.some(
          (x, j) => j !== n && x.state === 'held' && x.moves?.some((y) => y.m.act === 'publish'),
        )
        for (const x of st.moves ?? [])
          by.set(x.pr, [
            ...(by.get(x.pr) ?? []),
            x.m.act === 'action' && x.m.action === 'smart-rebase' && hold ? { ...x.m, hold: true } : x.m,
          ])
        st.went = {}
        st.state = 'running'
        changed = true
        for (const [id, moves] of by) {
          if (id.startsWith('exec:')) {
            // the stack's own agent's step: a go on its run
            const run = state.execs[id.slice(5)]
            try {
              if (!run) throw new Error("the stack's run is gone")
              st.went[id] = (
                await goWith(
                  id,
                  run.repo,
                  undefined,
                  { title: g.dir, steps: moves.map((m) => ({ ...m, need: 'must' as const })) },
                  {},
                  {},
                  '',
                )
              ).id
            } catch (e) {
              Object.assign(st, { state: 'failed', note: (e as Error).message.slice(0, 300) })
              break
            }
            continue
          }
          const p = state.prs[id],
            d = p && driverFor(p.id)
          if (!p || !d) {
            Object.assign(st, { state: 'failed', note: `#${id.split('#')[1]} is no longer open` })
            break
          }
          const k = driverKey(d)
          try {
            st.went[k] = (
              await goWith(
                k,
                p.repo,
                d.kind === 'pr' ? d.p : undefined,
                { title: g.dir, steps: moves.map((m) => ({ ...m, need: 'must' as const })) },
                {},
                {},
                '',
              )
            ).id
          } catch (e) {
            const why = (e as Error).message
            // a stack publishes as one: the step before is still pushing (wait for it), or it took this step's part with it
            if (/(landing|publishing) already/i.test(why)) Object.assign(st, { state: 'held', went: undefined })
            else if (/nothing is ready|nothing to (publish|land)/i.test(why)) continue
            else Object.assign(st, { state: 'failed', note: why.slice(0, 300) })
            break
          }
        }
      }
      if (changed) {
        save()
        bus.emit('change')
      }
    }
  } finally {
    stackAdvancing = false
  }
}
export const AUTO_GO_ON = 'Go on: the last run ended before it finished'
export async function driveStack(
  p: Pr,
  text?: string,
  said?: string,
): Promise<{ status: 200 | 400 | 409; body: Record<string, unknown> }> {
  const res = (body: Record<string, unknown>, status: 200 | 400 | 409 = 200) => ({ body, status })
  const key = driveKey(p)
  // a run going: your words steer it (between its steps; a queued one reads them as it starts), never refused. It is
  // told which PRs have their own agent working right now, so it leaves those to them instead of doing the work twice
  if (ticketBusy(key)) {
    const words = String(text ?? '')
        .trim()
        .slice(0, 12_000),
      r = driveOf(key)
    if (!words || !r)
      return res({ error: 'The stack already has a run going: it reads new words once it ends', code: 'busy' }, 409)
    rememberSaid(`pr:${p.id}`, words)
    const busyPrs = treeChain(p)
      .map((x) => state.prs[`${x.repo}#${x.number}`])
      .filter((x): x is Pr => !!x && busyPr(x))
      .map((x) => `#${x.number}`)
    const msg = `${words}\n\n(Sent while you run. ${busyPrs.length ? `PRs whose own agent is working right now: ${busyPrs.join(', ')}. Don't redo what they are doing, and don't push to their branches until they end: fold this in for the others, and for those say what you left them.` : 'No PR agent in the stack is working right now.'} Finish what you are in the middle of first, then take this in.)`
    if (r.state === 'queued') {
      holdWords(r, `exec:${r.id}`, msg)
      return res({ ok: true, sent: 'queued' })
    }
    const sent = tell(`exec:${r.id}`, msg, continueExec(r))
    if (sent !== 'idle') return res({ ok: true, sent, busy: busyPrs })
  }
  if (text?.trim()) rememberSaid(`pr:${p.id}`, text)
  const chain = treeChain(p),
    dir = directionOf(p)?.text,
    check = await cachedStackCheck(chain)
  // the same click brings what the old process left onto this one: cut patches rebuilt (a failed one waits for Publish
  // again), "nothing new" no longer parks a PR (the pass covers each waiting comment instead), and the prompt asks for
  // the replies earlier runs drafted but never posted, into deck-replies
  const ids = new Set(chain.map((s) => `${s.repo}#${s.number}`))
  for (const f of Object.values(state.fixes ?? {}).filter(
    (x) => ids.has(x.pr) && (x.state === 'pending' || x.state === 'failed'),
  ))
    await repair(config.repos[p.repo], f).catch(() => false)
  for (const id of ids) if (state.prs[id]?.settledIds) delete state.prs[id].settledIds
  save()
  const lines = chain.map((s, i) => {
    const t = state.prs[`${s.repo}#${s.number}`]
    return `${i + 1}. #${s.number} "${s.title}" branch ${t?.head ?? '?'} into ${s.base}${t?.mine ? '' : " (not the person's: never change it)"}`
  })
  const parts = chain.map((s, i) => partOf(s, i, state.prs[`${s.repo}#${s.number}`]).text)
  const turns = chain.flatMap((s) => {
    const t = state.prs[`${s.repo}#${s.number}`]
    const sent = t?.mine
      ? sendHeld((state.threads ??= {}), t.id, (n) => t.threads?.find((y) => y.thread === n)?.path)
      : undefined
    return sent ? [sent.text] : []
  })
  if (turns.length) save()
  const words = String(text ?? '')
    .trim()
    .slice(0, 12_000)
  const prompt = [
    `${await stackSkillLine()}\n\nThe stack in ${p.repo}, bottom first:\n${lines.join('\n')}`,
    dir && `The direction the stack follows:\n${dir}`,
    words && `What the person says now (their answers and steer; it wins over the PRs' own notes):\n${words}`,
    driveOf(key)?.summary &&
      `The last stack run ended with this (continue from its worktree and branches; don't redo what it did):\n${driveOf(key)!.summary!.slice(-6000)}`,
    // stopped before it ended: this run goes on in its session (enqueueExec resumes the stack's last one), so it picks up its helpers
    driveOf(key) &&
      STOPPED.has(driveOf(key)!.state) &&
      `Your last run on this stack was stopped before it finished; this is the same conversation. ${SUBAGENTS_RESUME}`,
    helpersOf(p).length &&
      `Helpers are at work on ${helpersOf(p)
        .map((r) => `#${r.helps}`)
        .join(', ')} right now: leave those PRs to them, you are told when they are through.`,
    check?.issues.length
      ? `The agreement check found (it may be out of date: verify against the branches):\n${check.issues.map((x) => `- ${x.title} (${x.prs.map((n) => `#${n}`).join(', ')}): ${x.why} Fix: ${x.fix}`).join('\n')}`
      : '',
    `What each PR's own agent last found and left open:\n${parts.join('\n\n')}`,
    // the person's held turns on the review threads of every PR of the stack, together: one turn can move a thread of
    // another PR, and two threads that ask for opposite things are one choice (threads.ts)
    turns.length && turns.join('\n\n'),
    // the Work's memory: what was said and decided on any of its parts (tickets included) holds for the whole stack
    (() => {
      const { w, members } = workOfMember(`pr:${p.id}`)
      return workBrief(w, members, `pr:${p.id}`).trim()
    })(),
    // what Concierge reads the run by and lands its work with; how to work the stack is the skill's (stackSkill.ts)
    stackContract(),
  ]
    .filter(Boolean)
    .join('\n\n')
  const run = enqueueExec([key], p.repo, false, {
    label: 'Resolve stack',
    prompt,
    said: said ?? (words || 'Resolve the stack'),
    role: 'stack',
    ...(said === undefined && { byYou: true }),
  })
  return run
    ? res({ ok: true, run: { id: run.id, state: run.state } })
    : res({ error: 'Could not start the stack run' }, 400)
}
/**
 * Your words on a PR that is merged or closed: there is no branch to change any more, so they are new work that follows
 * it, from the latest of its base on a new branch, opened as a new PR (which Concierge then tracks like any of yours).
 * Before, they were queued and then cancelled with the closed PR's other runs, with nothing said.
 */
export const followUpNote = (p: Pr) =>
  `\n\n(Sent from Concierge about ${p.mine ? 'my' : 'a'} pull request ${p.url}: "${p.title}". It is ${p.merged ? `merged into ${p.base}` : 'closed without being merged'}, so its branch is done: ` +
  `this is new work that follows it. Read #${p.number} with gh for what it did. Start from the latest ${p.base} on a new branch (a short name for this work), ` +
  `do it there, and open a new pull request into ${p.base} whose description says it follows #${p.number}. Don't change #${p.number} or its branch. ` +
  'If what I asked needs a decision from me first, ask me before you change anything. Push and open the PR only once the work is done and checked.)'
// the stack's own run, while it works or waits to: the one driver of its PRs (CLAUDE.md "One driver per stack")
export const stackRunOf = (p: Pr) => {
  if (!p.mine || (p.stack?.length ?? 0) < 2) return
  const r = driveOf(driveKey(p))
  return r && (r.state === 'running' || r.state === 'queued') ? r : undefined
}
/** The helpers of this PR's stack at work: its agent ended its turn, and is woken when they are through. */
export const helpersOf = (p: Pr) =>
  Object.values(state.execs).filter(
    (r) =>
      r.helps &&
      r.repo === p.repo &&
      (r.state === 'running' || r.state === 'queued') &&
      (p.stack ?? []).some((s) => s.number === r.helps),
  )
const helperOf = (p: Pr) => helpersOf(p).find((r) => r.helps === p.number)
/** A run of this PR's Work (its ticket's) that is at work or waits to, when the PR's own job is not the one driving. */
export const workRunOf = (p: Pr) => {
  const d = p.mine ? liveFor(p.id) : undefined
  return d?.kind === 'run' ? d.run : undefined
}
/** Words to a PR's agent. `said` is what the feed shows as sent (your own words); `msg` is the whole prompt, which may carry
 *  more for the agent (where it came from, steps handed over to it): it is not shown as if you had written it. */
export function sendReply(p: Pr, msg: string, said = msg): string | undefined {
  // a stack its own agent drives now: words for one of its PRs go to that agent, not to a run of the PR's own (unless
  // one is already going: it is never stopped, it reads them between steps)
  // the same for the ticket's run while it works (its branch is this PR's): no PR run is started beside it
  const sr = !p.closed && p.job?.state !== 'running' ? (stackRunOf(p) ?? helperOf(p) ?? workRunOf(p)) : undefined
  if (sr) {
    rememberSaid(`pr:${p.id}`, msg)
    const about = `About #${p.number} (${p.head}), from the person: ${msg}`
    if (sr.state === 'queued') {
      holdWords(sr, `exec:${sr.id}`, about)
      return 'queued'
    }
    const sent = tell(`exec:${sr.id}`, about, continueExec(sr))
    if (sent !== 'idle') return sent
  }
  // helpers are on other PRs of its stack: its agent takes these words now, or it and a run of this PR's own would
  // both be on it once that agent is woken
  const drive = !p.closed && p.job?.state !== 'running' && helpersOf(p).length ? driveOf(driveKey(p)) : undefined
  if (drive) {
    const about = `About #${p.number} (${p.head}), from the person: ${msg}\n\n(Your helpers are still at work on ${helpersOf(
      p,
    )
      .map((r) => `#${r.helps}`)
      .join(', ')}: leave those PRs to them, you are told when they are through.)`
    if (resumeRun(drive, drive.ids, about, { label: 'Your reply', said })) {
      rememberSaid(`pr:${p.id}`, msg)
      return 'started'
    }
  }
  if (p.closed) {
    // what tickets handed over to it left open was about this PR (its builds, its merge): done with it, not carried on
    carriedTo(p, true)
    if (p.job?.state === 'running') {
      const sent = tell(p.id, msg, (t) => followUp(p, t))
      if (sent !== 'idle') return sent
    }
    if (p.job?.state === 'queued') {
      holdWords(p.job, p.id, msg)
      return 'queued'
    }
    followUp(p, msg)
    return 'started'
  }
  msg += carriedTo(p) // what a ticket that handed over to this PR left open, once
  // no run has worked on it yet: your words start one
  if (!p.job?.sessionId) {
    enqueue(
      p,
      'reply',
      `${msg}\n\n(Sent from Concierge about ${p.mine ? 'my' : 'a'} pull request ${p.url}: "${p.title}", branch ${p.head} into ${p.base}. ` +
        'Read it with gh and the checkout here before acting. ' +
        OWN_PR +
        'Push, post or submit only if I said so above.)',
      said,
    )
    return 'started'
  }
  // a running agent is never stopped: it reads your words between steps, or gets them the moment it ends
  if (p.job.state === 'running') {
    const sent = tell(p.id, msg, (t) => enqueue(p, 'reply', t + REPLY_NOTE, t))
    if (sent !== 'idle') return sent
  }
  // not started yet: your words wait with it, and it reads them the moment it starts
  if (p.job.state === 'queued') {
    holdWords(p.job, p.id, msg)
    return 'queued'
  }
  enqueue(p, 'reply', msg + REPLY_NOTE, said)
  return 'started'
}
export async function runOffer(run: ExecRun | undefined, pay: boolean): Promise<Offer | typeof ASK> {
  // (a run whose PR's agent has taken over is no longer the Work's driver: the pages read that agent's offer through
  // driverFor, so nothing here turns this run's steps into handovers any more)
  const n = pay ? await stepsFor(run, `exec:${run?.id}`) : await stepsKnown(run, `exec:${run?.id}`)
  if (n === ASK) return ASK
  const out = factsChecked(withDirections(n), run?.prs[0]?.repo)
  return shown({ steps: out ?? null, turn: turnOf(run, out) }, { run })
}
export const runNext = (pay: boolean) => (c: Context) => {
  const run = state.execs[c.req.param('run') ?? ''] as ExecRun | undefined
  return nextOf(c, run && `exec:${run.id}`, `/exec/${run?.id}/next`, () => runOffer(run, pay), pay)
}
/** Your words to a ticket's (or a stack's) run, as its own box sends them: told while it works, else its session goes on with them. */
export function replyRun(run: ExecRun, msg: string, said = msg): { status: 200 | 400; body: Record<string, unknown> } {
  const res = (body: Record<string, unknown>, status: 200 | 400 = 200) => ({ body, status })
  // still at it: a running one reads your words between steps; a queued one, the moment it starts
  if (run.state === 'queued') {
    holdWords(run, `exec:${run.id}`, msg)
    return res({ ok: true, sent: 'queued' })
  }
  if (run.state === 'running') {
    const sent = tell(`exec:${run.id}`, msg, continueExec(run))
    if (sent !== 'idle') return res({ ok: true, sent })
  }
  // a ticket of this run that another run works on now: your words reach that run between its steps, and this one
  // leaves it alone, instead of the whole reply being refused
  const busy = run.ids.filter(ticketBusy),
    free = run.ids.filter((id) => !busy.includes(id))
  for (const id of busy) {
    const other = Object.values(state.execs).find(
      (r) => (r.state === 'running' || r.state === 'queued') && r.ids.includes(id),
    )
    if (other)
      tell(
        `exec:${other.id}`,
        `My answer, given on an earlier run that also held ${id} (what concerns ${id} is yours):\n${msg}`,
        continueExec(other),
      )
  }
  if (!free.length) return res({ ok: true, passedTo: busy })
  const elsewhere = busy.length
    ? `\n\n(${busy.join(', ')} ${busy.length === 1 ? 'is' : 'are'} being worked on by another run right now, which got this answer too: leave ${busy.length === 1 ? 'it' : 'them'} alone here.)`
    : ''
  const next = resumeRun(run, free, msg + elsewhere + REPLY_NOTE, { label: 'Your reply', said })
  return next ? res({ run: next, passedTo: busy }) : res({ error: 'Could not resume the session' }, 400)
}
/** A run's session goes on with a message, as a new run of its tickets: a reply of yours, or a re-plan (replanTick). */
export const resumeRun = (run: ExecRun, ids: string[], prompt: string, o: { label: string; said?: string }) =>
  enqueueExec(ids, run.repo, false, {
    ...o,
    prompt,
    resume: run.sessionId,
    costBefore: (run.costBefore ?? 0) + (run.costUsd ?? 0),
    batch: run.batch,
    helps: run.helps,
    role: run.role, // a reply to a prep or a stacked ticket still moves its batch on
  })

/** The rule, then (for an open PR it doesn't settle) a small model reading the words against the PR's scope. */
export function routeFor(t: TicketView, text: string): Promise<Routed> {
  const h = t.handed!,
    p = state.prs[h.mainId]
  const pr = {
    number: h.main,
    state: h.mainState,
    approved: p?.reviewDecision === 'APPROVED',
    agent: !!p?.mine && !!config.repos[p.repo],
  }
  return routeInstruction(
    text,
    pr,
    p &&
      (() =>
        haiku<{ route: 'same' | 'new'; why: string }>(
          routePrompt({
            ticket: `${t.id} "${t.title}"`,
            text,
            pr: { number: p.number, title: p.title, body: p.body, said: p.job?.summary ?? p.lastSaid?.summary },
          }),
          ROUTE_SCHEMA,
          'You decide which pull request new work belongs in. Return only the structured output.',
        ).then(({ out, costUsd, provider, tokens }) => {
          addSpend(costUsd, provider, tokens)
          save()
          return out
        })),
  )
}
/** Words on a handed ticket, where routing sent them: its PR's agent (as a handover), or a new run for a PR on top. */
export async function sendHanded(t: TicketView, msg: string, r: Routed): Promise<{ sent?: string; run?: ExecRun }> {
  const h = t.handed!,
    p = state.prs[h.mainId],
    feed = `exec:${h.run}`,
    at = new Date().toISOString()
  if (r.to === 'pr') {
    if (h.mainState !== 'open')
      throw new Error(`#${h.main} is ${h.mainState}: it can't take more. Start a new PR instead.`)
    if (!p || !p.mine || !config.repos[p.repo])
      throw new Error(
        `#${h.main} isn't one of your PRs tracked here, so no agent of yours works on it. Start a new PR instead, or open it in Review.`,
      )
    rememberSaid(`ticket:${t.id}`, msg)
    // the same way one PR's agent hands work to another's (/prs/:id/reply): a handover the PR's feed shows as one
    const sent = sendReply(
      p,
      `Handed over from ticket ${t.id} ("${t.title}"): it handed over to this PR, so its new work comes to you. Do this here, on this PR:\n\n${msg}`,
      msg, // (the feed shows what you said, not the wrapper)
    )
    // (your words show once: in the PR's feed, where its agent reads them; here they are named in the event)
    note(feed, {
      at,
      kind: 'event',
      text: `Sent to #${h.main}'s agent (${r.why}): “${msg.replace(/\s+/g, ' ').slice(0, 140)}”`,
    })
    bus.emit('exec')
    return { sent }
  }
  const below = p ?? { number: h.main, url: h.to.find((x) => x.number === h.main)?.url ?? '', head: '', base: '' }
  const prompt = stackedPrompt({
    ticket: t.id,
    title: t.title,
    url: t.url,
    text: msg,
    command: slot('exec') ? execCommand(slot('exec'), [t.id]) : undefined,
    pr: {
      number: below.number,
      url: below.url,
      head: below.head || `#${below.number}'s branch`,
      base: below.base || 'the default branch',
      merged: h.mainState !== 'open',
    },
  })
  const run = enqueueExec([t.id], t.repo!, false, {
    label: h.mainState === 'open' ? `New PR on #${h.main}` : `New PR after #${h.main}`,
    prompt,
    said: msg,
    byYou: true,
  })
  if (!run) throw new Error('Could not start the run for the new PR')
  rememberSaid(`ticket:${t.id}`, msg)
  note(feed, {
    at,
    kind: 'event',
    text: `${h.mainState === 'open' ? `A new PR stacked on #${h.main}` : `A new PR (#${h.main} is ${h.mainState})`} is being built for this (${r.why}).`,
  })
  return { run }
}

// The PR list, worked out once for every open page and sent as patches: each page gets the whole list when it
// connects, then only the PRs that changed and the ones that went. Recomputed after a change (several in a row make
// one) and every 4s (crit's state lives on disk, with nothing to say it changed).

/**
 * Your words to a ticket's agent, as POST /exec/tickets/:id/steer sends them (the front desk sends through here too,
 * app/frontDesk.ts). The ticket has a repository (the route checks). `to`: where words on a handed ticket go, picked by hand.
 */
export async function sayTicket(
  t: TicketView,
  msg: string,
  o: { to?: RouteTo; pick?: Pick; board?: unknown } = {},
): Promise<{ body: Record<string, unknown>; status: 200 | 400 | 409 }> {
  type Res = { body: Record<string, unknown>; status: 200 | 400 | 409 }
  const res = (body: Record<string, unknown>, status: 200 | 400 | 409 = 200): Res => ({ body, status })
  const repo = t.repo!,
    to = o.to
  const go = async (): Promise<Res> => {
    const asked = msg + boardHint(o.board, msg) // what the agent reads: with the Board's note when said there (shared/board.ts)
    // handed over to its PR: the words go to that PR's agent, or to a new PR stacked on it (handover.ts)
    if (t.handed && !ticketBusy(t.id)) {
      const r =
        to === 'pr' || to === 'stack'
          ? { to, pr: t.handed.main, why: 'you picked it', by: 'rule' as const }
          : await routeFor(t, msg)
      return sendHanded(t, msg, r).then(
        (x) => res({ ok: true, routed: r, ...x }),
        (e: Error) => res({ error: e.message }, 400),
      )
    }
    if (ticketBusy(t.id) && t.run) {
      // a parked ticket still lives in its run: your words go there
      const run = state.execs[t.run.id]
      // queued, not started: your direction waits with it, and it reads it the moment it starts
      if (run?.state === 'queued') {
        holdWords(run, `exec:${run.id}`, asked)
        return res({ ok: true, sent: 'queued' })
      }
      const sent = run ? tell(`exec:${run.id}`, asked, continueExec(run)) : 'idle'
      if (sent !== 'idle') return res({ ok: true, sent })
      for (let i = 0; i < 40 && ticketBusy(t.id); i++) await new Promise((r) => setTimeout(r, 250))
      if (ticketBusy(t.id)) return res({ error: 'The agent is busy; try again in a moment', code: 'busy' }, 409)
    }
    // its PR's agent is at work (the same branch): it is told, and no run of the ticket is started beside it
    const live = liveFor(`ticket:${t.id}`)
    if (live) {
      const sent = tellLive(
        live,
        `${asked}\n\n(Said on ${t.id} "${t.title}", the ticket this work is for: one piece of work, which you are at work on.)`,
      )
      if (sent !== 'idle') {
        rememberSaid(`ticket:${t.id}`, msg)
        if (t.run) sentOn(`exec:${t.run.id}`, msg, live)
        return res({ ok: true, sent, driver: driverTag(live) })
      }
    }
    const pr = t.pr ?? t.run?.prs[0]
    // the ticket's session (sessionOf, inside enqueueExec) already knows the ticket; a fresh one is told where the work is
    const where = `${t.id} "${t.title}" (${t.url})${pr ? `; its PR is ${pr.url}${t.branch ? ` on branch ${t.branch}` : ''}` : ''}`
    const prompt =
      `Direction from the ticket owner for ${where}:\n\n${asked}\n\nApply it to the existing implementation: work on the ticket's branch the way your exec command does (worktree, checks), ` +
      `then update the PR (follow the repo's rules for amending or adding commits, and never rewrite history others built on). End with what changed.`
    const run = enqueueExec([t.id], repo, false, { label: 'Your direction', prompt, said: msg, byYou: true })
    return run ? res({ run }) : res({ error: 'Could not start the run' }, 400)
  }
  const { out, used } = await scoped(o.pick, go)
  // what it answered, and whether the run it started took the pick
  return { body: { ...out.body, ...modelNote(o.pick, used) }, status: out.status }
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startStackMoves() {
  app.get('/stacks/:id/next', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'Unknown pull request' }, 404)
    return c.json((await stackView(p)).view)
  })
  /** Go with one of the stack's directions: each step runs its PR steps on their own PRs, in the order the plan gives. */
  app.post('/stacks/:id/go', async (c) => {
    const p = pr(c.req.param('id')),
      b = await goBody(c)
    if (!p) return c.json({ error: 'Unknown pull request' }, 404)
    const { members, key, view } = await stackView(p)
    const want = (b.direction as { title?: string } | undefined)?.title
    const d = view.steps?.directions?.find((x) => x.title === want) as
      (Omit<Offered, 'steps'> & { steps: StackStep[] }) | undefined
    if (!d || b.turn !== view.turn || view.go?.steps.some((x) => x.state === 'running' || x.state === 'held'))
      return c.json({ error: GONE, ...view }, 409)
    const kept = d.steps.map((m, i) => ({ m, i })).filter(({ m, i }) => m.need === 'must' || (b.ticked?.[i] ?? true))
    const at = new Map(kept.map(({ i }, n) => [i, n]))
    const g: StackGo = {
      id: randomUUID().slice(0, 8),
      dir: d.title,
      at: new Date().toISOString(),
      anchor: p.id,
      results: [],
      steps: kept.map(({ m, i }) => {
        const moves = stackMoves(members, m.from)
        return {
          i,
          act: m.act,
          text: m.text,
          state: 'held' as const,
          waits: (m.waits ?? []).map((j) => at.get(j)).filter((j): j is number => j !== undefined),
          moves,
          own: !moves.length,
        }
      }),
    }
    const sr = stackRunOf(p)
    if (sr) tookDirection(`exec:${sr.id}`, d.title, g.at)
    ;(state.goes ??= {})[key] = g as unknown as Go
    note(`pr:${p.id}`, {
      at: g.at,
      kind: 'event',
      text: `You chose for the stack: ${d.title} (${g.steps.length} step${g.steps.length === 1 ? '' : 's'}).`,
    })
    save()
    bus.emit('change')
    void stackAdvance()
    return c.json({ go: liveGo(key) })
  })
  every('stack advance', () => stackAdvance().catch(() => {}), 5000)

  app.post('/stacks/drive', async (c) => {
    const b = await c.req
      .json<{ pr?: string; text?: string; push?: boolean }>()
      .catch(() => ({}) as { pr?: string; text?: string; push?: boolean })
    const p = b.pr ? pr(b.pr) : undefined
    if (!p || !config.repos[p.repo])
      return c.json({ error: 'Unknown pull request, or no local checkout for its repository' }, 400)
    const r = await driveStack(p, b.text)
    return c.json(r.body, r.status)
  })
  // ponytail: once, for states saved before POST_REFUSED: a reply GitHub refused isn't a failed check
  for (const p of Object.values(state.prs))
    if (p.byStack?.state === 'check-failed' && POST_REFUSED.test(p.byStack.note ?? '')) p.byStack.state = 'checked'
  // (a queued PR run waits for the ticket's run only while that one is really running: two queued ones never hold each other)
  setStackHolds((p) =>
    p && stackRunOf(p)
      ? `the stack's agent is working this stack: your words for #${p.number} went to it, and this run waits until it ends`
      : p && p.job?.state === 'queued' && workRunOf(p)?.state === 'running'
        ? `its ticket's run is working on this branch: this run waits until it ends`
        : undefined,
  )
  app.get('/exec/:run/next', runNext(false))
  app.post('/exec/:run/next', runNext(true))
  app.post('/exec/:run/reply', async (c) => {
    const run = state.execs[c.req.param('run')]
    const b = await bodyOf(c, Words)
    if (!b.ok) return b.res
    const { text } = b.body
    const msg = typeof text === 'string' ? text.trim().slice(0, 6000) : ''
    if (!run) return c.json({ error: 'Unknown run' }, 404)
    if (!msg) return c.json({ error: 'Pick something or write your answer' }, 400)
    const chosen = await pickOf(c, b.body.model, 'exec', run.repo) // a model picked by hand (Advanced), checked before anything is touched
    if (!chosen.ok) return chosen.res
    for (const id of run.ids)
      if (execBoard.tickets.some((t) => t.id === id)) {
        rememberSaid(`ticket:${id}`, msg)
        linkMentions(`ticket:${id}`, msg, run.repo)
        break
      }
    // one place for words: its Work's driver. A ticket whose PR's agent has taken over is not refused any more ("handed
    // over", a 409): its words go to that agent, and an older run's to the ticket's newest
    const self = `exec:${run.id}`,
      d = driverFor(self) ?? { kind: 'run' as const, run }
    if (driverKey(d) !== self) sentOn(self, msg, d)
    const hint = boardHint(b.body.board, msg) // said on the Board (shared/board.ts)
    const { out, used } = await scoped(chosen.pick, () => {
      if (d.kind === 'pr')
        return {
          body: {
            ...replyPr(
              d.p,
              msg,
              `\n\n(Said on ${run.ids.join(', ')}, the ticket this pull request is for: one piece of work, which you drive.)${hint}`,
            ),
            driver: driverTag(d, self),
          } as Record<string, unknown>,
          status: 200 as 200 | 400,
        }
      const r = replyRun(d.run, msg + hint, msg)
      return { body: { ...r.body, driver: driverTag(d, self) }, status: r.status }
    })
    return c.json({ ...out.body, ...modelNote(chosen.pick, used) }, out.status)
  })
  // where words on a handed ticket would go, before they are sent: shown with a one-click override (handover.ts)
  app.post('/exec/tickets/:id/route', async (c) => {
    const t = ticketViews().find((x) => x.id === c.req.param('id'))
    const { text } = (await c.req.json().catch(() => ({}))) as { text?: string }
    if (!t?.handed) return c.json({ error: `${c.req.param('id')} isn't handed over to a PR` }, 404)
    return c.json(await routeFor(t, typeof text === 'string' ? text.trim().slice(0, 6000) : ''))
  })
  // Steer a ticket from the dock whatever state it is in: a running agent is stopped first, then the ticket's one
  // session continues with your direction; a ticket never run here gets a run told where its work lives.
  app.post('/exec/tickets/:id/steer', async (c) => {
    const t = ticketViews().find((x) => x.id === c.req.param('id'))
    const b = await bodyOf(c, TicketWords)
    if (!b.ok) return b.res
    const { text } = b.body,
      to = b.body.to as RouteTo | undefined
    const msg = typeof text === 'string' ? text.trim().slice(0, 6000) : ''
    if (!t) return c.json({ error: 'Unknown ticket' }, 404)
    if (!msg) return c.json({ error: 'Write your direction first' }, 400)
    if (!t.repo) return c.json({ error: `No repository mapped for ${t.team}` }, 400)
    const chosen = await pickOf(c, b.body.model, 'exec', t.repo) // a model picked by hand (Advanced), checked before anything is touched
    if (!chosen.ok) return chosen.res
    const { body, status } = await sayTicket(t, msg, { to, pick: chosen.pick, board: b.body.board })
    return c.json(body, status)
  })

  // crit stopped (crashed, rebooted, Finish with nothing open…): reattach the same session on the same port
  app.post('/prs/:id/crit-restart', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    // the same tracked path as Tools → Restart crit, so it shows in Activity
    return runAction(p, 'crit-restart', 'this').then(
      () => c.json({ ok: true }),
      (e: Error) => c.json({ error: e.message }, 409),
    )
  })

  // the tools menu: what can be done to this PR, its stack, or all of them, and running one
  // put a failed tool run away (its story stays in Activity)
  // what waits on you needs no answer (a status note, "holding approval until…"): it stops waiting, without a run
  app.post('/prs/:id/read', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    // these comments, by id, need no answer (a new one there counts again); the time still covers review bodies
    markNotWaiting(p.waitingIds ?? [])
    p.readAt = new Date().toISOString()
    logged(p.id, 'Marked what waited on you as needing no answer')
    save()
    await refreshOne(p.id).catch((e) => console.error('refresh', p.id, e.message))
    bus.emit('change')
    return c.json({ ok: true })
  })
  app.post('/prs/:id/op/dismiss', (c) => {
    ops.delete(decodeURIComponent(c.req.param('id')))
    bus.emit('change')
    return c.json({ ok: true })
  })
  app.get('/prs/:id/actions', (c) => {
    const p = pr(c.req.param('id'))
    return p ? c.json(actionsFor(p)) : c.json({ error: 'unknown PR' }, 404)
  })
  app.post('/prs/:id/actions', async (c) => {
    const p = pr(c.req.param('id'))
    const { action, scope, hold } = await c.req.json<{ action: string; scope: Scope; hold?: boolean }>()
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    return runAction(p, action, scope, [], !!hold).then(
      (r) => c.json(r),
      (e: Error) => c.json({ error: e.message }, 400),
    )
  })

  app.post('/prs/:id/cancel', (c) => {
    const p = pr(c.req.param('id'))
    if (p) {
      cancel(p)
      void dropLeases(p.id)
      logged(p.id, 'You cancelled the run')
    }
    return c.json({ ok: true })
  })
  app.post('/prs/:id/dismiss', (c) => {
    const p = pr(c.req.param('id'))
    if (p) {
      cancel(p)
      p.dismissed = true
      logged(p.id, 'Dismissed until it is requested again')
      save()
      bus.emit('change')
    }
    return c.json({ ok: true })
  })
  app.post('/prs/:id/resume-terminal', (c) => {
    const p = pr(c.req.param('id'))
    const repoPath = p && config.repos[p.repo]
    if (!p?.job || !repoPath) return c.json({ error: 'no session to resume' }, 400)
    // each value is one quoted word of the command (shell.ts): whatever a path holds, the shell runs none of it
    const out = resume(c, `cd ${shq(repoPath)} && claude --resume ${shq(p.job.sessionId)}`)
    if (out.opened) logged(p.id, `Session opened in your terminal (claude --resume ${p.job.sessionId.slice(0, 8)}…)`)
    return c.json(out)
  })
}
