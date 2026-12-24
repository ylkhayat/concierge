// The Analyse pass: the deep model gets the cost profile with the skill, its proposals become guarded hunks, and each
// lever is priced from the runs and ranked by saving × confidence. The model call is a stand-in.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ANALYSE_SYSTEM,
  DEEP,
  SCRIPT_MAX,
  analyseSkill,
  analysisFiles,
  analysisOf,
  holdBack,
  leversOf,
  summaryOf,
  type ModelOut,
} from './skillAnalyse.ts'
import type { CostProfile } from './skillCost.ts'
import { guardHunks } from './skillHealth.ts'

const SKILL = [
  '---', // 1
  'name: review', // 2
  '---', // 3
  '# Review', // 4
  'You MUST read EVERY file in the diff, one by one, before writing anything.', // 5
  'ALWAYS double-check each finding a second time.', // 6
  'Run the full test suite after each finding.', // 7
  'Write each finding with ![blocking] when it blocks.', // 8
  'Start one helper per changed file.', // 9
].join('\n')
const files = [{ path: 'SKILL.md', text: SKILL }]

const profile: CostProfile = {
  runs: 30,
  measured: 30,
  days: 30,
  perMonth: { runs: 500, usd: 700 },
  perRun: { usd: 1.4, read: 1.4, tokens: 900_000, calls: 40, rounds: 1.5 },
  finished: 0.95,
  skillTokens: 7_000,
  skillUsdPerToken: 0.00002, // $0.02 a run per thousand
  parts: [
    { id: 'base', label: 'start', usd: 0.5, tokens: 60_000, share: 0.36 },
    { id: 'step:1', label: 'reading every file', usd: 0.4, tokens: 30_000, share: 0.29 },
    { id: 'tools', label: 'helpers', usd: 0.3, tokens: 2_000, share: 0.21 },
    { id: 'skill', label: 'skill', usd: 0.14, tokens: 7_000, share: 0.1 },
  ],
  signals: [{ id: 'test-rerun', label: 'tests again', usd: 0.2, runs: 0.9, examples: ['pnpm test'] }],
  coLoaded: [{ name: 'review-exchange', share: 1 }],
}

const out: ModelOut = {
  summary: 'Most of the cost is reading and re-testing the skill asks for, not its text.',
  proposals: [
    {
      title: 'Let it read what it needs',
      part: 'step:1',
      share: 0.5,
      confidence: 0.8,
      why: 'Reading every file costs $0.40 a run; a capable model reads the files that matter.',
      risk: 'A finding in an unread file may be missed.',
      edits: [{ file: 'SKILL.md', start: 5, end: 6, tag: 'cut', replacement: '' }],
    },
    {
      title: 'Drop the blocking badge line',
      part: 'skill',
      share: 1,
      confidence: 0.9,
      why: 'Shorter.',
      risk: 'none',
      edits: [{ file: 'SKILL.md', start: 8, end: 8, tag: 'cut', replacement: '' }], // a contract only the skill writes
    },
    {
      title: 'No full suite per finding',
      part: 'step:9', // a part the profile doesn't have: only the text cut counts
      share: 0.9,
      confidence: 0.7,
      why: 'Re-running the suite each time.',
      risk: 'A regression found later.',
      script: 'none',
      edits: [{ file: 'SKILL.md', start: 7, end: 7, tag: 'cut', replacement: '' }],
    },
    {
      title: 'Out of range',
      part: 'tools',
      share: 0.5,
      confidence: 0.9,
      why: 'x',
      risk: 'x',
      edits: [{ file: 'SKILL.md', start: 40, end: 41, tag: 'cut', replacement: '' }],
    },
  ],
}

test('the analysis: the deep tier, a budget for what is at stake, the profile and the stance in the prompt', async () => {
  let asked: { prompt: string; system: string; budget: number; model: string } | undefined
  const r = await analyseSkill(
    { name: 'review', label: 'Our skills', tokens: 7_000 },
    files,
    '- Blocking badge: ![blocking] (the skill must keep it: its own script writes it)',
    '',
    async (prompt, _schema, system, budget, model) => {
      asked = { prompt, system, budget, model }
      return { out, costUsd: 1.1 }
    },
    profile,
  )
  assert.equal(asked!.model, DEEP)
  assert.equal(asked!.model, 'planner', 'the provider-neutral word for the deep tier')
  assert.equal(asked!.budget, 5, '$700 a month: the most an analysis may spend')
  assert.match(asked!.prompt, /500 runs a month, \$700\.00 a month/)
  assert.match(asked!.prompt, /step:1: \$0\.40/)
  assert.match(asked!.prompt, /5\| You MUST read EVERY file/)
  assert.match(asked!.system, /never swap it for a more elaborate instruction/)
  assert.match(asked!.system, /Never add rules, checklists, guards or steps/)
  assert.equal(r.hunks.length, 3, 'the out-of-range edit is dropped')
  assert.equal(r.costUsd, 1.1)
})

test('levers: priced from the profile after the guard, ranked by saving × confidence', async () => {
  const r = await analyseSkill(
    { name: 'review', label: 'x', tokens: 7_000 },
    files,
    '',
    '',
    async () => ({ out, costUsd: 1.1 }),
    profile,
  )
  const all = guardHunks(r.hunks)
  const levers = leversOf(out, all, files, profile)
  // reading: half of $0.40 a run + its text cut (estimated); the suite: its text cut only (no such part); the badge: kept
  const [first, second] = levers
  assert.equal(first.title, 'Let it read what it needs')
  assert.equal(first.saving.basis, 'estimated')
  const cut = Math.round(Buffer.byteLength(SKILL.split('\n').slice(4, 6).join('\n')) / 4)
  assert.ok(Math.abs(first.saving.perRunUsd - (0.2 + cut * 0.00002)) < 1e-9)
  assert.ok(Math.abs(first.saving.monthlyUsd - first.saving.perRunUsd * 500) < 1e-9)
  assert.equal(first.risk, 'A finding in an unread file may be missed.')
  assert.deepEqual(first.hunks, ['model:SKILL.md:5'])
  assert.equal(second.title, 'No full suite per finding')
  assert.equal(second.saving.basis, 'measured')
  const badge = levers.find((l) => l.title === 'Drop the blocking badge line')!
  assert.equal(all.find((h) => h.id === 'model:SKILL.md:8')!.tag, 'keep', 'the contract stays')
  assert.equal(badge.saving.perRunUsd, 0, 'a kept hunk saves nothing')
  assert.equal(levers.at(-1)!.title, 'Out of range')
  assert.deepEqual(levers.at(-1)!.hunks, [])

  const a = analysisOf(levers, { budgetUsd: 5, costUsd: 1.1, profile })
  assert.equal(a.tier, 'deep')
  assert.ok(Math.abs(a.savingMonthlyUsd - levers.reduce((x, l) => x + l.saving.monthlyUsd, 0)) < 1e-9)
  assert.match(summaryOf(out, levers, a), /Biggest levers: Let it read what it needs \(~\$\d+\/month, estimated\)/)
  assert.match(summaryOf(out, levers, a), /for \$1\.10 of analysis\.$/)
})

test('levers without runs: only the text can be judged, at no price', () => {
  const r = leversOf(out, guardHunks([]), files, undefined)
  assert.ok(r.every((l) => l.saving.perRunUsd === 0))
  assert.ok(ANALYSE_SYSTEM.length < 2500, 'the instructions stay short')
})

test('the analysis reads the scripts its findings are in: an edit can only be written for what is read', () => {
  const read = [
    { path: 'SKILL.md', text: '# s' },
    { path: 'references/a.md', text: 'a' },
    { path: 'scripts/post.sh', text: 'gh pr comment 1 -b hi' },
    { path: 'scripts/clean.sh', text: 'echo ok' },
    { path: 'scripts/huge.sh', text: 'x'.repeat(SCRIPT_MAX + 1) },
    { path: 'assets/logo.png', text: 'a\0b' },
  ]
  const at = (file: string) => ({ file })
  // no finding in a script: the text only, as before
  assert.deepEqual(
    analysisFiles(read, []).map((f) => f.path),
    ['SKILL.md', 'references/a.md'],
  )
  // a finding in one: that script too, and no other; one too long or not text is left out
  assert.deepEqual(
    analysisFiles(read, [at('scripts/post.sh'), at('scripts/huge.sh'), at('assets/logo.png')]).map((f) => f.path),
    ['SKILL.md', 'references/a.md', 'scripts/post.sh'],
  )
  assert.match(ANALYSE_SYSTEM, /script the skill runs/)
})

test("an edit may not weaken a script's stop or cut an example, whatever it saves", () => {
  const sh = ['#!/bin/sh', '[ -d "$wt" ] || { echo "moved" >&2; exit 1; }', 'echo done']
  const md = [
    '# s',
    'Render it:',
    '```markdown',
    '**Claim** in bold',
    '',
    'Fix: `x`',
    'Repro: `y` → red',
    'Why: z',
    '```',
    'End.',
  ]
  const files = [
    { path: 'scripts/ctx.sh', text: sh.join('\n') },
    { path: 'SKILL.md', text: md.join('\n') },
  ]
  const h = (id: string, file: string, start: number, old: string[], nw: string[]) =>
    ({ id, file, start, old, new: nw, tag: 'edit', rule: 'model', why: '' }) as const
  const weak = h('a', 'scripts/ctx.sh', 2, [sh[1]], ['[ -d "$wt" ] || echo "moved" >&2'])
  const fine = h('b', 'scripts/ctx.sh', 3, [sh[2]], ['echo ok'])
  const cut = h('c', 'SKILL.md', 3, md.slice(2, 9), ['The claim in bold, then Fix, Repro and Why.'])
  const out = holdBack([weak, fine, cut], files)
  assert.deepEqual(
    out.map((x) => x.tag),
    ['keep', 'edit', 'keep'],
  )
  assert.deepEqual(out[0].new, weak.old) // (kept as it is)
  assert.match(out[2].why, /example/)
  // the same example moved whole to a reference of the same change: the cut may go
  const to = { ...h('d', 'references/shape.md', 1, [], md.slice(2, 9)), tag: 'edit' as const }
  assert.equal(holdBack([cut, to], files)[0].tag, 'edit')
})
