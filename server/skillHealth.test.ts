// The skill health rules, one by one, and the hunks they propose.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyHunks,
  checkSkill,
  contractCheck,
  contractsOf,
  diffHunks,
  divergedCopies,
  guardHunks,
  proposalOf,
  RULES,
  type Hunk,
  type SkillDoc,
} from './skillHealth.ts'

const FM = '---\nname: x\ndescription: Does x. Use it when x.\n---\n'
const doc = (body: string, name = 'x', more: { path: string; text: string }[] = []): SkillDoc => ({
  name,
  source: 's',
  files: [{ path: 'SKILL.md', text: FM + body }, ...more],
})
const run = (d: SkillDoc, all: SkillDoc[] = [d], installed = new Set(all.map((x) => x.name))) =>
  checkSkill(d, { all, installed })
const rules = (d: SkillDoc, all?: SkillDoc[]) => run(d, all).map((f) => f.rule)

test('every rule has an id, a label, a severity and why it costs', () => {
  for (const r of RULES) assert.ok(r.id && r.label && r.severity && r.why.length > 20, r.id)
})

test('emphasis: three or more shouted rules are flagged, with no mechanical hunk; bold and rating labels are not shouting', () => {
  const d = doc('You MUST read it.\n- NEVER push.\n**Never** write there.\nIMPORTANT: keep it.\n')
  const f = run(d).find((x) => x.rule === 'emphasis')!
  assert.ok(f, 'found')
  assert.equal(f.hunks, undefined)
  assert.deepEqual(rules(doc('You MUST read it. NEVER push.\n')), [])
  assert.ok(!rules(doc('**Never** a.\n**Always** b.\n**Never** c.\n**Always** d.\n')).includes('emphasis'))
  assert.ok(
    !rules(doc('| a | Impact: CRITICAL |\nImpact: CRITICAL\n| b | CRITICAL |\n| c | CRITICAL |\n')).includes(
      'emphasis',
    ),
  )
})

test('missing-ref: not a skill when it is a path, a URL, a table cell or a hyphenated compound', () => {
  const body = [
    'Read the `package.json`/build-tool `lint` scripts.',
    '| `/prefix-:path-suffix` | wildcard | `/prefix-anything-suffix` |',
    'Use the GitLab `/blocked_by` quick action, and `/typesafe` under the API.',
    'See https://x.dev/docs/ai-gateway-things for more.',
  ].join('\n')
  assert.deepEqual(rules(doc(body + '\n')), [])
  // first on its line, or after a verb that runs it, still counts
  const f = run(doc('/humanizer-two it\nThen run /other-skill now.\n')).filter((x) => x.rule === 'missing-ref')
  assert.deepEqual(f.map((x) => x.other).sort(), ['humanizer-two', 'other-skill'])
})

test('concierge-conflict: a skill that blocks or tests a push to main does not order it', () => {
  const guard = [
    '## Test the hook',
    '```bash',
    `echo '{"tool_input":{"command":"git push origin main"}}' | ./block.sh`,
    '```',
    'It blocks `git push origin main` and exits with code 2.',
  ].join('\n')
  assert.ok(!rules(doc(guard + '\n')).includes('concierge-conflict'))
  assert.ok(rules(doc('Then `git push origin main`.\n')).includes('concierge-conflict'))
})

test('cut-off: a heading that is just a number is not a section that stops', () => {
  const sec = (h: string, n: number) =>
    `## ${h}\n` + Array.from({ length: n }, (_, i) => `line ${i} here`).join('\n') + '\n'
  assert.ok(
    !rules(doc(sec('One thing', 9) + sec('Another thing', 9) + sec('Third thing', 9) + sec('5', 2))).includes(
      'cut-off',
    ),
  )
})

test('standing-verify: a "double-check" order is cut; a forbidding sentence is not one', () => {
  const d = doc('Fix it.\n- Double-check your work.\nThen push.\n')
  const f = run(d).find((x) => x.rule === 'standing-verify')!
  assert.equal(f.lines[0], 6)
  assert.equal(applyHunks(d.files[0].text, f.hunks!).text, FM + 'Fix it.\nThen push.\n')
  assert.ok(!rules(doc("Don't double-check your work: run the test.\n")).includes('standing-verify'))
  // a sentence inside a longer line is cut alone
  const two = doc('Fix it. Double-check your work. Then push.\n')
  const h = run(two).find((x) => x.rule === 'standing-verify')!.hunks![0]
  assert.deepEqual(h.new, ['Fix it. Then push.'])
})

test('standing-fanout: an order to spawn agents; a permission is not one', () => {
  assert.ok(rules(doc('Spawn 4 subagents to read the diff.\n')).includes('standing-fanout'))
  assert.ok(rules(doc('One helper per PR, all at once.\n')).includes('standing-fanout'))
  assert.ok(!rules(doc('When PRs are independent you may fan out to helpers.\n')).includes('standing-fanout'))
  const many = run(doc('Spawn 4 subagents.\nx\nOne agent per file.\n')).filter((f) => f.rule === 'standing-fanout')
  assert.equal(many.length, 1)
  assert.deepEqual(many[0].lines, [5, 7])
})

test('model-default: rules the model follows anyway', () => {
  const d = doc('- Write clean code.\n- Keep the lockfile.\n')
  const f = run(d).find((x) => x.rule === 'model-default')!
  assert.equal(applyHunks(d.files[0].text, f.hunks!).text, FM + '- Keep the lockfile.\n')
})

test('recipe: a long shell recipe and a long numbered procedure', () => {
  const sh = '```bash\ngit fetch\ngit checkout -b x\ngit add .\ngit commit -m x\ngit push\n```\n'
  assert.ok(rules(doc(sh)).includes('recipe'))
  const steps = Array.from({ length: 9 }, (_, i) => `${i + 1}. Step ${i}`).join('\n') + '\n'
  assert.ok(rules(doc(steps)).includes('recipe'))
  assert.ok(!rules(doc('1. One\n2. Two\n')).includes('recipe'))
})

test('dup-within: a repeated passage is found and its second copy cut', () => {
  const a =
    '- A step is a check when it only reads or waits and changes nothing.\n- Shown apart, as what the agents confirm.\n'
  const d = doc(`${a}- Something else entirely, said once.\n${a}End.\n`)
  const f = run(d).find((x) => x.rule === 'dup-within')!
  assert.deepEqual(f.lines, [8, 9])
  assert.equal(applyHunks(d.files[0].text, f.hunks!).text, FM + `${a}- Something else entirely, said once.\nEnd.\n`)
})

test('dup-across: a passage copied from another skill names it', () => {
  const shared =
    'Write every sentence in simplified technical english with one fact per sentence, at most twenty words, active voice, present tense and the same word for the same thing throughout the whole text.\n'
  const a = doc(`Intro for a.\n\n${shared}`, 'a'),
    b = doc(`Intro for b, different.\n\n${shared}`, 'b')
  const f = run(a, [a, b]).find((x) => x.rule === 'dup-across')!
  assert.equal(f.other, 'b')
})

test('missing-ref: a skill or a file that is not there', () => {
  const d = doc(
    'Then run `/humanizer` on it, per `commit-with-stack`. Read `references/gone.md` and `references/here.md`.\n',
    'x',
    [{ path: 'references/here.md', text: 'ok' }],
  )
  const f = run(d).filter((x) => x.rule === 'missing-ref')
  assert.deepEqual(f.map((x) => x.other).sort(), ['commit-with-stack', 'humanizer', 'references/gone.md'])
  // a command inside inline code, a repo's own CLAUDE.md, and an installed skill are not misses
  assert.deepEqual(
    rules(doc('Check with `gh api -X POST /markdown`. Read AGENTS.md, CLAUDE.md and `CLAUDE.md`.\n')),
    [],
  )
})

test('concierge-conflict: own worktree, merge, forced push, posting; a hunk takes a worktree from the pool', () => {
  const d = doc('```bash\ngit worktree add -b "$b" "../wt/$b" "origin/$base"\n```\nThen merge it in and go on.\n')
  const fs = run(d).filter((x) => x.rule === 'concierge-conflict')
  assert.equal(fs.length, 2)
  assert.ok(fs.every((f) => f.severity === 'high'))
  const out = applyHunks(
    d.files[0].text,
    fs.flatMap((f) => f.hunks ?? []),
  ).text
  assert.match(out, /wt=\$\(concierge-wt "origin\/\$base"\)\ngit -C "\$wt" switch -c "\$b"/)
  assert.match(out, /Then rebase onto it and go on\./)
  assert.ok(rules(doc('Then `git push --force origin x`.\n')).includes('concierge-conflict'), 'prose too')
  assert.ok(rules(doc('```\ngit push --force origin x\n```\n')).includes('concierge-conflict'))
  assert.ok(rules(doc('```\ngit push --force-with-lease origin x\n```\n')).length === 0)
  assert.ok(!rules(doc('Never `git worktree add`: take one from the pool.\n')).includes('concierge-conflict'))
  assert.ok(!rules(doc('```\nbase=$(git merge-base a b)\n```\n')).includes('concierge-conflict'))
  assert.ok(rules(doc('Post it with `gh pr comment 3 --body x`.\n')).includes('concierge-conflict'))
  const marker = doc('Post one comment that ends with the line `Generated by Claude Code`.\n')
  const m = run(marker).find((x) => x.rule === 'concierge-conflict')!
  assert.match(m.hunks![0].new[0], /starts with the line `Generated by Claude Code`/)
})

test('contradiction: one skill orders what another forbids', () => {
  const a = doc('Rebase, never merge.\n', 'a'),
    b = doc('- Run the checks before you push.\n', 'b'),
    c = doc("- Don't run tests: CI does.\n", 'c')
  const f = run(b, [a, b, c]).find((x) => x.rule === 'contradiction')!
  assert.equal(f.other, 'c')
})

test('cut-off: an open code block, an empty section, a file ending mid-sentence, a short last section', () => {
  assert.ok(rules(doc('```bash\ngit status\n')).includes('cut-off'))
  assert.ok(rules(doc('## One\n\n## Two\ntext.\n')).includes('cut-off'))
  assert.ok(rules(doc('The levels are, in order:\n')).includes('cut-off'))
  const long = (h: string) => `## ${h}\n${Array.from({ length: 9 }, (_, i) => `Line ${i} of ${h}.`).join('\n')}\n`
  const f = run(doc(`${long('A')}${long('B')}${long('C')}## The ladder\nPlain words first.\n`)).find(
    (x) => x.rule === 'cut-off',
  )!
  assert.equal(f.severity, 'low')
  assert.ok(!rules(doc(`${long('A')}${long('B')}`)).includes('cut-off'))
})

test('size and frontmatter', () => {
  assert.ok(rules(doc('word '.repeat(2500))).includes('size'))
  const bare: SkillDoc = { name: 'b', source: 's', files: [{ path: 'SKILL.md', text: 'No frontmatter.\n' }] }
  assert.ok(rules(bare).includes('frontmatter'))
  const long: SkillDoc = {
    name: 'l',
    source: 's',
    files: [{ path: 'SKILL.md', text: `---\nname: l\ndescription: ${'d'.repeat(1100)}\n---\nx\n` }],
  }
  assert.ok(rules(long).includes('frontmatter'))
})

test('contract-restated: a format Concierge states itself; contract-removed: a version that drops one only the skill makes', () => {
  assert.ok(rules(doc('End with `STACK done` or `STACK needs you: …`.\n')).includes('contract-restated'))
  const before = doc('Render it: `Norm: <rule>` and `Source: <link>`, badge ![norm].\n')
  const ids = contractsOf(before)
  assert.deepEqual(ids, ['norm-finding'])
  assert.equal(contractCheck(ids, before).length, 0)
  const after = doc('Render it.\n')
  assert.equal(contractCheck(ids, after)[0].rule, 'contract-removed')
  assert.equal(contractCheck(ids, after)[0].severity, 'high')
})

test('guardHunks: a cut of a contract only the skill makes is kept; overlapping hunks keep the first', () => {
  const h = (start: number, old: string[], nw: string[] = []): Hunk => ({
    id: `h${start}`,
    file: 'SKILL.md',
    start,
    old,
    new: nw,
    tag: 'cut',
    rule: 'r',
    why: 'w',
  })
  const out = guardHunks([h(3, ['Badge it ![blocking].']), h(5, ['STACK done']), h(5, ['STACK done'])])
  assert.equal(out.length, 2)
  assert.equal(out[0].tag, 'keep')
  assert.equal(out[1].tag, 'cut', 'Concierge states STACK done itself')
})

test('applyHunks: bottom up, finds lines that moved a little, skips rejected and keep, reports what failed', () => {
  const text = 'a\nb\nc\nd\ne\n'
  const hs: Hunk[] = [
    { id: '1', file: 'f', start: 2, old: ['b'], new: ['B'], tag: 'edit', rule: 'r', why: '' },
    { id: '2', file: 'f', start: 2, old: ['d'], new: [], tag: 'cut', rule: 'r', why: '' }, // d is at 4: found nearby
    { id: '3', file: 'f', start: 1, old: ['a'], new: ['A'], tag: 'edit', rule: 'r', why: '', decision: 'reject' },
    { id: '4', file: 'f', start: 5, old: ['e'], new: ['E'], tag: 'keep', rule: 'r', why: '' },
    { id: '5', file: 'f', start: 3, old: ['zzz'], new: [], tag: 'cut', rule: 'r', why: '' },
  ]
  const r = applyHunks(text, hs)
  assert.equal(r.text, 'a\nB\nc\ne\n')
  assert.deepEqual(r.applied.sort(), ['1', '2'])
  assert.deepEqual(r.failed, ['5'])
})

test('diffHunks: the hunks that turn one text into another apply back to it', () => {
  const a = 'one\ntwo\nthree\nfour\nfive\n',
    b = 'one\n2\nthree\nfive\nsix\n'
  const hs = diffHunks('SKILL.md', a, b, 'diverged-copy', 'newest')
  assert.equal(applyHunks(a, hs).text, b)
})

test('divergedCopies: the same name with different text; the newest wins, the owned copy carries it', () => {
  const out = divergedCopies([
    { name: 'r', where: 'source', path: '/a', text: 'old', at: 1, owned: true },
    { name: 'r', where: '~/.claude/skills', path: '/b', text: 'new', at: 5 },
    { name: 's', where: 'source', path: '/c', text: 'same', at: 1 },
    { name: 's', where: 'clone', path: '/d', text: 'same', at: 2 },
  ])
  assert.equal(out.length, 1)
  assert.equal(out[0].newest.where, '~/.claude/skills')
  assert.deepEqual(
    out[0].stale.map((s) => s.where),
    ['source'],
  )
})

test('proposalOf: the mechanical hunks of all findings, and the tokens once applied', () => {
  const a = '- A step is a check when it only reads or waits and changes nothing at all here.\n'
  const d = doc(`${a}${a}`)
  const p = proposalOf(d, run(d))
  assert.equal(p.hunks.length, 1)
  assert.ok(p.tokensAfter < p.tokensBefore)
  // a cut that saves a handful of tokens is not worth a Take or Skip
  const small = 'The same short note is here, twice over, no more than that.\n'
  const e = doc(`${small}${small}`)
  assert.equal(proposalOf(e, run(e)).hunks.length, 0)
})

test('provider-specific: one agent tool named as if it were the only one is flagged; as a note beside the general way it is not', () => {
  const f = run(doc('Fan out: Claude Code runs up to 20 helpers.\n\nAsk with `AskUserQuestion`.\n')).find(
    (x) => x.rule === 'provider-specific',
  )!
  assert.ok(f, 'found')
  assert.equal(f.severity, 'low')
  assert.deepEqual(f.lines, [5, 7])
  assert.match(f.why, /Claude Code/)
  assert.ok(
    !rules(doc("Use your agent's question tool (`AskUserQuestion` on Claude Code).\n")).includes('provider-specific'),
  )
  assert.ok(
    !rules(doc('Models by tier (on\nClaude Code: `haiku`, `sonnet`).\n')).includes('provider-specific'),
    'a note across a wrap',
  )
  assert.ok(!rules(doc('House rules: `AGENTS.md` or `CLAUDE.md`.\n')).includes('provider-specific'))
  // a block after "for example" is a note, a marker typed in for one tool is not
  assert.ok(
    !rules(doc("For example, Claude Code's:\n\n```\n_Generated by Claude Code_\n```\n")).includes('provider-specific'),
  )
  assert.ok(rules(doc('First line: `_Generated by Claude Code_`\n')).includes('provider-specific'))
  assert.ok(!rules(doc("First line: `_Generated by <your agent's name>_`\n")).includes('provider-specific'))
})

test("the marker rules read any agent's marker: last is flagged for Codex's too, first is fine", () => {
  assert.ok(
    run(doc('Post one comment that ends with the line `_Generated by Codex_`.\n')).some(
      (x) => x.rule === 'concierge-conflict',
    ),
  )
  assert.ok(
    run(doc("Post one comment that ends with the line `Generated by <your agent's name>`.\n")).some(
      (x) => x.rule === 'concierge-conflict',
    ),
  )
  assert.ok(
    !run(doc("Post one comment that starts with `_Generated by <your agent's name>_`.\n")).some(
      (x) => x.rule === 'concierge-conflict',
    ),
  )
})

test('the authoring checklist: a description that says when, references named in SKILL.md, contents on a long one, no dates', () => {
  const long = Array.from({ length: 120 }, (_, i) => `line ${i}`).join('\n')
  const doc = (
    desc: string,
    extra: { path: string; text: string }[] = [],
    body = 'Read `references/a.md` when it is large.',
  ) => ({
    name: 'x',
    source: 's',
    files: [{ path: 'SKILL.md', text: `---\nname: x\ndescription: ${desc}\n---\n# X\n${body}\n` }, ...extra],
  })
  const rules = (d: ReturnType<typeof doc>) =>
    checkSkill(d, { all: [d], installed: new Set(['x']) })
      .map((f) => f.rule)
      .filter((r) => ['discovery', 'nested-ref', 'ref-contents', 'dated'].includes(r))
  const a = { path: 'references/a.md', text: 'See `references/b.md` for the rest.' }
  const b = { path: 'references/b.md', text: 'The rest.' }
  // what it does and when, both references named: nothing
  assert.deepEqual(
    rules(
      doc('Reviews a PR. Use when asked to review one.', [a, b], 'Read `references/a.md`, then `references/b.md`.'),
    ),
    [],
  )
  // no when; first person
  assert.deepEqual(rules(doc('Reviews a pull request into a findings file.', [a, b], 'a.md b.md')), ['discovery'])
  assert.deepEqual(rules(doc('I can help you review a PR when asked.', [a, b], 'a.md b.md')), ['discovery'])
  // b.md is reached only through a.md
  assert.deepEqual(rules(doc('Reviews a PR. Use when asked.', [a, b])), ['nested-ref'])
  // a long reference with no contents; with one, nothing
  assert.deepEqual(rules(doc('Reviews a PR. Use when asked.', [{ path: 'references/a.md', text: long }])), [
    'ref-contents',
  ])
  assert.deepEqual(
    rules(doc('Reviews a PR. Use when asked.', [{ path: 'references/a.md', text: `## Contents\n- one\n${long}` }])),
    [],
  )
  // an instruction tied to a date
  assert.deepEqual(rules(doc('Reviews a PR. Use when asked.', [], 'Before August 2025 use the old API.')), ['dated'])
})
