// A skill like the owner's review-pr after one Analyse: a long loop, lens rubrics few runs read, a crit-legacy part, the
// reply block Concierge already posts (three times), two cut-off sections. Planned with the server's own functions
// (skillAnalyse.ts, skillPlan.ts), so the plan's header shows the projection, the plateau and the moves as the page would.
import { applyHunks, guardHunks, tokensOf } from '../../../server/skillHealth.ts'
import { scoreAfter, scoreSkill } from '../../../server/skillScore.ts'
import { costProfile, stepsOf } from '../../../server/skillCost.ts'
import { analysisOf, hunksOf, leversOf, summaryOf } from '../../../server/skillAnalyse.ts'
import { planOf } from '../../../server/skillPlan.ts'

/** A change's test as the server keeps it: the verdict, each case, what the replays cost. */
export const TESTED = {
  at: new Date().toISOString(),
  result: 'r1',
  verdict: 'worse',
  why: 'Worse on 1 of 3 past runs: It posted no reproduction for the finding it marked blocking',
  cases: [
    {
      id: 'acme/app#118@1',
      item: 'acme/app#118',
      verdict: 'worse',
      why: 'It posted no reproduction for the finding it marked blocking',
      before: { done: true, costUsd: 0.94, turns: 31 },
      after: { done: false, costUsd: 0.71, turns: 22, missing: ['the reproduction command', 'the closing block'] },
    },
    {
      id: 'acme/app#107@1',
      item: 'acme/app#107',
      verdict: 'same',
      why: 'Both list the same three findings',
      before: { done: true, costUsd: 0.88, turns: 27 },
      after: { done: true, costUsd: 0.74, turns: 24 },
    },
    {
      id: 'acme/api#52@1',
      item: 'acme/api#52',
      verdict: 'better',
      why: 'It names the line of each finding',
      before: { done: true, costUsd: 0.91, turns: 29 },
      after: { done: true, costUsd: 0.7, turns: 21 },
    },
  ],
  costUsd: 4.93,
  perRun: { before: 0.91, after: 0.72 },
}

export const REVIEW_KEY = 'ylkhayat-skills/review-pr'
const apply = (t, hs) => applyHunks(t, hs).text
const para = (w, n) =>
  Array.from(
    { length: n },
    (_, i) =>
      `${w} ${i + 1}: read the ${['diff', 'tests', 'callers', 'types', 'docs'][i % 5]} the change touches and say in one line what a reviewer would ask about it, with the file and line.`,
  )
const REPLY = 'Draft the reply in the deck-replies block; Concierge posts it.'
const lines = [
  '---',
  'name: review-pr',
  'description: Reviews a pull request through lenses and posts the findings.',
  '---',
  '# Review a PR',
  '## Loop',
  ...para('Loop', 24),
  REPLY,
  '## Lenses',
  ...para('Lens', 70),
  REPLY,
  '## Crit legacy',
  ...para('Crit', 34),
  '## Stacks',
  ...para('Stack', 26),
  REPLY,
  '## Deletion lens',
  ...para('Deletion', 6),
  'When the deletion is',
  '## Fan-out',
  ...para('Fan', 6),
  'Split the',
]
const TEXT = lines.join('\n')
const doc = { name: 'review-pr', source: 'ylkhayat-skills', files: [{ path: 'SKILL.md', text: TEXT }] }
const at = (s, from = 0) => lines.indexOf(s, from) + 1
const finding = (rule, line, o = {}) => ({
  rule,
  severity: 'medium',
  file: 'SKILL.md',
  lines: [line, line],
  why: `${rule} at ${line}`,
  edit: rule,
  ...o,
})
const replies = lines.flatMap((l, i) => (l === REPLY ? [i + 1] : []))
const findings = [
  ...replies.map((l) =>
    finding('concierge-conflict', l, {
      why: 'Concierge posts the replies itself; the skill drafting them again is a second owner.',
      edit: 'Draft the reply in the deck-replies block; Concierge posts it.',
    }),
  ),
  finding('concierge-conflict', at('## Stacks') + 2, {
    severity: 'high',
    why: 'It pushes the stack itself.',
    edit: 'Leave pushing the stack to drive-stack',
  }),
  finding('cut-off', at('When the deletion is'), {
    why: 'The deletion lens stops mid-sentence.',
    edit: 'Finish the section, or cut it.',
  }),
  finding('cut-off', at('Split the'), {
    why: 'The fan-out section stops mid-sentence.',
    edit: 'Finish the section, or cut it.',
  }),
  finding('size', 1, {
    lines: [1, lines.length],
    why: `About ${tokensOf(TEXT)} tokens load on every call.`,
    edit: 'Move detail into references read on demand.',
  }),
]
const score = scoreSkill(doc, findings)

// 30 runs read: every one works the loop, 4 the lenses, 26 the crit-legacy part, 9 the stacks
const steps = stepsOf(TEXT)
const n = (t) => steps.find((s) => s.title === t).n
const runs = Array.from({ length: 30 }, (_, i) => ({
  id: `r${i}`,
  at: '',
  to: i === 3 ? 'failed' : 'done',
  costUsd: 1,
  measured: true,
  calls: 38,
  rounds: 1.3,
  tokens: 1,
  baseUsd: 0.73,
  baseTokens: 52000,
  coldUsd: 0,
  coldTokens: 0,
  writingUsd: 0.06,
  helpersUsd: 0,
  sideUsd: 0.02,
  items: [
    { kind: 'skill', label: 'review-pr', tokens: tokensOf(TEXT), costUsd: 0.14 },
    { kind: 'tool', tool: 'Bash', label: 'gh pr diff', tokens: 3000, costUsd: 0.05, step: n('Loop') },
    ...(i < 4 ? [{ kind: 'tool', tool: 'Read', label: 'lens', tokens: 100, costUsd: 0.01, step: n('Lenses') }] : []),
    ...(i < 26
      ? [{ kind: 'tool', tool: 'Bash', label: 'crit', tokens: 100, costUsd: 0.01, step: n('Crit legacy') }]
      : []),
    ...(i < 9 ? [{ kind: 'tool', tool: 'Bash', label: 'stack', tokens: 100, costUsd: 0.01, step: n('Stacks') }] : []),
  ],
}))
const profile = costProfile(runs, {
  days: 30,
  all: { runs: 280, usd: 281, done: 262, judged: 275 },
  skillTokens: tokensOf(TEXT),
  steps,
  name: 'review-pr',
})

export function analyseReviewPr(m) {
  const d = m.details[REVIEW_KEY]
  const lens = [at('## Lenses'), at(REPLY, at('## Lenses')) - 1]
  const out = {
    summary:
      'Most of a run is Concierge’s start prompt. In the text: the reply drafting Concierge already does, two cut-off sections, and the lens rubrics loaded on every run though 4 of 30 runs used them.',
    proposals: [
      {
        title: 'Leave the replies to Concierge',
        part: 'skill',
        share: 0,
        confidence: 0.9,
        why: 'Concierge posts replies from the deck; drafting them here is a second owner.',
        risk: 'None: the deck still carries the replies',
        edits: replies.map((l) => ({ file: 'SKILL.md', start: l, end: l, tag: 'cut', replacement: '' })),
      },
      {
        title: 'Say the loop’s outcome, not its recipe',
        part: 'skill',
        share: 0,
        confidence: 0.75,
        why: 'A capable model reviews without 24 numbered reads.',
        risk: 'Reviews vary more in order',
        edits: [
          {
            file: 'SKILL.md',
            start: at('## Loop') + 1,
            end: at('## Loop') + 24,
            tag: 'edit',
            replacement:
              'Read what the change touches and report what a careful reviewer would ask, each with its file and line.',
          },
        ],
      },
    ],
    fixes: [
      {
        finding: 5,
        edits: [
          {
            file: 'SKILL.md',
            start: at('When the deletion is'),
            end: at('When the deletion is'),
            tag: 'cut',
            replacement: '',
          },
        ],
      },
      {
        finding: 6,
        edits: [{ file: 'SKILL.md', start: at('Split the'), end: at('Split the'), tag: 'cut', replacement: '' }],
      },
      { finding: 4, none: 'Pushing the stack is its job: a split hands it to drive-stack' },
    ],
    reach: 64,
    limit: 'The lens rubrics still load on every run',
    splits: [{ section: 'Lenses', to: 'skill', when: 'when the review asks for a lens (design, deletion, risk)' }],
    moves: [
      {
        title: 'Hand stack pushes to drive-stack',
        axis: 'fit',
        gain: 30,
        instruction: 'In review-pr, drop the Stacks section’s push; say "drive-stack lands the stack" in one line.',
      },
    ],
  }
  const model = out.proposals.flatMap((x) => hunksOf(x.edits, doc.files, `${x.title}: ${x.why}`))
  const fix = out.fixes.flatMap((f) =>
    hunksOf(f.edits ?? [], doc.files, findings[f.finding - 1].why, `fix:${f.finding}`),
  )
  const all = guardHunks([...model, ...fix])
  const fixes = Object.fromEntries(
    out.fixes.map((f) => [
      f.finding - 1,
      {
        hunks: all.filter((h) => h.id.startsWith(`fix:${f.finding}:`)).map((h) => h.id),
        ...(f.none && { none: f.none }),
      },
    ]),
  )
  const levers = leversOf(out, all, doc.files, profile)
  const analysis = analysisOf(levers, { budgetUsd: 2.81, costUsd: 0.62, profile, passes: 2 })
  const plan = planOf({ doc, findings, score, hunks: all, levers, profile, apply, fixes, out })
  const after = scoreAfter(doc, findings, all, apply)
  d.score = score
  d.findings = findings.map((f) => ({ ...f, hunks: undefined, fixable: false, ruleWhy: '' }))
  d.files = [{ path: 'SKILL.md', before: TEXT, after: apply(TEXT, all) }]
  d.analyse = { ok: true }
  d.proposal = {
    key: REVIEW_KEY,
    name: 'review-pr',
    place: 'ylkhayat-skills',
    owned: true,
    base: { 'SKILL.md': 'r0' },
    hunks: all,
    origin: 'model',
    status: 'pending',
    tokensBefore: tokensOf(TEXT),
    tokensAfter: tokensOf(apply(TEXT, all)),
    summary: summaryOf(out, levers, analysis),
    costUsd: 0.62,
    skillHash: d.hash,
    at: new Date().toISOString(),
    after,
    profile,
    levers,
    analysis,
    plan,
    diff: [],
    // its test on past runs (server/skillEval.ts): three runs replayed twice, one came out worse
    tested: TESTED,
  }
  d.testedNow = true
  const row = m.view.skills.find((r) => r.key === REVIEW_KEY)
  row.score = { overall: score.overall, axes: score.axes.map((a) => a.score) }
  row.proposal = {
    status: 'pending',
    origin: 'model',
    edits: all.length,
    rejected: 0,
    tokensBefore: tokensOf(TEXT),
    tokensAfter: d.proposal.tokensAfter,
    overallAfter: after.overall,
    saving: {
      monthlyUsd: plan.monthlyUsd,
      costUsd: 0.62,
      levers: levers.length,
      top: plan.steps[0]?.title,
      perMonthUsd: 281,
    },
  }
}
