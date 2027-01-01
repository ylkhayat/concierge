// --- Drive: each PR of a stack you mark goes on to ready-to-publish by itself. Whenever one is idle (one still running when
import { driveStepOf, gitStep } from '../side.ts'
import { planStack as pipelinePlan, type Member } from '../pipeline.ts'
import { ops } from '../actions.ts'
import { stepHash } from '../next.ts'
import { fleet } from '../fleet.ts'
import { tell, bus, note, ticketBusy, byItself, enqueue } from '../runner.ts'
import { onePass } from '../onePass.ts'
import { pendingFor } from '../worktree/fixes.ts'
import { REPLIES_NOTE, draftsFor } from '../replies.ts'
import { save, state, type Pr, heldRebase, timed } from '../store.ts'
import { every } from '../every.ts'
import { continueExec } from './answers.ts'
import { type PrView, baseViews } from './core.ts'
import { answered, driveKey, holdWords } from './handoff.ts'
import { posting, publishing, treeChain } from './selfCheck.ts'
import { driveStack, helpersOf, sendReply, stackRunOf } from './stackMoves.ts'

// you clicked included: it gets its turn as it ends), it gets its next step: a revise (which in a stack fixes in the same
// run), a fix round for what it classed as fix, a retry after a failure. It stops where only you can go on: a decision it
// asks, comments it found nothing to do about, ready (fixes committed, replies drafted). No PR waits for another: each
// works on its own side branch, and Publish lands them and posts the replies. DRIVE_RUNS a PR at most between your words
export const DRIVE_RUNS = 4
export const DRIVE_FIX = `Apply the fixes for the threads you classed as fix and commit them, then hand them to Publish (\`concierge-wt submit\` in the worktree that has them; never push: Publish pushes the stack together), and draft a reply on every open thread in your final message. Do not post replies or comments on GitHub: those wait for Publish. ${REPLIES_NOTE}`
export const busyPr = (p: Pr) =>
  p.job?.state === 'running' || p.job?.state === 'queued' || ops.get(p.id)?.state === 'running'
// a decision still open, as the page shows it (prNext): not one the stack agent already took up, nor one handed over
export const asksYou = (p: Pr) =>
  !answered(p) &&
  !!p.job?.next?.steps?.some(
    (x) => x.kind === 'decide' && x.blocking && !(p.handoffs ?? []).some((h) => stepHash(h.text) === stepHash(x.text)),
  )
export const driveStep = (p: Pr, v: PrView) =>
  driveStepOf({
    busy: busyPr(p),
    next: v.flow.next,
    asks: asksYou(p),
    runs: state.driven?.[p.id]?.runs ?? 0,
    cap: DRIVE_RUNS,
    stale: !!state.driven?.[p.id] && (p.job?.queuedAt ?? '') < state.driven[p.id].at,
    sideOnly:
      v.flow.next === 'answer' &&
      !!p.stack &&
      p.stack.length > 1 &&
      !!p.job?.next?.steps?.length &&
      p.job.next.steps.every((x) => gitStep(x.text)),
  })
/** What holds a PR now: its agent (running or queued), or a tool run on it (a land holds every PR it covers). */
export const lockOf = (p: Pr): string | undefined =>
  p.job?.state === 'running' || p.job?.state === 'queued'
    ? 'agent'
    : ops.get(p.id)?.state === 'running'
      ? ops.get(p.id)!.action
      : undefined
/** A stack's members as the pipeline reads them, from the sync's stack, and its plan (pipeline.ts). */
export function planOf(p: Pr, byId: Map<string, PrView> = new Map(baseViews().map((v) => [v.id, v]))) {
  const tree = treeChain(p)
    .map((x) => state.prs[`${x.repo}#${x.number}`])
    .filter((x): x is Pr => !!x && !x.closed)
  // the PRs below merged, so its stack is gone ([]): it is a chain of one, or Publish found nothing to land (#5869, 4 fixes waiting)
  const chain = tree.length || p.closed ? tree : [p]
  const members: Member[] = chain.map((x) => {
    const v = byId.get(x.id),
      op = ops.get(x.id)
    return {
      id: x.id,
      number: x.number,
      mine: !!x.mine,
      driven: !!state.driven?.[x.id],
      lock: lockOf(x) ?? (posting.has(x.id) ? 'publish' : undefined),
      step: v ? driveStep(x, v) : 'busy',
      fixes: pendingFor(state.fixes, x.id).length > 0 || draftsFor(state.replies, x.id).length > 0 || !!heldRebase(x),
      behind: !!x.behindBase,
      landFailed:
        (op?.action === 'publish' || op?.action === 'smart-rebase') && op.state === 'failed' && !op.interrupted,
    }
  })
  return { chain, plan: pipelinePlan(members) }
}
export const toldStack = new Set<string>() // `${stack run}:${pr}:${step}` its agent was told about (driveTick)
/** Every 10s, each stack Drive moves or that publishes by itself: start what its plan says may start now. Nothing else decides. */
export const driveTick = () => timed('drive tick', startWhatMay)
function startWhatMay() {
  if (fleet.elsewhere()) return
  // Drive (every PR pushed on to ready by itself) is gone: the stack's card offers the moves and you press Go. A PR
  // still marked from before is let go, so nothing starts by itself
  if (state.driven && Object.keys(state.driven).length) {
    state.driven = {}
    save('driven')
  }
  const dv = (state.driven ??= {})
  let moved = false
  for (const id of Object.keys(dv))
    if (!state.prs[id] || state.prs[id].closed) {
      delete dv[id]
      moved = true
    }
  const open = Object.values(state.prs).filter((x) => !x.closed)
  if (state.autoPublish) {
    delete state.autoPublish
    moved = true
  } // the old "publish by itself" switch, removed
  const heads = onePass(() => {
    const by = new Map<string, Pr>()
    for (const x of open) if (dv[x.id]) by.set(driveKey(x), x)
    for (const x of open) if (!by.has(driveKey(x)) && stackRunOf(x)) by.set(driveKey(x), x) // a stack its agent runs: told what its PRs still need
    return by
  })
  if (!heads.size) {
    if (moved) {
      save()
      bus.emit('change')
    }
    return
  }
  const byId = new Map(baseViews().map((v) => [v.id, v]))
  for (const [, head] of heads) {
    const sr = stackRunOf(head)
    const { plan } = planOf(head, byId)
    // the stack's own agent drives it now: no PR's run starts beside it; each PR with steps to go is told to it once
    if (sr) {
      // a Publish of it under way (landing, or its replies still posting): told once that ends. Told during it, the
      // agent drafted the very replies being posted, and the next Publish posted them a second time
      if (publishing.has(driveKey(head)) || Object.keys(plan.lanes).some((id) => posting.has(id))) continue
      for (const [id, lane] of Object.entries(plan.lanes)) {
        const p = state.prs[id]
        if (lane !== 'todo' || !p?.mine) continue
        const v = byId.get(id),
          step = v ? driveStep(p, v) : 'revise',
          k = `${sr.id}:${id}:${step}`
        if (toldStack.has(k)) continue
        toldStack.add(k)
        const need =
          step === 'fix'
            ? 'review comments waiting for fixes and replies'
            : step === 'push'
              ? 'fix commits to mark for Publish'
              : 'review threads to answer and fix'
        const words = `From Concierge: #${p.number} (${p.head}) also has ${need}. Take it in this run, with a helper of its own, side by side with the rest, and mark its fixes for Publish.`
        if (sr.state === 'queued') holdWords(sr, `exec:${sr.id}`, words)
        else tell(`exec:${sr.id}`, words, continueExec(sr))
        note(`pr:${p.id}`, {
          at: new Date().toISOString(),
          kind: 'event',
          text: `The stack's agent was told #${p.number} has ${need}: it takes it in its run`,
        })
      }
      continue
    }
    // a stack: one engine, its pass. PR runs beside it wrote a state of their own that the pass's then overwrote, and
    // asked to push or post, which they can't (CLAUDE.md "One pass"). Single PRs keep their own runs below
    if (treeChain(head).length > 1) {
      if (helpersOf(head).length) continue // its agent is woken when they are through: no second one beside them
      if (plan.start.length && !ticketBusy(driveKey(head))) {
        for (const { id } of plan.start) dv[id].runs++ // the cap (side.ts driveStepOf) ends it if the pass changes nothing
        void driveStack(
          head,
          undefined,
          `Drive: one pass for ${plan.start.length} PR${plan.start.length === 1 ? '' : 's'} with work left`,
        )
        moved = true
      }
      continue
    }
    for (const { id, step } of plan.start) {
      const p = state.prs[id],
        d = dv[id]
      byItself(() => {
        if (step === 'revise') enqueue(p, 'revise')
        else if (step === 'fix') sendReply(p, DRIVE_FIX)
        else
          sendReply(
            p,
            `Don't push: a stack is pushed together, by Publish. Hand your fix commits to it (\`concierge-wt submit\` in the worktree that has them), then carry on to ready.`,
          )
      })
      d.runs++
      moved = true
    }
  }
  if (moved) {
    save()
    bus.emit('change')
  }
}
// the pipeline runs on events: any change (a run ended, a sync brought a comment or a merge, a land finished) re-plans
// within a second, a burst of changes as one pass. The tick sends a change only when it starts something, so the pass
// after finds nothing new and stops. Once a minute too, for what changes without an event
export let tickSoon: NodeJS.Timeout | undefined

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startDrive() {
  bus.on('change', () => {
    tickSoon ??= setTimeout(() => {
      tickSoon = undefined
      driveTick()
    }, 1000)
  })
  every('stack drive', driveTick, 60_000)
}
