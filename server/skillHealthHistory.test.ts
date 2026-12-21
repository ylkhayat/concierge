// A check keeps each skill's versions with their text and scores; a skill that changes upstream makes its pending
// proposal stale (said on the version it was made for) and gets a new one. A plugin's skill, read from a scratch home.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'skill-history-'))
process.env.HOME = home
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'skill-history-state-'))
process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'skill-history-config-'))
const plugin = join(home, 'plugin')
mkdirSync(join(home, '.claude', 'plugins'), { recursive: true })
writeFileSync(
  join(home, '.claude', 'plugins', 'installed_plugins.json'),
  JSON.stringify({ plugins: { 'p@m': [{ installPath: plugin, version: '1.0.0' }] } }),
)
const write = (body: string) => {
  mkdirSync(join(plugin, 'skills', 'x'), { recursive: true })
  writeFileSync(join(plugin, 'skills', 'x', 'SKILL.md'), `---\nname: x\ndescription: Does x.\n---\n${body}`)
}
const { checkAll, healthDetail, healthView, versionOf } = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const KEY = 'plugin:p@m/x'
const DUP =
  'Every item lands in exactly one place, and the steer outranks what the agents said about it in their notes.'

test('versions, scores, and a proposal that goes stale when the skill changes', async () => {
  write(`Do x.\n\n${DUP}\n${DUP}\n`)
  await checkAll(true)
  const s = healthStore()
  const v1 = s.versions[KEY]
  assert.equal(v1.length, 1)
  assert.equal(v1[0].from, 'first')
  assert.equal(v1[0].commit, '1.0.0')
  const p1 = s.proposals[KEY]
  assert.ok(p1, 'a proposal')
  assert.equal(p1.skillHash, v1[0].hash)
  assert.ok(p1.after && p1.after.overall >= s.skills[KEY].score!.overall)
  assert.equal(v1[0].proposals[0].outcome, 'pending')
  const row = healthView().skills.find((r) => r.key === KEY)!
  assert.equal(row.score?.axes.length, 6)
  assert.equal(row.versions, 1)

  // upstream changes it (still with a repeat): v2, the first proposal stale on v1, a new one on v2
  write(`Do x, now differently.\n\n${DUP}\n${DUP}\n`)
  await checkAll(true)
  const v = s.versions[KEY]
  assert.equal(v.length, 2)
  assert.equal(v[1].from, 'upstream')
  assert.equal(v[0].proposals[0].outcome, 'stale')
  assert.equal(s.proposals[KEY].skillHash, v[1].hash)
  assert.equal(s.proposals[KEY].stale, undefined)
  assert.equal(v[1].proposals[0].outcome, 'pending')

  // both texts are kept, for a diff between any two
  assert.match(versionOf(KEY, v[0].hash).files[0].text, /^---[\s\S]*Do x\.\n/)
  assert.match(versionOf(KEY, v[1].hash).files[0].text, /now differently/)
  const d = await healthDetail(KEY)
  assert.equal(d.versions.length, 2)
  assert.equal(d.files.length, 1)
  assert.ok(d.files[0].after.length < d.files[0].before.length)

  // back to the first text: a new version that says it is the same as v1
  write(`Do x.\n\n${DUP}\n${DUP}\n`)
  await checkAll(true)
  assert.equal(s.versions[KEY][2].same, 1)
})

test('versionChanges: a new version, a new skill and one removed upstream, each said once', async () => {
  const { versionChanges } = await import('./skillHealthRun.ts')
  assert.deepEqual(
    versionChanges(
      { 'a/review-pr': { name: 'review-pr', n: 3 }, 'a/old': { name: 'old', n: 1 }, 'a/same': { name: 'same', n: 2 } },
      { 'a/review-pr': { name: 'review-pr', n: 4 }, 'a/new': { name: 'new', n: 1 }, 'a/same': { name: 'same', n: 2 } },
    ),
    ['new: new', 'old: removed upstream', 'review-pr: v3 → v4'],
  )
  assert.deepEqual(versionChanges({ k: { name: 'x', n: 1 } }, { k: { name: 'x', n: 1 } }), [])
})

test('a committed change: coming (next version, what it fixes) until the skill reads what it made, then landed', async () => {
  const { changeState, fixedBy } = await import('./skillHealthRun.ts')
  const h = (id: string, decision?: 'accept' | 'reject') =>
    ({ id, file: 'SKILL.md', start: 1, old: ['a'], new: [], tag: 'cut', rule: 'r', why: '', decision }) as never
  const findings = [
    { rule: 'emphasis', severity: 'low', file: 'SKILL.md', lines: [1, 1], why: 'w', edit: '', hunks: [h('a')] },
    { rule: 'size', severity: 'low', file: 'SKILL.md', lines: [2, 9], why: 'w', edit: '', hunks: [h('b')] },
    { rule: 'no-edit', severity: 'low', file: 'SKILL.md', lines: [3, 3], why: 'w', edit: '' },
  ] as never
  const fixed = fixedBy(findings, [h('a', 'accept'), h('b', 'reject')])
  assert.deepEqual(
    fixed.map((f) => f.rule),
    ['emphasis'],
  )
  const p = {
    status: 'committed',
    commit: { sha: 's', branch: 'concierge/skill-x', pr: 'https://github.com/o/r/pull/7' },
    resultHash: 'new',
    tokensAfter: 10,
    at: 't',
    fixed,
  } as never
  const v = (n: number, hash: string) => ({ n, hash }) as never
  const coming = changeState({ hash: 'old' } as never, p, [v(1, 'old')])
  assert.equal(coming.coming?.n, 2)
  assert.equal(coming.coming?.fixed.length, 1)
  const landed = changeState({ hash: 'new' } as never, p, [v(1, 'old'), v(2, 'new')])
  assert.equal(landed.landed?.n, 2)
  assert.deepEqual(changeState({ hash: 'later' } as never, p, [v(1, 'old'), v(2, 'new'), v(3, 'later')]), {})
})
