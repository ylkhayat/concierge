import assert from 'node:assert/strict'
import test from 'node:test'
import { applyIdea, aroundText, promote } from './ideas.ts'
import type { Plan } from './planOps.ts'

const plan = (o: Partial<Plan> = {}): Plan =>
  ({
    id: 'i1',
    title: 'Idea',
    brief: '',
    method: 'agile',
    nodes: [],
    links: [],
    messages: [],
    costUsd: 0,
    at: '',
    idea: {},
    ...o,
  }) as Plan
const init = { id: 'in1', kind: 'initiative' as const }

test('what the agent says about an idea is kept: name, brief, size, and an initiative that exists', () => {
  const p = plan()
  applyIdea(
    p,
    {
      op: 'idea',
      title: '  Pause   a plan ',
      brief: 'Why\n\nWhat',
      size: 'initiative',
      why: 'Needs billing and email',
      within: 'in1',
    },
    [init],
  )
  assert.equal(p.title, 'Pause a plan')
  assert.equal(p.brief, 'Why\n\nWhat')
  assert.deepEqual(p.idea, { size: 'initiative', why: 'Needs billing and email', within: 'in1' })
  // what it leaves out stays; an initiative that is not there is dropped; a made plan is not an idea
  applyIdea(p, { op: 'idea', within: 'nope' }, [init])
  assert.equal(p.idea?.within, undefined)
  assert.equal(p.idea?.size, 'initiative')
  assert.equal(applyIdea(plan({ idea: undefined }), { op: 'idea', title: 'x' }, []), false)
})

test('it is told the initiatives and ideas of its own workspace only', () => {
  const t = aroundText({ id: 'i1', org: 'bliro' }, [
    { id: 'in1', title: 'Growth', kind: 'initiative', org: 'bliro' },
    { id: 'in2', title: 'Elsewhere', kind: 'initiative', org: 'personal' },
    { id: 'i2', title: 'Other idea', org: 'bliro', idea: {} },
  ])
  assert.match(t, /in1: Growth/)
  assert.doesNotMatch(t, /Elsewhere/)
  assert.match(t, /Other idea/)
  assert.match(aroundText({ id: 'i1' }, []), /no initiative here yet/)
})

test('making an idea a project or an initiative ends the idea and starts the planner fresh', () => {
  const p = plan({ sessionId: 's1', idea: { within: 'in1' } })
  const r = promote(p, 'project', [init])
  assert.equal(p.idea, undefined)
  assert.equal(p.within, 'in1')
  assert.equal(p.sessionId, undefined)
  assert.match(r.say, /Break this down/)
  const q = plan()
  assert.match(promote(q, 'initiative', []).say, /projects that each ship/)
  assert.equal(q.kind, 'initiative')
  assert.throws(() => promote(plan(), 'project', [init], 'zz'), /Not an initiative/)
  assert.throws(() => promote(plan({ idea: undefined }), 'project', []), /not an idea/)
  assert.throws(() => promote(plan({ busy: true }), 'project', []), /still working/)
})
