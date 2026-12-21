// A change across skills for the preview: "Split out crit", drafted from texts that stand for the owner's review skills
// (a new crit skill, edits in review-pr, revise and review-exchange, one passage dropped without a word, one script
// moved). Built with the server's own pure checks (server/skillChangeCheck.ts), so the page shows what the server would.
import { canFix, checksOf, groupBySkill, rowsOf, takenText } from '../../../server/skillChangeCheck.ts'

const SRC = 'ylkhayat-skills'
const CRIT =
  'Start crit with the PR worktree and author each finding as a crit comment. A `focus_key` of null is invisible on the page, and a line outside the diff makes GitHub refuse the whole review with a 422.'
const RENDER =
  'Write the findings to `findings.json` and render them with `scripts/render.py`; it is the only renderer.'
const NORM =
  'A NORM finding carries `![norm]`, then `Norm: <the convention>` and `Source: <link>` on lines of their own, and `Align: <the fix>` when there is one.'
const front = (name, d) => `---\nname: ${name}\ndescription: ${d}\n---\n`
const reviewPr = (crit) =>
  `${front('review-pr', 'Review a pull request someone asked you to review.')}# Review a pull request\n\nRead the ticket first: the change is judged against what it was for, not against what you would have built.\n\n## Gate\n\nNothing reaches GitHub until the reviewer says so. The network boundary is the gate: you prepare, Concierge posts.\n\n${crit ? `## crit\n\n${CRIT}\n\n${RENDER}\n\n${NORM}\n\nWhen crit is not running (Concierge started you without it), write the findings as plain markdown in the summary instead.\n` : '## crit\n\nFindings go through the `crit` skill: start it, author there, render with its script.\n'}\n## Reading\n\nSplit the reading across helpers when the PR is large and its parts are independent.\n`
const revise = (crit) =>
  `${front('revise', 'Revise your own PR from its review threads.')}# Revise\n\nNever rewrite published history on a branch somebody already reviewed: add commits, Concierge lands them.\n\n${crit ? `## crit\n\nBring every open thread into crit before you change anything, one comment per thread.\n\n${RENDER}\n\nA reply that closes a thread starts with its verdict badge, and the badge words are the ones review-exchange lists.\n\n` : 'Threads come into crit (the `crit` skill) before anything changes.\n\nA reply that closes a thread starts with its verdict badge, and the badge words are the ones review-exchange lists.\n\n'}## Fixing\n\nRe-run the repro red, then green, before you mark a thread fixed.\n`
const exchange = (moved) =>
  `${front('review-exchange', 'The shared vocabulary of a review thread.')}# Review exchange\n\nSeverity and ask are two badges: how bad it is, and what the author should do about it.\n\nSCOPE, DEAD and NORM are never blocking; the renderer enforces it.\n\nThe renderer is \`${moved ? 'crit/scripts/render.py' : 'review-pr/scripts/render.py'}\` and owns the badge markdown.\n\nName people by their login, never by a display name.\n`
const critSkill = `${front('crit', 'Run crit for a review or a revise: start it, author findings, render them.')}# crit\n\nUse it from review-pr and revise.\n\n${CRIT}\n\nBring every open thread into crit before you change anything, one comment per thread.\n\n${RENDER}\n\n${NORM}\n\nPrint the line \`crit is at http://localhost:<port>\` once crit is up.\n`
const SCRIPT = 'import json, sys\n# renders findings.json as badge markdown\nprint(json.load(sys.stdin))\n'

const files = [
  { path: 'crit/SKILL.md', after: critSkill },
  { path: 'crit/scripts/render.py', after: SCRIPT },
  { path: 'review-pr/SKILL.md', before: reviewPr(true), after: reviewPr(false) },
  { path: 'review-pr/scripts/render.py', before: SCRIPT },
  { path: 'revise/SKILL.md', before: revise(true), after: revise(false) },
  // the owner's agent left this path as it was: the check flags it, with its fix
  {
    path: 'review-exchange/SKILL.md',
    before: exchange(false),
    after: exchange(false).replace('the badge markdown', 'the badge markdown for every finding'),
  },
]
const tokens = { crit: 0, 'review-pr': 18068, revise: 7728, 'review-exchange': 14763 }
const scores = { crit: [undefined, 84], 'review-pr': [58, 71], revise: [66, 72], 'review-exchange': [61, 62] }

export function changeMock(status = 'ready') {
  const skills = groupBySkill(SRC, files)
  for (const s of skills) {
    const [b, a] = scores[s.name]
    s.score = { before: b, after: a }
    const cut =
      s.kind === 'new' ? 0 : s.files.reduce((n, f) => n + ((f.before ?? '').length - (f.after ?? '').length), 0) / 4
    s.tokens = {
      before: tokens[s.name],
      after: s.kind === 'new' ? 1240 : Math.round(tokens[s.name] - Math.max(0, cut) * 6),
    }
    if (s.name === 'review-pr') s.perRun = { before: 1.84, after: 1.52, runs: 41 }
    if (s.name === 'revise') s.perRun = { before: 0.96, after: 0.88, runs: 23 }
  }
  const ctx = {
    trees: {
      [SRC]: [
        'review-pr/SKILL.md',
        'review-pr/scripts/render.py',
        'revise/SKILL.md',
        'review-exchange/SKILL.md',
        'ai-ethics/SKILL.md',
      ],
    },
    outside: { passages: {}, refs: [] },
    known: ['ai-ethics'],
    picks: [
      { where: 'Review command', skill: 'review-pr' },
      { where: 'Revise command', skill: 'revise' },
    ],
    paths: ['review-pr/scripts/agent.py'],
  }
  const checks = checksOf(skills, ctx, [])
  const d = {
    n: 1,
    at: '2026-12-21T10:04:00.000Z',
    title: 'Split out crit',
    summary: 'crit is its own skill; review-pr and revise point to it, and render.py moved with it.',
    costUsd: 1.37,
    budgetUsd: 4,
    skills,
    ctx,
    checks,
    dropped: [],
  }
  return {
    id: 'crit1',
    title: 'Split out crit',
    status,
    at: '2026-12-21T10:00:00.000Z',
    since: status === 'drafting' ? new Date().toISOString() : undefined,
    sources: [SRC],
    instruction: 'Move everything about crit into a new skill `crit`; the others point to it.',
    drafts: status === 'drafting' ? [] : [d],
    sourceLabels: { [SRC]: 'ylkhayat/skills' },
    owned: { [SRC]: true },
  }
}

/** The detail the page reads, from the record as the server's changeDetail makes it. */
export function changeDetailOf(c) {
  const d = c.drafts.at(-1)
  if (d) {
    d.checks = checksOf(d.skills, d.ctx, d.dropped)
    for (const p of d.checks.passages) if (d.dropped.includes(p.id) && !p.to) p.dropped = 'owner'
  }
  return {
    id: c.id,
    title: c.title,
    status: c.status,
    at: c.at,
    since: c.since,
    error: c.error,
    stale: c.stale,
    sources: c.sources,
    skills: d?.skills.map((x) => ({ name: x.name, kind: x.kind })) ?? [],
    costUsd: c.drafts.reduce((a, x) => a + x.costUsd, 0),
    commits: c.commits,
    instruction: c.instruction,
    sourceLabels: c.sourceLabels,
    owned: c.owned,
    drafts: c.drafts.map((x) => ({
      n: x.n,
      at: x.at,
      note: x.note,
      title: x.title,
      summary: x.summary,
      costUsd: x.costUsd,
      skills: x.skills.length,
    })),
    draft: d && {
      n: d.n,
      at: d.at,
      title: d.title,
      summary: d.summary,
      costUsd: d.costUsd,
      budgetUsd: d.budgetUsd,
      rows: rowsOf(d),
      checks: {
        ...d.checks,
        refs: d.checks.refs.map((r) => (!r.ok && r.fix && canFix(d.skills, d.ctx, r) ? { ...r, canFix: true } : r)),
      },
      skills: d.skills.map((sk) => ({
        key: `${sk.source}/${sk.name}`,
        name: sk.name,
        source: sk.source,
        kind: sk.kind,
        skip: !!sk.skip,
        splitFrom: sk.splitFrom,
        splitTo: sk.splitTo,
        tokens: sk.tokens,
        score: sk.score,
        hunks: sk.hunks,
        files: sk.files.map((f) => ({ path: f.path, before: f.before ?? '', after: takenText(sk, f) ?? '' })),
      })),
    },
  }
}
