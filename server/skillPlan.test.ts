// Analyse's plan: steps ranked by saving × confidence, aimed at the weakest axes, every open finding a step, Concierge's
// own cost a pointer to its setting (with what it costs now, no saving made up), and no step that adds MUST or NEVER.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyHunks, type Finding, type Hunk } from './skillHealth.ts'
import { scoreSkill } from './skillScore.ts'
import type { CostProfile } from './skillCost.ts'
import type { Lever } from './skillAnalyse.ts'
import { addsShout, LIFT, planOf, weakestOf } from './skillPlan.ts'

const LINES = [
  '---', // 1
  'name: exec', // 2
  'description: Ships a ticket.', // 3
  '---', // 4
  '# Exec', // 5
  'Make your own worktree with `git worktree add` first.', // 6
  'Read every file in the repository before you start.', // 7
  'Start one helper per changed file.', // 8
  'Use the Task tool of Claude Code for helpers.', // 9
  'Write the summary.', // 10
]
const doc = { name: 'exec', source: 'src', files: [{ path: 'SKILL.md', text: LINES.join('\n') }] }
const apply = (t: string, hs: Hunk[]) => applyHunks(t, hs).text
const hunk = (id: string, start: number, nw: string[], o: Partial<Hunk> = {}): Hunk => ({
  id,
  file: 'SKILL.md',
  start,
  old: [LINES[start - 1]],
  new: nw,
  tag: nw.length ? 'edit' : 'cut',
  rule: 'model',
  why: '',
  ...o,
})
const finding = (rule: string, line: number, o: Partial<Finding> = {}): Finding => ({
  rule,
  severity: 'high',
  file: 'SKILL.md',
  lines: [line, line],
  why: `${rule} here`,
  edit: `Fix ${rule}`,
  ...o,
})
const findings = [
  finding('concierge-conflict', 6, {
    edit: 'Take one from the pool',
    hunks: [hunk('cc:6', 6, ['wt=$(concierge-wt origin/main)'], { rule: 'concierge-conflict' })],
  }),
  finding('concierge-conflict', 10, { edit: 'End with the PR open' }),
  finding('standing-fanout', 8, { severity: 'medium' }),
  finding('provider-specific', 9, { severity: 'low', edit: 'Say "your agent"' }),
]
const score = scoreSkill(doc, findings)
const profile: CostProfile = {
  runs: 30,
  measured: 30,
  days: 30,
  perMonth: { runs: 540, usd: 746 },
  perRun: { usd: 1.38, read: 1.38, tokens: 900_000, calls: 40, rounds: 1.5 },
  finished: 0.95,
  skillTokens: 6_400,
  skillUsdPerToken: 0.00001,
  parts: [
    { id: 'base', label: "The prompt it starts with (Concierge's)", usd: 0.78, tokens: 60_000, share: 0.89 },
    { id: 'side', label: 'Side checks', usd: 0.035, tokens: 0, share: 0.04 },
    { id: 'skill', label: 'skill', usd: 0.035, tokens: 6_400, share: 0.04 },
    { id: 'tools', label: 'tools', usd: 0.026, tokens: 2_000, share: 0.03 },
  ],
  signals: [],
  coLoaded: [],
}
const lever = (id: string, monthlyUsd: number, confidence: number, hunks: string[], title = id): Lever => ({
  id,
  title,
  part: 'tools',
  why: '',
  risk: '',
  confidence,
  hunks,
  saving: { perRunUsd: monthlyUsd / 540, perRunTokens: 0, monthlyUsd, basis: 'estimated', how: '' },
})
const proposal = [
  hunk('model:SKILL.md:7', 7, []),
  hunk('model:SKILL.md:8', 8, ['Split the work across helpers when the parts are large.']),
  hunk('model:SKILL.md:10', 10, ['You MUST write the summary. NEVER skip it.']),
  ...findings.flatMap((f) => f.hunks ?? []),
]

test('the plan ranks by saving a month × confidence, not by saving alone', () => {
  const p = planOf({
    doc,
    findings,
    score,
    hunks: proposal,
    levers: [lever('big-unsure', 100, 0.2, ['model:SKILL.md:7']), lever('smaller-sure', 40, 0.9, ['model:SKILL.md:8'])],
    apply,
  })
  const edits = p.steps.filter((s) => s.kind === 'edit').map((s) => s.id)
  assert.deepEqual(edits, ['smaller-sure', 'big-unsure']) // 36 beats 20
  // what it saves a month: the steps with edits only
  assert.equal(Math.round(p.monthlyUsd), 140)
})

test('a step aims at the weakest axis, and a weak axis nothing raises gets its own step', () => {
  const weakest = weakestOf(score)
  assert.ok(weakest.length > 0)
  const p = planOf({ doc, findings, score, hunks: proposal, levers: [], apply })
  assert.deepEqual(p.weakest, weakest)
  for (const a of weakest)
    assert.ok(
      p.steps.some((s) => s.axis === a),
      `a step raises ${a}`,
    )
  // the conflict's own edit raises Fit, the weakest here, by a number the score's own functions give
  const fit = p.steps.find((s) => s.title === 'Take one from the pool')!
  assert.equal(fit.axis, 'fit')
  assert.ok(fit.gain! > 0)
  assert.deepEqual(fit.hunks, ['cc:6'])
  // nothing to edit: each weak axis still gets the move that raises it, in plain words
  const bare = planOf({ doc, findings: [], score, hunks: [], levers: [], apply })
  assert.deepEqual(
    bare.steps.map((s) => s.axis),
    weakest,
  )
  assert.ok(bare.steps.every((s) => s.kind === 'axis' && !s.hunks.length))
})

test('every open finding is a step, unless a lever closes it', () => {
  const p = planOf({
    doc,
    findings,
    score,
    hunks: proposal,
    levers: [lever('fanout', 10, 0.8, ['model:SKILL.md:8'])],
    apply,
  })
  const found = p.steps.filter((s) => s.kind === 'finding')
  assert.deepEqual(found.map((s) => s.where).sort(), ['SKILL.md:10', 'SKILL.md:6', 'SKILL.md:9']) // :8 is the lever's
  assert.equal(found.find((s) => s.where === 'SKILL.md:9')!.hunks.length, 0) // its words, no edit
})

test("Concierge's own cost becomes a pointer to its setting, first when it is most of the cost, with what it costs now", () => {
  const p = planOf({ doc, findings, score, hunks: proposal, levers: [], profile, apply })
  assert.ok(p.ownShare > 0.9)
  const first = p.steps[0]
  assert.equal(first.kind, 'pointer')
  assert.equal(first.go?.page, 'connections')
  assert.deepEqual(first.hunks, []) // not a skill edit
  assert.equal(first.saving, undefined) // no saving made up
  assert.equal(Math.round(first.spent!.monthlyUsd), Math.round(0.78 * 540)) // measured
  // a part under 5% of the cost is not worth a step
  assert.ok(!p.steps.some((s) => s.id === 'own:side'))
  // cheap Concierge's own: after the skill's own steps
  const cheap = planOf({
    doc,
    findings,
    score,
    hunks: proposal,
    levers: [],
    profile: {
      ...profile,
      parts: profile.parts.map((x) =>
        x.id === 'base' ? { ...x, share: 0.1 } : x.id === 'tools' ? { ...x, share: 0.8 } : x,
      ),
    },
    apply,
  })
  assert.equal(cheap.steps.at(-1)!.kind, 'pointer')
})

test('no step adds MUST or NEVER', () => {
  assert.ok(addsShout({ old: ['Write it.'], new: ['You MUST write it.'] }))
  assert.ok(!addsShout({ old: ['You MUST write it.'], new: ['Write it.'] }))
  const p = planOf({
    doc,
    findings,
    score,
    hunks: proposal,
    levers: [lever('shout', 50, 0.9, ['model:SKILL.md:10'])],
    apply,
  })
  const byId = new Map(proposal.map((h) => [h.id, h]))
  for (const s of p.steps) {
    for (const id of s.hunks) assert.ok(!addsShout(byId.get(id)!), `${s.id} adds shouting`)
    assert.doesNotMatch(s.title, /\b(MUST|NEVER)\b/)
  }
})

test("a finding with only words takes the model's edit from the same pass; without one it says why in one line", () => {
  const fix = hunk('fix:4:SKILL.md:9', 9, ['Use helpers for large parts.'])
  const p = planOf({
    doc,
    findings,
    score,
    hunks: [...proposal, fix],
    levers: [],
    apply,
    // finding 4 (provider-specific, line 9) has no edit of the rules': the model wrote one; finding 2 has none
    fixes: { 3: { hunks: [fix.id] }, 1: { hunks: [], none: 'Ending with a PR is a contract Concierge reads' } },
  })
  const nine = p.steps.find((s) => s.where === 'SKILL.md:9')!
  assert.deepEqual(nine.hunks, [fix.id])
  assert.equal(nine.none, undefined)
  const ten = p.steps.find((s) => s.where === 'SKILL.md:10')!
  assert.deepEqual(ten.hunks, [])
  assert.equal(ten.none, 'Ending with a PR is a contract Concierge reads')
  // a finding the model said nothing about still says why it has no edit
  const eight = p.steps.find((s) => s.where === 'SKILL.md:8')!
  assert.ok(eight.none)
})

test('what lifts the overall leads the plan, before any saving: the score is held down by its weakest axis', () => {
  const p = planOf({
    doc,
    findings,
    score,
    hunks: proposal,
    levers: [lever('wording', 40, 0.9, ['model:SKILL.md:8'])],
    profile: { ...profile, parts: profile.parts.map((x) => (x.id === 'base' ? { ...x, share: 0.1 } : x)) },
    apply,
  })
  const own = p.steps.filter((s) => s.kind !== 'pointer')
  // the first step is one that raises the overall by itself, though it saves nothing a month
  assert.ok((own[0].lift ?? 0) >= LIFT, JSON.stringify(own.map((s) => [s.id, s.lift])))
  assert.equal(own[0].axis, 'fit')
  // a step under that stays where its saving puts it: after every step that lifts
  const lifts = own.map((s) => ((s.lift ?? 0) >= LIFT ? s.lift! : 0))
  assert.deepEqual(
    lifts,
    [...lifts].sort((a, b) => b - a),
  )
})
