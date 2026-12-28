// Going on with a run that ended (the Agents page's Continue): in its own conversation while that is there and has
// room, else a new agent on the same work, told what the last one left (runRecord.ts onwardOf decides which). And a
// run that went silent is asked what it is doing, in the middle of its turn.
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fleet } from '../fleet.ts'
import { launchOf } from '../launches.ts'
import type { ProviderId } from '../providers.ts'
import { onwardOf, summaryFor, type Onward, type RunRecord } from '../runRecord.ts'
import { save, state } from '../store.ts'
import { enqueueExec, ticketBusy } from './execRuns.ts'
import { folderOf, isClaudeCode } from './orchestrator.ts'
import { tellNow } from './prRuns.ts'
import { enqueue } from './sessions.ts'

/** Its conversation can be resumed. Claude Code's are files that are cleaned up after a while: looked for where they
 *  are kept. One held by another machine or another tool is taken to be there: a run that finds it gone starts anew by
 *  itself, handed what was said last (prRuns.ts, execRuns.ts). */
export function sessionThere(r: RunRecord): boolean {
  if (!r.session) return false
  if (!isClaudeCode(r.provider as ProviderId) || (r.machine && r.machine !== (fleet.machine ?? r.machine))) return true
  const at = join(folderOf(r.provider as ProviderId), 'projects')
  try {
    return readdirSync(at).some((dir) => existsSync(join(at, dir, `${r.session}.jsonl`)))
  } catch {
    return false
  }
}
const execOf = (r: RunRecord) => (r.key?.startsWith('exec:') ? state.execs[r.key.slice(5)] : undefined)
/** What its page offers: nothing for a run with no agent to go on with (a plan's, a review of your words, a stack's). */
export function onward(r: RunRecord): Onward | undefined {
  if (!r.id.startsWith('job:') && !r.id.startsWith('exec:')) return undefined
  if (r.id.startsWith('job:')) {
    const p = r.key ? state.prs[r.key] : undefined
    if (!p || p.closed) return undefined
  } else {
    const x = execOf(r)
    if (!x || x.role === 'stack' || x.ids.some((id) => /^(STACK|SIDE)-/.test(id))) return undefined
  }
  return onwardOf(r, sessionThere(r))
}
/** What its conversation has cost so far: the next run of it reports a running total, so what is missing here would be
 *  counted a second time. What the runs say of the conversation itself, the latest being the largest; the records of
 *  it only when nothing else knows it (they are pruned, and a run from before them has none). */
function spent(r: RunRecord): number {
  const job = r.key ? state.prs[r.key]?.job : undefined
  const own = [
    ...Object.values(state.sessions).flatMap((s) => (s.id === r.session ? [s.total] : [])),
    ...(job?.sessionId === r.session ? [job?.sessionCostUsd ?? job?.sessionCostBefore ?? 0] : []),
    ...Object.values(state.execs).flatMap((x) =>
      x.sessionId === r.session ? [(x.costBefore ?? 0) + (x.costUsd ?? 0)] : [],
    ),
  ]
  const most = Math.max(0, ...own)
  return (
    most || Object.values(state.runs ?? {}).reduce((n, x) => n + (x.session === r.session ? (x.costUsd ?? 0) : 0), 0)
  )
}

/** A new agent takes the conversation's place: the one before it is no longer the work's own, or the next fresh run
 *  would go on in it, as full as it was (sessions.ts sessionOf). The new one is kept as it reports (remember). */
function letGo(keys: string[]) {
  for (const k of keys) delete state.sessions[k]
  save(...keys.map((k) => `sessions/${k}`))
}

const GO_ON = 'Continue from where you stopped. Read the work as it is now first: it may have moved since.'
/** Go on with it. `notes`: what the words of a person carry after them, for each kind of run. Returns why it can't. */
export function goOn(r: RunRecord, notes: { pr: string; exec: string }): { how: Onward['how'] } | { error: string } {
  const on = onward(r)
  if (!on) return { error: 'Nothing can go on from this run: its work is closed, or it had none.' }
  const anew = on.how === 'new',
    words = anew ? summaryFor(r) : GO_ON,
    said = anew ? `Take over from the ${r.task} run that ended, from its summary` : 'Continue from where you stopped'
  const busy = { error: 'An agent is at work on this already.' }
  const p = r.id.startsWith('job:') ? state.prs[r.key!] : undefined
  if (p) {
    if (p.job?.state === 'queued' || p.job?.state === 'running') return busy
    // (it goes on as pressed: not sorted into an answer, and not started short for being long and cold, as typed words are)
    const route = 'change' as const
    // what it is handed if its conversation can't go on: its own last words, not those of a run after it
    const last = { lastWords: r.said, lastSteps: undefined, lastEndedAt: r.endedAt, route }
    const talk = anew
      ? { sessionId: randomUUID(), resumed: false, sessionCostBefore: 0, ...last }
      : p.job?.sessionId === r.session
        ? { route } // (the one its next run resumes anyway)
        : {
            sessionId: r.session!,
            resumed: true,
            sessionCostBefore: spent(r),
            ...last,
            provider: r.provider as ProviderId,
            ...(r.machine && { machine: r.machine }),
          }
    enqueue(p, 'reply', words + notes.pr, said, undefined, talk)
    if (anew) letGo([p.id])
    // (the runner starts none while the last one's process is still closing on its queue)
    return (p.job?.state as string | undefined) === 'queued' || (p.job?.state as string | undefined) === 'running'
      ? { how: on.how }
      : busy
  }
  const run = execOf(r)!
  if (run.ids.some(ticketBusy)) return busy
  const next = enqueueExec(
    run.ids,
    run.repo,
    false,
    {
      label: anew ? 'Taking over' : 'Continuing',
      prompt: words + notes.exec,
      said,
      allowedTools: run.allowedTools,
      byYou: true,
      ...(!anew && { resume: r.session, costBefore: spent(r) }),
    },
    anew,
  )
  if (!next) return { error: 'Its repository is not set up here any more.' }
  if (anew) letGo(run.ids)
  return { how: on.how }
}

const ASK =
  'A question from me, in the middle of your work: what are you doing right now, and what are you waiting for? Answer in one or two sentences, then carry on.'
/** Ask a run at work what it is doing. The answer is read off its stream (launches.ts). Returns why it can't be asked. */
export function askNow(key: string): { error: string } | undefined {
  const l = launchOf(key)
  if (!l) return { error: 'It is no longer at work.' }
  if (!tellNow(key, ASK, 'You asked what it is doing'))
    return { error: 'This agent takes no words in the middle of its run. You can stop it.' }
  l.asked = { at: new Date().toISOString() }
  return undefined
}
