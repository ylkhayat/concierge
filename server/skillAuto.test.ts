// Analyse on its own (skillAuto.ts): the costliest skills of an owned source, one at a time, once a version, within
// the month's budget, never one whose change is out as a PR; every finding gets an edit in the same pass; the start
// prompt's step applies itself and Undo puts it back; the Inbox gets one line per ready plan, and Open PR from it opens
// the pull request and takes the line away. Against a bare repository on disk; the model and gh stand in.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'skill-auto-'))
process.env.HOME = home
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
})
const { state } = await import('./store.ts')
;(state.settings as { publish?: boolean }).publish = true // the PR goes to a local bare repository
const { saveConfig, config } = await import('./config.ts')
const { fetchSourcesNow } = await import('./setup.ts')
const R = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const { usePrOpener } = await import('./skillCommit.ts')
const { autoAnalyse, pickAuto, readyPlans } = await import('./skillAuto.ts')
const { inferSets, setInference } = await import('./connectorSets.ts')
const { transition } = await import('./lifecycle.ts')
type ModelOut = import('./skillAnalyse.ts').ModelOut
type Store = import('./skillHealthStore.ts').Store

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const put = (f: string, t: string) => {
  mkdirSync(join(f, '..'), { recursive: true })
  writeFileSync(f, t)
}
// three skills: x and y cost something a month, z nothing; x names one agent's tool (a finding with only words)
const root = mkdtempSync(join(tmpdir(), 'skill-auto-origin-'))
const bare = join(root, 'skills.git'),
  seed = join(root, 'seed')
sh(root, 'init', '-q', '--bare', '-b', 'main', bare)
sh(root, 'clone', '-q', bare, seed)
for (const n of ['x', 'y', 'z'])
  put(
    join(seed, 'skills', n, 'SKILL.md'),
    `---\nname: ${n}\ndescription: Does ${n}.\n---\nDo ${n}.\nRead every file in the repository before you start.\nUse the Task tool of Claude Code for helpers.\nWrite the summary.\n`,
  )
sh(seed, 'add', '.')
sh(seed, 'commit', '-q', '-m', 'v1')
sh(seed, 'push', '-q', 'origin', 'HEAD:main')

const opened: string[][] = []
usePrOpener(async (args) => (opened.push(args), { ok: true, stdout: 'https://github.com/o/r/pull/3\n', stderr: '' }))
saveConfig({ skillSources: [bare], sourceNames: { [bare]: 'skills' } })
healthStore().owned[bare] = { owned: true, at: Date.now() } // ours (no GitHub to ask)

// the model: one lever (cut line 6), and for each finding marked as needing an edit, an edit of its line
let active = 0,
  most = 0,
  asked = 0
R.useAnalyseAsk(async (prompt) => {
  active++
  most = Math.max(most, active)
  asked++
  await new Promise((r) => setTimeout(r, 20))
  active--
  const needs = [...prompt.matchAll(/#(\d+) \S+ SKILL\.md:(\d+)-\d+: .*\(needs an edit\)/g)]
  const out: ModelOut = {
    summary: 'Most of it is the reading.',
    proposals: [
      {
        title: 'Read what the change touches',
        part: 'skill',
        share: 0,
        confidence: 0.8,
        why: 'A capable model reads what it needs.',
        risk: 'none',
        edits: [{ file: 'SKILL.md', start: 6, end: 6, tag: 'cut', replacement: '' }],
      },
    ],
    fixes: needs.map(([, n, line]) => ({
      finding: Number(n),
      edits: [
        {
          file: 'SKILL.md',
          start: Number(line),
          end: Number(line),
          tag: 'edit',
          replacement: 'Use helpers for large parts.',
        },
      ],
    })),
  }
  return { out, costUsd: 0.4 }
})
const costs = async () =>
  new Map([
    ['x', 80],
    ['y', 20],
    ['z', 0],
  ])
const key = (n: string) => Object.values(healthStore().skills).find((s) => s.name === n)!.key

test('auto-analyse: costliest first, one at a time, once a version, never one without cost', async () => {
  await fetchSourcesNow()
  const s = healthStore()
  assert.ok(
    s.places.some((p) => p.kind === 'source' && p.owned),
    'an owned source',
  )
  // twice at once: the same pass, never two analyses together
  const [a, b] = await Promise.all([autoAnalyse({ costs }), autoAnalyse({ costs })])
  assert.deepEqual(a, [key('x'), key('y')])
  assert.deepEqual(b, a)
  assert.equal(most, 1)
  assert.equal(asked, 2)
  assert.equal(s.auto!.spentUsd, 0.8)
  // once a version: nothing again until a skill changes
  assert.deepEqual(await autoAnalyse({ costs }), [])
  assert.equal(asked, 2)
  // a manual analysis running: it waits
  assert.deepEqual(await autoAnalyse({ costs, busy: () => true }), [])
})

test('every finding gets an edit in the same pass', () => {
  const s = healthStore()
  const sk = s.skills[key('x')]
  const words = sk.findings.findIndex((f) => !f.hunks?.length)
  assert.ok(words >= 0, 'a finding with only words')
  const p = s.proposals[key('x')]
  const step = p.plan!.steps.find((x) => x.kind === 'finding' && x.where === `SKILL.md:${sk.findings[words].lines[0]}`)!
  assert.ok(step.hunks.length, 'its step has an edit')
  assert.ok(step.hunks.every((id) => id.startsWith(`fix:${words + 1}:`)))
  assert.equal(step.none, undefined)
  assert.ok(p.hunks.some((h) => h.id === step.hunks[0] && h.new.join('') === 'Use helpers for large parts.'))
})

test('the Inbox: one line per ready plan; Open PR from it opens the PR and takes the line away; Skip too', async () => {
  const s = healthStore()
  const ready = readyPlans()
  assert.deepEqual(
    ready.map((r) => r.name),
    ['x', 'y'],
  )
  assert.equal(new Set(ready.map((r) => r.key)).size, ready.length) // once each
  await R.approve(key('x'), 'pr')
  assert.equal(opened.length, 1)
  assert.equal(opened[0][0], 'pr')
  assert.equal(s.proposals[key('x')].commit?.pr, 'https://github.com/o/r/pull/3')
  assert.deepEqual(
    readyPlans().map((r) => r.name),
    ['y'],
  )
  // its PR open: Analyse on its own leaves it alone, whatever it costs
  delete s.auto!.done[key('x')]
  assert.ok(!pickAuto(s, await costs(), { left: 10, canAnalyse: R.canAnalyse }).some((c) => c.name === 'x'))
  R.reject(key('y'))
  assert.deepEqual(readyPlans(), [])
})

test('the budget: an analysis starts only when its cap fits in what is left of the month', () => {
  const s = {
    places: [{ key: 'src', kind: 'source', owned: true }],
    skills: Object.fromEntries(
      ['a', 'b', 'c'].map((n) => [`src/${n}`, { key: `src/${n}`, name: n, place: 'src', hash: `h-${n}` }]),
    ),
    proposals: {},
    auto: { month: new Date().toISOString().slice(0, 7), spentUsd: 0, done: { 'src/c': 'h-c' } },
  } as unknown as Store
  const c = new Map([
    ['a', 400],
    ['b', 60],
    ['c', 900],
  ])
  const ok = () => ({ ok: true })
  // a caps at $4, b at $0.60; c was read at this version
  assert.deepEqual(
    pickAuto(s, c, { left: 10, canAnalyse: ok }).map((x) => x.name),
    ['a', 'b'],
  )
  assert.deepEqual(
    pickAuto(s, c, { left: 1, canAnalyse: ok }).map((x) => x.name),
    ['b'],
  )
  assert.deepEqual(pickAuto(s, c, { left: 0.5, canAnalyse: ok }), [])
  // c changed: read again
  s.skills['src/c'].hash = 'h-c2'
  assert.equal(pickAuto(s, c, { left: 10, canAnalyse: ok })[0].name, 'c')
  // not an owned source's: never
  s.places[0].owned = false
  assert.deepEqual(pickAuto(s, c, { left: 10, canAnalyse: ok }), [])
})

test('spent: the month is over budget, nothing starts', async () => {
  saveConfig({ skillAutoBudgetUsd: 0.5 })
  try {
    const s = healthStore()
    delete s.auto!.done[key('z')]
    assert.deepEqual(await autoAnalyse({ costs: async () => new Map([['z', 30]]) }), [])
  } finally {
    saveConfig({ skillAutoBudgetUsd: undefined })
  }
})

test("the start prompt's step applies itself for the skill's kind of run; Undo puts back what it took", async () => {
  // 12 ticket runs had Linear and Notion, used Linear; one of them loaded y
  const at = new Date().toISOString()
  setInference(
    inferSets(
      Array.from({ length: 12 }, () => ({
        kind: 'exec' as const,
        repo: 'o/r',
        at,
        servers: ['claude.ai Linear', 'claude.ai Notion'],
        tools: {},
        used: { 'claude.ai Linear': 2 },
        skills: ['y'],
        missing: [],
      })),
      { days: 45 },
    ),
  )
  const run = { state: 'queued' } as Parameters<typeof transition>[3]
  transition('exec', 'AC-1', 'r1', run, 'running', 'started')
  transition('exec', 'AC-1', 'r1', run, 'done', 'done', {}, { skills: ['y'], costUsd: 1 })
  const s = healthStore()
  const p = s.proposals[key('y')]
  p.plan!.steps.push({ id: 'own:base', kind: 'pointer', title: 'Start prompt', confidence: 1, hunks: [] })
  await R.trimStart(p)
  const step = p.plan!.steps.find((x) => x.id === 'own:base')!
  assert.deepEqual(step.applied?.servers, ['claude.ai Notion'])
  assert.equal(step.applied?.words, 'Notion tools')
  assert.deepEqual(config.connections?.trims?.exec?.servers, ['claude.ai Notion'])
  p.status = 'pending' // (skipped above; Undo works on the plan either way)
  await R.undoStep(key('y'), 'own:base')
  assert.equal(config.connections?.trims, undefined)
  assert.ok(step.applied?.undone)
  await assert.rejects(R.undoStep(key('y'), 'own:base'), /Nothing to undo/)
})
