import assert from 'node:assert/strict'
import { test } from 'node:test'
import { flowOf, flowText, loopWith, projectsBefore, seenTies, standingOf, tiesOf, unblocked } from './planFlow.ts'
import type { PlanNode } from './planOps.ts'
import type { Tie } from './planTies.ts'

const t = (id: string, type?: string, extra: Partial<PlanNode> = {}): PlanNode => ({
  id,
  kind: 'ticket',
  title: id,
  ...(type && {
    created: { id: `lin-${id}`, identifier: id, url: 'u' },
    state: { name: type, type },
  }),
  ...extra,
})
const plan = (id: string, nodes: PlanNode[], ties: Tie[] = [], outside: string[] = []) => ({
  id,
  title: id.toUpperCase(),
  nodes,
  ties,
  outside,
})

test('a plan stands where its tickets stand in the tracker', () => {
  assert.equal(standingOf(plan('a', [t('x'), t('y')])).state, 'draft')
  assert.deepEqual(standingOf(plan('a', [t('x', 'completed'), t('y', 'started'), t('z', 'backlog'), t('w')])), {
    total: 3,
    done: 1,
    started: 1,
    state: 'doing',
    from: 'linear',
  })
  assert.equal(standingOf(plan('a', [t('x', 'backlog')])).state, 'todo')
  // a cancelled ticket is no longer part of the work; an epic counts only when nothing made sits under it
  assert.equal(standingOf(plan('a', [t('x', 'completed'), t('y', 'canceled')])).state, 'done')
  const epic = t('e', 'started', { kind: 'epic' })
  assert.equal(standingOf(plan('a', [epic, t('x', 'completed', { parent: 'e' })])).total, 1)
  assert.equal(standingOf(plan('a', [epic])).total, 1)
  const gh = t('g', 'completed', { created: { id: '7', url: 'u', node: 'I_1' } })
  assert.equal(standingOf(plan('a', [gh])).from, 'github')
})

test('a plan waits for the plans it needs and the ones that feed it, until they are done', () => {
  const a = plan('a', [t('A-1', 'started')], [{ to: 'c', kind: 'feeds' }])
  const b = plan('b', [t('B-1', 'completed')])
  const c = plan('c', [t('C-1', 'backlog')], [{ to: 'b', kind: 'needs' }])
  const all = [a, b, c]
  const f = flowOf(c, all)
  assert.deepEqual(
    f.waits.map((w) => w.id),
    ['a'],
  ) // b is done
  assert.equal(f.now, 'waiting')
  assert.equal(f.step, 1)
  assert.deepEqual(
    flowOf(a, all).opens.map((o) => o.id),
    ['c'],
  )
  assert.equal(flowOf(a, all).now, 'ready')
  assert.equal(flowOf(b, all).now, 'done')
  assert.match(flowText(c, all), /waits for "A" \(0 of 1 done in Linear\)/)
})

test('a replaced plan says so, and whoever waited for it waits for its replacement', () => {
  const old = plan('old', [t('O-1', 'backlog')])
  const neu = plan('new', [t('N-1', 'started')], [{ to: 'old', kind: 'supersedes' }])
  const after = plan('after', [t('F-1', 'backlog')], [{ to: 'old', kind: 'needs' }])
  const all = [old, neu, after]
  assert.equal(flowOf(old, all).now, 'replaced')
  assert.equal(flowOf(old, all).replacedBy?.id, 'new')
  assert.deepEqual(
    flowOf(after, all).waits.map((w) => w.id),
    ['new'],
  )
})

test('a block between two plans’ tickets in the tracker is a dependency between the plans', () => {
  // said on the blocker's side (Linear lists a relation on the issue that blocks)
  const a = plan('a', [t('A-1', 'started')], [], ['A-1>lin-B-2'])
  const b = plan('b', [t('B-2', 'backlog')])
  assert.deepEqual(seenTies(b, [a, b]), [{ to: 'a', kind: 'needs', from: 'linear', why: 'A-1 blocks B-2' }])
  assert.deepEqual(seenTies(a, [a, b]), [])
  assert.deepEqual(
    flowOf(b, [a, b]).waits.map((w) => w.id),
    ['a'],
  )
  // said on the blocked side (GitHub: blocked by)
  const c = plan('c', [t('C-1', 'backlog')], [], ['lin-A-1>C-1'])
  assert.equal(seenTies(c, [a, c])[0].why, 'A-1 blocks C-1')
  // a tie you said that the tracker also holds is one tie, with the evidence
  const b2 = { ...b, ties: [{ to: 'a', kind: 'needs' as const }] }
  assert.deepEqual(tiesOf(b2, [a, b2]), [{ to: 'a', kind: 'needs', from: 'linear', why: 'A-1 blocks B-2' }])
  assert.match(flowText(b, [a, b]), /Linear holds a dependency on "A": A-1 blocks B-2/)
})

test('a tie that would close a loop is named', () => {
  const a = plan('a', [], [{ to: 'b', kind: 'needs' }])
  const b = plan('b', [])
  const c = plan('c', [], [{ to: 'a', kind: 'needs' }])
  assert.equal(loopWith('b', [{ to: 'a', kind: 'needs' }], [a, b, c]), 'A')
  assert.equal(loopWith('b', [{ to: 'c', kind: 'needs' }], [a, b, c]), 'C')
  assert.equal(loopWith('a', [{ to: 'c', kind: 'needs' }], [a, b, c]), 'C')
  // the ties given replace the plan's own: a no longer needs b, so feeding it closes nothing
  assert.equal(loopWith('a', [{ to: 'b', kind: 'feeds' }], [a, b, c]), undefined)
  assert.equal(loopWith('b', [{ to: 'c', kind: 'parallel' }], [a, b, c]), undefined)
  assert.equal(loopWith('b', [{ to: 'c', kind: 'feeds' }], [a, b, c]), undefined)
})

test('a plan is told once that what it waited for is done', () => {
  const a = plan('a', [t('A-1', 'completed')])
  const b = plan('b', [t('B-1', 'backlog')], [{ to: 'a', kind: 'needs' }])
  const f = flowOf(b, [a, b])
  assert.deepEqual(unblocked(['a'], f, [a, b]), { keep: [], freed: ['A'] })
  assert.deepEqual(unblocked([], f, [a, b]), { keep: [], freed: [] })
  // untied, not done: nothing to announce
  const a2 = plan('a', [t('A-1', 'started')])
  const b2 = plan('b', [t('B-1', 'backlog')])
  assert.deepEqual(unblocked(['a'], flowOf(b2, [a2, b2]), [a2, b2]), { keep: [], freed: [] })
})

test('a dependency between two plans’ Linear projects is a dependency between the plans', () => {
  // the source comes first, unless it is the source's start that hangs on the other's end
  assert.deepEqual(
    projectsBefore(
      [
        { anchorType: 'start', relatedAnchorType: 'end', relatedProject: { id: 'P1' } },
        { anchorType: 'end', relatedAnchorType: 'start', relatedProject: { id: 'P2' } },
      ],
      [
        { anchorType: 'end', relatedAnchorType: 'start', project: { id: 'P3' } },
        { anchorType: 'start', relatedAnchorType: 'end', project: { id: 'P4' } },
      ],
    ),
    ['P1', 'P3'],
  )
  const a = { ...plan('a', [t('A-1', 'started')]), linearProject: 'P1' }
  const b = { ...plan('b', [t('B-1', 'backlog')]), linearProject: 'P9', projectBefore: ['P1', 'unknown'] }
  assert.deepEqual(seenTies(b, [a, b]), [
    { to: 'a', kind: 'needs', from: 'linear', why: 'a dependency between their projects' },
  ])
  assert.deepEqual(
    flowOf(b, [a, b]).waits.map((w) => w.id),
    ['a'],
  )
})
