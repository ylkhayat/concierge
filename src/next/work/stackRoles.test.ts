import assert from 'node:assert/strict'
import test from 'node:test'
import { roleOf, rolesOf, sameFile, typeOf } from './stackRoles.ts'

test('a title’s type', () => {
  assert.equal(typeOf('fix(ai-core): AI-1659 x'), 'fix')
  assert.equal(typeOf('feat!: y'), 'feat')
  assert.equal(typeOf('Make it faster'), undefined)
})

test('the same file, named in full or by its tail', () => {
  assert.ok(sameFile('server/billing/seats.ts', 'seats.ts'))
  assert.ok(sameFile('seats.ts', 'server/billing/seats.ts'))
  assert.ok(!sameFile('server/oldseats.ts', 'seats.ts'))
})

test('a PR’s role: checks and docs by type; a fix solves what the Solution names, else it is a side quest', () => {
  const claimed = ['server/seats.ts']
  assert.equal(roleOf('test: judges', ['x.test.ts'], claimed), 'check')
  assert.equal(roleOf('docs: guide', ['README.md'], claimed), 'side')
  assert.equal(roleOf('fix: pause', ['server/seats.ts'], claimed), 'core')
  assert.equal(roleOf('fix: logs', ['server/log.ts'], claimed), 'side')
  assert.equal(roleOf('refactor: carry', ['server/seats.ts'], claimed), 'prep')
  assert.equal(roleOf('refactor: carry', ['server/other.ts'], claimed), 'side')
  // nothing known of its files, or of the Solution's: the title decides
  assert.equal(roleOf('fix: pause', undefined, claimed), 'core')
  assert.equal(roleOf('chore: tidy', ['a.ts'], []), 'prep')
})

test('a step carries the PRs that change its file, side quests never', () => {
  const r = rolesOf(
    [
      { number: 1, title: 'refactor: a', files: ['s/seats.ts'] },
      { number: 2, title: 'feat: b', files: ['s/seats.ts', 's/bill.ts'] },
      { number: 3, title: 'docs: c', files: ['s/seats.ts'] },
    ],
    ['seats.ts', 'bill.ts'],
  )
  assert.deepEqual(
    r.all.map((x) => x.role),
    ['prep', 'core', 'side'],
  )
  assert.deepEqual(
    r.on('seats.ts').map((x) => x.n),
    [1, 2],
  )
  assert.deepEqual(
    r.on('bill.ts').map((x) => x.n),
    [2],
  )
})
