// One analysis goes all the way: references weigh a tenth, the same fix in several places is one step, the projection
// re-scores the whole plan, the plateau names what caps it, and past it the moves edits cannot make (a split read from
// the runs, Concierge's own cost), each started only by the owner. A second model pass only for what the first left.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyHunks, type Finding, type Hunk } from './skillHealth.ts'
import { scoreAfter, scoreSkill, weightOf } from './skillScore.ts'
import { costProfile, stepsOf, type CostProfile, type RunCost } from './skillCost.ts'
import { analyseSkill, hunksOf, leftOf, type ModelOut } from './skillAnalyse.ts'
import { addsShout, planOf } from './skillPlan.ts'

const apply = (t: string, hs: Hunk[]) => applyHunks(t, hs).text
const para = (w: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${w} ${i}: look at the ${w} parts that matter and say what you found in a line.`)
// a review skill: the loop every run follows, lens rubrics a few runs read, and a reply-drafting block
const LINES = [
  '---',
  'name: review-pr',
  'description: Reviews a pull request.',
  '---',
  '# Review a PR',
  '## Loop',
  ...para('loop', 30),
  '## Lenses',
  ...para('lens', 60),
  '## Crit legacy',
  ...para('crit', 40),
  '## Replies',
  'Draft the reply in the deck-replies block; Concierge posts it.',
  'Draft the reply in the deck-replies block; Concierge posts it.',
]
const TEXT = LINES.join('\n')
const doc = { name: 'review-pr', source: 'src', files: [{ path: 'SKILL.md', text: TEXT }] }
const at = (s: string) => LINES.indexOf(s) + 1
const cutOff = (line: number): Finding => ({
  rule: 'cut-off',
  severity: 'medium',
  file: 'SKILL.md',
  lines: [line, line],
  why: 'The section stops mid-way',
  edit: 'Finish the section, or cut it.',
})

test('calibration: references weigh a tenth, so disclosing a section into one raises Lean', () => {
  const ref = 'x'.repeat(40_000) // 10k tokens
  const w = weightOf([
    { path: 'SKILL.md', text: 'y'.repeat(4_000) },
    { path: 'references/a.md', text: ref },
  ])
  assert.equal(w.weight, 1_000 + 1_000)
  const before = scoreSkill(doc, [])
  const lens = [at('## Lenses'), at('## Crit legacy') - 1]
  const hs = hunksOf(
    [
      {
        file: 'SKILL.md',
        start: lens[0],
        end: lens[1],
        tag: 'merge',
        replacement: 'Read references/lenses.md for a lens review.',
      },
      {
        file: 'references/lenses.md',
        start: 1,
        end: 0,
        tag: 'edit',
        replacement: LINES.slice(lens[0] - 1, lens[1]).join('\n'),
      },
    ],
    doc.files,
    'disclose',
  )
  assert.equal(hs.length, 2, 'the new reference is an edit of its own')
  const after = scoreAfter(doc, [], hs, apply)
  const lean = (s: typeof before) => s.axes.find((a) => a.id === 'lean')!
  assert.ok(lean(after).score > lean(before).score + 5, `${lean(before).score} → ${lean(after).score}`)
  assert.match(lean(after).why, /counted at a tenth/)
})

test('the same fix in two places is one step: its gain summed, both places listed', () => {
  const findings = [cutOff(at('## Lenses') + 3), cutOff(at('## Crit legacy') + 3)]
  const score = scoreSkill(doc, findings)
  const plan = planOf({ doc, findings, score, hunks: [], levers: [], apply })
  const one = planOf({
    doc,
    findings: [findings[0]],
    score: scoreSkill(doc, [findings[0]]),
    hunks: [],
    levers: [],
    apply,
  })
  const steps = plan.steps.filter((s) => s.title === 'Finish the section, or cut it.')
  assert.equal(steps.length, 1)
  assert.equal(steps[0].axis, 'sound')
  assert.equal(steps[0].gain, 2 * one.steps.find((s) => s.axis === 'sound')!.gain!)
  assert.deepEqual(steps[0].wheres, [`SKILL.md:${findings[0].lines[0]}`, `SKILL.md:${findings[1].lines[0]}`])
})

test('projection: every step taken ≥ the edits alone, and the edits alone are the re-scored text; the plateau names its cap', () => {
  const findings = [
    cutOff(at('## Lenses') + 3),
    {
      rule: 'concierge-conflict',
      severity: 'medium' as const,
      file: 'SKILL.md',
      lines: [LINES.length - 1, LINES.length] as [number, number],
      why: 'Concierge posts replies',
      edit: 'Leave the replies to Concierge',
    },
  ]
  const score = scoreSkill(doc, findings)
  const cut: Hunk = {
    id: 'model:SKILL.md:7',
    file: 'SKILL.md',
    start: 7,
    old: LINES.slice(6, 20),
    new: [],
    tag: 'cut',
    rule: 'model',
    why: '',
  }
  const plan = planOf({
    doc,
    findings,
    score,
    hunks: [cut],
    levers: [
      {
        id: 'lever:1',
        title: 'Cut the loop recipe',
        part: 'skill',
        why: '',
        risk: '',
        confidence: 0.8,
        hunks: [cut.id],
        saving: { perRunUsd: 0, perRunTokens: 0, monthlyUsd: 0, basis: 'measured', how: '' },
      },
    ],
    apply,
    out: { limit: 'It still loads the lens rubrics on every run' },
  })
  const p = plan.projection!
  assert.equal(p.now, score.overall)
  assert.equal(p.edits, scoreAfter(doc, findings, [cut], apply).overall)
  assert.ok(p.all >= p.edits)
  assert.ok(p.all > p.edits, 'the steps without an edit clear their findings too')
  assert.ok(p.tokens[1] < p.tokens[0])
  const pl = plan.plateau!
  assert.equal(pl.axis, 'lean', 'its size caps it')
  assert.equal(pl.overall, p.all)
  assert.match(pl.why, /tokens a load/)
  assert.equal(pl.limit, 'It still loads the lens rubrics on every run')
})

test('a skill capped by its size gets a split move: a prefilled instruction for a change, never started by the plan', () => {
  const plan = planOf({ doc, findings: [], score: scoreSkill(doc, []), hunks: [], levers: [], apply })
  const split = plan.moves?.find((m) => m.kind === 'split')
  assert.ok(split, 'a split')
  assert.equal(split.basis, 'text', 'no runs: from the sections’ size')
  assert.equal(split.axis, 'lean')
  assert.ok(split.gain! > 0)
  assert.match(split.instruction!, /^Split review-pr: keep its core in SKILL\.md/)
  assert.match(split.instruction!, /one line per part whose wording names when to reach for it/)
  assert.ok(plan.plateau!.split!.overall > plan.plateau!.overall)
  assert.ok(!addsShout({ old: [], new: [split.instruction!] }))
  // the plan only says it: a change starts when the owner confirms (Plan.tsx: /skills/change/draft)
  assert.ok(!('change' in plan))
})

test('usage from the runs: a section few runs use is split out with its share and saving; one most runs use stays', () => {
  const steps = stepsOf(TEXT)
  const n = (t: string) => steps.find((s) => s.title === t)!.n
  // 20 runs: every one works the loop, 2 the lenses, 15 the crit legacy section
  const runs: RunCost[] = Array.from({ length: 20 }, (_, i) => ({
    id: `r${i}`,
    at: '',
    to: 'done',
    costUsd: 1,
    measured: true,
    calls: 10,
    rounds: 1,
    tokens: 1,
    baseUsd: 0.2,
    baseTokens: 1,
    coldUsd: 0,
    coldTokens: 0,
    writingUsd: 0.1,
    helpersUsd: 0,
    sideUsd: 0,
    items: [
      { kind: 'skill', label: 'review-pr', tokens: 3000, costUsd: 0.3 },
      { kind: 'tool', label: 'loop', tokens: 10, costUsd: 0.1, step: n('Loop') },
      ...(i < 2 ? [{ kind: 'tool' as const, label: 'lens', tokens: 10, costUsd: 0.1, step: n('Lenses') }] : []),
      ...(i < 15 ? [{ kind: 'tool' as const, label: 'crit', tokens: 10, costUsd: 0.1, step: n('Crit legacy') }] : []),
    ],
  }))
  const profile: CostProfile = costProfile(runs, {
    days: 30,
    all: { runs: 280, usd: 280, done: 280, judged: 280 },
    skillTokens: 3000,
    steps,
    name: 'review-pr',
  })
  const lenses = profile.usage!.find((u) => u.title === 'Lenses')!
  assert.deepEqual([lenses.used, lenses.of], [2, 20])
  const plan = planOf({
    doc,
    findings: [],
    score: scoreSkill(doc, []),
    hunks: [],
    levers: [],
    apply,
    profile,
    out: { splits: [{ section: 'Lenses', to: 'reference', when: 'when the review asks for a lens' }] },
  })
  const split = plan.moves!.find((m) => m.kind === 'split')!
  assert.equal(split.basis, 'runs')
  assert.deepEqual(
    split.parts!.map((p) => p.title),
    ['Lenses'],
    'the crit legacy section, used in 15 of 20, stays in the core',
  )
  assert.equal(split.parts![0].when, 'when the review asks for a lens')
  assert.match(
    split.instruction!,
    /Move "Lenses" \(SKILL\.md lines \d+-\d+\) into references\/lenses\.md, read when the review asks for a lens \(the runs used it in 2 of 20\)/,
  )
  assert.ok(split.saving!.perRunTokens > 0 && split.saving!.monthlyUsd > 0)
  assert.equal(plan.plateau!.split!.runs, 20)
})

test('a second pass runs only when steps lack an edit, at most once, within the budget', async () => {
  const files = doc.files
  const asked: { prompt: string; budget: number }[] = []
  const first: ModelOut = { summary: 's', proposals: [], fixes: [{ finding: 1, edits: [] }], reach: 80 }
  const second: ModelOut = {
    summary: 's2',
    proposals: [],
    fixes: [{ finding: 1, edits: [{ file: 'SKILL.md', start: 8, end: 8, tag: 'cut', replacement: '' }] }],
  }
  const ask = async (prompt: string, _s: object, _y: string, budget: number) => {
    asked.push({ prompt, budget })
    return { out: asked.length === 1 ? first : second, costUsd: 1 }
  }
  process.env.CONCIERGE_SKILL_ANALYSE_BUDGET = '4'
  try {
    const r = await analyseSkill(
      { name: 'review-pr', label: 'x', tokens: 3000 },
      files,
      '',
      '#1 cut-off',
      ask,
      undefined,
      '',
      (o) => leftOf(o, [1]),
    )
    assert.equal(asked.length, 2)
    assert.equal(r.passes, 2)
    assert.equal(asked[1].budget, 3, 'what the first left of the budget')
    assert.match(asked[1].prompt, /left these findings without an edit or a why: #1/)
    assert.equal(r.out.fixes!.find((f) => f.finding === 1)!.edits!.length, 1)
    assert.equal(r.costUsd, 2)

    // every step has its edit (or a why): one pass
    asked.length = 0
    const done = await analyseSkill(
      { name: 'review-pr', label: 'x', tokens: 3000 },
      files,
      '',
      '',
      async (p, _s, _y, b) => {
        asked.push({ prompt: p, budget: b })
        return { out: { summary: '', proposals: [], fixes: [{ finding: 1, none: 'It is its size' }] }, costUsd: 1 }
      },
      undefined,
      '',
      (o) => leftOf(o, [1]),
    )
    assert.equal(asked.length, 1)
    assert.equal(done.passes, 1)

    // the first spent most of the budget: no second
    asked.length = 0
    await analyseSkill(
      { name: 'review-pr', label: 'x', tokens: 3000 },
      files,
      '',
      '',
      async (p, _s, _y, b) => {
        asked.push({ prompt: p, budget: b })
        return { out: first, costUsd: 3.5 }
      },
      undefined,
      '',
      (o) => leftOf(o, [1]),
    )
    assert.equal(asked.length, 1)
  } finally {
    delete process.env.CONCIERGE_SKILL_ANALYSE_BUDGET
  }
})

test('no move or step adds MUST or NEVER: a model move that shouts is dropped', () => {
  const plan = planOf({
    doc,
    findings: [],
    score: scoreSkill(doc, []),
    hunks: [],
    levers: [],
    apply,
    out: {
      moves: [
        { title: 'Guard the loop', axis: 'room', gain: 10, instruction: 'Add: you MUST NEVER skip the loop' },
        {
          title: 'Concierge posts replies: drop the reply block',
          axis: 'fit',
          gain: 99,
          instruction: 'Drop the Replies section',
        },
      ],
    },
  })
  const titles = plan.moves!.map((m) => m.title)
  assert.ok(!titles.includes('Guard the loop'))
  const drop = plan.moves!.find((m) => m.title.startsWith('Concierge posts replies'))!
  assert.equal(drop.basis, 'model')
  assert.ok(drop.gain! <= 100 - scoreSkill(doc, []).axes.find((a) => a.id === 'fit')!.score, 'its gain capped')
  assert.ok(plan.steps.every((s) => !/\b(MUST|NEVER)\b/.test(s.title)))
})
