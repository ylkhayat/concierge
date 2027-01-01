// --- one agent session per PR and per ticket: every run continues it, so context and prompt cache are reused ---
import { currentRole } from '../roles.ts'
import { randomUUID } from 'node:crypto'
import { isFollowUp, save, state, type JobKind, type Pr } from '../store.ts'
import { providerFor, type ProviderId } from '../providers.ts'
import { takenPick } from '../modelChoice.ts'
import { ownPick } from '../ownPick.ts'
import { transition } from '../lifecycle.ts'
import { type Activity, FEED_CAP, append, bus, children, loadActivity, logFile, note } from './base.ts'
import { STOPPED } from './execRuns.ts'
import { LABEL, pump } from './orchestrator.ts'

/** The session for a PR id or ticket id: recorded, else the PR's last job, else the ticket's latest run. */
/** A ticket's whole timeline: every run that worked on it, oldest first, each opening with its own chapter heading. */
export async function ticketActivity(id: string): Promise<Activity[]> {
  const runs = Object.values(state.execs)
    .filter((r) => r.ids.includes(id) && (r.startedAt || r.state === 'queued'))
    .sort((a, b) => (a.startedAt ?? a.queuedAt).localeCompare(b.startedAt ?? b.queuedAt))
  const feeds = await Promise.all(runs.map((r) => loadActivity(`exec:${r.id}`)))
  return runs
    .flatMap((r, i) => {
      // every run opens its own chapter; runs from before chapters were kept get a heading made from the run itself
      const feed = feeds[i]
      const head: Activity = {
        at: r.startedAt ?? r.queuedAt,
        kind: 'section',
        text: r.label ? `${r.label} · ${r.ids.join(' → ')}` : `Ship ${r.ids.join(' → ')}`,
      }
      return feed[0]?.kind === 'section' ? feed : [head, ...feed]
    })
    .slice(-FEED_CAP)
}

export function sessionOf(key: string): { id: string; total: number; provider?: ProviderId } | undefined {
  // a stack's own key: its latest run's session only when that run was stopped mid-way (it goes on where it was). After a
  // run that ended, a new answer starts a fresh session: a resumed one read its last scope ("this run is for #3787") over
  // the new prompt and left the other PRs undone
  if (key.startsWith('STACK-')) {
    const top = Object.values(state.execs)
      .filter((r) => r.ids.includes(key) && r.startedAt)
      .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
    return top && STOPPED.has(top.state)
      ? { id: top.sessionId, total: (top.costBefore ?? 0) + (top.costUsd ?? 0), provider: top.provider }
      : undefined
  }
  if (state.sessions[key]) return state.sessions[key]
  const job = state.prs[key]?.job
  if (job) return { id: job.sessionId, total: job.sessionCostUsd ?? job.costUsd ?? 0, provider: job.provider }
  const run = Object.values(state.execs)
    .filter((r) => r.ids.includes(key) && r.startedAt)
    .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
  if (run) return { id: run.sessionId, total: (run.costBefore ?? 0) + (run.costUsd ?? 0), provider: run.provider }
}
/** After a run: these PRs/tickets now own `id` (a stack run's session goes to the tickets that had none). */
export function remember(keys: string[], id: string, total: number, provider: ProviderId = 'claude') {
  for (const k of keys)
    if (!state.sessions[k] || state.sessions[k].id === id)
      state.sessions[k] = { id, total, ...(provider !== 'claude' && { provider }) }
}
// a session belongs to the provider it was started on: another one can't continue it
export const sameProvider = (s: { provider?: ProviderId } | undefined, p: ProviderId) =>
  !!s && (s.provider ?? 'claude') === p

type OwnSession = Pick<
  Partial<NonNullable<Pr['job']>>,
  | 'sessionId'
  | 'resumed'
  | 'sessionCostBefore'
  | 'provider'
  | 'machine'
  | 'lastWords' // (what that conversation said last, not the PR's latest run)
  | 'lastSteps'
  | 'lastEndedAt'
  | 'route' // (already known: not sorted, and not started short from its last report)
>
// `talk`: the conversation this run goes on in, when it is not the PR's latest (one opened from Earlier, or a new one)
let alone = false
/** Runs started in `start` are Concierge's own doing (Auto-review, the drive of a stack): the run says so. */
export function byItself(start: () => unknown) {
  alone = true
  try {
    start()
  } finally {
    alone = false
  }
}
export function enqueue(
  pr: Pr,
  kind: JobKind = 'review',
  prompt?: string,
  said?: string,
  after?: string,
  talk?: OwnSession,
) {
  // your words for a PR whose run is back in the queue (it was requeued just as they were due): kept with it, never dropped
  if (pr.job?.state === 'queued' && kind === 'reply' && said) {
    ;(pr.job.heldWords ??= []).push(said)
    note(pr.id, { at: new Date().toISOString(), kind: 'you', text: said })
    save()
    bus.emit('change')
    return
  }
  // a run still working: words reach it another way (tell). One that finished but whose process is still closing
  // (a background task like a crit wait): queued, it starts once that process is gone instead of being dropped
  if ((children.has(pr.id) && pr.job?.state === 'running') || pr.job?.state === 'queued') return
  const now = new Date().toISOString()
  const prev = pr.job
  // who runs it: a follow-up stays with its session's provider; fresh work goes to the one set for it (providers.ts)
  const provider = isFollowUp(kind) ? (prev?.provider ?? 'claude') : providerFor(pr.mine ? 'revise' : 'review', pr.repo)
  const own = sessionOf(pr.id),
    mine = sameProvider(own, provider) ? own : undefined
  pr.job = !isFollowUp(kind)
    ? // a fresh review/revise still continues the PR's one session, when it has one on this provider
      {
        ...(mine
          ? {
              kind,
              sessionId: mine.id,
              resumed: true,
              sessionCostBefore: mine.total,
              state: 'queued' as const,
              headSha: pr.headSha,
              queuedAt: now,
              roundAt: now,
            }
          : {
              kind,
              sessionId: randomUUID(),
              state: 'queued' as const,
              headSha: pr.headSha,
              queuedAt: now,
              roundAt: now,
            }),
        // run again on the head already reviewed: that review stands (its findings are still in crit) until this one
        // finishes; cancelled or failed, the PR doesn't fall back to "not reviewed"
        ...(prev?.reviewDone &&
          prev.headSha === pr.headSha && {
            reviewDone: true,
            critPort: prev.critPort,
            critKey: prev.critKey,
            critCwd: prev.critCwd,
          }),
      }
    : // follow-ups continue the same session, so the agent keeps its findings and context; your words on a PR no run
      // has touched start one (the PR's own session, when it has one)
      !prev
      ? {
          kind,
          prompt,
          sessionId: own?.id ?? randomUUID(),
          resumed: !!own,
          sessionCostBefore: own?.total ?? 0,
          state: 'queued',
          headSha: pr.headSha,
          queuedAt: now,
          roundAt: now,
        }
      : {
          kind,
          prompt,
          sessionId: prev!.sessionId,
          reviewDone: prev!.reviewDone,
          roundAt: prev!.roundAt,
          critPort: prev!.critPort,
          critKey: prev!.critKey,
          lastWords: prev!.summary,
          lastEndedAt: prev!.endedAt,
          lastSteps: prev!.next?.steps.map((x) => x.text).filter(Boolean),
          state: 'queued',
          headSha: prev!.headSha,
          queuedAt: now,
          // what the session had cost before this run: its total as last reported (a run that ended with no result reported none)
          sessionCostBefore:
            (own?.id === prev!.sessionId ? own.total : undefined) ??
            prev!.sessionCostUsd ??
            prev!.sessionCostBefore ??
            0,
        }
  if (provider !== 'claude') pr.job.provider = provider
  if (talk) Object.assign(pr.job, talk)
  // picked by hand for the message that started this run (modelChoice.ts), else for this piece of work (ownPick.ts)
  const picked = (said && takenPick()) || ownPick(`pr:${pr.id}`)
  if (picked) pr.job.pick = picked
  if (said) pr.job.said = said
  if (alone) pr.job.auto = true
  if (currentRole() !== 'developer') pr.job.as = currentRole()
  if (after) pr.job.after = after
  // your words start a run at once: more of them reach it between its steps (tell), or join it while it is queued
  // what you sent shows in the conversation now, not once it starts (a queue, a full plan window can make that minutes)
  if (said) {
    note(pr.id, { at: now, kind: 'section', text: LABEL[kind] }, false)
    append(logFile(pr.id), JSON.stringify({ type: 'review-deck', section: LABEL[kind], timestamp: now }) + '\n')
    note(pr.id, { at: now, kind: 'you', text: said })
    pr.job.shown = true
  }
  transition('job', pr.id, now, pr.job, 'queued', said ? 'you asked' : 'queued', {}, { kind })
  save()
  bus.emit('change')
  pump()
}

// runs you stopped: their close handler ends them as cancelled before anything else it might read in their exit
export const cancelled = new Set<string>()
// near the end of the plan's window (usage.ts): runs are stopped and go back in the queue, to continue their session
// once it resets
export const paused = new Set<string>()
