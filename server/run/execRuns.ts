import { isDraft, shipDraftsPrompt, type Draft } from '../drafts.ts'
import { levelNote } from '../level.ts'
// --- exec runs: ship Linear tickets with the configured command (e.g. /my-exec) ---------------
import {
  ENDS,
  answerOf,
  bus,
  children,
  continuePrompt,
  finalWords,
  loadActivity,
  note,
  refusalsOf,
  resultIn,
  short,
  useFrom,
  usedBy,
} from './base.ts'
import { HUNG } from './oneRun.ts'
import {
  cliBroken,
  cliWhere,
  isClaudeCode,
  later,
  linkNote,
  moving,
  netNote,
  pausedBy,
  pausedNote,
  pump,
  repairCli,
  runId,
  startOver,
} from './orchestrator.ts'
import { cancelled, paused, remember, sameProvider, sessionOf } from './sessions.ts'
import { accountNote, handoffNote, runAgent, settle, userLine } from './prRuns.ts'

import { graphFact } from '../codeGraph.ts'
import { currentRole, slot } from '../roles.ts'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { issueNote, issueOf, shipIssuesPrompt } from '../issues.ts'
import {
  execCommand,
  furthest,
  goalSettings,
  handoversIn,
  helpersIn,
  MULTI_NOTE,
  phaseOf,
  prLinksIn,
  closingFacts,
  stackLinesIn,
  type Phase,
} from '../exec.ts'
import { refreshOne, runOwns } from '../github.ts'
import {
  STATE_DIR,
  config,
  isFollowUp,
  type ExecRun,
  type JobState,
  MAX_CONTINUES,
  save,
  state,
  addSpend,
  runCap,
} from '../store.ts'
import { planNote } from '../router.ts'
import { skillsNote } from '../orgSkills.ts'
import { accountOf, kindOf, PICK_FLAG, providerFor, tokensOf } from '../providers.ts'
import { agentNameOfKind } from '../agentName.ts'
import { takenPick } from '../modelChoice.ts'
import { ownPick } from '../ownPick.ts'
import { stateEpoch, transition } from '../lifecycle.ts'
import { fleet } from '../fleet.ts'
import { brokenCli, mayHeal, type Repaired } from '../cliRepair.ts'
import { recordReplies, repliesIn, skippedOf } from '../replies.ts'
import { conclude, threadsIn } from '../threads.ts'
import { applyNotes, notesIn } from '../notes.ts'
import { CORRECTIONS_NOTE } from '../corrections.ts'
import { WATCH_NOTE, watchesIn } from '../watch.ts'
import { markNotWaiting } from '../judge.ts'
import { retryDelay, whyEnded } from '../outcome.ts'
import { refusedForLimit } from '../usage.ts'
import { keptMethod } from '../method.ts'
import { askBlock, cardsIn, DECIDE_NOTE, type Cards } from '../next.ts'
import { unreadAnswer } from '../errors.ts'
import { contractNote } from '../skillContracts.ts'
import { WT_NOTE } from '../worktree/pool.ts'
import { every } from '../every.ts'
import * as times from '../startTimes.ts'

export const runKey = (r: ExecRun) => `exec:${r.id}`
/** Where the exec command keeps a repo's ticket worktrees: <clones>/worktrees/<repo name>. */
export const execWorktrees = (repo: string) => join(dirname(config.repos[repo]), 'worktrees', repo.split('/').pop()!)
/** Is any of these tickets already queued or running? */
// the tickets of runs queued or running, from one pass over the runs, kept until a run changes state (a new run is
// queued through a state change too):
// the board asks for each of its tickets on every rebuild (profiled: a pass over every run per ticket)
export let busyIds: { epoch: number; at: number; ids: Set<string> } | undefined
export const ticketBusy = (id: string) => {
  if (!busyIds || busyIds.epoch !== stateEpoch || Date.now() - busyIds.at > 2000) {
    busyIds = {
      epoch: stateEpoch,
      at: Date.now(),
      ids: new Set(
        Object.values(state.execs)
          .filter((r) => r.state === 'queued' || r.state === 'running')
          .flatMap((r) => r.ids),
      ),
    }
  }
  return busyIds.ids.has(id)
}

export function enqueueExec(
  ids: string[],
  repo: string,
  auto = false,
  action?: {
    label?: string
    prompt?: string
    resume?: string
    costBefore?: number
    allowedTools?: string[]
    said?: string
    batch?: string
    role?: ExecRun['role']
    brief?: string
    byYou?: boolean
    publish?: boolean
    helps?: number
    conductor?: string // the conductor, step and attempt that start it (conductor.ts): set with the run, so a restart finds it
    step?: string
    attempt?: number
  },
  /** in a new conversation, whatever the ticket had before */
  anew = false,
): ExecRun | undefined {
  if (
    !ids.length ||
    ids.some(ticketBusy) ||
    !config.repos[repo] ||
    (!config.exec.command && !action && !ids.every((id) => issueOf(id) || isDraft(id)))
  )
    return undefined
  // continue the first ticket's session; an explicit resume (a reply to a run) wins
  // a reply stays with its run's provider; fresh work goes to the one set for Exec, continuing its session if it has one there
  const provider = action?.resume
    ? (Object.values(state.execs).find((r) => r.sessionId === action.resume)?.provider ?? 'claude')
    : providerFor('exec', repo)
  const was = action?.resume || anew ? undefined : sessionOf(ids[0]),
    own = sameProvider(was, provider) ? was : undefined
  const as = currentRole()
  const run: ExecRun = {
    ...(as !== 'developer' && { as }),
    id: runId(),
    ids,
    repo,
    sessionId: action?.resume ?? own?.id ?? randomUUID(),
    state: 'queued',
    auto,
    ...action,
    ...(provider !== 'claude' && { provider }),
    ...(action?.resume && { replyTo: action.resume }), // a reply: its session is the point, never swapped for a new one
    ...(own && { resume: own.id, costBefore: own.total }),
    queuedAt: new Date().toISOString(),
    phases: {},
    outcomes: {},
    prs: [],
    stack: [],
  }
  // picked by hand for the message that started this run (modelChoice.ts), else for this piece of work (ownPick.ts)
  const picked = (action?.said && takenPick()) || ownPick(`ticket:${ids[0]}`)
  if (picked) run.pick = picked
  state.execs[run.id] = run
  transition(
    'exec',
    ids.join(' → '),
    run.id,
    run,
    'queued',
    action?.said ? 'you asked' : auto ? 'auto' : 'queued',
    {},
    { kind: run.label ?? 'exec' },
  )
  if (run.said) {
    // in the conversation now, not once it starts
    note(`exec:${run.id}`, {
      at: run.queuedAt,
      kind: 'section',
      text: run.label ? `${run.label} · ${run.ids.join(' → ')}` : `Ship ${run.ids.join(' → ')}`,
    })
    note(`exec:${run.id}`, { at: run.queuedAt, kind: 'you', text: run.said })
    run.shown = true
  }
  // fresh work on a ticket is planned (its skills and setup, router.ts) beside its start, never before it: the run
  // starts at once, and a plan that comes in after its instructions were written is told to it between its steps
  // (planBeside). Only a tool that takes no words mid-run (Codex, Copilot) still waits for its plan, a minute at most
  if (planner && !action?.resume && !action?.prompt) {
    if (isClaudeCode(provider)) {
      planning.add(run.id)
      void planner(run)
        .catch(() => {})
        .finally(() => planBeside(run))
    } else {
      run.planning = true
      const done = () => {
        if (!run.planning) return
        run.planning = false
        save()
        bus.emit('exec')
        pump()
      }
      setTimeout(done, 60_000).unref() // a plan that takes too long: it starts without one
      void planner(run)
        .catch(() => {})
        .finally(done)
    }
  }
  save()
  bus.emit('exec')
  pump()
  return run
}
/** Plans a fresh ticket run (set by the server, which has the tickets). */
export let planner: ((run: ExecRun) => Promise<void>) | undefined
export const planRunsWith = (f: (run: ExecRun) => Promise<void>) => {
  planner = f
}
// the runs being planned beside their start, and those of them whose instructions were written before the plan was in:
// the plan is theirs to be told
export const planning = new Set<string>(),
  unplanned = new Set<string>()
/** A run's plan is in (or there is none). One that started without it is told now, between its steps; one still in the queue gets it with its instructions. */
export function planBeside(run: ExecRun) {
  const key = runKey(run),
    child = children.get(key),
    late = unplanned.delete(run.id)
  planning.delete(run.id)
  save()
  bus.emit('exec')
  if (!late || !run.plan || run.state !== 'running' || !child?.stdin?.writable || resultIn.has(key)) return
  const text = planNote(run.plan).trim()
  if (text) child.stdin.write(userLine(`(From Concierge, while you work; nothing was stopped.) ${text}`))
}

// The person's dev servers' recent output, kept by bin/devlog on their machine and synced here: listed for every run,
// and readable to it, so an agent reads what their server said instead of guessing. Re-read every minute, off the thread.
export const DEVLOGS = join(STATE_DIR, 'devlogs')
export let devlogs = ''
export async function readDevlogs() {
  const found: string[] = []
  for (const m of await readdir(DEVLOGS).catch(() => [] as string[])) {
    for (const f of await readdir(join(DEVLOGS, m)).catch(() => [] as string[])) {
      const st = await stat(join(DEVLOGS, m, f)).catch(() => undefined)
      if (st?.isFile())
        found.push(
          `- ${join(DEVLOGS, m, f)}: ${f.replace(/\.log$/, '')} on ${m}, last written ${Math.max(0, Math.round((Date.now() - st.mtimeMs) / 60_000))} min ago`,
        )
    }
  }
  devlogs = found.length
    ? `\n\nTheir local servers' recent output, newest at the end (timestamped), kept on their machine by devlog. When it matters what a server of theirs did, read it first:\n${found.join('\n')}`
    : ''
}
export const devlogArgs = () => (devlogs ? ['--add-dir', DEVLOGS] : [])

/**
 * Put a run that stopped without finishing (failed, killed by restarts, cancelled) back in the queue: the same run, so a
 * prep still hands over to its tickets and a batch still submits. One that had started continues its own session
 * (sending its command again could re-post or re-push what it already did); one that never started starts as it was.
 */
export function runAgain(key: string): string | undefined {
  const again = {
    continued: 0,
    error: undefined,
    endedAt: undefined,
    pausedAt: undefined,
    notBefore: undefined,
    planning: undefined,
  }
  if (key.startsWith('exec:')) {
    const r = state.execs[key.slice(5)]
    if (!r || !STOPPED.has(r.state)) return 'That run is not stopped'
    if (r.ids.some(ticketBusy)) return `${r.ids.find(ticketBusy)} already has a run going`
    // its conversation is gone for good (that is why it failed): continuing it would fail the same way, so it starts a new one
    const lost = GONE_SAID.test(r.error ?? '')
    transition(
      'exec',
      r.ids.join(' → '),
      r.id,
      r,
      'queued',
      'you ran it again',
      {
        ...again,
        continuing: !lost && !!r.startedAt,
        ...(lost && { sessionId: randomUUID(), resume: undefined, replyTo: undefined, costBefore: 0 }),
      },
      { kind: r.label ?? 'exec' },
    )
    note(key, { at: new Date().toISOString(), kind: 'event', text: 'You ran it again.' })
    times.requeued(key)
    save()
    bus.emit('exec')
    pump()
    return
  }
  const pr = state.prs[key],
    job = pr?.job
  if (!pr || !job || !STOPPED.has(job.state)) return 'That run is not stopped'
  const lost = GONE_SAID.test(job.error ?? '')
  // its conversation is gone: the new one is handed what the agent said last, so a reply still lands in context
  if (lost && isFollowUp(job.kind)) {
    const last = job.lastWords ?? pr.lastSaid?.summary
    job.prompt = `(Your earlier conversation on this PR isn't available any more, so this is a new one.${last ? ` What you said last:\n\n${last.trim().slice(0, 4000)}\n\n` : ' '}Read the current state (the PR, its threads, the ticket) before you act.)\n\n${job.prompt ?? ''}`
  }
  transition(
    'job',
    pr.id,
    job.queuedAt,
    job,
    'queued',
    'you ran it again',
    {
      ...again,
      continuing: !lost && !!job.startedAt,
      ...(lost && { sessionId: randomUUID(), resumed: false, sessionCostBefore: 0 }),
    },
    { kind: job.kind },
  )
  note(pr.id, { at: new Date().toISOString(), kind: 'event', text: 'You ran it again.' })
  times.requeued(pr.id)
  save()
  bus.emit('change')
  pump()
}
export const STOPPED = new Set<string>(['failed', 'interrupted', 'cancelled'])
export const GONE_SAID = /no agent session any ?more|session (is )?gone/i // the error a run is left with when its conversation was cleaned up

export function cancelExec(id: string) {
  const run = state.execs[id]
  if (!run) return
  // (as cancel above: a run marked running with no process here is ended by the stop)
  if (run.state === 'queued' || (run.state === 'running' && !children.has(runKey(run))))
    transition(
      'exec',
      run.ids.join(' → '),
      run.id,
      run,
      'cancelled',
      'cancelled by you',
      run.state === 'running' ? { endedAt: new Date().toISOString() } : {},
      { kind: run.label ?? 'exec' },
    )
  if (children.has(runKey(run))) cancelled.add(runKey(run))
  children.get(runKey(run))?.kill('SIGTERM')
  save()
  bus.emit('exec')
}

// work for another ticket gets that ticket's own run, so its progress shows there and not on this one. It names no
// ticket: it is part of the system prompt, the same for every run (the run's own tickets are in its prompt: execNotes)
export const handoverNote = () => `

How the builds of a Work are placed (one linear stack, ADRs first) is the exec skill's. When a build waits for another
part of the Work that is still being made, end with directions: a watch step until its branch is pushed
({"act":"watch","check":"git ls-remote --exit-code origin <its branch>"}), then the agent step that builds on it; when
the push is all that's left, the push as a publish step. Never stop at "say so and I'll do it".

This run is for the tickets its prompt names (this run's tickets). When you are asked (or about to) build, fix or ship
work that belongs to another ticket, one with its own id (a follow-up you filed, one the person names, "stack it now"),
don't do that work here. Finish what belongs to this run's tickets, then end your final message with one line per such
ticket:
HANDOVER <ID>: <what to do there, with everything a fresh agent needs: the decisions made, the branch or PR to build on, the order>
and stop. Concierge assigns that ticket to the person and starts its own run with your brief. Only for work wanted now:
what they said to do later stays a note on the ticket.
Scope moves count too, and they are often said in passing, mid-sentence: "part of AI-12", "this belongs to <link>",
"keep this ticket only about X". Read every ticket id or Linear link in the message as a possible move: the part it
points at (a comment, a requirement, a case) leaves this run's tickets. Hand it over as above, with that part spelled
out, take it out of this ticket's scope, and say in your reply what moved where. Unsure whether they meant a move? Ask in
one line; never decide that nothing moves.
A run that leaves commits for one of this run's tickets that are not pushed, or pushed with no PR (you were told not to
push yet, or stopped before it), ends with \`<ID> <branch> <sha> ready\` for it, also after refining: never "refined"
alone, or nobody sees there is work to open a PR for.`

/**
 * What an exec run is told beside its task, split by how long it holds. `system` (--append-system-prompt) is the same
 * for every run of this kind on this machine: no ticket, link, plan, account or time in it, so the next run's first
 * call reads it from the provider's prompt cache instead of writing it again (a changed byte there makes everything
 * after it new: tools, then system, then messages). `tail` is this run's own (its tickets, the work they belong to and
 * its linked agents' state, its plan, its account, the dev logs' ages): it goes last, at the end of its prompt.
 */
export function execNotes(
  run: Pick<ExecRun, 'ids' | 'role' | 'provider' | 'plan'>,
  key: string,
): { system: string; tail: string } {
  return {
    system:
      WATCH_NOTE +
      WT_NOTE +
      handoverNote() +
      (run.ids.length > 1 && !run.role ? MULTI_NOTE : '') +
      (run.role ? '' : contractNote('exec')) +
      DECIDE_NOTE +
      (config.playbook ? CORRECTIONS_NOTE : '') +
      keptMethod('everyRun') +
      levelNote() +
      skillsNote(),
    tail:
      `\n\nThis run's tickets: ${run.ids.join(', ')}.` +
      linkNote({ ticketIds: run.ids }) +
      planNote(run.plan) +
      accountNote(run.provider, key) +
      graphFact(Object.keys(config.repos)) +
      devlogs,
  }
}

/** What opens a reply sent on in a new conversation, because the one it answered is gone (runner.ts, session gone). */
export const goneNote = (ids: string[], last?: string) =>
  `(Your earlier conversation on ${ids.join(', ')} isn't available any more, so this is a new one.` +
  (last?.trim() ? ` What you said last:\n\n${last.trim().slice(0, 4000)}\n\n` : ' ') +
  'Read the current state (the ticket, its branch and worktree, its PRs) before you act.)\n\n'

export function startExec(run: ExecRun, on?: string) {
  const key = runKey(run)
  times.placed(key, run.role ? `exec-${run.role}` : 'exec', times.since(run), on)
  settle(
    run,
    'exec',
    key,
    (prev) => {
      const before = Object.values(state.execs).find(
        (r) => r.id !== run.id && r.sessionId === (run.replyTo ?? run.resume),
      )
      if (run.prompt) run.prompt = `${handoffNote(prev, before?.summary)}\n\n${run.prompt}`
      Object.assign(run, { sessionId: randomUUID(), continuing: false, costBefore: 0 })
      delete run.resume
      delete run.replyTo
    },
    run.repo,
  )
  const now = new Date().toISOString(),
    wasPaused = !!run.pausedAt
  let turns: number | undefined
  let cards: Cards | undefined // what its answer wrote for the ticket's two cards (next.ts cardsIn)
  const ev = (to: JobState, cause: string, extra: Partial<ExecRun> = {}) => {
    if (to === 'running' && cause !== 'continued') useFrom(key)
    return transition('exec', run.ids.join(' → '), run.id, run, to, cause, extra, {
      kind: run.label ?? 'exec',
      costUsd: run.costUsd,
      turns,
      refused: run.refused?.length,
      ...(ENDS.has(to) && usedBy(key, config.exec.command)),
    })
  }
  // a continued run keeps its start, so its chapter stays where it was in the ticket's timeline
  ev('running', run.continuing ? 'continued' : 'started', {
    startedAt: run.continuing && run.startedAt ? run.startedAt : now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    denials: [],
    refused: undefined,
    pausedAt: undefined,
  })
  if (wasPaused)
    note(key, { at: now, kind: 'event', text: "The plan's window has room again: it continues where it left off." })
  else if (run.continuing)
    note(key, {
      at: now,
      kind: 'event',
      text: `It continues where it left off${run.continued ? ` (restart ${run.continued} of ${MAX_CONTINUES})` : ''}.`,
    })
  else if (run.shown && !run.opened) note(key, { at: run.startedAt!, kind: 'event', text: 'Started.' })
  else if (!run.opened) {
    note(key, {
      at: run.startedAt!,
      kind: 'section',
      text: run.label ? `${run.label} · ${run.ids.join(' → ')}` : `Ship ${run.ids.join(' → ')}`,
    })
    if (run.said) note(key, { at: run.startedAt!, kind: 'you', text: run.said })
  } else note(key, { at: run.startedAt!, kind: 'event', text: 'The database is connected; starting.' })
  bus.emit('exec-started', run)
  save()
  bus.emit('exec')

  // a fresh run's direction (your note when you picked the tickets) rides along with the command
  // an issue isn't the exec command's (it reads Linear): it ships the plain way
  const cmd = slot('exec', run.as ?? 'developer'),
    issues = run.ids.every((id) => issueOf(id)),
    // a task held in Concierge is given in full (drafts.ts): there is no ticket for the exec command to read
    drafts = run.ids.map((id) => (isDraft(id) ? state.drafts?.[id] : undefined))
  const notes = execNotes(run, key)
  const asked =
    (run.prompt ??
      (drafts.every((d) => d)
        ? shipDraftsPrompt(drafts as Draft[])
        : issues
          ? shipIssuesPrompt(run.ids)
          : execCommand(cmd, run.ids)) +
        (run.said ? `\n\nMy direction for these tickets, follow it: ${run.said}` : '') +
        (run.brief ?? '')) +
    issueNote(run.ids) +
    notes.tail
  let last = 0
  const checking = new Set<string>()
  const changed = () => {
    if (Date.now() - last > 400) {
      last = Date.now()
      bus.emit('exec')
    }
  }
  // said: the agent's own words. What a tool printed (a file it read, a log) is looked at for its PRs only: an outcome, a
  // HANDOVER line, a deck-watch block or a DECISION in a file is not the agent reporting, handing over, watching or deciding
  const read = (text: string, final = false, said = true) => {
    // where its tickets and PRs stand: from the block a message of its own closes with, on the way or at the end
    const facts = said ? closingFacts(text) : { outcomes: {}, prs: [] }
    Object.assign(run.outcomes, facts.outcomes)
    // a stack run's word on each of its PRs goes into that PR's own state, and its history says so (CLAUDE.md "One
    // state per PR")
    if (run.role === 'stack')
      for (const s of facts.prs) {
        const p = state.prs[`${run.repo}#${s.n}`]
        if (!p || (p.byStack?.run === run.id && p.byStack.state === s.state && p.byStack.sha === s.sha)) continue
        p.byStack = { run: run.id, at: new Date().toISOString(), head: p.headSha, ...s }
        save(`prs/${p.id}`)
        const what = {
          working: 'is working on it',
          marked: `marked its fixes for Publish (${s.sha ?? 'committed'})`,
          checked: `checked its fixes${s.sha ? ` (${s.sha})` : ''}: they hold`,
          'check-failed': `found its fixes don't hold yet: ${s.note ?? ''}`,
          clean: 'found nothing to change in it',
          yours: `needs you on it: ${s.note ?? ''}`,
        }[s.state]
        note(`pr:${p.id}`, { at: p.byStack.at, kind: 'event', text: `The stack's agent ${what}` })
        bus.emit('change')
      }
    // the replies it drafted: Concierge posts them after Publish (replies.ts)
    // from its final message only: a block in a message on the way, or in a file it read, is not what it drafted
    if (run.role === 'stack' && final) {
      const open = (n: number) => state.prs[`${run.repo}#${n}`]
      const asked = helpersIn(text)
      run.helpers = asked.filter((h) => open(h.pr)?.mine && !open(h.pr).closed)
      const not = asked.filter((h) => !run.helpers!.includes(h))
      if (not.length)
        note(`exec:${run.id}`, {
          at: new Date().toISOString(),
          kind: 'event',
          text: `No helper for ${not.map((h) => `#${h.pr}`).join(', ')}: not an open pull request of yours`,
        })
      // how it left each review thread, each entry naming its PR (threads.ts)
      const concluded = [
        ...conclude((state.threads ??= {}), run.repo, threadsIn(text)),
        ...applyNotes((state.notes ??= {}), run.repo, notesIn(text)), // (and its notes, each naming its PR: notes.ts)
      ]
      if (concluded.length) {
        save()
        bus.emit('change')
      }
      const d = repliesIn(text)
      if (
        d.length &&
        recordReplies(
          (state.replies ??= {}),
          run.repo,
          d,
          run.id,
          (pr) => state.prs[pr]?.feedbackAt,
          agentNameOfKind(kindOf(run.provider ?? 'claude')),
        )
      ) {
        save()
        bus.emit('change')
      }
      // a comment it said needs no reply stops waiting on you, as Nothing to answer would (by id: a new one counts again)
      for (const n of new Set(d.filter((x) => x.skip).map((x) => x.pr))) {
        const p = state.prs[`${run.repo}#${n}`],
          ids = skippedOf(
            p?.waitingRefs ?? [],
            d.filter((x) => x.pr === n),
          )
        if (ids.length) {
          markNotWaiting(ids)
          note(`pr:${p!.id}`, {
            at: new Date().toISOString(),
            kind: 'event',
            text: `The stack's agent said ${ids.length === 1 ? 'a comment needs' : `${ids.length} comments need`} no reply`,
          })
          void refreshOne(p!.id).catch(() => {})
          bus.emit('change')
        }
      }
    }
    // a linked PR is the run's only when GitHub says so (runOwns): a run cites other PRs while it investigates
    for (const p of prLinksIn(text))
      if (!run.prs.some((x) => x.url === p.url) && !checking.has(p.url)) {
        checking.add(p.url)
        void runOwns(run, p).then((own) => {
          if (own && !run.prs.some((x) => x.url === p.url)) {
            run.prs.push(p)
            save()
            bus.emit('exec')
          }
        })
      }
    for (const l of stackLinesIn(text)) if (!run.stack.includes(l)) run.stack.push(l)
    // a stack's run drives every PR of it (the prompt keeps PR work its own); what it hands over is new work you asked
    // for, started only once every PR is worked (index.ts: not while the stack ended early)
    if (said) {
      const hs = handoversIn(text, run.ids)
      for (const h of hs) run.handovers = [...(run.handovers ?? []).filter((x) => x.id !== h.id), h]
      if (hs.length || Object.keys(facts.outcomes).length) save(`execs/${run.id}`)
    }
    if (said) {
      const ws = watchesIn(text)
      if (ws.length) bus.emit('watches', key, run.repo, ws)
    } // what it left to watch (watch.ts)
    // its DECISION lines go into its tickets' plan's PRD (index.ts)
    if (said && /DECISION:/i.test(text)) bus.emit('decisions', run.ids, text, `${run.ids.join(', ')} run`)
  }
  run.machine = on ?? fleet.machine
  if (on) note(key, { at: new Date().toISOString(), kind: 'event', text: `Runs on ${on}.` })
  if (planning.has(run.id) && !run.plan) unplanned.add(run.id) // its plan, when it comes after this, is told to it (planBeside)
  runAgent({
    key,
    label: `${run.label ?? 'Ship'} ${run.ids.join(' → ')}`,
    kind: run.role === 'stack' ? 'stack' : 'exec',
    cwd: config.repos[run.repo],
    repo: run.repo,
    on,
    sideOnly: run.role === 'stack' || !!run.helps,
    publish: run.publish,
    onNote: !!run.byYou,
    provider: run.provider,
    onSession: (id) => {
      if (run.sessionId !== id) {
        run.sessionId = id
        save()
      }
    },
    args: [
      ...(run.continuing
        ? ['-p', run.unread ? askBlock(run.unread) : continuePrompt(asked, key), '--resume', run.sessionId]
        : ['-p', asked, ...(run.resume ? ['--resume', run.resume] : ['--session-id', run.sessionId])]),
      '--output-format',
      'stream-json',
      '--verbose',
      ...(!run.continuing && !run.resume ? runCap() : []),
      ...(run.pick?.model ? [PICK_FLAG, run.pick.model] : []), // picked by hand for this run: providers.ts takes it out
      '--allowedTools',
      ...(run.allowedTools ?? config.exec.allowedTools),
      // the exec command keeps its worktrees next to the repo (<clones>/worktrees/<repo>/<ticket>): outside the working
      // directory, so without this every read in the agent's own worktree is refused
      ...(existsSync(execWorktrees(run.repo)) ? ['--add-dir', execWorktrees(run.repo)] : []),
      // its goal: keep going until every ticket has its outcome, or it needs you (claude only: the others have no hooks)
      ...(accountOf(run.provider ?? 'claude').kind === 'claude' ? ['--settings', goalSettings(run.ids, run.role)] : []),
      '--append-system-prompt',
      notes.system,
      ...devlogArgs(),
    ],
    onMessage: (m) => {
      if (m.type === 'assistant')
        for (const c of m.message?.content ?? []) {
          if (c.type === 'text') read(c.text)
          if (c.type === 'tool_use') {
            const input = JSON.stringify(c.input ?? {})
            const ph = phaseOf(c.name, input)
            if (ph) {
              run.phase = furthest(run.phase as Phase, ph)
              for (const id of run.ids)
                if (input.includes(id) || input.toLowerCase().includes(id.toLowerCase()))
                  run.phases[id] = furthest(run.phases[id] as Phase, ph)!
            }
          }
        }
      if (m.type === 'user')
        for (const c of m.message?.content ?? [])
          if (c.type === 'tool_result')
            read(typeof c.content === 'string' ? c.content : JSON.stringify(c.content), false, false)
      changed()
    },
    onResult: (m) => {
      if (m.num_turns) run.continued = 0 // it got somewhere: the restarts before that no longer count as "in a row"
      // Claude reports a resumed session's running total; Codex this run's own
      const total = m.provider ? (run.costBefore ?? 0) + (m.total_cost_usd ?? 0) : (m.total_cost_usd ?? 0)
      run.costUsd = Math.max(0, total - (run.costBefore ?? 0))
      run.tokens = tokensOf(m)
      remember(run.ids, run.sessionId, total, run.provider)
      run.denials = (m.permission_denials ?? []).map((d: any) => d.tool_name)
      run.refused = refusalsOf(m)
      if (m.is_error || refusedForLimit(String(m.result ?? ''))) run.error = short(m.result ?? m.subtype, 400)
      const text = answerOf(key, run, m) // the block is the answer (next.ts)
      if (text && !refusedForLimit(text)) {
        ;({ summary: run.summary, next: run.next } = finalWords(text, run.blockAsked ? run.summary : undefined))
        read(text, true)
        cards = cardsIn(text)
      }
      // now, not when the process ends: it stays for as long as what it left in the background does
      save(`execs/${run.id}`, ...run.ids.map((id) => `sessions/${id}`))
    },
    onEnd: (e) => {
      turns = e.turns
      run.endedAt = new Date().toISOString()
      // one ticket's own run: its cards, kept once the run has its end (a ticket's card is written for a run and its end)
      if (cards && run.ids.length === 1 && !run.role) bus.emit('cards', `ticket:${run.ids[0]}`, cards)
      addSpend(run.costUsd ?? 0, run.provider, run.tokens)
      const told = (kind: 'error' | 'event', text: string) => note(key, { at: run.endedAt!, kind, text })
      const finished = () => {
        save()
        bus.emit('exec')
        bus.emit('exec-finished', run)
        pump()
      }
      const wasPaused = paused.delete(key),
        moveTo = moving.get(key)
      moving.delete(key) // taken once, as for a PR's run
      if (e.cancelled) {
        ev('cancelled', 'cancelled by you', { continuing: false })
        return finished()
      } // that's the whole story
      if (moveTo && !e.resulted) {
        // one that finished first has nothing to move
        const to = moveTo
        if (to === 'claude') delete run.provider
        else run.provider = to
        ev('queued', 'moved', {
          continuing: true,
          error: undefined,
          costBefore: e.resulted ? (run.costBefore ?? 0) + (run.costUsd ?? 0) : run.costBefore,
        })
        told('event', `Moved to ${accountOf(to).label}: it continues the same conversation there.`)
        return finished()
      }
      if (e.hung && !e.resulted) run.error = HUNG
      const why = whyEnded(run.error, e.stderr, e.why) // how it ended, as a code (outcome.ts): what follows goes by it
      if (why === 'no-room') {
        // it never started: placed again at once, on a machine that has room, nothing counted against it
        ev('queued', 'no room', { error: undefined })
        return finished()
      }
      if (why === 'network' && (run.continued ?? 0) < MAX_CONTINUES) {
        const wait = retryDelay(run.continued ?? 0)
        ev('queued', 'network', {
          continuing: true,
          continued: (run.continued ?? 0) + 1,
          error: undefined,
          notBefore: later(wait),
          costBefore: e.resulted ? (run.costBefore ?? 0) + (run.costUsd ?? 0) : run.costBefore,
        })
        told('event', netNote(wait))
        return finished()
      }
      if (why === 'shut-out') {
        if (!run.replyTo && !run.resume) startOver(run, key)
        else
          note(key, {
            at: run.endedAt!,
            kind: 'event',
            text: `${accountOf(run.provider ?? 'claude').label} refused it (${short(run.error!, 120)}): it goes to the next account in the order.`,
          })
        ev('queued', 'provider unavailable', { continuing: false, error: undefined })
        return finished()
      }
      if (pausedBy(wasPaused, e, run.error, run.provider)) {
        ev('queued', 'plan limit', {
          continuing: true,
          pausedAt: run.endedAt,
          error: undefined,
          costBefore: e.resulted ? (run.costBefore ?? 0) + (run.costUsd ?? 0) : run.costBefore,
        })
        told('event', pausedNote(run.provider))
        save()
        bus.emit('exec')
        pump()
        return
      }
      if (!e.resulted && (run.resume || run.continuing) && whyEnded(undefined, e.stderr) === 'session-gone') {
        for (const id of run.ids)
          if (state.sessions[id]?.id === (run.resume ?? run.sessionId)) delete state.sessions[id]
        if (run.unread && run.blockAsked) {
          // (as a PR's run: it had finished and was only asked for its closing block. Its conversation gone, it fails
          // with that reason; started over, it shipped the same ticket again)
          run.error = unreadAnswer(run.unread)
          run.continuing = false
          ev('failed', 'session gone')
          told('error', run.error)
          save()
          bus.emit('exec')
          pump()
          return
        }
        if (run.replyTo) {
          // a reply (yours, or a result Concierge owed it: a watch that held, a job's output) to a conversation that is
          // gone: a new one, handed what the agent said last and the words themselves, as a PR's follow-up gets. It ended
          // here before ("The run you replied to has no agent session any more"), and a watch's result then reached
          // nobody for six and a half hours. Once: the new run has nothing to resume, so it can't come back here
          const before = Object.values(state.execs)
            .filter((r) => r.id !== run.id && r.sessionId === run.replyTo && r.summary)
            .sort((a, b) => (a.endedAt ?? '').localeCompare(b.endedAt ?? ''))
            .at(-1)
          run.prompt = goneNote(run.ids, before?.summary) + (run.prompt ?? run.said ?? '')
          ev('queued', 'session gone', {
            resume: undefined,
            replyTo: undefined,
            continuing: false,
            costBefore: 0,
            sessionId: randomUUID(),
            error: undefined,
          })
          told(
            'event',
            'Its earlier conversation is gone: it starts a new one, handed what the agent said last and these words.',
          )
          save()
          bus.emit('exec')
          pump()
          return
        }
        // it only continued the ticket's earlier session (or a restart stopped it before its session was saved): start over
        ev('queued', 'session gone', {
          resume: undefined,
          continuing: false,
          costBefore: 0,
          sessionId: randomUUID(),
          error: undefined,
        })
        told('event', 'Its agent session is gone (Claude cleaned it up): starting over in a new one.')
        save()
        bus.emit('exec')
        pump()
        return
      }
      // (as a PR's run: asked once, in the same conversation, for a closing block that can be read)
      if (run.unread && e.resulted && e.turns && !run.error) {
        if (!run.blockAsked) {
          ev('queued', 'closing block unread', {
            continuing: true,
            blockAsked: true,
            costBefore: (run.costBefore ?? 0) + (run.costUsd ?? 0),
          })
          told('event', `Its closing block could not be read (${run.unread}): it is asked for it again, once.`)
          save()
          bus.emit('exec')
          pump()
          return
        }
        run.error = unreadAnswer(run.unread)
      }
      run.continuing = false
      if (e.signal && !e.resulted) {
        run.error ??= `The agent was killed (${e.signal}) before it finished: the machine ran out of memory, or something outside stopped it. Run it again.`
        ev('failed', `killed (${e.signal})`)
        told('error', run.error)
      } else if ((e.code === 0 || e.resulted) && !run.error && e.turns > 0) ev('done', 'result', { phase: 'done' })
      else if ((brokenCli(e.stderr) || brokenCli(run.error)) && e.turns === 0 && mayHeal(key)) {
        // (as a PR's job above: the CLI is repaired where the run ran, and the run goes again)
        const where = cliWhere(run.machine)
        told(
          'event',
          `The claude CLI on ${where} can't start (its native binary is missing). Concierge is repairing it, then runs this again.`,
        )
        save()
        bus.emit('exec')
        void repairCli(run.machine, key)
          .catch((err: Error): Repaired => ({ ok: false, error: err.message }))
          .then((r) => {
            if (state.execs[run.id] !== run || run.state !== 'running') return
            if (r.ok) {
              ev('queued', 'cli repaired', { error: undefined })
              told('event', `Repaired (${r.how}). Running it again.`)
              save()
              bus.emit('exec')
              pump()
              return
            }
            run.error = cliBroken(where, r.error)
            ev('failed', 'cli broken')
            told('error', run.error)
            finished()
          })
        return
      } else {
        run.error ??= brokenCli(e.stderr)
          ? cliBroken(cliWhere(run.machine))
          : short(e.stderr, 400) || `exited with code ${e.code}`
        ev('failed', e.resulted ? 'error result' : `exit ${e.code}`)
        told('error', run.error) // a failed exec run says so in its feed too
      }
      finished()
    },
    onError: (e) => {
      // (as a PR's job: with a process, its close says the rest; refused before there was one, it waits in the queue again)
      if (children.has(key)) return void (run.error = e.message)
      ev('queued', 'refused', { error: undefined })
      note(key, { at: new Date().toISOString(), kind: 'event', text: e.message })
      save()
      bus.emit('exec')
    },
  })
}

/** What this part does when the server starts (server/runner.ts calls each part's, in order). */
export function startExecRuns() {
  void readDevlogs()
  every('devlogs', () => readDevlogs(), 60_000)
  // The logs of the runs a restart left to continue, read now: each is told what it already sent out (ledger.ts), which
  // is read from its log, and that has to be in memory by the time it starts.
  for (const p of Object.values(state.prs)) if (p.job?.continuing) void loadActivity(p.id).catch(() => {})
  for (const r of Object.values(state.execs)) if (r.continuing) void loadActivity(`exec:${r.id}`).catch(() => {})
}
