// A landed skill like the owner's bliro-exec (a command of ylkhayat/bliro-skills, 540 runs, $746 a month): its change
// landed as v2, four findings still open, most of its cost Concierge's own start prompt. Analyse on it makes a plan with
// the server's own functions (skillAnalyse.ts levers, skillPlan.ts), so the preview shows what the page would.
import { applyHunks, guardHunks, tokensOf } from '../../../server/skillHealth.ts'
import { scoreAfter, scoreSkill } from '../../../server/skillScore.ts'
import { analysisOf, hunksOf, leversOf, summaryOf } from '../../../server/skillAnalyse.ts'
import { planOf } from '../../../server/skillPlan.ts'

export const BLIRO_KEY = 'bliro-skills/bliro-exec'
const apply = (t, hs) => applyHunks(t, hs).text

// the command's text: 220 lines, a worktree of its own at :95, helpers for every file at :62, Claude Code's words at 204-220
const lines = [
  '---',
  'name: bliro-exec',
  'description: Ships a Bliro ticket end to end: plan, build, test, open the pull request.',
  '---',
  '# Bliro exec',
  '',
]
const para = (topic, n) =>
  Array.from(
    { length: n },
    (_, i) =>
      `${topic}: check the ${['service', 'schema', 'client', 'worker', 'migration', 'flag'][i % 6]} first, then the ${['tests', 'docs', 'logs', 'types', 'fixtures', 'routes'][i % 6]}, and write down what you found about each of them in the ticket's notes for the reviewer${i % 3 === 2 ? '' : ', unless the ticket already says it'}.`,
  )
for (const [h, n] of [
  ['## Read the ticket', 14],
  ['## Plan', 20],
  ['## Before you build', 16],
])
  lines.push(h, ...para(h.slice(3), n), '')
while (lines.length < 61) lines.push('Keep the ticket open beside you.')
lines.push('Start one helper per changed file, every time, and wait for all of them.') // 62
while (lines.length < 94) lines.push('Note what each helper found in the ticket as you go.')
lines.push('git worktree add -b "$branch" "../worktrees/$branch" "origin/main"') // 95
lines.push('')
for (const [h, n] of [
  ['## Build', 30],
  ['## Test', 26],
  ['## Release checklist', 40],
])
  lines.push(h, ...para(h.slice(3), n), '')
while (lines.length < 203) lines.push('Write down what changed and why.')
for (let i = 204; i <= 220; i++)
  lines.push(
    i === 204
      ? '## On Claude Code'
      : `Use Claude Code's Task tool for step ${i - 204}; Claude reads the result and goes on.`,
  )
const TEXT = lines.join('\n')
const doc = { name: 'bliro-exec', source: 'bliro-skills', files: [{ path: 'SKILL.md', text: TEXT }] }

const ruleHunk = (id, rule, start, nw, why) => ({
  id,
  file: 'SKILL.md',
  start,
  old: [lines[start - 1]],
  new: nw,
  tag: 'edit',
  rule,
  why,
})
const tokens = tokensOf(TEXT)
const findings = [
  {
    rule: 'concierge-conflict',
    severity: 'high',
    file: 'SKILL.md',
    lines: [95, 95],
    why: 'It makes its own worktree (`git worktree add`); Concierge leases worktrees from its pool.',
    edit: 'Take one from the pool: `wt=$(concierge-wt origin/<ref>)`, and give it back with `concierge-wt done "$wt"`.',
    hunks: [
      ruleHunk(
        'concierge-conflict:SKILL.md:95',
        'concierge-conflict',
        95,
        ['wt=$(concierge-wt "origin/main")', 'git -C "$wt" switch -c "$branch"'],
        "A worktree from Concierge's pool",
      ),
    ],
  },
  {
    rule: 'size',
    severity: 'medium',
    file: 'SKILL.md',
    lines: [1, 220],
    why: `About ${tokens} tokens load on every call.`,
    edit: 'Keep the gotchas and the why; move detail into references read on demand; keep SKILL.md under 500 lines.',
  },
  {
    rule: 'standing-fanout',
    severity: 'medium',
    file: 'SKILL.md',
    lines: [62, 62],
    why: 'A helper for every file, every run: most runs change a few files a helper does not pay for.',
    edit: 'Write it as a permission: "split the work across helpers when the parts are large and independent".',
    hunks: [
      ruleHunk(
        'standing-fanout:SKILL.md:62',
        'standing-fanout',
        62,
        ['Split the work across helpers when the parts are large and independent.'],
        'A permission, not an order',
      ),
    ],
  },
  {
    rule: 'provider-specific',
    severity: 'low',
    file: 'SKILL.md',
    lines: [204, 220],
    why: "It names one provider's tools: another agent reads it as noise.",
    edit: 'Say "your agent" (its name is AGENT_NAME) or the capability ("if your agent can run helpers…"); keep a tool\'s own name only as a note.',
  },
]
const view = (f) => ({ ...f, hunks: undefined, fixable: !!f.hunks?.length, ruleWhy: '' })
const score = scoreSkill(doc, findings)
const axes = (s) => Object.fromEntries(s.axes.map((a) => [a.id, a.score]))

const profile = {
  runs: 30,
  measured: 30,
  days: 30,
  perMonth: { runs: 540, usd: 746 },
  perRun: { usd: 1.38, read: 0.88, tokens: 640000, calls: 34, rounds: 1.4 },
  finished: 0.93,
  skillTokens: tokens,
  skillUsdPerToken: 0.035 / tokens,
  parts: [
    {
      id: 'base',
      label: "The prompt it starts with (Concierge's, the tools, the repo's rules)",
      usd: 0.78,
      tokens: 61000,
      share: 0.89,
    },
    {
      id: 'side',
      label: 'Other models with no helper call behind them (end-of-turn and permission checks)',
      usd: 0.035,
      tokens: 0,
      share: 0.04,
    },
    { id: 'skill', label: 'The skill text, read again on every call', usd: 0.035, tokens, share: 0.04 },
    { id: 'writing', label: 'What the agent wrote and thought', usd: 0.02, tokens: 0, share: 0.02 },
    { id: 'tools', label: 'Tool calls no step names', usd: 0.01, tokens: 3000, share: 0.01 },
  ],
  signals: [],
  coLoaded: [{ name: 'commit-with-stack', share: 0.8 }],
}
const commit = {
  sha: '7d41c2e9a0',
  branch: 'concierge/skill-bliro-exec-202612190930',
  base: 'main',
  pr: 'https://github.com/ylkhayat/bliro-skills/pull/12',
  repo: 'ylkhayat/bliro-skills',
}
const at = (d) => new Date(Date.now() - d * 864e5).toISOString()

export function addBliroExec(m) {
  m.view.places.push({
    key: 'bliro-skills',
    kind: 'source',
    label: 'ylkhayat/bliro-skills',
    owned: true,
    url: 'https://github.com/ylkhayat/bliro-skills',
    named: false,
    commit: '7d41c2e',
  })
  m.view.skills.push({
    key: BLIRO_KEY,
    name: 'bliro-exec',
    place: 'bliro-skills',
    command: true,
    tokens,
    counts: { high: 1, medium: 2, low: 1 },
    top: { rule: 'concierge-conflict', severity: 'high' },
    score: { overall: score.overall, axes: score.axes.map((a) => a.score) },
    versions: 2,
    proposal: {
      status: 'committed',
      origin: 'model',
      edits: 6,
      rejected: 0,
      tokensBefore: 7300,
      tokensAfter: tokens,
      commit,
    },
    held: false,
    removed: false,
  })
  const v1 = { lean: 21, room: 70, calm: 74, focus: 55, sound: 100, fit: 60 }
  m.details[BLIRO_KEY] = {
    key: BLIRO_KEY,
    name: 'bliro-exec',
    place: 'bliro-skills',
    owned: true,
    tokens,
    hash: 'b1e0e7ec0002',
    score,
    versions: [
      {
        n: 1,
        hash: 'b1e0e7ec0001',
        commit: '3a9f0d1',
        at: at(30),
        seen: at(3),
        from: 'first',
        tokens: 7300,
        overall: 49,
        axes: v1,
        proposals: [
          {
            id: at(4),
            at: at(4),
            origin: 'model',
            edits: 6,
            tokensAfter: tokens,
            overallAfter: score.overall,
            outcome: 'committed',
            commit,
            resultHash: 'b1e0e7ec0002',
            done: at(2),
          },
        ],
      },
      {
        n: 2,
        hash: 'b1e0e7ec0002',
        commit: '7d41c2e',
        at: at(2),
        seen: at(0),
        from: 'approved',
        by: commit,
        tokens,
        overall: score.overall,
        axes: axes(score),
        proposals: [],
      },
    ],
    files: [],
    findings: findings.map(view),
    proposal: {
      key: BLIRO_KEY,
      name: 'bliro-exec',
      place: 'bliro-skills',
      owned: true,
      base: {},
      hunks: Array.from({ length: 6 }, (_, i) => ({
        id: `model:SKILL.md:${i + 1}`,
        file: 'SKILL.md',
        start: i + 1,
        old: ['x'],
        new: [],
        tag: 'cut',
        rule: 'model',
        why: '',
      })),
      origin: 'model',
      status: 'committed',
      tokensBefore: 7300,
      tokensAfter: tokens,
      costUsd: 0.08,
      at: at(4),
      commit,
      resultHash: 'b1e0e7ec0002',
      landed: at(2),
      profile,
      diff: [],
    },
    landed: { n: 2, commit, fixed: [] },
    analyse: { ok: true },
    settle: {
      name: 'bliro-exec',
      source: 'bliro-skills',
      label: 'ylkhayat/bliro-skills',
      at: '~/.claude/commands/bliro-exec.md',
      fate: 'linked',
      when: at(5),
    },
    measured: [],
  }
}

/** Analyse on it, as the server would: the model's proposals (a stand-in), priced and planned by the server's own code. */
export function analyseBliroExec(m) {
  const d = m.details[BLIRO_KEY]
  const out = {
    summary:
      "Most of a run's money is the start prompt Concierge gives every bliro-exec run, not this text. In the text, the release checklist and the planning recipe load on every call and are read in a few runs.",
    proposals: [
      {
        title: 'Move the release checklist into a reference read when releasing',
        part: 'skill',
        share: 0,
        confidence: 0.85,
        why: 'Read in a few runs; loaded on every call.',
        risk: 'A release run reads one more file',
        edits: [
          {
            file: 'SKILL.md',
            start: lines.indexOf('## Release checklist') + 1,
            end: lines.indexOf('## Release checklist') + 41,
            tag: 'merge',
            replacement: '## Release\nWhen the ticket ships a release, read references/release.md.',
          },
        ],
      },
      {
        title: 'Drop the planning recipe: say the outcome',
        part: 'skill',
        share: 0,
        confidence: 0.7,
        why: 'A capable model plans without a recipe; the steps cost every call.',
        risk: 'Plans vary more in shape',
        edits: [
          {
            file: 'SKILL.md',
            start: lines.indexOf('## Plan') + 2,
            end: lines.indexOf('## Plan') + 21,
            tag: 'edit',
            replacement: 'Plan the smallest change that closes the ticket; say it in the PR.',
          },
        ],
      },
    ],
  }
  // the findings with only words: an edit each, in the same pass (the one-agent lines), or why none (its size)
  const fix = hunksOf(
    [
      {
        file: 'SKILL.md',
        start: 204,
        end: 220,
        tag: 'edit',
        replacement:
          '## Helpers\nIf your agent can run helpers, give each a part of the work and read what it hands back.',
      },
    ],
    doc.files,
    findings[3].why,
    'fix:4',
  )
  const fixes = {
    1: { hunks: [], none: 'The cuts above are what shrinks it' },
    3: { hunks: fix.map((h) => h.id) },
  }
  const model = out.proposals.flatMap((x) => hunksOf(x.edits, doc.files, `${x.title}: ${x.why}`))
  const rules = findings.flatMap((f) => f.hunks ?? [])
  const all = guardHunks([...model, ...rules, ...fix])
  const levers = leversOf(out, all, doc.files, profile)
  const analysis = analysisOf(levers, { budgetUsd: 1, costUsd: 0.41, profile })
  const plan = planOf({ doc, findings, score, hunks: all, levers, profile, apply, fixes })
  // the start prompt's step applied itself: what Ticket runs never used, out of their start prompt (runTrim.ts)
  const base = plan.steps.find((x) => x.id === 'own:base')
  if (base)
    base.applied = {
      kind: 'exec',
      servers: ['claude.ai Figma', 'claude.ai Notion'],
      skills: ['dataviz', 'pdf', 'pptx', 'xlsx'],
      words: 'Figma, Notion tools · 4 skills',
      at: new Date().toISOString(),
    }
  // MOCK_PLAN=long: a plan of many small steps, as a big skill gets one (grouped by the score each raises)
  if (process.env.MOCK_PLAN === 'long') {
    const like = plan.steps.find((x) => x.hunks.length)
    for (const [i, [title, axis]] of [
      ['Condense stacking and submitting', 'lean'],
      ['Keep the pick order, move tending and refinement out', 'lean'],
      ['Merge the evidence, investigation and refinement steps', 'focus'],
      ['Merge implement and format, move live evals out', 'room'],
      ['Shorten the self-review step', 'calm'],
      ['Trim the commit rules', 'lean'],
      ['Tighten the ground rules', 'lean'],
      ['Split the hand-off from the clean-up', 'focus'],
      ['Shorten the description', undefined],
      ['Shorten the investigation gate', undefined],
    ].entries())
      plan.steps.push({
        ...like,
        id: `long:${i}`,
        title,
        axis,
        gain: axis && 1 + (i % 4),
        raises: undefined,
        confidence: 0.85,
      })
  }
  const after = scoreAfter(doc, findings, all, apply)
  d.proposal = {
    key: BLIRO_KEY,
    name: 'bliro-exec',
    place: 'bliro-skills',
    owned: true,
    base: { 'SKILL.md': 'b1e0' },
    hunks: all,
    origin: 'model',
    status: 'pending',
    tokensBefore: tokens,
    tokensAfter: tokensOf(apply(TEXT, all)),
    summary: summaryOf(out, levers, analysis),
    costUsd: 0.41,
    skillHash: d.hash,
    at: new Date().toISOString(),
    after,
    profile,
    levers,
    analysis,
    plan,
    diff: [],
  }
  d.files = [{ path: 'SKILL.md', before: TEXT, after: apply(TEXT, all) }]
  const row = m.view.skills.find((r) => r.key === BLIRO_KEY)
  row.proposal = {
    status: 'pending',
    origin: 'model',
    edits: all.length,
    rejected: 0,
    tokensBefore: tokens,
    tokensAfter: d.proposal.tokensAfter,
    overallAfter: after.overall,
    saving: {
      monthlyUsd: plan.monthlyUsd,
      costUsd: 0.41,
      levers: levers.length,
      top: plan.steps[0]?.title,
      perMonthUsd: 746,
    },
  }
}
