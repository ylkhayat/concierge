// A source's skills read as one set: the facts found by rule, the model's proposals held to the set, and a proposal
// started as a change across skills.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  alikeness,
  descriptionOf,
  factLines,
  factsOf,
  proposalsOf,
  ruleMoves,
  setPrompt,
  setSkill,
  verdictOf,
} from './skillSet.ts'

const SHARED = [
  'Every reply to a review thread starts with the badge of its kind, then the claim in one sentence, then the evidence with a permalink to the line it is about, and never a thank-you or a summary of the diff.',
  'A finding names the file and the line, the failure a user would see, the smallest fix that holds, and the command that shows it red before the fix and green after it, with its output.',
  'When the author answers, read the code at the head again before you reply, and say what you checked.',
].join(' ')
const doc = (name: string, description: string, body: string) => ({
  name,
  source: 's',
  files: [{ path: 'SKILL.md', text: `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n\n${body}\n` }],
})
const docs = [
  doc(
    'review-pr',
    "Review a GitHub PR into a findings file. Use when asked to review someone else's PR.",
    `## Read\n\n${SHARED}`,
  ),
  doc(
    'revise',
    'Close out reviewer threads on your own PR. Use when your PR has review comments.',
    `## Reply\n\n${SHARED}\n\nSee review-exchange.`,
  ),
  doc('review-exchange', 'The shared vocabulary and reply shape for a code review thread.', '## Badges\n\nTwo badges.'),
  doc(
    'check-pr',
    "Review a GitHub PR into a findings file for someone else's PR when asked to review.",
    '## Check\n\nRead it.',
  ),
  doc('old-notes', 'Notes about releases.', 'Nothing.'),
]
const names = docs.map((d) => d.name)
const runs = new Map([
  ['review-pr', 12],
  ['revise', 8],
  ['review-exchange', 8],
  ['check-pr', 1],
])
const skills = docs.map((d) =>
  setSkill(d, names, { runs: runs.get(d.name), monthlyUsd: (runs.get(d.name) ?? 0) * 0.9 }),
)
const loads = [
  ...Array.from({ length: 8 }, () => ['revise', 'review-exchange']),
  ...Array.from({ length: 12 }, () => ['review-pr']),
  ['check-pr'],
]

test('a skill is read for the set: its description, its sections, the skills it names', () => {
  const r = skills.find((s) => s.name === 'revise')!
  assert.equal(r.description, 'Close out reviewer threads on your own PR. Use when your PR has review comments.')
  assert.deepEqual(r.sections, ['revise', 'Reply'])
  assert.deepEqual(r.names, ['review-exchange'])
  assert.equal(
    descriptionOf('---\nname: x\ndescription: >\n  Reviews a PR.\n  Use when asked.\n---\n'),
    'Reviews a PR. Use when asked.',
  )
  assert.ok(alikeness(skills[0].description, skills[3].description) > 0.8)
  assert.equal(alikeness('Fix it.', 'Fix it.'), 0) // too few words to say anything
})

test('the facts, by rule: what repeats, what loads together, what an agent cannot tell apart, what nothing uses', () => {
  const f = factsOf(docs, skills, loads)
  assert.deepEqual(
    f.overlap.map((p) => [p.a, p.b]),
    [['review-pr', 'revise']],
  )
  assert.deepEqual(
    f.together.map((p) => [p.a, p.b, p.runs, p.share]),
    [['review-exchange', 'revise', 8, 1]],
  )
  assert.deepEqual(
    f.alike.map((p) => [p.a, p.b]),
    [['review-pr', 'check-pr']],
  )
  // review-exchange has runs; old-notes has none and nobody names it
  assert.deepEqual(f.unused, ['old-notes'])
  const lines = factLines(f)
  assert.match(lines[1], /^review-exchange and revise loaded together in 8 runs \(100% of the rarer one's\)$/)
  const p = setPrompt('Personal', skills, f)
  assert.match(p, /The set: 5 skills of Personal/)
  assert.match(
    p,
    /## revise\ndescription: Close out.*\n\d+ tokens a load; 8 runs, \$7\.20 a month\nsections: revise \| Reply\nnames: review-exchange/,
  )
  assert.match(p, /- No run loaded and no skill names: old-notes/)
})

test("the model's proposals are held to the set: known skills, a merge of two, no retiring what is used or named", () => {
  const p = (kind: string, sk: string[], more = {}) => ({
    kind: kind as never,
    title: `${kind} ${sk.join(' ')}`,
    skills: sk,
    why: 'because',
    evidence: ['a fact'],
    risk: 'a risk',
    instruction: 'Do it, and change nothing else.',
    ...more,
  })
  const out = proposalsOf(
    {
      proposals: [
        p('share', ['review-pr', 'revise', 'made-up']),
        p('merge', ['check-pr']), // one skill is not a merge
        p('retire', ['review-exchange']), // revise names it, and it runs
        p('retire', ['old-notes']),
        p('share', ['revise', 'review-pr']), // the same change again
        p('polish', ['revise']), // not a kind
        p('rename', ['check-pr'], { instruction: ' ' }), // nothing to start it with
      ],
    },
    skills,
  )
  assert.deepEqual(
    out.map((x) => [x.id, x.skills]),
    [
      ['share:review-pr+revise', ['review-pr', 'revise']],
      ['retire:old-notes', ['old-notes']],
    ],
  )
})

test('a verdict is whole sentences, never cut inside a word', () => {
  assert.equal(verdictOf(' The set  fits. '), 'The set fits.')
  const long =
    'The set fits well: each skill has one distinct job and the shared review rules already live in one place. ' +
    'The 220 tokens two skills repeat are too few to justify an extra read in each run, and the other unused skills are fine.'
  assert.equal(
    verdictOf(long),
    'The set fits well: each skill has one distinct job and the shared review rules already live in one place.',
  )
  const one = `${'word '.repeat(60)}end`
  assert.match(verdictOf(one), /^(word )+word…$/)
  assert.ok(verdictOf(one).length <= 221)
})

test('every fact the model left alone is a move by rule, so nothing found is only a line to read', () => {
  const f = factsOf(docs, skills, loads)
  const all = ruleMoves(f, [])
  assert.deepEqual(
    all.map((m) => [m.kind, m.skills, m.by]),
    [
      ['share', ['review-pr', 'revise'], 'rule'],
      ['merge', ['review-exchange', 'revise'], 'rule'],
      ['rename', ['review-pr', 'check-pr'], 'rule'],
      ['retire', ['old-notes'], 'rule'],
    ],
  )
  assert.equal(all[3].title, 'Retire old-notes, which nothing uses')
  assert.match(all[0].instruction, /review-pr and revise both carry word for word.*Change nothing else\.$/)
  // a proposal of the model's that touches the same skills takes the fact
  const taken = proposalsOf(
    {
      proposals: [
        {
          kind: 'share',
          title: 'Once',
          skills: ['review-pr', 'revise', 'review-exchange'],
          instruction: 'Do it.',
        },
        { kind: 'retire', title: 'Gone', skills: ['old-notes'], instruction: 'Remove it.' },
      ],
    },
    skills,
  )
  assert.deepEqual(
    ruleMoves(f, taken).map((m) => m.kind),
    ['rename'],
  )
})
