import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PlanNode } from '../../server/plans.ts'
import { planStream } from '../planStream.ts'
import { mustOnly, workLeft } from './must.ts'

const t = (id: string, estimate: number, moscow?: PlanNode['moscow']): PlanNode => ({
  id,
  kind: 'ticket',
  title: id,
  parent: 'g',
  estimate,
  ...(moscow && { moscow }),
})
const nodes: PlanNode[] = [{ id: 'g', kind: 'goal', title: 'G' }, t('a', 5, 'must'), t('b', 10, 'could'), t('c', 5)]

test('the must-haves are what is not marked nice to have; the forecast says them first', () => {
  assert.deepEqual(
    mustOnly(nodes).map((n) => n.id),
    ['g', 'a', 'c'],
  )
  const all = planStream(nodes, [], 1, 5).end,
    must = planStream(mustOnly(nodes), [], 1, 5).end
  assert.deepEqual([must, all], [2, 4])
  assert.equal(workLeft(all), 'About 4 weeks of work left')
  assert.equal(workLeft(all, must), 'About 2 weeks for the must-haves, 4 weeks with the rest')
})

import { shortVerdict, span } from './verdict.ts'

test('the head says how the plan stands in a few words, the rest after them', () => {
  const base = { nice: false, weeks: 4, mustWeeks: 2 }
  assert.deepEqual(shortVerdict({ ...base, over: 6, appetiteWeeks: 3 }), {
    label: '6 days over',
    rest: 'the 3-week appetite',
    tone: 'fail',
  })
  assert.deepEqual(shortVerdict({ ...base, nice: true, over: -2, appetiteWeeks: 3 }), {
    label: 'Fits',
    rest: 'the 3-week appetite, must-haves only',
    tone: 'ok',
  })
  assert.equal(shortVerdict({ ...base, late: 14 }).label, '2 weeks late')
  assert.equal(shortVerdict({ ...base, late: 0 }).label, 'On track')
  assert.deepEqual(shortVerdict(base), { label: '4 weeks left', rest: undefined, tone: 'idle' })
  assert.deepEqual(shortVerdict({ ...base, nice: true }), {
    label: '2 weeks left',
    rest: '4 weeks with the rest',
    tone: 'idle',
  })
})

test('days up to nine, weeks after', () => {
  assert.equal(span(1), '1 day')
  assert.equal(span(9), '9 days')
  assert.equal(span(10), '1 week')
  assert.equal(span(21), '3 weeks')
})
