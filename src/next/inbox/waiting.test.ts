// The words only the Inbox's page says; what it holds and in what order is shared/inbox.test.ts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView } from '../../../server/index.ts'
import { awaySays, closedGroups, entriesOf, hintOf, unitsOf } from './waiting.ts'

const NOW = Date.UTC(2026, 0, 10, 12, 0)
const pr = (number: number, status: string, more: Partial<PrView> = {}): PrView =>
  ({
    id: `acme/app#${number}`,
    repo: 'acme/app',
    number,
    title: `PR ${number}`,
    mine: true,
    status,
    updatedAt: new Date(NOW - number * 60e3).toISOString(),
    flow: { state: 'x', step: 3, why: '', also: [] },
    ...more,
  }) as unknown as PrView
const items = (...prs: PrView[]) => unitsOf(entriesOf(prs, []))

test('the closed headings say what comes of them next', () => {
  const all = items(pr(5, 'preparing'), pr(7, 'approved'), pr(60, 'answered'), pr(9, 'answered'))
  const next = { ref: '#5', why: 'an agent is on it' }
  assert.deepEqual(Object.fromEntries(closedGroups(all).map((g) => [g.group, hintOf(g.group, g.items, NOW, next)])), {
    Working: 'next is likely #5: an agent is on it',
    'With reviewers': 'the oldest for 1 hour: #60',
    'All clear': '1 approved, to merge on GitHub',
  })
  assert.equal(hintOf('Working', all, NOW), '')
})

test('what is set aside or snoozed is said at the foot', () => {
  const all = items(
    pr(1, 'new', { aside: true }),
    pr(2, 'new', { snoozed: {} }),
    pr(3, 'new', { snoozed: {} }),
    pr(4, 'new'),
  )
  assert.equal(awaySays(all), 'Set aside 1 · Snoozed 2')
  assert.equal(awaySays(items(pr(4, 'new'))), '')
})
