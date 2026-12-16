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
