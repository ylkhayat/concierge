import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Touched } from '../../../server/explain.ts'
import { doneOf, groupsOf, MAX_GROUPS, partsOf, shouldStart } from './explainMap.ts'

const on = { active: true, loaded: true, overlay: false, state: undefined as string | undefined, repo: true, asked: false }
test('shouldStart: opened, read, nothing explained, nothing running or failed or asked: it starts', () => {
  assert.equal(shouldStart(on), true)
  assert.equal(shouldStart({ ...on, state: 'done' }), true) // (done, yet no explanation to show: the head moved, or it was cleared)
})
test('shouldStart: not while the slide is closed, not read yet, one exists (even out of date), running, queued, failed, asked already, or no code here', () => {
  for (const no of [{ active: false }, { loaded: false }, { overlay: true }, { state: 'running' }, { state: 'queued' }, { state: 'failed' }, { asked: true }, { repo: false }]) assert.equal(shouldStart({ ...on, ...no }), false, JSON.stringify(no))
})
const t = (path: string, change: Touched['change'] = 'modified'): Touched => ({ path, change, after: 'x', why: 'y' })
test('partsOf: each part is in when its data is; progress counts them', () => {
  assert.deepEqual(partsOf(undefined), { users: false, code: false, turns: false })
  const some = partsOf({ business: { headline: 'h', what: '', why: '', who: '', risk: 'low', riskWhy: '' } })
  assert.deepEqual(some, { users: true, code: false, turns: false })
  assert.equal(doneOf(some), 1)
  assert.deepEqual(partsOf({ business: { headline: 'h', what: '', why: '', who: '', risk: 'low', riskWhy: '' }, touched: [t('a/b.ts')], iteration: 1 }), { users: true, code: true, turns: true })
})
test('groupsOf: by the map\'s system, else the top folder; biggest first, sized against it; at most six, the rest counted', () => {
  const systems = [{ id: 'srv', name: 'API', kind: 'service', paths: ['server'], summary: '' }, { id: 'bill', name: 'Billing', kind: 'service', paths: ['server/billing'], summary: '' }]
  const { groups, more } = groupsOf([t('server/seats.ts'), t('server/billing/a.ts'), t('server/billing/b.ts', 'added'), t('web/x.tsx'), t('README.md')], systems)
  assert.deepEqual(groups.map((g) => [g.name, g.files.length]), [['Billing', 2], ['(root)', 1], ['API', 1], ['web', 1]]) // the longest path wins (billing under server)
  assert.equal(groups[0].weight, 1); assert.equal(groups[1].weight, 0.5) // (ties by name)
  assert.equal(groups[0].added, 1); assert.equal(groups[0].modified, 1)
  assert.equal(more, 0)
  const many = groupsOf(Array.from({ length: 9 }, (_, i) => t(`d${i}/f.ts`)))
  assert.equal(many.groups.length, MAX_GROUPS); assert.equal(many.more, 3)
})
test('groupsOf: nothing touched, nothing drawn', () => { assert.deepEqual(groupsOf(undefined), { groups: [], more: 0 }) })
