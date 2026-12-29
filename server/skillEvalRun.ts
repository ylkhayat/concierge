// A skill's evaluation, run (skillEval.ts holds its rules): the skill's own finished runs are replayed twice each, with
// the skill as it is and with the pending change in, and a judge grades the pair.
//
// Where a replay runs: a clone of the run's repository made for it and thrown away after (git clone --shared: no
// network, no copy of the objects), under a name of its own so the worktree pool it may take from is its own too
// (gate.ts keeps a pool a clone name). Nothing it commits or marks is in a clone Concierge works in, so no fix reaches
// the ledger and no real run sees it. Publishing is off for it whatever the switch says (providers.ts: a gh and a git
// that never send), and a run that read someone else's work is replayed behind the same fences (untrusted.ts).
//
// One case after the other, the arm without the change first. A case that cannot be replayed (its checkout is gone, its
// agent is not Claude Code) is skipped and said; the test's verdict covers the cases that ran.
import { forWork } from './launches.ts'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { tryRun } from './skillCommit.ts'
import * as E from './skillEval.ts'
import type { SkillFile } from './skillHealth.ts'
import { healthStore, saveHealth, type Store } from './skillHealthStore.ts'
import { onText } from './chunks.ts'

const RUN_MAX_MS = 30 * 60_000 // one replay: stopped past this (its budget ends it long before, as a rule)
/** What a whole test may spend ($): no new case starts once what is left would not cover it. */
export const evalBudget = () => Number(process.env.CONCIERGE_SKILL_EVAL_BUDGET) || 12

export type Arm = (p: {
  cwd: string
  prompt: string
  task: E.Task
  budgetUsd: number
  name: string
}) => Promise<E.Outcome>
export type Judge = (prompt: string) => Promise<{ out: E.JudgeOut; costUsd: number }>

const realArm: Arm = async (p) => {
  const [{ providerFor, spawnAgent, kindOf }, { reach }, { addSpend }, U] = await Promise.all([
    import('./providers.ts'),
    import('./launch.ts'),
    import('./store.ts'),
    import('./untrusted.ts'),
  ])
  const isClaudeCode = (x: Parameters<typeof kindOf>[0]) => kindOf(x) === 'claude' || kindOf(x) === 'llama'
  const provider = (p.task.provider as ReturnType<typeof providerFor> | undefined) ?? providerFor('review')
  if (!isClaudeCode(provider)) throw new Error(`its agent (${provider}) cannot be replayed yet`)
  const args = [
    '-p',
    p.prompt,
    '--output-format',
    'json',
    ...p.task.args,
    ...reach({
      purpose: 'agent',
      provider,
      repo: p.task.repo,
      kind: p.task.kind as never,
      ...(p.task.untrusted && { bank: false as const }),
    }),
    '--max-budget-usd',
    String(p.budgetUsd),
  ]
  const out = await new Promise<string>((ok, fail) => {
    const child = forWork({ label: `Skill eval: ${p.name}` }, () =>
      spawnAgent(provider, p.task.untrusted ? [...args, ...U.UNTRUSTED_ARGS] : args, {
        cwd: p.cwd,
        purpose: 'chore',
        publish: false,
        env: { ...(p.task.untrusted ? U.untrustedEnv() : process.env), CONCIERGE_RUN_FOR: `eval:${p.name}` },
      }),
    )
    let o = '',
      e = ''
    const late = setTimeout(() => child.kill(), RUN_MAX_MS)
    onText(child.stdout, (c) => {
      o += c
    })
    onText(child.stderr, (c) => {
      e = (e + c).slice(-600)
    })
    child.on('error', fail)
    child.on('close', (code) => {
      clearTimeout(late)
      if (o.trim()) ok(o)
      else fail(new Error(e.trim() || `the agent stopped (${code})`))
    })
  })
  const m = JSON.parse(out.trim().split('\n').pop()!) as {
    result?: string
    total_cost_usd?: number
    is_error?: boolean
    num_turns?: number
    subtype?: string
  }
  addSpend(m.total_cost_usd ?? 0, provider)
  return {
    ok: !m.is_error,
    result: m.result ?? '',
    costUsd: m.total_cost_usd ?? 0,
    ...(m.num_turns != null && { turns: m.num_turns }),
    ...(m.is_error && { error: m.subtype ?? 'it ended in an error' }),
  }
}
const realJudge: Judge = async (prompt) => {
  const { haiku } = await import('./ask.ts')
  const r = await haiku<E.JudgeOut>(prompt, E.JUDGE_SCHEMA, E.JUDGE_SYSTEM, 0.5, 'planner')
  return { out: r.out, costUsd: r.costUsd }
}
let arm: Arm = realArm,
  judge: Judge = realJudge
/** Replay and judge with stand-ins (tests); none: the real ones again. */
export const useEvalAgents = (a?: Arm, j?: Judge) => {
  arm = a ?? realArm
  judge = j ?? realJudge
}
let onChange: () => void = () => {}
export const whenEvalsChange = (f: () => void) => {
  onChange = f
}

const git = (dir: string, args: string[], timeout = 60_000) => tryRun('git', ['-C', dir, ...args], { timeout })

/** A clone of the task's repository at the commit it has out now, under a name of its own. */
export async function scratchOf(cwd: string): Promise<{ root: string; repo: string; head: string }> {
  const top = (await git(cwd, ['rev-parse', '--show-toplevel'])).stdout.trim()
  if (!top) throw new Error('its checkout is gone')
  const head = (await git(top, ['rev-parse', 'HEAD'])).stdout.trim()
  const root = await mkdtemp(join(tmpdir(), 'skill-eval-'))
  const repo = join(root, `eval-${randomUUID().slice(0, 8)}`)
  const made = await tryRun('git', ['clone', '-q', '--shared', '--no-checkout', top, repo], { timeout: 180_000 })
  if (!made.ok) {
    await rm(root, { recursive: true, force: true })
    throw new Error(`its repository could not be cloned: ${made.stderr.trim().split('\n').pop()}`)
  }
  // its origin is the real one (a fetch the task asks for reads GitHub; nothing here can send), and it knows the
  // branches the clone knew
  const url = (await git(top, ['remote', 'get-url', 'origin'])).stdout.trim()
  if (url) await git(repo, ['remote', 'set-url', 'origin', url])
  await git(repo, ['fetch', '-q', top, '+refs/remotes/origin/*:refs/remotes/origin/*'], 180_000)
  const out = await git(repo, ['checkout', '-q', '--detach', head], 600_000)
  if (!out.ok) {
    await rm(root, { recursive: true, force: true })
    throw new Error(`its commit could not be checked out: ${out.stderr.trim().split('\n').pop()}`)
  }
  return { root, repo, head }
}
/** The worktrees a replay took from its pool (every one but the clone itself). */
const poolOf = async (repo: string) =>
  (await git(repo, ['worktree', 'list', '--porcelain'])).stdout
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice(9))
    .filter((w) => w !== repo)
const marksOf = async (repo: string) =>
  (await git(repo, ['for-each-ref', 'refs/concierge', '--format=%(refname)'])).stdout.split('\n').filter(Boolean)
/** What a replay changed and marked, as git says it. */
export async function changedIn(repo: string, head: string): Promise<string> {
  const parts: string[] = []
  const own = (await git(repo, ['status', '--short'])).stdout.trim()
  if (own) parts.push(`In the checkout:\n${own.split('\n').slice(0, 40).join('\n')}`)
  const ahead = (await git(repo, ['log', '--oneline', `${head}..HEAD`])).stdout.trim()
  if (ahead) parts.push(`Committed:\n${ahead}\n${(await git(repo, ['diff', '--stat', head, 'HEAD'])).stdout.trim()}`)
  for (const ref of await marksOf(repo))
    parts.push(`Marked ${ref}:\n${(await git(repo, ['show', '--stat', '--format=%s', ref])).stdout.trim()}`)
  for (const w of await poolOf(repo)) {
    const s = (await git(w, ['status', '--short'])).stdout.trim()
    const l = (await git(w, ['log', '--oneline', '-5', '--not', '--remotes'])).stdout.trim()
    if (s || l)
      parts.push(`In a worktree it took:\n${[l, s.split('\n').slice(0, 30).join('\n')].filter(Boolean).join('\n')}`)
  }
  return parts.join('\n\n')
}
/** The clone as the next arm must find it: at the commit, clean, with no mark and no commit of the arm before. */
async function resetTo(repo: string, head: string) {
  await git(repo, ['checkout', '-q', '-f', '--detach', head], 600_000)
  await git(repo, ['clean', '-fdq'])
  for (const ref of await marksOf(repo)) await git(repo, ['update-ref', '-d', ref])
  for (const w of await poolOf(repo)) {
    await git(w, ['checkout', '-q', '-f', '--detach', head], 600_000)
    await git(w, ['clean', '-fdq'])
  }
}
async function dropScratch(sc: { root: string; repo: string }) {
  // its pool is the folder named after this clone, beside the other clones' pools: only that one goes
  const pools = new Set((await poolOf(sc.repo)).map((w) => dirname(w)).filter((d) => basename(d) === basename(sc.repo)))
  for (const d of pools) await rm(d, { recursive: true, force: true })
  await rm(sc.root, { recursive: true, force: true })
}
/** One version of the skill as a folder a replay reads. */
async function skillDir(root: string, arm: string, name: string, files: SkillFile[]) {
  const dir = join(root, arm, name)
  for (const f of files) {
    const p = join(dir, f.path)
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, f.text)
    if (/\.(sh|py|mjs|js|ts)$/.test(f.path) || f.text.startsWith('#!')) await chmod(p, 0o755)
  }
  return dir
}

/** The cases a skill has: its finished runs of the last 30 days that left their task (run/prRuns.ts runAgentNow). */
export async function casesFor(name: string, n = E.CASES): Promise<E.Case[]> {
  const [{ runs }, { withSkills }, { sharedLog }, { readLines }] = await Promise.all([
    import('./lifecycle.ts'),
    import('./skills.ts'),
    import('./run/base.ts'),
    import('./perMachine.ts'),
  ])
  const all = (
    await withSkills((await runs(30)).filter((r) => (r.entity === 'job' || r.entity === 'exec') && r.to === 'done'))
  )
    .filter((r) => r.skills?.includes(name) && r.startedAt)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 40)
  const itemOf = (r: { entity: string; id: string; run: string }) => (r.entity === 'exec' ? `exec:${r.run}` : r.id)
  const tasks = new Map<string, E.Task[]>()
  for (const k of new Set(all.map(itemOf)))
    tasks.set(k, E.tasksIn((await readLines(sharedLog(k)).catch(() => '')).split('\n')))
  return E.pickCases(
    all.map((r) => ({
      item: itemOf(r),
      at: r.at,
      startedAt: r.startedAt,
      to: r.to,
      costUsd: r.costUsd,
      turns: r.turns,
    })),
    (item) => tasks.get(item) ?? [],
    n,
  )
}

const running = new Map<string, { done: number; total: number; error?: string }>()
/** A test under way: how far it is; one that failed: why (until the next one starts). */
export const evalState = (key: string) => running.get(key)

/**
 * Test a pending change: each case replayed without it and with it, judged, and the verdict kept on the proposal
 * (`tested`) for the edits taken now. `cases` stands in for the skill's own (tests).
 */
export async function evaluate(key: string, s: Store = healthStore(), cases?: E.Case[]): Promise<E.Tested | undefined> {
  if (running.get(key) && !running.get(key)!.error) return undefined
  running.set(key, { done: 0, total: 0 })
  onChange()
  try {
    const { versionsOf } = await import('./skillHealthRun.ts')
    const v = await versionsOf(key, s)
    const mine = cases ?? (await casesFor(v.name))
    running.set(key, { done: 0, total: mine.length * 2 })
    onChange()
    const graded: E.Graded[] = []
    const skipped: string[] = []
    let spent = 0
    for (const c of mine) {
      const budgetUsd = E.budgetOf(c.was.costUsd)
      if (spent + budgetUsd * 2 > evalBudget()) {
        skipped.push(`${c.item}: the test's budget ($${evalBudget()}) was used up before it`)
        continue
      }
      let sc: Awaited<ReturnType<typeof scratchOf>> | undefined
      try {
        sc = await scratchOf(c.task.cwd)
        const one = async (armName: 'before' | 'after', files: SkillFile[]) => {
          const dir = await skillDir(sc!.root, armName, v.name, files)
          const o = await arm({
            cwd: sc!.repo,
            prompt: E.replayPrompt(c.task, { name: v.name, dir }, v.live, files),
            task: c.task,
            budgetUsd,
            name: v.name,
          }).catch((e: Error): E.Outcome => ({ ok: false, result: '', costUsd: 0, error: e.message }))
          const changed = await changedIn(sc!.repo, sc!.head)
          spent += o.costUsd
          running.set(key, { done: running.get(key)!.done + 1, total: mine.length * 2 })
          onChange()
          return { ...o, ...(changed && { changed }) }
        }
        const before = await one('before', v.live)
        // the arm without the change is the measure: when it cannot run here, the case says nothing about the change
        if (!before.ok && !before.result) {
          skipped.push(`${c.item}: it could not be replayed (${before.error ?? 'no answer'})`)
          continue
        }
        await resetTo(sc.repo, sc.head)
        const after = await one('after', v.made)
        const j = await judge(E.judgePrompt(c, before, after))
        spent += j.costUsd
        graded.push(E.gradeOf(c, j.out, before, after))
      } catch (e) {
        skipped.push(`${c.item}: ${(e as Error).message}`)
      } finally {
        if (sc) await dropScratch(sc).catch(() => {})
      }
    }
    const tested = E.testedOf(graded, { result: v.result, costUsd: spent, skipped })
    const p = s.proposals[key]
    if (p) {
      p.tested = tested
      saveHealth()
    }
    running.delete(key)
    return tested
  } catch (e) {
    running.set(key, { done: 0, total: 0, error: (e as Error).message })
    throw e
  } finally {
    onChange()
  }
}
