// --- a ticket hands over to its PRs (handover.ts): from then on their agents own its next steps ---------------
import { followRemote } from '../actions.ts'
import { runOwns, refreshOne } from '../github.ts'
import { type Ticket } from '../linear.ts'
import { withoutCiWatch } from '../next.ts'
import { carryNote, handoverDue, mainOf, type PrRef, type TicketHandover } from '../handover.ts'
import { alertAs } from '../alerts.ts'
import { gistOf } from '../../shared/alerts.ts'
import { bus, note, ticketBusy, enqueueExplain, explainAfterBase, mapping } from '../runner.ts'
import { draftsFor } from '../replies.ts'
import { whenMissingChanges } from '../setup.ts'
import { isFollowUp, save, state, type Job, type Pr } from '../store.ts'
import { withGrant } from '../publish.ts'
import { JOB, agentOf, askDetail, asks, prTarget, refusedNote, settleGo, ticketTarget } from './alertsFeed.ts'
import { ASK, stepsFor } from './answers.ts'
import { prOffer } from './drivers.ts'
import { autoPublish, postHeld, posting } from './selfCheck.ts'
import { execBoard, latestRun, prsOf } from './ticketBoard.ts'
import { carryOf } from '../handover.ts'
import { dropTicketCache } from './ticketBoard.ts'

export const prKey = (p: PrRef) => `${p.repo}#${p.number}`
export const prStateOf = (p: PrRef): 'open' | 'merged' | 'closed' => {
  const s = state.prs[prKey(p)],
    h = execBoard.health[prKey(p)]
  return s?.merged || h?.merged || h?.state === 'MERGED'
    ? 'merged'
    : s?.closed || h?.state === 'CLOSED'
      ? 'closed'
      : 'open'
}
export const isOpen = (p: PrRef) => prStateOf(p) === 'open'
export const refsOf = (h: Pick<TicketHandover, 'to'>) =>
  `${h.to.map((p) => `#${p.number}`).join(' → ')}${h.to.length > 1 ? ' (its stack)' : ''}`
/** Hand the ticket over when its run produced its PRs (handoverDue says when); true when the record changed. */
export function settleHandover(t: Ticket, quiet = false) {
  const run = latestRun(t.id)
  if (run?.ids.some((id) => id.startsWith('STACK-'))) return false
  const was = state.handed?.[t.id]
  // open only when known to be (tracked, or on the board): a PR Concierge knows nothing of is never handed to
  const known = (p: PrRef) => !!(state.prs[prKey(p)] || execBoard.health[prKey(p)])
  if (was && !was.to.some(known)) {
    delete state.handed![t.id]
    return true
  } // handed to PRs Concierge knows nothing of (a run's mere mention): taken back
  const prs = prsOf(t, run).map((p) => ({
    repo: p.repo,
    number: p.number,
    open: known(p) && isOpen(p),
    agentAt: state.prs[prKey(p)]?.job?.queuedAt,
  }))
  const steps = run ? withoutCiWatch(run.next)?.steps : undefined
  const due = handoverDue({ run: run && { ...run, outcome: run.outcomes[t.id]?.outcome }, prs, steps, was })
  if (!due) return false
  const fresh = was?.run !== due.run
  // what the ticket left open goes to the PR's agent once: what it already lists, or was handed already, aside
  const main = state.prs[prKey(mainOf(due, isOpen)!)]
  const theirs = [...(main?.job?.next?.steps ?? []).map((x) => x.text), ...(main?.handoffs ?? []).map((x) => x.text)]
  // (handed already, only its PRs changed: due is the record as it was, with them)
  const carry = fresh
    ? [...new Set([...(was && !was.carriedAt ? (was.carry ?? []) : []), ...carryOf(steps, theirs)])]
    : []
  const h: TicketHandover = fresh ? { ...due, ...(carry.length > 0 && { carry }) } : (due as TicketHandover)
  ;(state.handed ??= {})[t.id] = h
  // (no run of its own: no feed to note it in, and nothing new to tell)
  if (fresh && run) {
    // none of them open (merged, closed): no agent there owns anything, and new words here start a new PR
    const over = !h.to.some(isOpen)
    const text = over
      ? `Handed over to ${refsOf(h)}: ${h.to.every((p) => prStateOf(p) === 'merged') ? 'merged' : 'no longer open'}, so nothing waits there. New words on this ticket start a new pull request.`
      : `Handed over to ${refsOf(h)}${h.why === 'pr-agent' ? ': its agent has worked on it since' : ''}. Its agent owns the next steps from here; this ticket's are no longer offered.${carry.length ? ` ${carry.length} step${carry.length === 1 ? '' : 's'} left open here go${carry.length === 1 ? 'es' : ''} to it with the next word it gets.` : ''}`
    // said once in a run's feed: one ticket's page showed the same line six times in a row
    if (run.handedSaid?.includes(text)) return true
    run.handedSaid = [...(run.handedSaid ?? []), text].slice(-8)
    note(`exec:${run.id}`, { at: h.at, kind: 'event', text })
    // news only when it is: the first pass after an update hands over every older shipped ticket, quietly
    if (!quiet && Date.now() - Date.parse(run.endedAt ?? run.queuedAt) < 6 * 3600_000)
      alertAs(ticketTarget(t.id), {
        action: 'handed-over',
        tone: 'info',
        source: { kind: 'agent', name: run.label ?? 'Ship' },
        detail: `to ${refsOf(h)}`,
        text: `Handed over to ${refsOf(h)}: its agent owns the next steps`,
      })
  }
  return true
}
export function settleHandovers(ids?: string[], quiet = false) {
  let changed = false
  for (const t of execBoard.tickets)
    if ((!ids || ids.includes(t.id)) && !ticketBusy(t.id)) changed = settleHandover(t, quiet) || changed
  if (changed) {
    save()
    dropTicketCache()
    bus.emit('exec')
  }
}
export let settleSoon: ReturnType<typeof setTimeout> | undefined
export const settleLater = () => {
  settleSoon ??= setTimeout(() => {
    settleSoon = undefined
    settleHandovers()
  }, 2000)
}
/**
 * The steps a handed ticket left open, for this PR's agent: added to the next word it gets, once. Only the PR the
 * ticket's words go to (the top of its open stack) carries them.
 */
export function carriedTo(p: Pr, drop = false) {
  // several tickets that handed over the same steps (a stack of them, onto one PR) are said once, naming them all:
  // before, each ticket's copy went in its own paragraph, sixteen times over
  const same = new Map<string, { ids: string[]; lines: string[] }>()
  const now = new Date().toISOString()
  for (const [id, h] of Object.entries(state.handed ?? {})) {
    const m = h.carry?.length && !h.carriedAt ? mainOf(h, isOpen) : undefined
    if (!m || prKey(m) !== p.id) continue
    h.carriedAt = now
    if (drop) {
      note(`exec:${h.run}`, {
        at: now,
        kind: 'event',
        text: `#${p.number} is ${p.merged ? 'merged' : 'closed'}: the steps left open here were about it, and are done with it.`,
      })
      continue
    }
    const k = h.carry!.join('\n'),
      g = same.get(k) ?? { ids: [], lines: h.carry! }
    g.ids.push(id)
    same.set(k, g)
    note(`exec:${h.run}`, {
      at: now,
      kind: 'event',
      text: `The ${h.carry!.length} step${h.carry!.length === 1 ? '' : 's'} left open here went to #${p.number}'s agent.`,
    })
  }
  const out = [...same.values()]
    .map((g) => carryNote(g.ids.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', '), g.lines))
    .join('')
  if (out || drop) {
    save()
    bus.emit('exec')
  }
  return out
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startTicketHandover() {
  // once at start: the PRs earlier runs claimed only by mentioning them (an old revert they cited) checked with GitHub,
  // and dropped when they aren't the run's (runOwns); their tickets' hand-overs follow on the next settle
  setTimeout(
    () =>
      void (async () => {
        const week = Date.now() - 7 * 86400_000
        for (const run of Object.values(state.execs).filter((r) => Date.parse(r.queuedAt) > week && r.prs.length)) {
          const keep = []
          for (const p of run.prs)
            keep.push(state.prs[prKey(p)] || execBoard.health[prKey(p)] || (await runOwns(run, p)) ? p : undefined)
          const own = keep.filter((p): p is (typeof run.prs)[number] => !!p)
          if (own.length !== run.prs.length) {
            console.log(
              `exec ${run.id}: dropped PRs it only mentioned: ${run.prs
                .filter((p) => !own.includes(p))
                .map((p) => `#${p.number}`)
                .join(', ')}`,
            )
            run.prs = own
          }
        }
        save()
        settleHandovers(undefined, true)
        bus.emit('exec')
      })().catch((e) => console.warn(`run PR check: ${(e as Error).message}`)),
    30_000,
  )
  // a PR's agent started (a review, a fix, your words there): its ticket's words are older than what it knows now
  bus.on('started', (id: string) => {
    if (state.prs[id]) settleLater()
  })
  bus.on('finished', (id: string, job: Job) => {
    const pr = state.prs[id]
    if (!pr) return
    // its new answer settles the go before it, now (not when a page next reads it): what it no longer has is cancelled
    if (job.state === 'done')
      void prOffer(pr, false)
        .then((x) => (x === ASK ? undefined : settleGo(pr.id, x.steps?.directions, job.endedAt)))
        .catch(() => {})
    // its publish run pushed and listed the replies: Concierge posts them now (the one poster)
    // (your Push & reply started it: its replies go out under that click, whatever the switch says)
    if (
      pr.mine &&
      job.kind === 'publish' &&
      job.state === 'done' &&
      draftsFor(state.replies, pr.id).length &&
      !posting.has(pr.id)
    ) {
      posting.add(pr.id)
      void withGrant('Push & reply', () => postHeld([pr]), { repo: pr.repo })
    }
    // publishing is on and you started this run by talking to it: what it marked and drafted is published now, as Publish
    // would (publish.ts). A run that started by itself stays ready for your click
    autoPublish(pr, `pr:${pr.id}:${job.queuedAt}`, {
      done: job.state === 'done',
      byYou: !!job.said,
      clicked: job.kind === 'publish' || job.kind === 'post' || job.kind === 'approve',
    })
    // an agent may have pushed from its own worktree: your checkout of that branch follows when it is only behind
    if (pr.mine) setTimeout(() => followRemote([pr]).catch((e) => console.error('follow remote:', e.message)), 3000)
    const src = agentOf(JOB[job.kind])
    if (job.refused?.length)
      alertAs(prTarget(pr), { action: 'refused', tone: 'warn', source: src, detail: refusedNote(job) })
    if (job.state === 'done')
      stepsFor(job, id)
        .then((n) => {
          bus.emit('change')
          if (asks(n ?? undefined))
            alertAs(prTarget(pr), {
              action: 'asks-you',
              tone: 'you',
              needs: true,
              source: src,
              detail: askDetail(n ?? undefined),
            })
          else
            alertAs(prTarget(pr), {
              action: job.kind === 'publish' ? 'published' : 'run-finished',
              tone: 'ok',
              source: src,
            })
        })
        .catch(() => {})
    if (job.state === 'failed')
      alertAs(prTarget(pr), {
        action: job.kind === 'publish' ? 'publish-failed' : 'run-failed',
        tone: 'warn',
        source: src,
        detail: gistOf(job.error, 120),
      })
    if (isFollowUp(job.kind)) {
      // show the new review at once; GitHub can take a few seconds to list it, so look twice more
      const sync = () =>
        refreshOne(id)
          .then(() => bus.emit('change'))
          .catch((e) => console.error('refresh', id, e.message))
      sync()
      setTimeout(sync, 5000)
      setTimeout(sync, 15000)
    }
    // map the change while you open crit (only when following is on for this PR); if the repo is being mapped right now, wait for the richer map
    else if (job.state === 'done' && pr.explainFollow === true)
      mapping(pr.repo) ? explainAfterBase(pr, false) : enqueueExplain(pr)
  })

  // a background skills check found something new missing (or back): the pages re-render their run buttons
  whenMissingChanges(() => {
    bus.emit('exec')
    bus.emit('change')
  })
}
