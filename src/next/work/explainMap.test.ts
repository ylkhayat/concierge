import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Touched } from '../../../server/explain.ts'
import type { Overlay } from '../../../server/explain.ts'
import {
  cardH,
  doneOf,
  groupIdOf,
  groupsOf,
  inputsOf,
  layoutExplain,
  LANE_H,
  MAX_GROUPS,
  partsOf,
  shouldStart,
  whatOf,
  type Laid,
  type PartIn,
  type StepIn,
} from './explainMap.ts'

const on = {
  active: true,
  loaded: true,
  overlay: false,
  state: undefined as string | undefined,
  repo: true,
  asked: false,
}
test('shouldStart: opened, read, nothing explained, nothing running or failed or asked: it starts', () => {
  assert.equal(shouldStart(on), true)
  assert.equal(shouldStart({ ...on, state: 'done' }), true) // (done, yet no explanation to show: the head moved, or it was cleared)
})
test('shouldStart: not while the slide is closed, not read yet, one exists (even out of date), running, queued, failed, asked already, or no code here', () => {
  for (const no of [
    { active: false },
    { loaded: false },
    { overlay: true },
    { state: 'running' },
    { state: 'queued' },
    { state: 'failed' },
    { asked: true },
    { repo: false },
  ])
    assert.equal(shouldStart({ ...on, ...no }), false, JSON.stringify(no))
})
const t = (path: string, change: Touched['change'] = 'modified'): Touched => ({ path, change, after: 'x', why: 'y' })
test('partsOf: each part is in when its data is; progress counts them', () => {
  assert.deepEqual(partsOf(undefined), { users: false, code: false, turns: false })
  const some = partsOf({ business: { headline: 'h', what: '', why: '', who: '', risk: 'low', riskWhy: '' } })
  assert.deepEqual(some, { users: true, code: false, turns: false })
  assert.equal(doneOf(some), 1)
  assert.deepEqual(
    partsOf({
      business: { headline: 'h', what: '', why: '', who: '', risk: 'low', riskWhy: '' },
      touched: [t('a/b.ts')],
      iteration: 1,
    }),
    { users: true, code: true, turns: true },
  )
})
test("groupsOf: by the map's system, else the top folder; biggest first, sized against it; at most six, the rest counted", () => {
  const systems = [
    { id: 'srv', name: 'API', kind: 'service', paths: ['server'], summary: '' },
    { id: 'bill', name: 'Billing', kind: 'service', paths: ['server/billing'], summary: '' },
  ]
  const { groups, more } = groupsOf(
    [t('server/seats.ts'), t('server/billing/a.ts'), t('server/billing/b.ts', 'added'), t('web/x.tsx'), t('README.md')],
    systems,
  )
  assert.deepEqual(
    groups.map((g) => [g.name, g.files.length]),
    [
      ['Billing', 2],
      ['(root)', 1],
      ['API', 1],
      ['web', 1],
    ],
  ) // the longest path wins (billing under server)
  assert.equal(groups[0].weight, 1)
  assert.equal(groups[1].weight, 0.5) // (ties by name)
  assert.equal(groups[0].added, 1)
  assert.equal(groups[0].modified, 1)
  assert.equal(more, 0)
  const many = groupsOf(Array.from({ length: 9 }, (_, i) => t(`d${i}/f.ts`)))
  assert.equal(many.groups.length, MAX_GROUPS)
  assert.equal(many.more, 3)
})
test('groupsOf: nothing touched, nothing drawn', () => {
  assert.deepEqual(groupsOf(undefined), { groups: [], more: 0 })
})

// ---- the map's layout ----
const part = (id: string, files: number): PartIn => ({
  id,
  name: id,
  added: 0,
  modified: files,
  removed: 0,
  share: files / 32,
  files: Array.from({ length: files }, (_, i) => ({
    path: `${id}/f${i}.ts`,
    change: 'modified' as const,
    what: 'a few words',
  })),
})
const steps = (n: number, parts: PartIn[]): StepIn[] =>
  Array.from({ length: n }, (_, i) => ({
    title: `Step ${i}`,
    targets: [0, 1, 2]
      .filter((k) => (i + k) % 2 === 0 || k === 0)
      .map((k) => parts[(i + k) % parts.length])
      .filter((p, k, all) => all.indexOf(p) === k)
      .map((p) => ({ part: p.id, path: p.files[i % p.files.length].path })),
  }))
// the slide's map area at 1440x900, 1920x1080 and 2560x1300, and a small one
const AREAS = [
  { w: 739, h: 532 },
  { w: 1120, h: 700 },
  { w: 1760, h: 930 },
  { w: 640, h: 460 },
]
const SHAPES: [string, PartIn[], number][] = [
  ['29/2/1', [part('a', 29), part('b', 2), part('c', 1)], 5],
  ['six', [9, 6, 4, 3, 2, 1].map((n, i) => part(`p${i}`, n)), 9],
  ['two', [part('a', 5), part('b', 1)], 3],
  ['one', [part('a', 1)], 1],
]
test('layout by content: a card is as tall as what it holds, never by the size of the change', () => {
  for (const area of AREAS) {
    const l = layoutExplain([part('a', 29), part('b', 2), part('c', 1)], undefined, area)
    const [a, b, c] = l.parts
    assert.equal(a.h, cardH(l.n, 29))
    assert.equal(b.h, cardH(l.n, 2))
    assert.equal(c.h, cardH(l.n, 1))
    if (l.n >= 2) {
      assert.ok(c.h < b.h || l.n < 2)
      assert.ok(b.h <= a.h)
    }
    if (l.n > 0) assert.equal(c.more, 0) // (a part with one file is a short card: no "more" row)
    assert.ok(a.more === 29 - a.rows)
  }
})
test('layout: every card, step and the root lie inside the map above the lane; nothing needs a scroll', () => {
  for (const area of AREAS)
    for (const [name, parts, n] of SHAPES) {
      const l = layoutExplain(parts, steps(n, parts), area)
      for (const r of [l.root, ...l.parts, ...l.steps]) {
        assert.ok(r.x >= 0 && r.x + r.w <= l.area.w, `${name} @${area.w}: x ${JSON.stringify(r)}`)
        if (area.w >= 739 || name === 'one')
          assert.ok(r.y >= 0 && r.y + r.h <= l.area.h - LANE_H, `${name} @${area.w}x${area.h}: y ${JSON.stringify(r)}`)
      }
    }
})
test('layout: anchored at the top left, a part shows at most six files, columns are chosen for the most files shown', () => {
  const ps = [part('a', 29), part('b', 2), part('c', 1)]
  for (const area of AREAS) {
    const l = layoutExplain(ps, undefined, area)
    assert.equal(l.root.x, 24)
    assert.equal(l.root.y, l.parts[0].y) // the change stands at the top of the parts, at the left
    assert.ok(l.n <= 6 && l.parts[0].rows <= 6 && l.cols >= 1 && l.cols <= 3)
    assert.ok(l.parts.every((p) => p.w <= 420))
  }
  assert.ok(layoutExplain(ps, undefined, AREAS[2]).n >= layoutExplain(ps, undefined, AREAS[0]).n)
  assert.ok(
    layoutExplain(ps, undefined, AREAS[0]).n >= 1,
    'at 1440 a part shows at least its first file when there are three',
  )
  const wide = layoutExplain(SHAPES[1][1], undefined, AREAS[2]),
    narrow = layoutExplain(SHAPES[1][1], undefined, AREAS[0])
  assert.ok(wide.scale === 1 && narrow.scale === 1) // (never drawn larger than the page: a wide screen gets room, not bigger type)
  assert.ok(wide.cols >= 2 && wide.n >= 2, 'six parts at 2560 use two columns and show files')
})
test('layout: a skeleton is laid out where the three parts will be (nothing moves when they arrive)', () => {
  for (const area of AREAS) {
    const sk = layoutExplain(undefined, undefined, area),
      real = layoutExplain(
        [part('a', 29), part('b', 2), part('c', 1)],
        steps(5, [part('a', 29), part('b', 2), part('c', 1)]),
        area,
      )
    assert.equal(sk.skeleton, true)
    assert.deepEqual(
      sk.parts.map((p) => [p.x, p.y, p.w]),
      real.parts.map((p) => [p.x, p.y, p.w]),
    )
    assert.deepEqual(sk.root, real.root)
    assert.deepEqual(
      sk.steps.map((s) => [s.x, s.y, s.h]),
      real.steps.map((s) => [s.x, s.y, s.h]),
    )
  }
})
test('layout: a skeleton laid out for the parts to come is where the real parts are (the count known from the changed paths)', () => {
  const six = SHAPES[1][1]
  for (const area of AREAS) {
    const sk = layoutExplain(undefined, undefined, area, 6),
      real = layoutExplain(six, steps(9, six), area)
    assert.deepEqual(
      sk.parts.map((p) => [p.x, p.y, p.w]),
      real.parts.map((p) => [p.x, p.y, p.w]),
    )
  }
})
type Seg = { x1: number; y1: number; x2: number; y2: number }
const segsOf = (pts: [number, number][]): Seg[] =>
  pts.slice(1).map((q, i) => ({
    x1: Math.min(pts[i][0], q[0]),
    y1: Math.min(pts[i][1], q[1]),
    x2: Math.max(pts[i][0], q[0]),
    y2: Math.max(pts[i][1], q[1]),
  }))
const hits = (s: Seg, r: { x: number; y: number; w: number; h: number }) =>
  s.x2 > r.x + 1 && s.x1 < r.x + r.w - 1 && s.y2 > r.y + 1 && s.y1 < r.y + r.h - 1
test('connectors: right-angled, cross no card, no step row and not the change, and each ends on the edge of its own card', () => {
  for (const area of AREAS)
    for (const [name, parts, n] of SHAPES) {
      const l: Laid = layoutExplain(parts, steps(n, parts), area)
      const wide = (r: { x: number; y: number; w: number; h: number }) => ({
        x: r.x - 8,
        y: r.y - 8,
        w: r.w + 16,
        h: r.h + 16,
      })
      assert.ok(l.wires.length >= 1)
      for (const w of l.wires) {
        const segs = segsOf(w.pts)
        for (const [i, s] of segs.entries()) {
          assert.ok(s.x1 === s.x2 || s.y1 === s.y2, `${name}: ${w.id} is not right-angled`)
          const own = l.parts.find((p) => p.id === w.part)!
          for (const r of [l.root, ...l.parts, ...l.steps])
            assert.ok(
              !hits(s, r),
              `${name} @${area.w}: ${w.id} segment ${i} crosses ${'name' in r ? (r as { name: string }).name : 'title' in r ? (r as { title: string }).title : 'the change'}`,
            )
          if (i > 0 && i < segs.length - 1)
            for (const r of [l.root, ...l.parts, ...l.steps])
              assert.ok(
                !hits(s, wide(r)),
                `${name} @${area.w}: ${w.id} segment ${i} runs within 8px of a card (it must keep to the middle of a gutter)`,
              )
          void own
        }
        const end = w.pts.at(-1)!,
          own = l.parts.find((p) => p.id === w.part)!
        assert.ok(w.kind === 'root' ? end[0] === own.x : end[0] === own.x + own.w, `${w.id} ends on its card's edge`)
        assert.ok(end[1] >= own.y && end[1] <= own.y + own.h, `${w.id} ends level with its card`)
      }
    }
})
test('whatOf: the start of the sentence, a few words', () => {
  assert.equal(
    whatOf('A seat can be paused: pausedAt is written and the member is signed out everywhere.'),
    'A seat can be paused',
  )
  assert.equal(
    whatOf('The invoice counts seats whose pausedAt is empty or after the cycle began.'),
    'The invoice counts seats whose pausedAt is empty or',
  )
  assert.equal(whatOf(undefined), '')
})
test('inputsOf: a step is about the part (and file) of each path it names, at most three, once each', () => {
  const systems = [
    { id: 'srv', name: 'API', kind: 'service', paths: ['server'], summary: '' },
    { id: 'web', name: 'Web', kind: 'app', paths: ['web'], summary: '' },
  ]
  assert.equal(groupIdOf('server/a.ts', systems), 'srv')
  assert.equal(groupIdOf('README.md', systems), '(root)')
  const o = {
    touched: [t('server/a.ts'), t('server/b.ts'), t('web/x.tsx')],
    tour: {
      steps: [
        { title: 'one', kind: 'core', paths: ['server/a.ts', 'server/b.ts', 'web/x.tsx'] },
        { title: 'two', kind: 'tests', paths: ['elsewhere/q.ts'] },
      ],
      outOfScope: [],
    },
  } as unknown as Overlay
  const r = inputsOf(o, { signature: '', actors: [], systems, edges: [] })
  assert.deepEqual(r.steps![0].targets, [
    { part: 'srv', path: 'server/a.ts' },
    { part: 'web', path: 'web/x.tsx' },
  ])
  assert.deepEqual(r.steps![1].targets, []) // a path in no part: no connector
  assert.deepEqual(
    r.parts!.map((p) => [p.id, p.files.length, +p.share.toFixed(2)]),
    [
      ['srv', 2, 0.67],
      ['web', 1, 0.33],
    ],
  )
  assert.deepEqual(inputsOf(undefined, undefined), { steps: undefined, more: 0 })
})
