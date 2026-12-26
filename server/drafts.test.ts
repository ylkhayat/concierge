import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  TITLE_MAX,
  asTicket,
  branchOf,
  isDraft,
  nextId,
  rekey,
  shipDraftsPrompt,
  titleOf,
  type Draft,
} from './drafts.ts'

const d: Draft = {
  id: 'DRAFT-3',
  repo: 'acme/app',
  title: 'Fix the flaky login test',
  text: 'fix the flaky login test on CI',
  branch: 'fix-the-flaky-login-test',
  at: '2026-01-02T10:00:00.000Z',
}

test('a draft’s id is one past the highest ever given, and reads as a ticket id', () => {
  assert.equal(nextId([]), 'DRAFT-1')
  assert.equal(nextId(['DRAFT-1', 'DRAFT-7', 'AC-900']), 'DRAFT-8')
  assert.ok(isDraft('DRAFT-8') && !isDraft('AC-8') && !isDraft('DRAFT-x'))
})

test('a draft’s branch is named from its title, cut at a word', () => {
  assert.equal(branchOf('Fix the flaky login test'), 'fix-the-flaky-login-test')
  assert.equal(branchOf('  Über-fast: CSV export (v2)!  '), 'uber-fast-csv-export-v2')
  const long = branchOf('refactor the billing proration path so that seats are counted once per period')
  assert.ok(long.length <= 48 && !long.endsWith('-'), long)
  assert.equal(branchOf('!!!'), 'task')
})

test('a draft reads as a ticket nobody outside can see', () => {
  const t = asTicket(d)
  assert.deepEqual([t.id, t.source, t.url, t.branch, t.stateType], ['DRAFT-3', 'draft', '', d.branch, 'unstarted'])
  assert.equal(t.description, d.text)
})

test('a run on a draft is given the task in full and told it is nowhere else', () => {
  const p = shipDraftsPrompt([d])
  assert.match(p, /not in Linear or on GitHub/)
  assert.ok(p.includes(d.text) && p.includes('`fix-the-flaky-login-test`') && p.includes('acme/app'))
  assert.doesNotMatch(p, /\bpush\b|open a PR/)
})

test('published: what named the draft names its ticket, and only that', () => {
  const s = {
    execs: { a: { ids: ['DRAFT-3'] }, b: { ids: ['AC-1', 'DRAFT-3'] }, c: { ids: ['DRAFT-30'] } },
    handed: { 'DRAFT-3': { at: 'x' } },
    workOf: { 'ticket:DRAFT-3': 'w1', 'pr:acme/app#1': 'w1' },
    aside: ['ticket:DRAFT-3', 'pr:acme/app#2'],
    pinned: { 'ticket:DRAFT-30': 'x' },
  }
  const changed = rekey(s, 'DRAFT-3', 'AC-412')
  assert.deepEqual(s.execs, { a: { ids: ['AC-412'] }, b: { ids: ['AC-1', 'AC-412'] }, c: { ids: ['DRAFT-30'] } })
  assert.deepEqual(Object.keys(s.handed), ['AC-412'])
  assert.deepEqual(s.workOf, { 'pr:acme/app#1': 'w1', 'ticket:AC-412': 'w1' })
  assert.deepEqual(s.aside, ['ticket:AC-412', 'pr:acme/app#2'])
  assert.deepEqual(s.pinned, { 'ticket:DRAFT-30': 'x' })
  assert.deepEqual(changed.sort(), ['aside', 'execs/a', 'execs/b', 'handed', 'workOf'])
})

test('a ticket’s title is the words’ first sentence or line, with a capital, cut at a word', () => {
  assert.equal(titleOf('fix the flaky login test'), 'Fix the flaky login test')
  assert.equal(titleOf('Fix the flaky login test. It fails one run in ten on CI.'), 'Fix the flaky login test')
  assert.equal(titleOf('add a header row\nto the csv export, please'), 'Add a header row')
  assert.equal(titleOf('  rename   v2. to  v3  '), 'Rename v2. to v3') // a short "sentence" is no sentence
  const long = titleOf(`refactor ${'the billing proration path '.repeat(8)}`)
  assert.ok(long.length <= TITLE_MAX + 1 && long.endsWith('…') && !/\s…$/.test(long), long)
})
