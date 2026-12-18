import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DIGEST,
  PARTS,
  SHARE,
  assemble,
  chooseTier,
  digestOf,
  isLarge,
  partSchema,
  validPart,
  type Part,
  type Row,
} from './explainParts.ts'
import type { Overlay } from './explain.ts'

const FULL = {
  type: 'object',
  required: ['nodes', 'overlay'],
  properties: {
    skeleton: { type: 'object' },
    nodes: { type: 'array' },
    overlay: {
      type: 'object',
      required: ['business', 'touched', 'impact', 'flows', 'tour', 'levels', 'cards'],
      properties: Object.fromEntries(
        ['business', 'touched', 'impact', 'flows', 'tour', 'levels', 'cards'].map((k) => [k, { k }]),
      ),
    },
  },
}

test('the parts are the one schema cut in three: every field once, none lost', () => {
  const fields = PARTS.flatMap((p) => Object.keys(partSchema(FULL, p).properties.overlay.properties)).sort()
  assert.deepEqual(fields, Object.keys(FULL.properties.overlay.properties).sort())
  assert.deepEqual(partSchema(FULL, 'tour').required, ['overlay'])
  assert.deepEqual(partSchema(FULL, 'tour').properties.overlay.required, ['business', 'tour'])
  assert.deepEqual(partSchema(FULL, 'detail').required, ['nodes', 'overlay'])
  assert.deepEqual(Object.keys(partSchema(FULL, 'detail').properties).sort(), ['nodes', 'overlay', 'skeleton'])
  assert.equal(partSchema(FULL, 'tour').properties.overlay.properties.tour, FULL.properties.overlay.properties.tour)
  // the parts share the one explain budget
  assert.ok(Math.abs(Object.values(SHARE).reduce((a, b) => a + b, 0) - 1) < 1e-9)
})

test('tier: auto keeps the large model for the voice, the small one for tiny tours and modest detail; a knob forces it', () => {
  const tiny = { files: 2, lines: 40 }
  const modest = { files: 8, lines: 300 }
  const big = { files: 60, lines: 4000 }
  assert.equal(chooseTier('tour', 'auto', tiny), 'small')
  assert.equal(chooseTier('tour', undefined, modest), 'large')
  assert.equal(chooseTier('detail', undefined, modest), 'small')
  assert.equal(chooseTier('detail', 'auto', big), 'large')
  assert.equal(chooseTier('levels', 'auto', tiny), 'large')
  assert.equal(chooseTier('tour', 'auto', undefined), 'large') // not measured: large
  assert.equal(chooseTier('levels', 'small', big), 'small')
  assert.equal(chooseTier('tour', 'large', tiny), 'large')
})

const tour = (paths: string[], extra = {}) => ({
  overlay: {
    business: { headline: 'h', what: 'w' },
    tour: {
      story: { push: 'p', solution: 's' },
      overview: { what: 'x', why: 'y', who: 'z' },
      steps: [{ title: 'one', paths }],
      outOfScope: [],
      ...extra,
    },
  },
})
test('validation: a small model answer must be whole, a large one only well formed', () => {
  const changed = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']
  assert.equal(validPart('tour', tour(changed), changed, true), true)
  assert.equal(validPart('tour', tour(['a.ts']), changed, true), false) // left four files out
  assert.equal(validPart('tour', tour(['a.ts']), changed, false), true) // the large model is not held to it
  assert.equal(validPart('tour', tour([...changed, 'ghost.ts']), changed, true), false) // a file that is not in the change
  assert.equal(validPart('tour', tour(changed, { steps: [] }), changed, false), false)
  assert.equal(validPart('tour', { overlay: {} }, changed, false), false)
  assert.equal(validPart('detail', { nodes: [], overlay: { touched: [], impact: [], flows: [] } }, [], true), true)
  assert.equal(validPart('detail', { overlay: { touched: [] } }, [], false), false)
  assert.equal(validPart('levels', { overlay: { levels: { nodes: [] } } }, [], false), false)
  assert.equal(validPart('levels', { overlay: { levels: { nodes: [{ id: 'a' }] } } }, [], false), true)
})

test('digest: bounded, deterministic, the biggest real files first, noise left out', () => {
  const rows: Row[] = Array.from({ length: 300 }, (_, i) => ({ path: `src/f${i}.ts`, add: i, del: 1 }))
  rows.push({ path: 'pnpm-lock.yaml', add: 99999, del: 0 }, { path: 'logo.png', add: 0, del: 0, binary: true })
  const hunks = Object.fromEntries(
    rows.map((r) => [r.path, `diff --git a/${r.path}\nindex 1..2\n--- a\n+++ b\n${'+line of code\n'.repeat(500)}`]),
  )
  const d = digestOf(rows, hunks)
  assert.equal(d, digestOf([...rows].reverse(), hunks)) // the same whatever order git gave
  assert.ok(d.length <= DIGEST.chars)
  assert.match(d.split('\n')[0], /^302 files, /)
  assert.ok(d.split('\n').filter((l) => l.startsWith('### ')).length <= DIGEST.hunks)
  assert.ok(!d.includes('### pnpm-lock.yaml')) // a lockfile's hunks are never the key ones
  assert.ok(!/^(?:\+\+\+|---) /m.test(d)) // diff headers are dropped
  assert.match(d, /and \d+ smaller files/)
  assert.equal(isLarge({ files: 3, lines: 40 }), false)
  assert.equal(isLarge({ files: 30, lines: 40 }), true)
  assert.equal(isLarge({ files: 3, lines: 900 }), true)
})

// --- the parts, merged as they land ---
const start = (over: Partial<Overlay> = {}) =>
  ({
    iteration: 1,
    headSha: 'h',
    baseSha: 'b',
    createdAt: 'n',
    costUsd: 0,
    touched: [{ path: 'kept.ts' }],
    impact: [],
    flows: [],
    facts: {},
    ...over,
  }) as unknown as Overlay
const PIECES = {
  tour: { overlay: { business: { headline: 'H' }, tour: { steps: [], outOfScope: [] } } },
  detail: {
    overlay: {
      touched: [{ path: 'a.ts', change: 'modified', after: 'x', why: 'y' }, { path: 'gone.ts' }],
      impact: [{ path: 'i', reason: 'r' }],
      flows: [],
    },
  },
  levels: { overlay: { levels: { nodes: [{ id: 'n', level: 4 }] }, cards: { problem: 'p' } } },
} as any
const fakeLevels = (raw: any, o: Overlay) =>
  ({ v: 3, nodes: [...raw.nodes, ...o.touched.map((t) => ({ id: t.path }))], links: [] }) as any

function perms<T>(xs: T[]): T[][] {
  return xs.length < 2
    ? [xs]
    : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]))
}

test('parts landing in any order give the same explanation, written only once the tour is there', () => {
  let want: string | undefined
  for (const order of perms<Part>(['tour', 'detail', 'levels'])) {
    const writes: Overlay[] = []
    const a = assemble(start(), [...PARTS], new Set(['a.ts', 'kept.ts']), { write: (o) => writes.push(o) }, fakeLevels)
    for (const p of order) a.land(p, PIECES[p], 0.1)
    const got = JSON.stringify(Object.entries(a.overlay).sort(([x], [y]) => x.localeCompare(y)))
    want ??= got
    assert.equal(got, want, order.join())
    assert.equal(a.overlay.pending, undefined)
    assert.deepEqual(
      a.overlay.touched.map((t) => t.path),
      ['kept.ts', 'a.ts'],
    ) // not what is not in the change
    assert.deepEqual(
      a.overlay.levels!.nodes.map((n: any) => n.id),
      ['n', 'kept.ts', 'a.ts'],
    ) // drawn after the detail
    assert.equal(Math.round(a.overlay.costUsd * 10), 3)
    // nothing is written before the tour
    assert.ok(writes.every((w) => w.tour))
    assert.equal(writes.length, 3 - order.indexOf('tour'))
  }
})

test('the tour alone is written at once, saying what is still to come', () => {
  const writes: Overlay[] = []
  const landed: string[] = []
  const a = assemble(
    start(),
    [...PARTS],
    new Set(),
    { write: (o) => writes.push(o), landed: (p, ok) => landed.push(`${p}:${ok}`) },
    fakeLevels,
  )
  a.land('tour', PIECES.tour)
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].pending, ['detail', 'levels'])
  assert.deepEqual(landed, ['tour:true'])
})

test('one part failing leaves the others, and is named for a retry', () => {
  const writes: Overlay[] = []
  const a = assemble(start(), [...PARTS], new Set(['a.ts']), { write: (o) => writes.push(o) }, fakeLevels)
  a.land('tour', PIECES.tour)
  a.fail('detail', 'boom')
  a.land('levels', PIECES.levels) // the detail failed: the levels draw from what is known
  assert.deepEqual(a.overlay.pending, ['detail'])
  assert.deepEqual(
    a.overlay.levels!.nodes.map((n: any) => n.id),
    ['n', 'kept.ts'],
  )
  assert.equal(a.overlay.tour!.steps.length, 0)
  assert.ok(a.overlay.business)
  assert.deepEqual([...a.failed.keys()], ['detail'])
  // a levels failure: the fallback may still land them
  const b = assemble(start(), [...PARTS], new Set(), { write: () => {} }, fakeLevels)
  b.land('tour', PIECES.tour)
  b.land('detail', PIECES.detail)
  b.fail('levels', 'cut off')
  assert.deepEqual(b.overlay.pending, ['levels'])
  b.setLevels({ v: 3, nodes: [], links: [] } as any, 0.05)
  assert.equal(b.overlay.pending, undefined)
})

test('a retry runs only what is pending, on the explanation that is there', () => {
  const had = start({ business: { headline: 'H' } as any, tour: PIECES.tour.overlay.tour, pending: ['levels'] })
  const writes: Overlay[] = []
  const a = assemble(had, ['levels'], new Set(), { write: (o) => writes.push(o) }, fakeLevels)
  a.land('levels', PIECES.levels)
  assert.equal(writes.length, 1) // visible straight away: the tour was already there
  assert.equal(writes[0].pending, undefined)
  assert.ok(writes[0].levels)
})
