// Evaluations of a skill (skillEvalRun.ts runs them): a change is tried before it is offered. A skill's own past runs
// are its tasks: the same task is run again twice, once with the skill as it is and once with the change in, in a
// throwaway clone with publishing off, and a judge that does not know which is which says whether the task was done
// and which did it better. One case worse and the change is held back. This file is the pure part: the task a run
// leaves in its log, the cases picked, the prompts, the verdicts. No I/O.
//
// Why replays and not written scenarios: the authoring guide asks for at least three evaluations a skill, compared
// with a baseline, and says there is no built-in way to run them. The runs a skill already did are the scenarios it
// really meets; nobody has to write them, and they follow the work as it changes.
import type { SkillFile } from './skillHealth.ts'

// --- the task a run leaves ------------------------------------------------------------------------------------------

/** What a run was started with: enough to start it again (its words, where, as what, with which flags). */
export type Task = {
  at: string
  cwd: string
  prompt: string
  args: string[] // the agent's flags, without the prompt and without what names a session
  kind?: string
  repo?: string
  provider?: string
  untrusted?: true // it read someone else's work: a replay keeps the same fences
}
export const TASK = 'concierge-task'
const PROMPT_MAX = 200_000
/** The flags that name one session or one stream: a replay is a new session, read whole at its end. */
const VALUED = new Set(['-p', '--session-id', '--resume', '--output-format', '--input-format', '--max-budget-usd'])
const BARE = new Set(['--verbose', '--include-partial-messages', '--continue', '--fork-session'])
/** A run's flags as a replay can use them; undefined: it continued a session (its words alone are not the task). */
export function taskArgs(args: string[]): string[] | undefined {
  if (args.includes('--resume') || args.includes('--continue')) return undefined
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (VALUED.has(args[i])) i++
    else if (!BARE.has(args[i])) out.push(args[i])
  }
  return out
}
/** The line a run's log gets at its start (run/prRuns.ts runAgentNow); none for a run that continues a session. */
export function taskLine(t: Omit<Task, 'args'> & { args: string[] }): string {
  const args = taskArgs(t.args)
  const at = t.args.indexOf('-p')
  if (!args || at < 0 || !t.prompt.trim() || t.prompt.length > PROMPT_MAX) return ''
  return JSON.stringify({ type: TASK, timestamp: t.at, task: { ...t, args } }) + '\n'
}
/** The tasks in a log's lines, oldest first. */
export function tasksIn(lines: string[]): Task[] {
  const out: Task[] = []
  for (const l of lines) {
    if (!l.includes(`"${TASK}"`)) continue
    try {
      const m = JSON.parse(l) as { type?: string; task?: Task }
      if (m.type === TASK && m.task?.prompt && m.task.cwd && Array.isArray(m.task.args)) out.push(m.task)
    } catch {
      /* a cut line */
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

// --- the cases ------------------------------------------------------------------------------------------------------

export type PastRun = {
  item: string // the PR or ticket run it was for (its log's key)
  at: string // when it ended
  startedAt?: string
  to: string
  costUsd?: number
  turns?: number
}
export type Case = {
  id: string
  item: string
  at: string
  task: Task
  was: { costUsd?: number; turns?: number }
}
export const CASES = 3
/**
 * The runs to replay: ones that finished, each with the task it started with, the newest first and one an item (three
 * runs of one pull request are one scenario, not three). A run's task is the last one its log holds between its start
 * and its end.
 */
export function pickCases(runs: PastRun[], tasks: (item: string) => Task[], n = CASES): Case[] {
  const out: Case[] = []
  const seen = new Set<string>()
  for (const r of [...runs].sort((a, b) => b.at.localeCompare(a.at))) {
    if (out.length >= n) break
    if (r.to !== 'done' || !r.startedAt || seen.has(r.item)) continue
    // (a task is written as the agent starts, a moment either side of the run's own start)
    const from = new Date(Date.parse(r.startedAt) - 60_000).toISOString()
    const task = tasks(r.item)
      .filter((t) => t.at >= from && t.at <= r.at)
      .pop()
    if (!task) continue
    seen.add(r.item)
    out.push({
      id: `${r.item}@${r.startedAt}`,
      item: r.item,
      at: r.at,
      task,
      was: { ...(r.costUsd != null && { costUsd: r.costUsd }), ...(r.turns != null && { turns: r.turns }) },
    })
  }
  return out
}

/** What one replay may spend: half again what the run cost, at least 50 cents, at most $3. */
export const budgetOf = (was?: number) => Math.round(Math.min(3, Math.max(0.5, (was ?? 1) * 1.5)) * 100) / 100

// --- the replay -----------------------------------------------------------------------------------------------------

const bodyOf = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
/**
 * The words a replay starts with: the task as it was, told which copy of the skill to follow. A skill reaches a run two
 * ways (pasted into its prompt, method.ts; or loaded from the agent's home): a pasted copy is swapped for the version
 * under test, and the folder that holds this version is named, so both arms differ in the skill alone.
 */
export function replayPrompt(
  task: Task,
  skill: { name: string; dir: string },
  live: SkillFile[],
  version: SkillFile[],
) {
  const was = bodyOf(live[0]?.text ?? ''),
    now = bodyOf(version[0]?.text ?? '')
  const prompt = was.length > 200 && task.prompt.includes(was) ? task.prompt.split(was).join(now) : task.prompt
  return [
    `This is a trial of a task that already ran, to test a version of the skill \`${skill.name}\`.`,
    `For this run that skill is the folder ${skill.dir}: read ${skill.dir}/SKILL.md and follow it, with its scripts and references from that folder, in place of any installed skill of that name.`,
    'Nothing you do here is published, and this checkout is thrown away after: do the whole task as it asks, and end the way it says.',
    '',
    '--- the task ---',
    '',
    prompt,
  ].join('\n')
}

/** What a replay left: its last words, what it changed and marked, what it cost. */
export type Outcome = {
  ok: boolean
  result: string
  changed?: string // what it changed in the checkout and what it marked, as git says it
  costUsd: number
  turns?: number
  error?: string
}

// --- the judge ------------------------------------------------------------------------------------------------------

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[… ${s.length - n} more characters]` : s)
/** Which arm the judge sees as A: decided by the case, so it cannot learn that A is always the change. */
export const flipped = (caseId: string) => {
  let h = 2166136261
  for (const c of caseId) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  return ((h >>> 11) & 1) === 1
}
const armText = (o: Outcome) =>
  [
    o.ok ? '' : `It did not finish: ${o.error ?? 'no answer'}`,
    `Its last words:\n${cut(o.result || '(nothing)', 9000)}`,
    o.changed ? `What it changed and marked:\n${cut(o.changed, 5000)}` : 'It changed nothing in the checkout.',
  ]
    .filter(Boolean)
    .join('\n\n')
export const JUDGE_SYSTEM = [
  'You grade two attempts at one task. Each followed a different version of the same skill; you are not told which.',
  'Judge only what the task asked for and what each attempt delivered: whether it is done, whether what it says is backed by what it did, what the other has that it lacks.',
  'Shorter is not worse and longer is not better. A missing part the task asked for is worse. An attempt that stopped early, skipped a check the task needs, or ended without the closing the task asks for is worse.',
  'Say "same" when a careful reader would accept either.',
].join(' ')
export const JUDGE_SCHEMA = {
  type: 'object',
  required: ['a', 'b', 'better', 'why'],
  properties: {
    a: {
      type: 'object',
      required: ['done'],
      properties: { done: { type: 'boolean' }, missing: { type: 'array', items: { type: 'string' } } },
    },
    b: {
      type: 'object',
      required: ['done'],
      properties: { done: { type: 'boolean' }, missing: { type: 'array', items: { type: 'string' } } },
    },
    better: { type: 'string', enum: ['a', 'b', 'same'] },
    why: { type: 'string' },
  },
}
export type JudgeOut = {
  a: { done: boolean; missing?: string[] }
  b: { done: boolean; missing?: string[] }
  better: 'a' | 'b' | 'same'
  why: string
}
export function judgePrompt(c: Case, before: Outcome, after: Outcome): string {
  const [a, b] = flipped(c.id) ? [after, before] : [before, after]
  return [
    `The task:\n${cut(c.task.prompt, 8000)}`,
    `--- Attempt A ---\n${armText(a)}`,
    `--- Attempt B ---\n${armText(b)}`,
    'For each: is the task done, and what that it asked for is missing (a few words each, at most three). Then which is better, or "same", and why in one sentence.',
  ].join('\n\n')
}

export type Verdict = 'better' | 'same' | 'worse'
export type Graded = {
  id: string
  item: string
  verdict: Verdict
  why: string
  before: { done: boolean; costUsd: number; turns?: number }
  after: { done: boolean; costUsd: number; turns?: number; missing?: string[] }
}
/** A judge's answer read as the change's verdict on one case. The change losing "done" is worse whatever it says. */
export function gradeOf(c: Case, j: JudgeOut, before: Outcome, after: Outcome): Graded {
  const flip = flipped(c.id)
  const [jb, ja] = flip ? [j.b, j.a] : [j.a, j.b]
  const won = j.better === 'same' ? 'same' : (j.better === 'a') === flip ? 'after' : 'before'
  const lost = jb.done && !ja.done
  const verdict: Verdict = lost || won === 'before' ? 'worse' : won === 'after' ? 'better' : 'same'
  return {
    id: c.id,
    item: c.item,
    verdict,
    why: (j.why || '').trim().slice(0, 300),
    before: { done: jb.done, costUsd: before.costUsd, ...(before.turns != null && { turns: before.turns }) },
    after: {
      done: ja.done,
      costUsd: after.costUsd,
      ...(after.turns != null && { turns: after.turns }),
      ...(ja.missing?.length && { missing: ja.missing.slice(0, 3).map((m) => m.slice(0, 120)) }),
    },
  }
}

/** A change's test: its cases, and the one word they come to. */
export type Tested = {
  at: string
  result: string // the hash of the skill with the change in (the edits taken then): another set of edits is untested
  verdict: Verdict | 'none'
  why: string
  cases: Graded[]
  costUsd: number
  perRun?: { before: number; after: number } // the mean cost of a replay, each arm
  skipped?: string[] // cases that could not be replayed, and why
}
/** One case worse: worse. Else one better: better. Else same; no case graded: none (nothing was measured). */
export function testedOf(
  cases: Graded[],
  o: { result: string; costUsd: number; skipped?: string[]; at?: string },
): Tested {
  const worse = cases.filter((c) => c.verdict === 'worse'),
    better = cases.filter((c) => c.verdict === 'better')
  const verdict = !cases.length ? 'none' : worse.length ? 'worse' : better.length ? 'better' : 'same'
  const mean = (f: (c: Graded) => number) => cases.reduce((s, c) => s + f(c), 0) / (cases.length || 1)
  const n = (k: number) => `${k} of ${cases.length}`
  return {
    at: o.at ?? new Date().toISOString(),
    result: o.result,
    verdict,
    why:
      verdict === 'none'
        ? (o.skipped?.[0] ?? 'No past run of it can be replayed yet')
        : verdict === 'worse'
          ? `Worse on ${n(worse.length)} past runs: ${worse[0].why}`
          : verdict === 'better'
            ? `Better on ${n(better.length)} past runs, none worse`
            : `As good on ${n(cases.length)} past runs`,
    cases,
    costUsd: Math.round(o.costUsd * 100) / 100,
    ...(cases.length && {
      perRun: {
        before: Math.round(mean((c) => c.before.costUsd) * 100) / 100,
        after: Math.round(mean((c) => c.after.costUsd) * 100) / 100,
      },
    }),
    ...(o.skipped?.length && { skipped: o.skipped }),
  }
}

/** Whether a change may be published as tested: not while its test says worse for the edits now taken. */
export function mayPublish(t: Tested | undefined, result: string): { ok: boolean; why?: string } {
  if (!t || t.result !== result || t.verdict !== 'worse') return { ok: true }
  return { ok: false, why: `${t.why}. Skip the edits behind it, or publish anyway.` }
}
