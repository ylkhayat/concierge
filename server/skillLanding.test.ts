// A committed skill change resolves by what happened to it, not by an exact hash (skillLanding.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hunk } from './skillHealth.ts'
import { carried, fateOf, settleProposal, type Probe } from './skillLanding.ts'
import type { Version } from './skillVersions.ts'

const BEFORE = '# Revise\n\nAsk Claude to rewrite it.\nNever force-push a reviewed branch.\n'
const hunk = (o: Partial<Hunk> = {}): Hunk => ({
  id: 'h1',
  file: 'SKILL.md',
  start: 3,
  old: ['Ask Claude to rewrite it.'],
  new: ['Ask the agent to rewrite it.'],
  tag: 'edit',
  rule: 'provider-neutral',
  why: 'any agent runs it',
  ...o,
})
const proposal = (o: { pr?: string } = {}) => ({
  status: 'committed',
  hunks: [hunk()],
  commit: { sha: '89566f3', branch: 'concierge/skill-revise-202612211303', base: 'main', ...o },
  resultHash: 'exact',
  landed: undefined as string | undefined,
})
const version = (n: number, hash: string, from: Version['from'] = 'upstream'): Version => ({
  n,
  hash,
  commit: 'c',
  at: '',
  seen: '',
  from,
  tokens: 1,
  overall: 1,
  axes: {},
  proposals: [],
})
/** git and gh as a case has them; what was asked is kept */
const probe = (f: { pr?: 'OPEN' | 'MERGED' | 'CLOSED'; ancestor?: boolean; branch?: boolean }) => {
  const asked: string[] = []
  const p: Probe = {
    pr: async () => (asked.push('pr'), f.pr),
    ancestor: async () => (asked.push('ancestor'), f.ancestor),
    branch: async () => (asked.push('branch'), f.branch),
  }
  return { p, asked }
}
const URL = 'https://github.com/o/agent-skills'
const files = (text: string) => [{ path: 'SKILL.md', text }]

test('the text carries a change: its new lines there in order, the ones it took out gone; spacing and case aside', () => {
  assert.equal(carried([hunk()], files('# Revise\n\nask the  agent to rewrite it.\nNever force-push.\n')), true)
  assert.equal(carried([hunk()], files(BEFORE)), false)
  // both there (the old line kept beside the new): not carried
  assert.equal(carried([hunk()], files(`${BEFORE}Ask the agent to rewrite it.\n`)), false)
  assert.equal(carried([hunk({ decision: 'reject' })], files('Ask the agent to rewrite it.')), false) // nothing taken
  assert.equal(carried([hunk({ file: 'scripts/x.py', new: [], tag: 'cut' })], files(BEFORE)), true) // a deleted file
  assert.equal(fateOf({ carried: false, pr: 'OPEN', branch: false }), 'open') // (an open PR's branch is its own)
})

test('a conflict resolved by hand: an edit rewritten in the merge counts when what it took out is gone', () => {
  const two = [
    hunk(),
    hunk({ id: 'h2', start: 4, old: ['Never force-push a reviewed branch.'], new: ['Never force-push.'] }),
  ]
  // h1 as made; h2's line rewritten in the merge, the old one gone
  assert.equal(
    carried(two, files('# Revise\n\nAsk the agent to rewrite it.\nDo not force-push once reviewed.\n')),
    true,
  )
  // a long new line kept inside a line that says more
  const long = hunk({ new: ['Ask the agent to rewrite it, then stop.'] })
  assert.equal(
    carried([long], files('# Revise\n\nFirst: Ask the agent to rewrite it, then stop. For example Codex.\n')),
    true,
  )
  // every edit rewritten, none as made: not enough to say it landed
  assert.equal(carried(two, files('# Revise\n\nHave it redone.\nDo not force-push once reviewed.\n')), false)
  // an edit that only adds, missing: not carried
  const add = hunk({ id: 'h3', start: 5, old: [], new: ['Run the checks first.'] })
  assert.equal(carried([hunk(), add], files('# Revise\n\nAsk the agent to rewrite it.\n')), false)
})

test('an exact merge: the text is what the change made, or its commit is on main though main moved on since', async () => {
  const p = proposal()
  const { p: pr, asked } = probe({})
  await settleProposal(p, { hash: 'exact', files: files(BEFORE) }, [], pr, URL, 'now')
  assert.equal(p.landed, 'now')
  assert.deepEqual(asked, []) // nothing asked of git
  const q = proposal()
  const later = probe({ ancestor: true })
  const vs = [version(3, 'later')]
  const out = await settleProposal(q, { hash: 'later', files: files(BEFORE) }, vs, later.p, URL, 'now')
  assert.equal(q.landed, 'now')
  assert.equal(q.status, 'committed')
  assert.equal(out[0].from, 'upstream') // (the text no longer is the change's: the version is not claimed)
})

test('merged with conflicts resolved by hand, its branch deleted: landed by its text, the version claimed as approved', async () => {
  const p = proposal()
  const resolved =
    '# Revise\n\nAsk the agent to rewrite it.\nNever force-push a reviewed branch; any agent reads this.\n'
  const { p: pr, asked } = probe({ branch: false })
  const vs = [version(2, 'before', 'approved'), version(3, 'resolved')]
  const out = await settleProposal(p, { hash: 'resolved', files: files(resolved) }, vs, pr, URL, 'now')
  assert.equal(p.landed, 'now')
  assert.equal(p.resultHash, 'resolved')
  assert.deepEqual(asked, []) // the text settled it
  assert.equal(out[1].from, 'approved')
  assert.equal(out[1].by?.branch, 'concierge/skill-revise-202612211303')
  assert.equal(out[0].from, 'approved') // (another version left as it was)
})

test('squash-merged after main moved: its PR merged; carried, the version is its own', async () => {
  const moved = '# Revise\n\nA new opening line.\n\nAsk the agent to rewrite it.\nNever force-push a reviewed branch.\n'
  const p = proposal({ pr: 'https://github.com/o/agent-skills/pull/9' })
  const out = await settleProposal(
    p,
    { hash: 'squashed', files: files(moved) },
    [version(4, 'squashed')],
    probe({ pr: 'MERGED' }).p,
    URL,
  )
  assert.ok(p.landed)
  assert.equal(out[0].from, 'approved')
  // merged, then edited again before a check read it: landed all the same, no version claimed
  const q = proposal({ pr: 'https://github.com/o/agent-skills/pull/9' })
  const { p: pr, asked } = probe({ pr: 'MERGED' })
  await settleProposal(q, { hash: 'edited', files: files(BEFORE) }, [], pr, URL)
  assert.ok(q.landed)
  assert.deepEqual(asked, ['pr'])
})

test('its PR closed unmerged: dropped', async () => {
  const p = proposal({ pr: 'https://github.com/o/agent-skills/pull/9' })
  await settleProposal(p, { hash: 'h', files: files(BEFORE) }, [], probe({ pr: 'CLOSED' }).p, URL)
  assert.equal(p.status, 'dropped')
  assert.equal(p.landed, undefined)
})

test('its branch deleted and main without it: dropped; the branch still there, or git unreachable: still coming', async () => {
  const p = proposal()
  await settleProposal(p, { hash: 'h', files: files(BEFORE) }, [], probe({ ancestor: false, branch: false }).p, URL)
  assert.equal(p.status, 'dropped')
  const open = proposal()
  await settleProposal(open, { hash: 'h', files: files(BEFORE) }, [], probe({ ancestor: false, branch: true }).p, URL)
  assert.equal(open.status, 'committed')
  assert.equal(open.landed, undefined)
  const offline = proposal()
  await settleProposal(offline, { hash: 'h', files: files(BEFORE) }, [], probe({}).p, URL)
  assert.equal(offline.status, 'committed')
})
