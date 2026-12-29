import assert from 'node:assert/strict'
import test from 'node:test'
import { applyIdea, aroundText, fold, promote, standingWord } from './ideas.ts'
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
  const t = aroundText({ id: 'i1', org: 'globex' }, [
    { id: 'in1', title: 'Growth', kind: 'initiative', org: 'globex', nodes: [] },
    { id: 'in2', title: 'Elsewhere', kind: 'initiative', org: 'personal', nodes: [] },
    { id: 'i2', title: 'Other idea', org: 'globex', idea: {}, nodes: [] },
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

const node = (id: string, kind: 'goal' | 'epic' | 'ticket', title: string, parent?: string, extra: object = {}) =>
  ({ id, kind, title, parent, ...extra }) as Plan['nodes'][number]
const draft = plan({
  id: 'd1',
  title: 'Seat pausing',
  idea: undefined,
  nodes: [
    node('g', 'goal', 'Pause seats'),
    node('e1', 'epic', 'Billing', 'g'),
    node('t1', 'ticket', 'Pause button', 'e1'),
  ],
})
const published = plan({
  id: 'p1',
  title: 'Admin console',
  idea: undefined,
  nodes: [
    node('g', 'goal', 'Admins manage teams', undefined, { created: { id: 'A-1', url: 'u' } }),
    node('e1', 'epic', 'Roles', 'g', { created: { id: 'A-2', url: 'u' } }),
    node('t1', 'ticket', 'Role picker', 'e1', {
      created: { id: 'A-3', url: 'u' },
      state: { name: 'Done', type: 'completed' },
    }),
    node('t2', 'ticket', 'Audit log', 'e1', {
      created: { id: 'A-4', url: 'u' },
      state: { name: 'In Progress', type: 'started' },
    }),
  ],
})

test('a project is told as a draft (free to change) or published (in its tracker, work in flight)', () => {
  assert.match(standingWord(draft), /still a draft.*free to change/)
  const w = standingWord(published)
  assert.match(w, /published/)
  assert.match(w, /1 of 2 tickets done, 1 in progress/)
  assert.match(w, /touch work in flight/)
})

test('the agent is told each project with where it stands, and the one the idea is about in full', () => {
  const idea = plan({ idea: { about: 'p1' } })
  const t = aroundText(idea, [idea, draft, published])
  assert.match(t, /d1: Seat pausing, still a draft/)
  assert.match(t, /p1: Admin console, published/)
  assert.match(t, /The idea is about "Admin console"[\s\S]*Role picker; Audit log/)
})

test('what it says about the project it is about is kept only for a project that exists, and a supplement needs one', () => {
  const p = plan()
  const all = [p, draft, published]
  applyIdea(p, { op: 'idea', about: 'p1', effect: 'reshape' }, all)
  assert.deepEqual([p.idea?.about, p.idea?.effect], ['p1', 'reshape'])
  applyIdea(p, { op: 'idea', about: 'nope' }, all) // not a project: no longer about one, nothing to supplement
  assert.deepEqual([p.idea?.about, p.idea?.effect], [undefined, undefined])
  applyIdea(p, { op: 'idea', effect: 'supplement' }, all)
  assert.equal(p.idea?.effect, undefined)
  applyIdea(p, { op: 'idea', about: 'i1' }, all) // not itself, not an idea
  assert.equal(p.idea?.about, undefined)
  applyIdea(p, { op: 'idea', effect: 'separate' }, all)
  assert.equal(p.idea?.effect, 'separate')
})

test('folding an idea into its project ends the idea and tells that project’s planner how careful to be', () => {
  const p = plan({
    title: 'Pause for a month',
    brief: 'Pause billing',
    idea: { about: 'p1', effect: 'reshape', why: 'Changes who may act' },
  })
  const { say } = fold(p, published)
  assert.deepEqual(p.idea, { about: 'p1', effect: 'reshape', why: 'Changes who may act', dropped: true, into: 'p1' })
  assert.match(say, /published/)
  assert.match(say, /reshapes the project[\s\S]*already in the tracker/)
  assert.match(say, /Pause billing/)
  const q = plan({ brief: 'More', idea: { about: 'd1', effect: 'supplement' } })
  assert.match(fold(q, draft).say, /still a draft[\s\S]*supplements the project[\s\S]*change nothing that exists/)
  assert.throws(() => fold(plan(), plan({ idea: {}, id: 'x' })), /Not a project/)
  assert.throws(() => fold(plan(), { ...published, busy: true }), /busy/)
})
