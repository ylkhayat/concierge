import assert from 'node:assert/strict'
import test from 'node:test'
import { initiativeText, projectsOf } from './initiative.ts'
import type { PlanNode } from './planOps.ts'

const n = (id: string, kind: PlanNode['kind'], parent?: string, title = id): PlanNode => ({ id, kind, parent, title })

test('an initiative’s epics are its projects, each with what is under it and the links among them', () => {
  const i = {
    nodes: [
      { ...n('g', 'goal'), created: { id: 'x', url: 'u' } },
      { ...n('e1', 'epic', 'g', 'Fast calls'), description: 'Calls stay fast' },
      n('t1', 'ticket', 'e1', 'Latency budget'),
      n('t2', 'ticket', 'e1', 'Trim the context'),
      n('e2', 'epic', 'g', 'Trust'),
      n('t3', 'ticket', 'e2', 'Audit log'),
    ],
    links: [
      { from: 't1', to: 't2' },
      { from: 't2', to: 't3' }, // across two projects: neither keeps it
    ],
  }
  const ps = projectsOf(i)
  assert.deepEqual(
    ps.map((p) => p.title),
    ['Fast calls', 'Trust'],
  )
  assert.equal(ps[0].nodes[0].kind, 'goal')
  assert.equal(ps[0].nodes[0].parent, undefined)
  assert.deepEqual(
    ps[0].nodes.map((x) => x.id),
    ['e1', 't1', 't2'],
  )
  assert.deepEqual(ps[0].links, [{ from: 't1', to: 't2' }])
  assert.match(ps[0].brief, /Calls stay fast[\s\S]*- Latency budget/)
  // one already split is not offered again
  assert.deepEqual(
    projectsOf({ ...i, split: { e1: 'p1' } }).map((p) => p.title),
    ['Trust'],
  )
})

test('the planner is told what initiative it plans, or is part of', () => {
  const all = [
    { id: 'i', title: 'Chief of staff', brief: 'Vicky runs the day', kind: 'initiative' as const },
    { id: 'a', title: 'Fast calls', brief: '', within: 'i', appetite: { weeks: 3, from: '' } },
    { id: 'b', title: 'Trust', brief: '', within: 'i' },
    { id: 'c', title: 'Alone', brief: '' },
  ]
  assert.match(initiativeText(all[0], all), /is an initiative[\s\S]*"Fast calls" \(3 weeks\), "Trust"/)
  assert.match(
    initiativeText(all[1], all),
    /one of the initiative "Chief of staff"[\s\S]*Vicky runs the day[\s\S]*"Trust"/,
  )
  assert.doesNotMatch(initiativeText(all[1], all), /"Fast calls"/)
  assert.equal(initiativeText(all[3], all), '')
})
