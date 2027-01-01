// Concierge checks its own state. Each rule names something that must never be true (a step waiting on a job that is
// gone, a watch for a run that ended, the same reply posted twice); what it finds is listed (GET /api/audit) and, where
// one answer is safe, put right. Pure: the facts come in, the findings come out (audit.test.ts replays cases).
import { YOURS } from '../shared/inbox.ts'
import type { GroupName } from '../shared/workState.ts'
import type { Go } from './moves.ts'
import type { Reply } from './replies.ts'
import type { Watch } from './watch.ts'
import { twoDrivers, type WorkRun } from './work.ts'

export type Finding = {
  rule:
    | 'stuck-step'
    | 'orphan-watch'
    | 'double-reply'
    | 'draft-on-closed'
    | 'orphan-side'
    | 'silent-ci'
    | 'two-drivers'
    | 'stuck-plan'
    | 'asked-twice'
    | 'run-no-process'
    | 'open-record'
    | 'unseen-trouble'
    | 'lost-helpers'
  key: string
  what: string
  fix?:
    | { kind: 'fail-step'; go: string; step: number }
    | { kind: 'end-watch'; watch: string }
    | { kind: 'cancel-run'; run: string }
    | { kind: 'resume-plan'; plan: string }
    | { kind: 'ask-once'; plan: string }
    | { kind: 'pick-up'; run: string }
    | { kind: 'end-record'; record: string }
    | { kind: 'drop-helpers'; run: string }
}

type Holder = { state: string; closed?: boolean }
export type Facts = {
  goes: Record<string, Go>
  watches: Record<string, Watch>
  replies: Record<string, Reply>
  /** the PR or run a key names (a PR's id, or exec:<run>): its run's state, and for a PR whether it is closed; none: gone */
  holder: (key: string) => Holder | undefined
  /** a run (a side quest, an op) still going, by id */
  running: (id: string) => boolean
  sides: { id: string; parent?: string; state: string }[]
  /** each Work's runs (a ticket's run, a PR's job, a stack's run; helpers left out), keyed as `holder` reads them */
  works?: WorkRun[][]
  /** each plan that shows as working, and whether a planner of this process is behind it (plans.ts working) */
  plans?: { id: string; title: string; working: boolean }[]
  /** each plan whose planner waits for your answers, and what it asks */
  asked?: { id: string; title: string; questions: string[] }[]
  /** each run in state `running` (a PR's id, or exec:<run>), and for how long nothing has been behind it: no process, no
   *  entry in the launcher's register, no lease another machine holds (0: something is) */
  runs?: { key: string; bareMs: number }[]
  /** each Run record still open (runRecord.ts) with nothing at work behind it (run/records.ts looseRecords) */
  records?: { id: string; key?: string; task: string; title: string }[]
  /** each stack's run that ended giving PRs to helpers, and none of them was ever started (a restart in between) */
  unhelped?: { id: string }[]
  /** each run (a PR's id, or exec:<run>) that failed, asks or stopped responding, on open work that is yours to deal with,
   *  and the heading of the Inbox its work is under (none: it is nowhere) */
  trouble?: { key: string; work: string; how: 'failed' | 'asks' | 'silent'; group?: GroupName }[]
}

const LIVE = new Set(['running', 'queued'])
/** How long a run may show as running with nothing behind it: the moments between two steps of a start are shorter. */
export const BARE_MS = 2 * 60_000

export function audit(f: Facts, now = Date.now()): Finding[] {
  const out: Finding[] = []
  // a step that shows as going with nothing behind it: its watch is gone, its side quest or action ended. It showed
  // "running" for ever, and Go again stayed off
  for (const [key, g] of Object.entries(f.goes))
    for (const st of g.steps) {
      if (st.state !== 'started' && st.state !== 'running') continue
      const behind = st.watch ? !!f.watches[st.watch] : st.run ? f.running(st.run) : st.op ? f.running(st.op) : true // an agent step: its run reports
      if (!behind)
        out.push({
          rule: 'stuck-step',
          key,
          what: `"${st.text}" shows as running, but what ran it is gone`,
          fix: { kind: 'fail-step', go: key, step: st.i },
        })
    }
  // a plan that shows as working with no planner behind it: a restart (an update taken mid-run) cut it. It read
  // "Reading the plan…" for ever, and every action on it answered "Wait for it to finish"
  for (const p of f.plans ?? [])
    if (!p.working)
      out.push({
        rule: 'stuck-plan',
        key: `plan:${p.id}`,
        what: `The plan "${p.title}" shows as working, but its planner is gone`,
        fix: { kind: 'resume-plan', plan: p.id },
      })
  // one question that waits for you twice: you would answer it twice, and every count of it is one too many
  for (const p of f.asked ?? [])
    if (new Set(p.questions).size < p.questions.length)
      out.push({
        rule: 'asked-twice',
        key: `plan:${p.id}`,
        what: `The plan "${p.title}" asks you the same question twice`,
        fix: { kind: 'ask-once', plan: p.id },
      })
  // a run that shows as running with nothing behind it (a start that never got its process, a machine that restarted
  // while another held the run): nothing would ever end it, its PR counted as busy and held its stack's land. It goes
  // the way a restart's cut does: back in the queue to continue, or waiting for you past the limits (store.ts pickUp)
  for (const r of f.runs ?? [])
    if (r.bareMs >= BARE_MS)
      out.push({
        rule: 'run-no-process',
        key: r.key,
        what: `It shows as running, but nothing has been behind it for ${Math.round(r.bareMs / 60_000)} minutes`,
        fix: { kind: 'pick-up', run: r.key },
      })
  // a Run record left open by a server that ended before its run did: it would read as at work for ever
  for (const r of f.records ?? [])
    out.push({
      rule: 'open-record',
      key: r.key ?? r.id,
      what: `The record of a run (${r.task}: ${r.title}) is still open, but the run is gone`,
      fix: { kind: 'end-record', record: r.id },
    })
  // a stack's agent that waits for helpers nobody started: it reads as not through, so nothing offers to go on
  for (const r of f.unhelped ?? [])
    out.push({
      rule: 'lost-helpers',
      key: `exec:${r.id}`,
      what: 'It gave pull requests to helpers, and none of them was started: it can be continued',
      fix: { kind: 'drop-helpers', run: r.id },
    })
  // a run that failed, asks you something or stopped responding, whose work is under no heading of the Inbox that is
  // yours to act on: nothing else tells you, so nobody would ever deal with it
  const HOW = { failed: 'failed', asks: 'asks you something', silent: 'stopped responding' }
  for (const t of f.trouble ?? [])
    if (!t.group || !YOURS.includes(t.group))
      out.push({
        rule: 'unseen-trouble',
        key: t.key,
        what: `The run of ${t.work} ${HOW[t.how]}, but the Inbox ${t.group ? `has it under ${t.group}` : 'lists it nowhere'}`,
      })
  // a watch or job of a go whose holder is gone, closed or stopped: it would wake a run nobody waits for
  for (const w of Object.values(f.watches)) {
    const h = f.holder(w.key)
    if (!h || h.closed || (w.group && ['cancelled', 'interrupted'].includes(h.state)))
      out.push({
        rule: 'orphan-watch',
        key: w.key,
        what: `A ${w.job ? 'job' : 'watch'} (${(w.job?.cmd ?? w.check).slice(0, 80)}) still runs for ${!h ? 'something that is gone' : h.closed ? 'a closed PR' : 'a run you stopped'}`,
        fix: { kind: 'end-watch', watch: w.id },
      })
  }
  // a CI watch still without a single check 15 minutes on: a reason CI won't run that conds.ts doesn't name yet
  for (const w of Object.values(f.watches))
    if (
      w.cond?.kind === 'ci-green' &&
      /^no checks on|couldn't be read/.test(w.out ?? '') &&
      now - Date.parse(w.cond.since ?? w.at) > 15 * 60_000
    )
      out.push({
        rule: 'silent-ci',
        key: w.key,
        what: `A watch for CI on #${w.cond.pr} has seen no checks for ${Math.round((now - Date.parse(w.cond.since ?? w.at)) / 60_000)} minutes (${w.out}): something keeps CI from starting that Concierge doesn't recognise`,
      })
  // a side quest whose parent is gone or stopped
  for (const s of f.sides)
    if (LIVE.has(s.state) && s.parent) {
      const h = f.holder(s.parent)
      if (!h || h.closed || h.state === 'cancelled')
        out.push({
          rule: 'orphan-side',
          key: s.parent,
          what: 'A side quest still runs for a run that is gone or stopped',
          fix: { kind: 'cancel-run', run: s.id },
        })
    }
  // a Work with two runs at once: one piece of work has one driver (a reply on the ticket resumed its session on the
  // PR's branch while the PR's agent worked there). Reported: which of the two to stop is yours to say
  for (const runs of f.works ?? []) {
    if (!twoDrivers(runs).length) continue
    const at = runs.filter((r) => LIVE.has(r.state))
    out.push({
      rule: 'two-drivers',
      key: at[0].key,
      what: `Two agents are at work on one piece of work at once (${at.map((r) => (r.stack ? "the stack's run" : r.member.replace(/^(?:pr:.*(?=#)|ticket:)/, ''))).join(' and ')}): it has one driver`,
    })
  }
  // the same thread answered twice by Concierge within an hour: reported (nothing un-posts a comment)
  // (the last two days only: older ones are history, not news)
  const posted = Object.values(f.replies)
    .filter((r) => r.state === 'posted' && r.comment && now - Date.parse(r.endedAt ?? r.at) < 2 * 86_400_000)
    .sort((a, b) => (a.endedAt ?? a.at).localeCompare(b.endedAt ?? b.at))
  const last = new Map<string, Reply>()
  for (const r of posted) {
    const k = `${r.pr}:${r.comment}`,
      was = last.get(k)
    if (was && Date.parse(r.endedAt ?? r.at) - Date.parse(was.endedAt ?? was.at) < 3_600_000)
      out.push({
        rule: 'double-reply',
        key: r.pr,
        what: `Thread ${r.comment} got two replies from Concierge within an hour (${was.url ?? was.id}, ${r.url ?? r.id})`,
      })
    last.set(k, r)
  }
  // drafts held for a PR that is closed or gone: they can never be published
  const held = new Map<string, number>()
  for (const r of Object.values(f.replies)) if (r.state === 'draft') held.set(r.pr, (held.get(r.pr) ?? 0) + 1)
  for (const [pr, n] of held) {
    const h = f.holder(pr)
    if (!h || h.closed)
      out.push({
        rule: 'draft-on-closed',
        key: pr,
        what: `${n} drafted repl${n === 1 ? 'y is' : 'ies are'} held for a PR that is closed or gone`,
      })
  }
  return out
}
