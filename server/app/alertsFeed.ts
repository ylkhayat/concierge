// --- in-app alerts (toasts and their inbox): what happened to each PR and ticket, as it happens ---
import { HOOKS_DIR } from '../gate.ts'
import { readFile, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stackEndedEarly } from '../side.ts'
import { stale } from '../live.ts'
import { remember as rememberWork } from '../work.ts'
import { ops } from '../actions.ts'
import { assignIssue, issueOf } from '../issues.ts'
import { assignToMe, ticketEnded } from '../linear.ts'
import {
  execCommand,
  handoverGroups,
  gate,
  prepOf,
  prepPrompt,
  repoFor,
  submitPrompt,
  togetherPrompt,
  workNote,
  type Batch,
  type Handover,
} from '../exec.ts'
import { stepHash, type NextSteps } from '../next.ts'
import { pendingOf } from '../reply.ts'
import { alertAs, seeAlerts, whenAlerts } from '../alerts.ts'
import { condition, conditions, storageCondition, whenConditions } from '../conditions.ts'
import { ciChange, gistOf, watchEndOf, type Source } from '../../shared/alerts.ts'
import { randomUUID } from 'node:crypto'
import { fleet } from '../fleet.ts'
import { machines, token as machineToken } from '../machines.ts'
import { call } from '../worker.ts'
import { STOPPED } from '../runner.ts'
import { children, tell, planSpent, bus, note, cancelExec, enqueueExec, ticketBusy } from '../runner.ts'
import { onceIn } from '../effects.ts'
import { spentText } from '../usage.ts'
import { fixTipIn, pendingFor } from '../fixes.ts'
import {
  addWatches,
  jobCheck,
  jobText,
  runCheck,
  startJob,
  tickWatches,
  wakeText,
  type Asked,
  type Watch,
} from '../watch.ts'
import { condEnding, condFromCheck, condLabel, factsOf } from '../conds.ts'
import { condOf, goWake, planGo, prForStep, type Direction, type Go, type GoState, type StepCtx } from '../moves.ts'
import { slot } from '../roles.ts'
import {
  config,
  heldOnCopy,
  jobs,
  overBudget,
  save,
  spentToday,
  state,
  type ExecRun,
  type Job,
  type Pr,
  STATE_DIR,
} from '../store.ts'
import { createHash } from 'node:crypto'
import { every } from '../every.ts'
import { unawaited } from '../unawaited.ts'
import { assertCommand, gateOn, publishOn } from '../publish.ts'
import { ASK, continueExec, pushGrant, stepsFor } from './answers.ts'
import { driveKey, holdWords } from './handoff.ts'
import { tookDirection } from '../run/records.ts'
import { treeChain } from './selfCheck.ts'
import { AUTO_GO_ON, driveStack, runOffer, sendReply } from './stackMoves.ts'
import { execBoard, pollTickets } from './ticketBoard.ts'
import { refsOf, settleHandovers } from './ticketHandover.ts'
import { app, workOfMember } from './works.ts'

export const JOB = {
  review: 'Review',
  revise: 'Revise',
  post: 'Posting the review',
  approve: 'Approving',
  publish: 'Publish',
  reply: 'Your reply',
} as const
export const prTarget = (p: Pr) => ({ kind: 'pr' as const, id: p.id, label: `#${p.number}`, title: p.title })
export const ticketTarget = (id: string) => {
  const t = execBoard.tickets.find((x) => x.id === id)
  return { kind: 'ticket' as const, id, label: id, title: t?.title ?? id }
}
export const asks = (n?: NextSteps) => pendingOf(n) > 0
// what the agent asks, in its own words, so the alert says what to decide instead of "it asks you something"
// the question, or what is next, in a few words: what an alert says an agent asks
export const askDetail = (n?: NextSteps) => {
  const d = n?.decisions ?? []
  if (d.length) return `${gistOf(d[0].question, 80) ?? ''}${d.length > 1 ? ` (+${d.length - 1})` : ''}`
  return n?.actions.length ? n.actions.map((a) => a.label).join(' · ') : ''
}
/** A run's kind (Review, Revise, Ship…) as the source of an alert. */
export const agentOf = (name?: string): Source => ({ kind: 'agent', name: name ?? 'Agent' })
// what a run couldn't do: N commands refused reads as "finished" otherwise
export const refusedNote = (r: { refused?: string[] }) =>
  r.refused?.length
    ? `${r.refused.length} command${r.refused.length > 1 ? 's' : ''} refused (${r.refused[0].slice(0, 90)}${r.refused.length > 1 ? ', …' : ''})`
    : ''
// the plan's window near its end, and the day's budget: each is over by itself, when the window resets or the day ends
export const planAlert = () => {
  // (where another account stands in, or could, the condition of the accounts says it: one line, not two)
  const s = conditions().some((c) => c.id === 'accounts' || c.id === 'stand-in') ? undefined : planSpent()
  condition('plan', s && `Agents are paused: ${spentText(s)}. They pick up where they left off after that.`)
  condition(
    'budget',
    overBudget()
      ? `$${spentToday().toFixed(2)} of $${state.settings.dailyBudgetUsd} is spent. Queued runs wait until tomorrow, or until the budget is higher.`
      : undefined,
  )
}
// the room left on the disk the state is on (one statfs), and whether saves get through: conditions.ts storageCondition
const diskAlert = async () =>
  storageCondition(
    await statfs(STATE_DIR)
      .then((d) => d.bavail * d.bsize)
      .catch(() => undefined),
  )
/** Start picked tickets as a batch: every ticket now, side by side; the ones that share something after their short prep. */
export function startBatch(stacks: string[][], said: string, prep?: Batch['prep']) {
  const at = new Date().toISOString(),
    old = Date.now() - 14 * 86_400_000
  for (const [k, x] of Object.entries(state.batches)) if (Date.parse(x.at) < old) delete state.batches[k]
  const b: Batch = {
    id: randomUUID().slice(0, 8),
    at,
    stacks,
    ...(said && { said }),
    ...(prep && { prep }),
    submitted: {},
  }
  state.batches[b.id] = b
  save()
  const p =
    prep &&
    enqueueExec(prep.ids, repoFor(prep.ids[0], config.exec.repoByPrefix)!, false, {
      label: 'Prep',
      role: 'prep',
      batch: b.id,
      prompt: prepPrompt(prep, said),
      said: said || `Prep: ${prep.task}`,
    })
  // the tickets the prep isn't for start now; its own once it hands over
  return [
    ...(p ? [p] : []),
    ...startWork(
      b,
      b.stacks.flat().filter((id) => !p || !prep.ids.includes(id)),
    ),
  ]
}
/**
 * Ship as one PR: the tickets become one piece of work (one Work: what you say on any of them reaches the run, and
 * they show as one group with one page), worked by one agent together, into one PR, merged on green where allowed.
 */
export function shipTogether(ids: string[], said: string) {
  const repo = repoFor(ids[0], config.exec.repoByPrefix)!
  const first = `ticket:${ids[0]}`,
    { w } = workOfMember(first)
  for (const id of ids.slice(1))
    if (!w.links.some(([a, b]) => a === first && b === `ticket:${id}`)) w.links.push([first, `ticket:${id}`])
  workOfMember(first) // links them into one Work
  if (said) rememberWork(w, first, said)
  save()
  stale('/works')
  const merge = (config.mergeOnGreen ?? []).includes(repo)
  const run = enqueueExec(ids, repo, false, {
    label: merge ? 'Together, one PR, merged on green' : 'Together, one PR',
    prompt: togetherPrompt({ ids, command: execCommand(slot('exec'), ids), merge, said: said || undefined }),
    ...(said && { said }),
  })
  return { run, merge }
}
export const startWork = (b: Batch, ids: string[]) =>
  ids
    .map((id) =>
      enqueueExec([id], repoFor(id, config.exec.repoByPrefix)!, false, {
        batch: b.id,
        ...(b.said && { said: b.said }),
        brief: workNote(b, id),
      }),
    )
    .filter(Boolean)

/** A batch run ended: a prep hands over to the tickets; a ticket ready in a stack submits it once the whole stack is. */
export function batchStep(run: ExecRun) {
  const b = run.batch ? state.batches[run.batch] : undefined,
    key = `exec:${run.id}`,
    at = new Date().toISOString()
  if (!b || run.state !== 'done' || run.role === 'submit') return
  if (run.role === 'prep') {
    const p = prepOf(run.summary ?? '')
    if (!p) {
      note(key, {
        at,
        kind: 'event',
        text: `${b.prep?.ids.join(', ')} wait for the prep: it ended without its PREP line. Answer it, or run it again.`,
      })
      return
    }
    b.prep = {
      ...b.prep!,
      ...p,
      brief: (run.summary ?? '')
        .replace(/^\s*`?PREP\s+\S+`?\s*$/m, '')
        .trim()
        .slice(0, 6000),
    }
    save()
    const started = startWork(b, b.prep!.ids).flatMap((r) => r!.ids)
    note(key, {
      at,
      kind: 'event',
      text: `Prep done${p.branch ? ` on \`${p.branch}\`` : ''}: ${started.join(', ')} start now, side by side.`,
    })
    return
  }
  for (const s of b.stacks) {
    if (s.length < 2 || b.submitted[s[0]] || !run.ids.some((id) => s.includes(id))) continue
    const g = gate(s, Object.values(state.execs), b.id)
    if ('go' in g) {
      const r = enqueueExec(s, repoFor(s[0], config.exec.repoByPrefix)!, false, {
        label: 'Submit stack',
        role: 'submit',
        batch: b.id,
        prompt: submitPrompt(g.go, execCommand(slot('exec'), s)),
      })
      if (r) {
        b.submitted[s[0]] = r.id
        save()
      }
      note(key, {
        at,
        kind: 'event',
        text: r
          ? `All of ${s.join(' → ')} are ready: submitting them as one stack.`
          : `${s.join(' → ')} are ready, but the submit couldn't start (one is busy). Run it again once they're free.`,
      })
    } else if (run.ids.some((id) => g.ready.includes(id)))
      note(key, {
        at,
        kind: 'event',
        text: `Ready. The stack ${s.join(' → ')} is submitted once ${g.waiting.join(', ')} ${g.waiting.length === 1 ? 'is' : 'are'} too.`,
      })
  }
}

/**
 * A run handed work to another ticket: that ticket is assigned to you and gets its own run with the brief, so its
 * progress is tracked there; the handing run's activity says where it went.
 */
/**
 * An act that leaves the machine (a run started on a ticket, reviewers asked again), done once: true the first time its
 * key is seen within `ms`, and recorded before the act. The same answer read twice, a Go pressed again or a restart
 * mid-way finds the key and does nothing: before, each started the run or made the request again.
 */
export function once(key: string, ms = 86_400_000): boolean {
  const first = onceIn((state.effects ??= {}), key, ms)
  if (first) save('effects')
  return first
}
export async function handOver(from: ExecRun | { src: string; key: string }, hs: Handover[]) {
  const src = 'src' in from ? from.src : from.ids.join(', '),
    key = 'src' in from ? from.key : `exec:${from.id}`,
    at = () => new Date().toISOString()
  // ponytail: one run per repo, its tickets in the order handed, so a later one can stack on an earlier one's branch
  for (const [repo, group] of handoverGroups(hs, (id) => repoFor(id, config.exec.repoByPrefix))) {
    const ids = group.map((h) => h.id),
      names = ids.join(', ')
    // a ticket that is over in Linear (deleted, cancelled, done) gets no work: said, nothing started. What is left is
    // a follow-up: a new ticket that names the old one
    const over = (
      await Promise.all(ids.map(async (id) => ({ id, why: issueOf(id) ? undefined : await ticketEnded(id) })))
    ).filter((x) => x.why)
    if (over.length) {
      note(key, {
        at: at(),
        kind: 'error',
        text: `Not handed over to ${names}: ${over.map((x) => `${x.id} is ${x.why}`).join(', ')} in Linear. Hand it to a new ticket instead, as a follow-up of ${over.map((x) => x.id).join(', ')} (to: "new", its brief starting "Follow-up of ${over[0].id}").`,
      })
      continue
    }
    if (!repo) {
      note(key, {
        at: at(),
        kind: 'error',
        text: `Not handed over to ${names}: no repository is mapped for ${ids[0].split('-')[0]} (Settings › Workflows).`,
      })
      continue
    }
    if (ids.some(ticketBusy)) {
      note(key, {
        at: at(),
        kind: 'event',
        text: `${names} already ${ids.length === 1 ? 'has' : 'have'} a run going; the handover waits for you there.`,
      })
      continue
    }
    // the same brief to the same ticket from the same place: handed once (an answer read again, a Go pressed again)
    if (!once(`handover:${key}:${names}:${stepHash(group.map((h) => h.brief).join(' '))}`)) {
      note(key, {
        at: at(),
        kind: 'event',
        text: `${names}: this was handed over already, so no second run was started.`,
      })
      continue
    }
    const assigned = (
      await Promise.all(
        ids.map((id) =>
          (issueOf(id) ? assignIssue(id) : assignToMe(id)).then(
            () => '',
            (e: Error) =>
              ` ${id} could not be assigned to you (${e.message}); do that in ${issueOf(id) ? 'GitHub' : 'Linear'}.`,
          ),
        ),
      )
    ).join('')
    const cmd = slot('exec') ? execCommand(slot('exec'), ids) : ''
    const brief = group.map((h) => (ids.length > 1 ? `${h.id}:\n${h.brief}` : h.brief)).join('\n\n')
    const next = enqueueExec(ids, repo, false, {
      label: `Handed over from ${src}`,
      prompt: `${cmd}\n\nHanded over from ${src}, whose run decided this:\n${brief}`.trim(),
    })
    note(key, {
      at: at(),
      kind: 'event',
      text: next
        ? `Handed over to ${names}: ${ids.length === 1 ? 'its own run' : 'one run for them, in this order,'} started, and its progress shows on ${ids[0]}.${assigned}\n${brief}`
        : `Could not start ${names}'s run.${assigned}`,
    })
    if (next)
      for (const id of ids)
        alertAs(ticketTarget(id), {
          action: 'handed-over',
          tone: 'info',
          source: { kind: 'agent', name: src },
          detail: 'its run started',
          text: `Handed over from ${src}: its run started`,
        })
  }
  void pollTickets()
}

/** Whom a watch, a job or a side mission wakes: a PR's run, or a ticket's or stack's. False when it can't be told now. */
export function wakeKey(key: string, text: string): boolean {
  // owed until a session takes it (outbox.ts): written first, removed only once it reached a session or started a run.
  // What couldn't be delivered now (its ticket busy for a moment) is tried again, never dropped
  const job = jobs.enqueue('wake', wakeId(key, text), { key, text } satisfies Wake, {
    ttlMs: WAKE_KEEP,
    ...WAKE_RETRY,
  }).job
  const [mine] = jobs.claim({ kinds: ['wake'], key: job.key })
  if (mine) settleWake(mine.id, key, text)
  return true
}
type Wake = { key: string; text: string }
// owed for a day (what nobody took by then is about a state of things long gone); tried again every minute, never given up on before that
const WAKE_KEEP = 86_400_000
const WAKE_RETRY = { maxAttempts: 100_000, backoffMs: 60_000 }
const wakeId = (key: string, text: string) => createHash('sha256').update(`${key}\n${text}`).digest('hex').slice(0, 16)
/** A claimed wake: told (done), or put back for a minute when its ticket is busy (that is not a failed attempt). */
function settleWake(id: string, key: string, text: string) {
  if (deliverTo(key, text)) jobs.complete(id)
  else jobs.defer(id, 60_000)
}
/** Deliver a wake: true when a session has it (told, or held for one that is queued) or a run started with it. */
export function deliverTo(key: string, text: string): boolean {
  if (key.startsWith('exec:')) {
    const r = state.execs[key.slice(5)]
    if (!r) return false
    if (r.state === 'queued') {
      holdWords(r, key, text)
      return true
    }
    // a run that ended has no agent to tell: it goes on in its session (tell is only for one still running)
    return tell(key, text, continueExec(r, false)) !== 'idle' || continueExec(r, false)(text)
  }
  return !!state.prs[key] && !!sendReply(state.prs[key], text)
}
/** What is still owed is tried again: the ticket that was busy is free now. One with nobody left to tell is dropped. */
export function flushOutbox() {
  // (on an older copy of the state, the newest asked for: these may have been told already)
  if (fleet.elsewhere() || heldOnCopy()) return
  const owed = jobs.claim({ kinds: ['wake'], limit: 100 })
  for (const j of owed) {
    const { key, text } = j.payload as Wake
    const r = key.startsWith('exec:') ? state.execs[key.slice(5)] : undefined
    if (key.startsWith('exec:') ? !r : !state.prs[key]) {
      jobs.complete(j.id) // nobody left to tell
      continue
    }
    if (r && r.state !== 'queued' && !children.has(key) && r.ids.some(ticketBusy)) {
      jobs.defer(j.id, 60_000) // no agent of its own to tell and its ticket is held by a run: after that one
      continue
    }
    settleWake(j.id, key, text)
  }
  if (owed.length) save()
}
/** A go's job or watch, started (again, on a retry): leased to the go, so its end joins the go's results. */
export function startWait(
  key: string,
  repo: string,
  p: Pr | undefined,
  g: Go,
  st: Go['steps'][number],
  m: Direction['steps'][number],
) {
  const cond = m.act === 'watch' ? condOf(m, p?.number) : undefined
  const check = m.act !== 'watch' ? '' : cond ? condLabel(cond) : m.check
  if (check === undefined) throw new Error('no pull request to watch: give it a PR number')
  const [w] = addWatches((state.watches ??= {}), key, repo, [
    {
      check,
      then: `part of "${g.dir}"`,
      ...(cond && { cond }),
      every: m.every,
      for: m.for,
      ...(m.act === 'job' && { run: m.run, ...(m.at && { at: m.at }) }),
    },
  ])
  w.group = g.id
  if (m.on) w.need = m.on
  Object.assign(st, {
    watch: w.id,
    move: m,
    state: m.act === 'job' ? 'started' : 'running',
    note: undefined,
    log: undefined,
  })
  if (
    m.act === 'job' &&
    m.on &&
    !jobHost(m.on) &&
    (m.on !== 'vpn'
      ? m.on !== fleet.machine
      : !!state.settings.jobMachine && state.settings.jobMachine !== fleet.machine)
  )
    st.note = `${m.on === 'vpn' ? state.settings.jobMachine : m.on} doesn't answer: it runs here`
}

/** A watch ended before it held: its job (here or on its machine) stopped, its worktree given back. */
export async function endWatch(w: Watch) {
  if (w.job && w.on) {
    const m = machines.get(w.on)
    if (m) await call(m.base, machineToken(), 'POST', '/x/job-end', { w, met: false }, 60_000).catch(() => {})
  } else if (w.job) {
    if (w.job.pid) {
      try {
        process.kill(-w.job.pid, 'SIGTERM')
      } catch {
        /* gone */
      }
    }
    if (w.job.dir)
      await promisify(execFile)(join(HOOKS_DIR, 'bin', 'concierge-wt'), ['done', w.job.dir], { cwd: w.job.dir }).catch(
        () => {},
      )
  }
  delete state.watches![w.id]
}
/**
 * A run you stopped: what it had going stops with it (its watches and jobs, its side quests, the words held for their
 * end). Before, a watch of a cancelled run fired later and started a new run on the work you had stopped.
 */
export async function dropLeases(key: string) {
  for (const w of Object.values(state.watches ?? {}).filter((x) => x.key === key)) await endWatch(w)
  for (const r of Object.values(state.execs))
    if (r.role === 'side' && r.parent === key && (r.state === 'running' || r.state === 'queued')) cancelExec(r.id)
  const g = state.goes?.[key]
  if (g) {
    for (const st of g.steps)
      if (st.state === 'started' || st.state === 'running' || st.state === 'held') {
        st.state = 'cancelled'
        st.note = 'you stopped the run'
      }
    g.woke = new Date().toISOString()
  }
  save()
  bus.emit('change')
}

/** What a go couldn't do, for its agent: never a stop, a turn to adapt. */
// (a step Concierge can't do from where it runs, and the same failure told twice, each get their own way out: the note
// used to say find why and never "run it yourself", so the agent offered the same step again, Concierge failed it again
// for the same reason, and the two went round at a run each time until you stepped in)
export const NOT_HERE = /no checkout of|no clone of|publish from there/
export const adaptTold = new Map<string, number>()
export const adaptWords = (dir: string, failed: { text: string; note?: string }[], again: boolean) => {
  const list = failed.map((x) => `- ${x.text}: ${x.note ?? 'failed'}`).join('\n')
  const away = failed.some((x) => NOT_HERE.test(x.note ?? ''))
  const way = away
    ? `Concierge can't do this from the machine it runs on: the repository's checkout isn't there, it is where you work. This step was asked for, so do it yourself in your checkout (the rebase onto the base, the push with --force-with-lease on the head the PR is at), then say what you did. Don't offer the same action again: it fails the same way.`
    : again
      ? `This is the same failure as the last time, so the same step fails again: don't offer it again. Do what it was for yourself if you can; if you can't, end with one decide for the user that says exactly what blocks it.`
      : `Nothing stops here: find why (read the PRs and branches as they are now, they may have moved), fix what you can in this turn, and end with directions that get past it (another action, a side quest, a job, a decide). Never "run it yourself".`
  return `Concierge couldn't run all of "${dir}":\n${list}\n\n${way}`
}
export const adaptNote = (g: Go) => {
  const failed = g.steps.filter((x) => x.state === 'failed'),
    sig = failed.map((x) => `${x.text}|${x.note}`).join('\n')
  const n = (adaptTold.get(sig) ?? 0) + 1
  adaptTold.set(sig, n)
  if (adaptTold.size > 200) adaptTold.delete(adaptTold.keys().next().value!)
  return adaptWords(g.dir, failed, n > 1)
}

/** The actions a go started, followed to their end: done, or failed and its agent told (once all of the go has ended). */
export function goOps(): boolean {
  let changed = false
  for (const [key, g] of Object.entries(state.goes ?? {}))
    for (const st of g.steps) {
      if (!st.op || st.state !== 'running') continue
      const o = ops.get(st.op)
      if (!o || o.state === 'running') continue
      const bad = o.state === 'failed'
      Object.assign(st, {
        state: bad ? 'failed' : 'done',
        note: ((bad ? (o.error ?? o.result) : o.result) ?? o.last ?? '').slice(0, 300) || undefined,
      })
      delete st.op
      changed = true
      if (bad) g.results.push(`"${st.text}" failed: ${st.note ?? ''}`)
      if (!groupOpen(g)) {
        const failed = g.steps.some((x) => x.state === 'failed')
        if (failed || g.steps.some((x) => x.state === 'held')) {
          g.woke = new Date().toISOString()
          for (const x of g.steps) if (x.state === 'held') x.state = 'sent'
          wakeKey(key, failed ? `${goWake(g)}\n\n${adaptNote(g)}` : goWake(g))
        }
      }
    }
  return changed
}
/** A side quest's whole brief: it knows only this (and the repo). */
export const sidePrompt = (
  m: Direction['steps'][number],
  p?: Pr,
) => `A side quest, started from ${p ? `PR #${p.number}` : 'another run'}'s next moves: fix one blocker so that work can go on. Not the main task: only this.

${m.brief ?? m.text}

Work in a worktree of your own from ${m.at ?? 'the default branch'} (never another run's). Find the cause before the fix: the smallest change that holds. When it needs to land, commit on a branch of its own, push it and open a PR, then name it. If the blocker isn't real or isn't fixable here, say why. End with one line \`SIDE done: <what changed: branch, commit, PR>\` or \`SIDE failed: <why>\`.`

/** A side quest ended: its line to its go (the agent is woken once the go's last job, watch or side quest ends), or straight to whom it wakes. */
export function sideEnded(): boolean {
  let changed = false
  for (const r of Object.values(state.execs)) {
    if (r.role !== 'side' || !r.parent || !(r.state === 'done' || STOPPED.has(r.state))) continue
    const to = r.parent,
      g = r.group ? state.goes?.[to] : undefined,
      st = g?.id === r.group ? g!.steps.find((x) => x.run === r.id) : undefined
    if (g && !st) continue // told already (or its go was replaced)
    const said =
      /SIDE (done|failed):.*/.exec(r.summary ?? '')?.[0] ??
      (r.state === 'done'
        ? (r.summary ?? 'It ended without saying.').slice(-1500)
        : `It ${r.state}${r.error ? `: ${r.error}` : ''}.`)
    const text = `The side quest "${r.said}" ended (${r.prs.length ? r.prs.map((x) => `#${x.number}`).join(', ') : 'no PR'}): ${said}`
    const ok = r.state === 'done' && !/SIDE failed/.test(said)
    changed = true
    if (!g || !st) {
      wakeKey(to, text)
      delete r.parent
      continue
    }
    Object.assign(st, { state: ok ? 'done' : 'failed', note: said.slice(0, 300) })
    delete st.run
    delete r.parent
    g.results.push(text)
    if (!groupOpen(g)) {
      g.woke = new Date().toISOString()
      for (const x of g.steps) if (x.state === 'held') x.state = 'sent'
      wakeKey(to, goWake(g))
    }
  }
  return changed
}
/** A go still has a job, watch or side quest running. */
export const groupOpen = (g: Go, but?: string) =>
  Object.values(state.watches ?? {}).some((o) => o.id !== but && o.group === g.id) || g.steps.some((x) => x.run || x.op)
/** A watch's end to its agent: at once, or, one of a go's, kept until the last of them ends and then all together. */
export function deliver(w: Watch, text: string, ok: boolean, why?: string): boolean {
  const g = w.group ? state.goes?.[w.key] : undefined
  if (!g || g.id !== w.group) return wakeKey(w.key, text)
  g.results.push(text)
  const st = g.steps.find((x) => x.watch === w.id)
  if (st)
    Object.assign(st, {
      state: ok ? 'done' : 'failed',
      ...(why && { note: `can't run: ${why}` }),
      ...(w.job?.log && { log: w.job.log }),
      ...(w.on && { on: w.on }),
    })
  if (!groupOpen(g, w.id)) {
    g.woke = new Date().toISOString()
    for (const x of g.steps) if (x.state === 'held') x.state = 'sent'
    wakeKey(w.key, g.steps.some((x) => x.state === 'failed') ? `${goWake(g)}\n\n${adaptNote(g)}` : goWake(g)) // what failed is a turn to adapt, as for an action
  }
  return true
}
/** The items a run key stands for: a PR, or the tickets of a ship run. */
export const targetsOfKey = (key: string) =>
  key.startsWith('exec:')
    ? (state.execs[key.slice(5)]?.ids ?? []).map(ticketTarget)
    : state.prs[key]
      ? [prTarget(state.prs[key])]
      : []
/** A job ended or a watch fired (or ran out): you hear of it, on each item its run is about. */
export function watchEnded(w: Watch, ok: boolean, how: string) {
  for (const t of targetsOfKey(w.key)) alertAs(t, watchEndOf(w, ok, how))
}
/** CI on your PRs: said in its Activity, and to you, when it turns red or green on the head (the first sight of a PR only records). */
export const ciWas = new Map<string, string>()
export function ciChanges() {
  for (const p of Object.values(state.prs)) {
    if (!p.mine || p.closed) {
      ciWas.delete(p.id)
      continue
    }
    const now =
        p.ci && p.ci.sha === p.headSha && (p.ci.state === 'failure' || p.ci.state === 'success') ? p.ci.state : 'other',
      was = ciWas.get(p.id)
    ciWas.set(p.id, now)
    const action = ciChange(was, now as 'failure' | 'success' | 'other')
    if (!action) continue
    const red = Array.isArray(p.ci?.failing) ? p.ci.failing.join(', ') : ''
    note(`pr:${p.id}`, {
      at: new Date().toISOString(),
      kind: 'event',
      text: now === 'failure' ? `CI failed${red && `: ${red}`}` : 'CI is green',
    })
    alertAs(prTarget(p), {
      action,
      tone: now === 'failure' ? 'warn' : 'ok',
      needs: now === 'failure',
      source: { kind: 'ci' },
      detail: now === 'failure' ? gistOf(red || undefined, 50) : undefined,
    })
  }
}
/** A watch held (or ran out of time): its agent is woken with what it said it would do. A job: with how it ended. */
export async function wakeWatch(w: Watch, met: boolean, blocked?: boolean): Promise<boolean> {
  const at = new Date().toISOString(),
    where = w.key.startsWith('exec:') ? w.key : `pr:${w.key}`
  if (w.job && w.on) {
    // it ran on another machine: that one stops it (out of time), gives the worktree back and reads how it ended
    const m = machines.get(w.on)
    const text = m
      ? await call<string>(m.base, machineToken(), 'POST', '/x/job-end', { w, met }, 60_000).catch(() => undefined)
      : undefined
    if (!text) return false // it can't be reached now: tried again on the next pass
    note(where, { at, kind: 'event', text: `The job on ${w.on} ended: ${w.job.cmd.slice(0, 200)}` })
    watchEnded(
      w,
      met && /exit code 0\b/.test(text),
      /exit code \d+/.exec(text)?.[0] ?? (met ? 'ended' : 'ran out of time'),
    )
    return deliver(w, text, met && /exit code 0\b/.test(text))
  }
  if (w.job) {
    if (!met && w.job.pid) {
      try {
        process.kill(-w.job.pid, 'SIGTERM')
      } catch {
        /* gone */
      }
    }
    if (w.job.dir)
      await promisify(execFile)(join(HOOKS_DIR, 'bin', 'concierge-wt'), ['done', w.job.dir], { cwd: w.job.dir }).catch(
        () => {},
      )
    const t = state.background?.[w.key]?.find((x) => x.id === `side-${w.id}`)
    if (t && !t.endedAt && !t.stoppedAt) t.endedAt = at
    note(where, { at, kind: 'event', text: `The job on the side ended: ${w.job.cmd.slice(0, 200)}` })
    const text = await jobText(w, met)
    watchEnded(
      w,
      met && /exit code 0\b/.test(text),
      w.job.error ? "didn't start" : (/exit code \d+/.exec(text)?.[0] ?? (met ? 'ended' : 'ran out of time')),
    )
    return deliver(w, text, met && /exit code 0\b/.test(text))
  }
  if (blocked && w.blocked) {
    note(where, { at, kind: 'event', text: `The watch can't hold: ${w.blocked.why}` })
    const past = w.blocked.action
      ? ` Offer the ${w.blocked.action} action (one of Concierge's actions) as a step to get past it, then the watch again.`
      : ' Offer what gets past it as a step (an action, a side quest, a decide), then the watch again.'
    watchEnded(w, false, gistOf(w.blocked.why, 60) ?? "can't hold")
    return deliver(
      w,
      `The watch you left (${w.check}) can't hold as things are: ${w.blocked.why}. You meant to: ${w.then}.${past}`,
      false,
      w.blocked.why,
    )
  }
  note(where, {
    at,
    kind: 'event',
    text: met ? `The watch held: ${w.then}` : `The watch ran out of time: ${w.check}`,
  })
  watchEnded(w, met, 'never held')
  return deliver(w, wakeText(w, met), met)
}
/** Start the jobs not started yet: a worktree each, at its ref (a PR's branch by default), shown as the run's background work. */
export async function startJobs(): Promise<boolean> {
  let started = false
  for (const w of Object.values(state.watches ?? {})) {
    if (!w.job || w.job.pid || w.job.error) continue
    const p = state.prs[w.key],
      ref = w.job.at ?? (p ? `origin/${p.head}` : 'origin/HEAD')
    started = true
    // on the machine you chose for jobs (the one on your VPN), when that isn't this one
    const on = jobHost(w.need)
    if (on) {
      const r = await call<{ job: Watch['job']; check: string }>(
        on.base,
        machineToken(),
        'POST',
        '/x/job-start',
        { w, ref },
        1_900_000,
      ).catch((e: Error) => ({ job: { ...w.job!, error: `${on.name} didn't take it: ${e.message}` }, check: 'true' }))
      Object.assign(w, { job: r.job, check: r.check, on: on.name })
    } else if (!config.repos[w.repo]) {
      w.job.error = `no clone of ${w.repo} on this machine`
      continue
    } else await startJob(w, config.repos[w.repo], ref, join(HOOKS_DIR, 'bin', 'concierge-wt'), join(STATE_DIR, 'jobs'))
    const at = new Date().toISOString(),
      where = w.key.startsWith('exec:') ? w.key : `pr:${w.key}`
    // shown with the run's background work (stoppable there, its output read live); told is set: the job's end wakes it, once.
    // ponytail: one on another machine only in Running's watches (its processes and log are there, not here)
    if (w.job.pid && !w.on)
      ((state.background ??= {})[w.key] ??= []).push({
        id: `side-${w.id}`,
        kind: 'detached',
        cmd: w.job.cmd.slice(0, 400),
        at,
        output: w.job.log,
        told: at,
      })
    note(where, {
      at,
      kind: w.job.error ? 'error' : 'event',
      text: w.job.error
        ? `The job couldn't start: ${w.job.error}`
        : `Running on the side${w.on ? ` on ${w.on}` : ''}, in a worktree of its own: \`${w.job.cmd.slice(0, 300)}\`. Its agent is woken when it ends (at the latest ${w.until.slice(11, 16)} UTC), then: ${w.then}`,
    })
  }
  return started
}
/** The machine jobs go to: the one chosen, when it's another one and it answers; else none (they run here). */
export function jobHost(need?: string) {
  const n = need && need !== 'vpn' ? need : state.settings.jobMachine,
    m = n && n !== fleet.machine ? machines.get(n) : undefined
  // publishing off and enforced: a machine whose build doesn't hold a job to it (publish.ts) runs none; it runs here
  if (m?.status && gateOn() && !publishOn() && !m.status.takes?.includes('publish-gate')) return undefined
  return m?.status ? m : undefined
}

/** A rebased branch's fix, landed by Concierge: its marked ref force-pushed with a lease on the head the PR is at, so
 *  anything pushed meanwhile makes it fail instead of being overwritten. You confirmed it (the Go's publish step). */
export async function forcePush(p: Pr, said: boolean): Promise<string> {
  const on = p.job?.machine && p.job.machine !== fleet.machine ? p.job.machine : undefined
  if (on) {
    if (said) throw new Error(`the fix is on ${on}: publish from there`)
    return ''
  } // ponytail: this machine's clone only, /x/ route when needed
  const dir = config.repos[p.repo]
  if (!dir) {
    if (said) throw new Error(`no clone of ${p.repo} here`)
    return ''
  }
  const git = (args: string[]) => {
    assertCommand('git', args, p.repo)
    return promisify(execFile)('git', args, { cwd: dir, timeout: 120_000 }).then((r) => r.stdout.trim())
  }
  // the mark, or (you asked for the force-push) the ledger's newest pending fix: the mark is emptied into the ledger
  // when a run ends and isn't there after a restart, which read as "no fix is marked to push" for fixes Concierge held
  // (fixes.ts fixTip). Only when asked: a held fix made on an older head is Publish's to land, never to force over the PR
  const tip = await fixTipIn(dir, p.head, said ? pendingFor(state.fixes, p.id) : [])
  const sha = tip.sha ?? ''
  if (!sha) {
    if (said) throw new Error(tip.gone ?? 'no fix is marked to push')
    return ''
  }
  if (sha === p.headSha) return said ? 'already pushed' : ''
  // a plain fast-forward is Publish's own landing; only a rebased (diverged) fix is force-pushed
  if (
    await git(['merge-base', '--is-ancestor', p.headSha ?? '', sha]).then(
      () => true,
      () => false,
    )
  )
    return ''
  await git([
    '-c',
    'core.hooksPath=/dev/null',
    'push',
    `--force-with-lease=refs/heads/${p.head}:${p.headSha}`,
    'origin',
    `${sha}:refs/heads/${p.head}`,
  ]).catch((e: Error & { stderr?: string }) => {
    throw new Error(`the push was refused: ${(e.stderr || e.message).trim().split('\n').pop()}`)
  })
  note(`pr:${p.id}`, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `Force-pushed ${sha.slice(0, 9)} to ${p.head} (with lease on ${p.headSha?.slice(0, 9)}), as you chose`,
  })
  p.headSha = sha
  save()
  bus.emit('change')
  return `force-pushed ${sha.slice(0, 9)}`
}

/**
 * Go with a direction you chose (moves.ts): Concierge's own steps now (jobs and watches leased to the go, so the agent
 * is woken once with all their results), the agent's in one message, at once or when those end. Kept as the holder's
 * go, which the card follows.
 */
export async function goWith(
  key: string,
  repo: string,
  p: Pr | undefined,
  d: Direction,
  ticked: Record<number, boolean>,
  picks: Record<number, number>,
  words: string,
): Promise<Go> {
  // a stack's agent: its publish is the stack's Publish, its actions the stack's
  // (its id names its bottom PR, STACK-<repo name>-<number>: read straight from it, not through the tree as it is now)
  const sk =
    key.startsWith('exec:') && state.execs[key.slice(5)]?.role === 'stack'
      ? /^STACK-(.+)-(\d+)$/.exec(state.execs[key.slice(5)].ids[0])
      : null
  const sr = sk
    ? Object.values(state.prs).find((x) => !x.closed && x.number === Number(sk[2]) && x.repo.split('/')[1] === sk[1])
    : undefined
  // a ticket's run whose work lives in a PR (handed over, or it opened one): its PR steps go to that PR, the newest
  const er = key.startsWith('exec:') && !sk ? state.execs[key.slice(5)] : undefined
  const tps = er
    ? [...er.ids.flatMap((id) => state.handed?.[id]?.to ?? []), ...er.prs]
        .map((r) => state.prs[`${r.repo}#${r.number}`])
        .filter((x): x is Pr => !!x && !x.closed && !!x.mine)
    : []
  // the stack's PRs, bottom to top: from its bottom PR, or (that one merged since) every open PR of yours built on it
  const sps = !sk
    ? []
    : sr
      ? treeChain(sr)
          .map((x) => state.prs[`${x.repo}#${x.number}`])
          .filter((x): x is Pr => !!x && !x.closed && !!x.mine)
      : Object.values(state.prs)
          .filter(
            (x) =>
              !x.closed &&
              !!x.mine &&
              x.repo.split('/')[1] === sk[1] &&
              x.stack?.some((r) => r.number === Number(sk[2])),
          )
          .sort(
            (a, b) =>
              a.stack!.findIndex((r) => r.number === a.number) - b.stack!.findIndex((r) => r.number === b.number) ||
              a.number - b.number,
          )
  // the PR each publish or action step is for, from any run (moves.ts prForStep): a PR's own go, a ticket's PRs, a stack's
  const held = p ? [p] : sk ? sps : tps
  const ctx: StepCtx = p
    ? { pr: p.number }
    : sk
      ? { stack: sps.map((x) => x.number) }
      : { prs: tps.map((x) => x.number) }
  const prOf = (m: Direction['steps'][number]) => {
    const find = (n: number) =>
      held.find((x) => x.number === n) ??
      Object.values(state.prs).find(
        (x) => x.repo === (held[0]?.repo ?? repo) && x.number === n && !!x.mine && !x.closed,
      )
    const t = prForStep(m, ctx),
      on = t && find(t.pr)
    if (on) return { on, scope: t!.scope }
    const u = prForStep({ ...m, pr: undefined }, ctx),
      other = u && find(u.pr) // it named a PR that isn't yours or isn't open: the run's own
    return other ? { on: other, scope: u!.scope } : undefined
  }
  // Publish is Concierge's from every run of yours: it lands a PR's fixes, or (a ticket with no PR yet) has the ticket's
  // run push its branch and open one. Only on someone else's PR is posting the agent's own step. Before, a ticket's or
  // a stack's run with no PR found gave its publish to an agent that may not push: "0 step(s) Concierge runs", four times
  if (p && !p.mine) d = { ...d, steps: d.steps.map((m) => (m.act === 'publish' ? { ...m, act: 'agent' as const } : m)) }
  const was = state.goes?.[key],
    again = was?.dir === d.title ? (was.again ?? 0) + 1 : 0 // the same direction, chosen again
  const plan = planGo(d, ticked, picks, words, again),
    at = new Date().toISOString()
  const g: Go = {
    id: randomUUID().slice(0, 8),
    dir: d.title,
    at,
    ...(again && { again }),
    steps: [],
    message: plan.message,
    results: [],
  }
  const where = key.startsWith('exec:') ? key : `pr:${key}`
  // a new go takes the place of the one before it: what that one still had running (its watches and jobs, its side
  // quests) ends here. Left alive, each woke the agent later with a result of a plan you had moved on from
  for (const w of Object.values(state.watches ?? {}).filter((x) => x.key === key && x.group)) await endWatch(w)
  for (const r of Object.values(state.execs))
    if (r.role === 'side' && r.parent === key && (r.state === 'running' || r.state === 'queued')) cancelExec(r.id)
  // shown from the start: every step it will run marked starting, so the card answers the click at once
  tookDirection(key, d.title, at) // (before its agent is woken: it is the run that ended which offered it)
  ;(state.goes ??= {})[key] = g
  g.steps.push(...plan.side.map((m) => ({ i: m.i, act: m.act, text: m.text, state: 'started' as const })))
  save(`goes/${key}`) // before any of it is run
  bus.emit('change')
  let published: 'done' | 'sent' | undefined
  const toAgent: string[] = [] // publish steps Concierge had nothing for: the agent's to do
  let pushOrder = '' // a ticket with no PR yet: its run is told to push its branch and open the PR (the ticket page's own button)
  const headBefore = p?.headSha
  let broke: string | undefined // a step failed: the ones after it don't run (a job after a push must test the pushed code)
  for (const m of plan.side) {
    const st = g.steps.find((x) => x.i === m.i && x.text === m.text)! // marked starting above
    if (broke) {
      st.state = 'failed'
      st.note = `not run: "${broke}" failed first`
      continue
    }
    // a job after a publish tests the pushed code: the PR's head must have moved
    if (m.act === 'job' && published && p && p.headSha === headBefore) {
      st.state = 'failed'
      st.note = "not run: the push hasn't landed, so it would test the old head"
      broke = m.text
      continue
    }
    try {
      if (m.act === 'job' || m.act === 'watch') startWait(key, repo, p, g, st, m)
      else if (m.act === 'side') {
        // a fresh agent, no ticket: its own id (its session is its own), woken back here when it ends (sideEnded)
        const run = enqueueExec([`SIDE-${g.id}${m.i}`], repo, false, {
          label: 'Side quest',
          role: 'side',
          said: m.text,
          prompt: sidePrompt(m, p),
          byYou: true,
        })
        if (!run) throw new Error(`no clone of ${repo} here to start it in`)
        Object.assign(run, { parent: key, group: g.id })
        st.run = run.id
        st.state = 'running'
      } else if (m.act === 'handover') {
        const to = m.to!,
          n = /^#(\d+)$/.exec(to)?.[1]
        if (n) {
          const peer = Object.values(state.prs).find(
            (x) => x.repo === repo && x.number === Number(n) && x.mine && !x.closed,
          )
          if (!peer) throw new Error(`#${n} isn't one of your open PRs`)
          sendReply(peer, m.brief ?? m.text)
          note(where, {
            at: new Date().toISOString(),
            kind: 'event',
            text: `Handed over to #${n}: its agent has the brief.\n${m.brief ?? m.text}`,
          })
        } else if (to === 'new') {
          // from a stack's or a ticket's run: named after the top PR it holds (new work sits on top of the stack)
          const from = p ?? held.at(-1)
          if (!from) throw new Error('a new ticket is handed from a PR, and this run has none')
          const r = await app.request('/api/handover/new', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prId: from.id, label: m.text, brief: m.brief ?? m.text }),
          })
          if (!r.ok)
            throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`)
        } else
          await handOver({ src: p ? `#${p.number}` : key, key: where }, [
            { id: to.toUpperCase(), brief: m.brief ?? m.text },
          ])
        st.state = 'done'
      } else if (m.act === 'publish' && published) {
        // one Publish pushes and posts everything: the steps after the first are part of it
        st.state = published
        st.note = 'with the Publish above'
      } else if (m.act === 'publish' || m.act === 'action') {
        const t = prOf(m),
          on = t?.on
        if (!on && m.act === 'publish' && er) {
          // nothing pushed yet, so there is no PR to land on: the ticket's own run pushes its branch and opens the PR,
          // told in so many words that this push is yours (it is otherwise told never to). In the go's one message
          const o = er.ids.map((id) => er.outcomes[id]).find((x) => x?.branch)
          pushOrder = `Push ${o?.branch ?? "this ticket's branch"} and open its PR now (stacked with gh stack if it sits on another PR's branch). I chose this in Concierge: for a ticket with no PR yet this push is yours to do, now. End with the shipped line.`
          st.state = 'sent'
          st.note = "no PR yet: the ticket's run pushes its branch and opens it"
          published = 'sent'
          continue
        }
        if (!on)
          throw new Error(
            sk
              ? "none of the stack's PRs is open any more: nothing to run it on"
              : `${m.act === 'publish' ? 'Publish' : 'an action'} is for a PR, and this run has none`,
          )
        if (m.act === 'publish' && t.scope === 'this' && (p || m.force))
          st.note = (await forcePush(on, !!m.force)) || undefined
        const post = (path: string, body: object) =>
          app.request(path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        const r =
          m.act === 'publish'
            ? await (t.scope === 'stack'
                ? post('/api/stacks/publish', { pr: on.id })
                : post(`/api/prs/${encodeURIComponent(on.id)}/publish`, {}))
            : await post(`/api/prs/${encodeURIComponent(on.id)}/actions`, {
                action: m.action,
                scope: t.scope,
                // a rebase that a Publish follows in this plan stays here, unpushed: Publish pushes it with the rest in one push
                hold:
                  m.action === 'smart-rebase' &&
                  (!!m.hold || plan.side.slice(plan.side.indexOf(m) + 1).some((x) => x.act === 'publish')),
              })
        const j = (await r.json().catch(() => ({}))) as { error?: string; landing?: number[]; posting?: number[] }
        // pushed already and nothing else to post is fine; anything else refused is a failure
        if (!r.ok && !(st.note && /nothing is ready|nothing to publish/i.test(j.error ?? '')))
          throw new Error(j.error ?? `HTTP ${r.status}`)
        // Concierge landed it (or force-pushed it) is done; handed to an agent run is only sent, not landed yet
        // an action runs on after it started (a rebase, a link): followed until it ends (goOps), failed or done
        if (m.act === 'action') {
          st.state = 'running'
          st.op = on.id
          continue
        }
        st.state = st.note || j.landing?.length || j.posting?.length ? 'done' : 'sent'
        // Publish landed and posted nothing (the replies are in the agent's message, not its drafts): the agent posts them
        // Publish posted nothing while the step is about replies (they are in the agent's message, not drafted for Publish), or it
        // landed nothing at all: never "done" (Go again did the same nothing, forever): the agent posts them
        const replies = /\brepl|\bpost|\bcomment|\bthread/i.test(m.text)
        // (no landing at all: an agent's publish run took it, and that run posts them)
        if (m.act === 'publish' && j.landing && !j.posting?.length && !st.note && (replies || !j.landing.length)) {
          st.state = 'sent'
          st.note = 'Publish had nothing queued for it: the agent drafts it, and the next Publish posts it'
          toAgent.push(m.text)
        } else if (st.state === 'sent') st.note = 'handed to an agent run: it lands later'
        if (m.act === 'publish') published = st.state
      }
    } catch (e) {
      st.state = 'failed'
      st.note = (e as Error).message.slice(0, 300)
      broke = m.text
    }
  }
  const waiting = g.steps.some((x) => x.watch || x.run || x.op)
  if (toAgent.length)
    plan.message = `${plan.message ? `${plan.message}\n\n` : ''}Go ahead with (post these yourself, Publish had nothing queued for them):\n${toAgent.map((t) => `- ${t}`).join('\n')}`
  if (toAgent.length) g.message = plan.message
  if (pushOrder) g.message = plan.message = `${plan.message ? `${plan.message}\n\n` : ''}${pushOrder}`
  if (broke && plan.message)
    plan.message += `\n\nConcierge couldn't run all of it:\n${g.steps
      .filter((x) => x.state === 'failed')
      .map((x) => `- ${x.text}: ${x.note}`)
      .join('\n')}`
  if (broke) g.message = plan.message
  // nothing goes to the agent, yet a step failed: it is woken with what, to offer a way past it
  if (broke && !plan.message && !g.steps.some((x) => x.watch || x.run || x.op)) plan.message = adaptNote(g)
  for (const [i, m] of d.steps.entries())
    if (m.act === 'agent' && plan.message?.split('Not now')[0].includes(`- ${m.text}`))
      g.steps.push({ i, act: 'agent', text: m.text, state: waiting ? 'held' : 'sent' })
  for (const m of plan.later)
    g.steps.push({
      i: m.i,
      act: m.act,
      text: m.text,
      state: waiting ? 'held' : 'sent',
      note: "after the agent's work: it offers it again then",
    })
  // now: a PR's through its reply (a step naming another of your PRs goes to that one's agent, as from the checklist)
  if (plan.message && !waiting) {
    if (p)
      await app.request(`/api/prs/${encodeURIComponent(p.id)}/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: plan.message }),
      })
    else {
      if (pushOrder) pushGrant.add(key)
      try {
        wakeKey(key, plan.message)
      } finally {
        pushGrant.delete(key)
      }
    }
    g.woke = at
  }
  note(where, {
    at,
    kind: 'event',
    text: `You chose: ${d.title}. ${g.steps.filter((x) => x.act !== 'agent').length} step(s) Concierge runs${waiting ? '; the agent is woken when they end' : ''}.`,
  })
  ;(state.goes ??= {})[key] = g
  save()
  bus.emit('change')
  if (waiting) void checkWatches()
  return g
}
/** A go as the card shows it: each job's or watch's state read now (running once its process started). */
/** Work for an agent, not a watch or a job Concierge runs (a direction's steps say which; an older checklist: all of it). */
// agent work after a watch or job in its direction waits for it ("if a check is red, fix it"): not work left now
export const agentWork = (n: NextSteps | undefined, text: string) =>
  !n?.directions?.length ||
  n.directions.some((d) => {
    const i = d.steps.findIndex((m) => m.text === text && m.act === 'agent')
    return i >= 0 && !d.steps.slice(0, i).some((m) => m.act === 'watch' || m.act === 'job')
  })
/**
 * The agent answered since a go: what still runs of it that its new directions no longer have is cancelled (the job
 * stopped, its worktree given back, the watch dropped), and the agent work held for it goes with it. Read with the
 * answer (its /next), once: a step cancelled stays so.
 */
export async function settleGo(key: string, ds: Direction[] | undefined, answeredAt?: string) {
  const g = state.goes?.[key]
  if (!g || !answeredAt || answeredAt <= g.at || !ds?.length) return // no directions at all: nothing said about it
  const kept = new Set((ds ?? []).flatMap((d) => d.steps.map((m) => m.text)))
  const at = new Date().toISOString(),
    where = key.startsWith('exec:') ? key : `pr:${key}`
  let changed = false
  for (const st of g.steps.filter(
    (x) => x.watch && (x.state === 'started' || x.state === 'running') && !kept.has(x.text),
  )) {
    const w = state.watches?.[st.watch!]
    if (w) await endWatch(w)
    st.state = 'cancelled'
    st.note = 'the agent no longer needs it'
    changed = true
    note(where, { at, kind: 'event', text: `Cancelled: ${st.text} (the agent's new answer no longer has it)` })
  }
  // nothing left to wait for: the agent work held for the end has no end to wait for, and the agent has moved on
  if (changed && !g.steps.some((x) => x.watch && (x.state === 'started' || x.state === 'running')))
    for (const x of g.steps)
      if (x.state === 'held') {
        x.state = 'cancelled'
        x.note = 'the agent moved on'
      }
  if (changed) {
    save(`goes/${key}`, 'watches')
    bus.emit('change')
  }
}
export function liveGo(key: string): Go | undefined {
  const g = state.goes?.[key]
  if (!g) return
  return {
    ...g,
    steps: g.steps.map((x) => {
      const w = x.watch ? state.watches?.[x.watch] : undefined
      return w && (x.state === 'started' || x.state === 'running')
        ? {
            ...x,
            ...(w.job?.log && { log: w.job.log }),
            ...(w.on && { on: w.on }),
            state: (w.job ? (w.job.pid ? 'running' : w.job.error ? 'failed' : 'started') : 'running') as GoState,
            ...(w.job?.error && { note: w.job.error }),
            ...(w.on && { note: `on ${w.on}` }),
          }
        : x
    }),
  }
}
/** The end of a job's log: only a log Concierge wrote for a job (its jobs folder, its own name), never another file. */
export async function jobTail(log: string): Promise<string> {
  const dir = join(STATE_DIR, 'jobs')
  if (!log.startsWith(dir + '/') || !/^w?[\w-]+\.log$/.test(log.slice(dir.length + 1))) return ''
  return (await readFile(log, 'utf8').catch(() => '')).split('\n').slice(-60).join('\n').slice(-6000)
}
/** A job's check on the machine it runs on; one that can't be reached counts as not yet. */
export const remoteCheck = (w: Watch) => {
  const m = machines.get(w.on!)
  return m
    ? call<{ ok: boolean; out: string }>(
        m.base,
        machineToken(),
        'POST',
        '/x/job-check',
        { check: w.check },
        90_000,
      ).catch(() => ({ ok: false, out: `${w.on} can't be reached` }))
    : Promise.resolve({ ok: false, out: `${w.on} isn't known` })
}
// ponytail: one check at a time, on the machine that runs the work; a slow check delays the others by up to its 60s limit
/** A condition's check: the PR's facts, read once, and where they leave it (conds.ts). Unreadable: not yet. */
export async function condCheck(w: Watch): Promise<{ ok: boolean; out: string; blocked?: boolean }> {
  const c = w.cond!
  const json = await promisify(execFile)(
    'gh',
    ['pr', 'view', String(c.pr), '-R', w.repo, '--json', 'state,mergeable,headRefOid,statusCheckRollup'],
    { timeout: 30_000, maxBuffer: 1 << 22 },
  ).then(
    (r) => r.stdout,
    () => '',
  )
  const f = factsOf(json, config.ciGate?.[w.repo])
  if (!f) return { ok: false, out: `#${c.pr} couldn't be read from GitHub: tried again on the next pass` }
  const e = condEnding(c, f)
  w.blocked = e.end === 'blocked' ? { why: e.why, ...(e.action && { action: e.action }) } : undefined
  return { ok: e.end === 'held' || e.end === 'failed', out: e.why, blocked: e.end === 'blocked' }
}
export let checkingWatches = false
/**
 * Nobody waits (offer.ts NO_WAIT): a watch that only waits (for a review, CI, a merge; no job behind it) is ended, with
 * the steps held for it, so nothing reads "Concierge runs a watch" for hours. Jobs run on. Once at start and with every check.
 */
export function dropWaits() {
  const ws = Object.values(state.watches ?? {}).filter((w) => !w.job)
  if (!ws.length) return
  for (const w of ws) {
    delete state.watches![w.id]
    const g = state.goes?.[w.key]
    const st = g?.steps.find((x) => x.watch === w.id)
    if (st)
      Object.assign(st, {
        state: 'cancelled',
        note: "Concierge doesn't wait for this: it shows here by itself when GitHub has it",
        watch: undefined,
      })
    // what was held for it alone goes with it (nothing else of that go still runs)
    if (g && !g.steps.some((x) => x.watch || x.run || x.op))
      for (const x of g.steps)
        if (x.state === 'held')
          Object.assign(x, { state: 'cancelled', note: 'it waited on a watch, and Concierge no longer waits' })
  }
  save()
  bus.emit('change')
}
export async function checkWatches() {
  if (heldOnCopy()) return // (as flushOutbox: its jobs may have run, and its watches ended)
  dropWaits()
  if (fleet.elsewhere() || checkingWatches || !Object.keys(state.watches ?? {}).length) return
  checkingWatches = true
  try {
    const started = await startJobs()
    if (
      (await tickWatches(
        state.watches!,
        (w) =>
          w.job && !w.job.pid && !w.job.error
            ? Promise.resolve({ ok: false, out: '' })
            : (w.cond ??= condFromCheck(w.check))
              ? condCheck(w)
              : w.on
                ? remoteCheck(w)
                : w.job
                  ? jobCheck(w.check)
                  : runCheck(w.check, config.repos[w.repo]),
        wakeWatch,
      )) ||
      started
    ) {
      save()
      bus.emit('change')
    }
  } finally {
    checkingWatches = false
  }
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startAlertsFeed() {
  whenAlerts(() => bus.emit('alerts'))
  whenConditions(() => bus.emit('setup'))
  // gone features leave no state: Linear releases by merge (Linear's own release integration does that, from CI) with its
  // alert, auto-exec (tickets start when you run them), and a suggested verdict (the review skill proposes one)
  {
    const s = state as unknown as Record<string, unknown>
    for (const k of ['autoRelease', 'releaseSeen', 'releaseLog', 'releaseError', 'execAuto', 'execSeen']) delete s[k]
    delete (state.settings as { verdict?: unknown }).verdict
    delete state.alerts?.['system:releases']
  }
  bus.on('health', planAlert)
  every('plan alert', planAlert, 60_000)
  bus.on('held', (short: boolean) =>
    condition('memory', short ? 'Runs are waiting: under 1.5 GB of memory free on this machine' : undefined),
  )
  every('storage alert', diskAlert, 60_000)
  // a run starting answers whatever its item was waiting on: the alert stops asking for you
  bus.on('started', (id: string, job: Job) => {
    const p = state.prs[id]
    if (p) {
      alertAs(prTarget(p), { action: 'run-started', tone: 'info', source: agentOf(JOB[job.kind]) })
      seeAlerts([`pr:${p.id}`])
    }
  })
  bus.on('exec-started', (run: ExecRun) => {
    for (const id of run.ids) {
      alertAs(ticketTarget(id), { action: 'run-started', tone: 'info', source: agentOf(run.label) })
      seeAlerts([`ticket:${id}`])
    }
  })
  bus.on('exec-finished', (run: ExecRun) => {
    if (run.state === 'done')
      void runOffer(run, false)
        .then((x) => (x === ASK ? undefined : settleGo(`exec:${run.id}`, x.steps?.directions, run.endedAt)))
        .catch(() => {})
    const read = stepsFor(run, `exec:${run.id}`).catch(() => null) // ready by the time you look
    // its steps read, the ticket may hand over to the PR it opened (handover.ts): then that is what the alert says
    void read.then(() => {
      settleHandovers(run.ids, true)
      bus.emit('exec')
    })
    for (const id of run.ids) {
      const out = run.outcomes[id]?.outcome
      if (run.refused?.length)
        alertAs(ticketTarget(id), {
          action: 'refused',
          tone: 'warn',
          source: agentOf(run.label ?? 'Ship'),
          detail: refusedNote(run),
        })
      if (run.state === 'failed')
        alertAs(ticketTarget(id), {
          action: 'run-failed',
          tone: 'warn',
          source: agentOf(run.label ?? 'Ship'),
          detail: gistOf(run.error, 120),
        })
      else if (run.state === 'done')
        void read.then((n) => {
          const h = state.handed?.[id]
          const src = agentOf(run.label ?? 'Ship')
          if (h?.run === run.id)
            return alertAs(ticketTarget(id), {
              action: 'handed-over',
              tone: 'ok',
              source: src,
              detail: `to ${refsOf(h)}`,
              text: `${run.label ?? 'Ship'} finished: handed over to ${refsOf(h)}, whose agent owns the next steps`,
            })
          if (asks(n ?? undefined) || out === 'refined')
            return alertAs(ticketTarget(id), {
              action: 'asks-you',
              tone: 'you',
              needs: true,
              source: src,
              detail: askDetail(n ?? undefined) || 'needs your decision on Linear',
            })
          alertAs(ticketTarget(id), { action: 'run-finished', tone: 'ok', source: src, detail: out })
        })
    }
    // a stack's run that left PRs undone goes on (below) before anything it handed over starts
    if (run.state === 'done' && run.handovers?.length && !stackEndedEarly(run)) void handOver(run, run.handovers)
    // the stack's agent ended its turn with PRs still open and no STACK line: go on once by itself (a second early end
    // shows the Continue card instead)
    if (stackEndedEarly(run) && run.said !== AUTO_GO_ON) {
      const bottom = Object.values(state.prs).find(
        (p) => p.mine && !p.closed && p.stack && p.stack.length > 1 && driveKey(p) === run.ids[0],
      )
      if (bottom) void driveStack(bottom, '', AUTO_GO_ON)
    }
    batchStep(run)
    setTimeout(() => pollTickets(), 3000) // Linear and the PRs are the truth: re-read them
  })

  // a PR's agent handing a task to a ticket's own agent (its HANDOVER lines, runner.ts): that ticket's run starts, and
  // the PR's feed says so, as a Ship run's hand-overs do
  bus.on('watches', (key: string, repo: string, asked: Asked[]) => {
    // only jobs: a check that waits (a review, CI) is never started, the sync brings what it waited for
    const ws = addWatches(
      (state.watches ??= {}),
      key,
      repo,
      asked.filter((a) => a.run),
    )
    const where = key.startsWith('exec:') ? key : `pr:${key}`
    for (const w of ws)
      if (!w.job)
        note(where, {
          at: w.at,
          kind: 'event',
          text: `Watching \`${w.check}\` every ${w.every}s until ${w.until.slice(11, 16)} UTC, then: ${w.then}`,
        })
    save()
    bus.emit('change')
    unawaited('watches', checkWatches()) // a job starts now, not on the next tick
  })
  every('outbox', flushOutbox, 60_000)
  bus.on('change', () => {
    if (goOps()) save('goes')
  })

  bus.on('exec', () => {
    if (sideEnded()) {
      save()
      bus.emit('change')
    }
  })

  setTimeout(dropWaits, 5000)
  every('watches', checkWatches, 30_000)
  bus.on('pr-handovers', (p: Pr, hs: Handover[]) => {
    void handOver({ src: `#${p.number}`, key: p.id }, hs)
  })
}
