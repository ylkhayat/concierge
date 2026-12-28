import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutMap, MAP_MAX, MAP_MAX_ZOOM, shiftPath } from './mapLayout.ts'
import {
  attach,
  holdsOf,
  mapNodes,
  mapOf,
  provedOf,
  resolveKey,
  rollUp,
  termOf,
  tileOf,
  slug,
  wasDomain,
  type Term,
} from './mindmap.ts'
import { PAD, tagPlace, treeOf, VIS_W } from './whiteboard.ts'

const intent = {
  status: 's',
  problem: 'Admins removed members on leave to stop paying, and lost their history.',
  chosen: { label: 'A paused state on the seat', why: 'It keeps everything.' },
  setAside: [{ label: 'A cheaper read-only seat', why: 'Needs finance.' }],
  watch: ['Invoices may differ by a cent.'],
  sources: [],
  open: ['Does a paused seat count toward the minimum?'],
}
const understanding = {
  status: 's',
  before: 'Removing was the only way to stop paying.',
  check: 'Proration on resume, to the cent.',
  changed: 'Resume prorates by days.',
  edges: ['1 → 3: the pause feeds the invoice'],
  points: [
    { text: 'An admin pauses a seat.', label: 'Pause on the row', file: 'web/members/MemberRow.tsx', lines: '40-58' },
    { text: 'Pausing writes pausedAt.', file: 'server/seats.ts', lines: '44-60' },
    { text: 'The invoice counts active seats.', file: 'server/billing/invoice.ts', lines: '88-104' },
  ],
}
const domain = {
  headSha: 'x',
  at: '',
  costUsd: 0,
  headline: 'h',
  outcome: "Teams keep a member's history",
  contexts: [
    { name: 'Seats', meaning: 'm', touched: true },
    { name: 'Billing', meaning: 'm', touched: true },
  ],
  entities: [
    { name: 'Seat', context: 'Seats', change: 'changed', meaning: 'm' },
    { name: 'Invoice', context: 'Billing', change: 'changed', meaning: 'm' },
  ],
  rules: [
    { rule: 'A paused seat is not billed', change: 'added' },
    { rule: 'An owner cannot be paused', change: 'added' },
  ],
  journey: [{ actor: 'Admin', step: 'Pauses a member', change: 'added' }],
  events: [{ name: 'Seat paused', when: 'on pause' }],
  screens: [],
  glossary: [],
  questions: [],
}
/** A Solution of many unlike parts (groups of groups, a chain, plain lists): what the layout must hold beside its own
 *  three. Its words come from the record of the domain below. */
const line = (s: string) => s
const CHANGE: Record<string, Term['change']> = { added: 'new', changed: 'changed', removed: 'removed', same: 'same' }
const T = (key: string, term: string, kind: Term['kind'], o: Partial<Term> = {}): Term => ({
  key,
  term,
  kind,
  parts: [],
  links: [],
  ...o,
})
function manyParts(d: typeof domain): Term[] {
  const used = new Set<number>()
  const ruleOf = (name: string) =>
    d.rules.flatMap((r, k) =>
      !used.has(k) &&
      new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/s$/, '')}`, 'i').test(r.rule)
        ? (used.add(k), [{ r, k }])
        : [],
    )
  const ctxs = d.contexts
    .filter((c) => c.touched || d.entities.some((e) => e.context === c.name))
    .slice(0, 6)
    .map((c) => {
      const key = `solution/${slug(c.name)}`
      const ents = d.entities
        .filter((e) => e.context === c.name)
        .slice(0, 8)
        .map((e) => {
          const ek = `${key}/${slug(e.name)}`
          return T(ek, termOf(e.name, 3), 'entity', {
            change: CHANGE[e.change],
            does: line(e.meaning),
            parts: ruleOf(e.name)
              .slice(0, 4)
              .map(({ r, k }) =>
                T(`${ek}/rule-${k}`, termOf(r.rule) || 'A rule', 'rule', {
                  change: CHANGE[r.change],
                  does: line(r.rule),
                }),
              ),
          })
        })
      return T(key, termOf(c.name, 3), 'context', {
        does: line(c.meaning),
        parts: ents,
        change: c.touched ? 'changed' : 'same',
      })
    })
  const rest = d.rules.map((r, k) => ({ r, k })).filter(({ k }) => !used.has(k))
  const journey = d.journey.slice(0, 8).map((j, k) =>
    T(`solution/journey/${k}`, termOf(j.step) || `Step ${k + 1}`, 'step', {
      given: line(j.actor),
      does: line(j.step),
      change: CHANGE[j.change],
    }),
  )
  return [
    ...ctxs,
    ...(rest.length
      ? [
          T('solution/rules', 'Rules', 'rule', {
            parts: rest.slice(0, 8).map(({ r, k }) =>
              T(`solution/rules/${k}`, termOf(r.rule) || 'A rule', 'rule', {
                change: CHANGE[r.change],
                does: line(r.rule),
              }),
            ),
          }),
        ]
      : []),
    ...(journey.length
      ? [T('solution/journey', 'Journey', 'actor', { given: line(d.journey[0]?.actor), parts: journey, flow: 'chain' })]
      : []),
    ...(d.events.length
      ? [
          T('solution/events', 'Events', 'event', {
            parts: d.events.slice(0, 6).map((e, k) =>
              T(`solution/events/${k}`, termOf(e.name, 3), 'event', {
                does: line(e.when),
                given: line(e.when),
                gives: line(e.name),
              }),
            ),
          }),
        ]
      : []),
  ]
}
const keys = (t: Term): string[] => [t.key, ...t.parts.flatMap(keys)]
const tech = mapOf({
  title: 'feat(billing): pause a seat',
  intent: intent as never,
  understanding: understanding as never,
  checks: [{ name: 'lint', tone: 'fail' }],
})
const holding = (d: typeof domain): Term => ({
  ...tech,
  parts: tech.parts.map((p) => (p.key === 'solution' ? { ...p, flow: undefined, parts: manyParts(d) } : p)),
})
const biz = holding(domain)

test('the work as one Term: Problem, Solution, Outcome are its parts, with the input, the steps and the output in the Solution', () => {
  assert.deepEqual(
    tech.parts.map((p) => p.key),
    ['problem', 'solution', 'outcome'],
  )
  assert.equal(tech.term, 'A paused state on the seat') // the approach, whole
  assert.equal(tech.parts[1].term, 'Solution')
  assert.deepEqual(
    tech.parts[1].parts.map((p) => p.key),
    ['solution/given', 'solution/process', 'solution/gives'],
  )
  assert.deepEqual(
    keys(tech).filter((k) => /^solution\/process\/\d+$/.test(k)),
    ['solution/process/0', 'solution/process/1', 'solution/process/2'],
  )
  assert.equal(tech.parts[1].parts[1].parts[0].term, 'Pause on the row')
  assert.deepEqual(tech.parts[1].parts[1].parts[0].links, [{ to: 'solution/process/2', label: 'the pause feeds' }])
  assert.ok(keys(tech).includes('solution/gives/check/lint'))
})

test('anything missing: fewer parts, one quiet "not written yet" with its action, never a crash', () => {
  const go = () => {}
  const none = mapOf({ title: 'fix: x', write: { label: 'Write it', go } })
  assert.deepEqual(
    none.parts[1].parts.map((p) => [p.key, p.kind]),
    [['solution/missing', 'missing']],
  )
  assert.equal(none.parts[1].parts[0].act?.go, go)
  assert.deepEqual(none.parts[0].parts, [])
  assert.deepEqual(none.parts[2].parts, [])
  assert.equal(mapOf({ title: '' }).parts[1].parts[0].key, 'solution/missing')
  assert.equal(termOf('Round after summing, not per line'), 'Round after summing')
  // whole words, never cut at punctuation; a quoted "x / y" keeps its first choice
  assert.equal(termOf("A 'can't prepare / nothing to add' answer is accepted"), "A 'can't prepare' answer")
  assert.equal(termOf('Exports / imports run nightly'), 'Exports')
  assert.equal(termOf("The 'paused until' date shows"), "The 'paused until' date")
  assert.equal(termOf("A 'very long quoted phrase here' wins"), "A 'very long quoted'")
})

test('a concern goes to the most specific term that owns it, and up when unsure', () => {
  const c = (path?: string, line?: number, said = 'Why?') => ({ path, line, said })
  assert.equal(attach(c('server/seats.ts', 50), tech), 'solution/process/1') // the step proved in that file, at its line
  assert.equal(attach(c('server/seats.ts', 999), tech), 'solution/process/1') // its file's step
  assert.equal(attach(c('server/billing/prorate.ts', 3), tech), 'solution/process/2') // its folder's step
  assert.equal(attach(c('docs/readme.md', 3), tech), 'solution/process') // nothing near: Process
  assert.equal(attach(c(undefined), tech), 'solution') // on the PR as a whole
  assert.equal(attach(c(undefined, undefined, 'Is this in the scope of the ticket?'), tech), 'problem')
  assert.equal(attach(c('x.ts', 1), mapOf({ title: 't' })), 'solution') // no steps: the Solution
})

test('old keys and keys the map no longer has resolve by their longest existing prefix', () => {
  const ks = new Set(keys(tech))
  assert.equal(resolveKey('change', ks), 'solution')
  assert.equal(resolveKey('checks', ks), 'solution/gives/check')
  assert.equal(resolveKey('review', ks), 'work')
  assert.equal(resolveKey('questions', ks), 'problem') // (its questions are its parts)
  assert.equal(resolveKey('q:intent:0', ks), 'problem')
  assert.equal(resolveKey('solution/process/7', ks), 'solution/process')
  assert.equal(resolveKey('solution/process/1', ks), 'solution/process/1')
  assert.equal(resolveKey('nowhere', ks), undefined)
})

test('unsettled concerns roll up through every ancestor (three depths)', () => {
  const c = (key: string, state: string) => ({ key, state, said: '', words: '', updates: [] }) as never
  const red = rollUp(
    tech,
    new Map([
      ['solution/process/1', [c('a', 'open'), c('b', 'resolved')]],
      ['solution/process', [c('c', 'reopened')]],
      ['problem', [c('d', 'answered')]],
    ]),
  )
  assert.equal(red.get('solution/process/1'), 1)
  assert.equal(red.get('solution/process'), 2)
  assert.equal(red.get('solution'), 2)
  assert.equal(red.get('work'), 2)
  assert.equal(red.get('problem'), 0)
})

const concerns = Array.from({ length: 24 }, (_, i) => ({
  key: `thread:${i}`,
  path: ['server/seats.ts', 'server/billing/invoice.ts', undefined][i % 3],
  line: 50,
  said: 'x',
  words: `Concern ${i}`,
  state: i % 4 ? 'open' : 'resolved',
  updates: [],
})) as never[]
const laidOf = (root: Term, view: { focus?: string; open?: string[] }, area: { w: number; h: number }) => {
  const t = treeOf(mapNodes(root, concerns).nodes)
  return layoutMap(t, { focus: view.focus, open: new Set(view.open ?? []), closed: new Set() }, area)
}

test('the layout: nothing over anything, nothing off the board, at every room, open or closed', () => {
  for (const area of [
    { w: 470, h: 380 },
    { w: 860, h: 560 },
    { w: 300, h: 600 },
  ])
    for (const view of [{}, { open: ['solution'] }, { focus: 'solution', open: ['solution/process'] }]) {
      const laid = laidOf(tech, view, area)
      const solid = laid.items.filter((i) => i.type !== 'region' && i.type !== 'text')
      for (const b of laid.items)
        assert.ok(
          b.x >= 0 && b.y >= 0 && b.x + b.w <= area.w + 0.5 && b.y + b.h <= area.h + 0.5,
          `${JSON.stringify(view)} @${area.w}: ${b.id} off the board`,
        )
      for (const a of solid)
        for (const b of solid)
          if (a !== b)
            assert.ok(
              a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5,
              `${JSON.stringify(view)} @${area.w}: ${a.id} over ${b.id}`,
            )
      for (const b of solid) assert.ok(b.h >= (b.type === 'more' ? 24 : 28), `${b.id} too small to read`)
    }
})

test('other parts re-lay the Solution only; opening a part keeps its siblings in order', () => {
  const area = { w: 1400, h: 700 }
  const a = laidOf(tech, {}, area),
    b = laidOf(biz, {}, area)
  // (they keep their size and line; the three are centred together, so they may slide sideways as one)
  for (const k of ['problem', 'outcome'])
    assert.deepEqual(
      { y: a.rectOf(k)!.y, w: a.rectOf(k)!.w, h: a.rectOf(k)!.h },
      { y: b.rectOf(k)!.y, w: b.rectOf(k)!.w, h: b.rectOf(k)!.h },
      k,
    )
  const o = laidOf(tech, { open: ['solution'] }, area),
    xs = ['problem', 'solution', 'outcome'].map((k) => o.rectOf(k)!.x)
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2], 'Problem, Solution, Outcome left to right')
  const p = laidOf(tech, { focus: 'solution', open: ['solution/process'] }, area),
    ys = ['solution/given', 'solution/gives'].map((k) => p.rectOf(k)!)
  assert.ok(
    ys[0].x < p.rectOf('solution/process')!.x && ys[1].x > p.rectOf('solution/process')!.x,
    'Input left of the open Process, Output right of it',
  )
})

test('every unsettled thread is one card, always on the board, where it is not changing as parts open and close', () => {
  const area = { w: 1400, h: 760 }
  const views = [
    {},
    { open: ['solution'] },
    { focus: 'solution', open: ['solution/process'] },
    { focus: 'solution/process', open: ['solution/process/1'] },
  ]
  const places = views.map((v) => laidOf(tech, v, area))
  const live = (concerns as { key: string; state: string }[]).filter((c) => c.state !== 'resolved').map((c) => c.key)
  for (const l of places) {
    const cards = l.items.filter((i) => i.type === 'card').map((i) => i.node)
    assert.equal(new Set(cards).size, cards.length, 'one card per thread')
    assert.ok(
      cards.every((k) => live.includes(k!)),
      'only unsettled threads as cards',
    )
    assert.ok(cards.length >= Math.min(live.length, 10))
    assert.ok(
      l.items.some((i) => i.node === 'settled'),
      'the settled ones: one box',
    )
  }
  for (const k of live) {
    const r = places
      .map((l) => l.items.find((i) => i.node === k))
      .filter(Boolean)
      .map((i) => `${i!.x},${i!.y}`)
    assert.ok(new Set(r).size <= 1, `${k} moved`)
  }
})

test("a card's pointer goes to the longest visible prefix of what owns it", () => {
  const area = { w: 1400, h: 1100 }
  const at = (v: { focus?: string; open?: string[] }, thread: string) => {
    const l = laidOf(tech, v, area),
      w = l.wires.find((x) => x.id === `wire:${thread}`)!
    // where the path ends (M x y, then H x / V y / L x y / C … x y)
    const end = [0, 0]
    for (const m of w.d.matchAll(/([MHVLC])([^MHVLC]*)/g)) {
      const n = m[2].trim().split(/[ ,]+/).map(Number)
      if (m[1] === 'H') end[0] = n[0]
      else if (m[1] === 'V') end[1] = n[0]
      else {
        end[0] = n.at(-2)!
        end[1] = n.at(-1)!
      }
    }
    const hit = l.items.filter(
      (i) =>
        i.node &&
        i.type !== 'card' &&
        end[0] >= i.x - 3 &&
        end[0] <= i.x + i.w + 3 &&
        end[1] >= i.y - 3 &&
        end[1] <= i.y + i.h + 3,
    )
    return hit.map((i) => i.node!).sort((a, b) => b.length - a.length)[0]
  }
  // thread:3 is on server/seats.ts: step 2's file
  assert.equal(at({}, 'thread:3'), 'solution/process/1') // at rest: the step box (its file is inside, closed)
  assert.equal(at({ focus: 'solution/process', open: ['solution/process/1'] }, 'thread:3'), 'solution/process/1') // its step opened: the file
  assert.equal(at({ focus: 'solution/process', open: ['solution/process/0'] }, 'thread:3'), 'solution/process/1') // a sibling opened: the step, dimmed
  // thread:2 is on the PR as a whole: the Solution, at every depth it is drawn
  assert.equal(at({}, 'thread:2'), 'solution')
})

test('no thread pointer crosses a box: right angles along the gap, then into its own box', () => {
  // (the board's width at 2560, 1920 and 1440, and small; at rest, Solution open, a step opened among its siblings at two depths)
  for (const area of [
    { w: 1400, h: 900 },
    { w: 1330, h: 760 },
    { w: 810, h: 440 },
    { w: 484, h: 320 },
    { w: 640, h: 560 },
  ])
    for (const v of [
      {},
      { open: ['solution'] },
      { focus: 'solution/process', open: ['solution/process/1'] },
      { open: ['solution', 'solution/process', 'solution/process/1'] },
    ]) {
      const l = laidOf(tech, v, area)
      const boxes = l.items.filter((i) => i.type === 'line' || i.type === 'card' || i.type === 'more')
      for (const w of l.wires.filter((x) => x.kind === 'red')) {
        const pts: number[][] = []
        let p = [0, 0]
        for (const m of w.d.matchAll(/([MHV])([^MHV]*)/g)) {
          const n = m[2].trim().split(/[ ,]+/).map(Number)
          p = m[1] === 'H' ? [n[0], p[1]] : m[1] === 'V' ? [p[0], n[0]] : [n[0], n[1]]
          pts.push(p)
        }
        const own = l.rectOf(w.id.slice(5).replace(/^wire:/, '')) // (the card itself)
        for (let i = 1; i < pts.length - 1; i++) {
          // (the last segment enters its own box)
          const [a, b] = [pts[i - 1], pts[i]]
          for (const r of boxes) {
            if (r === own) continue
            const x1 = Math.min(a[0], b[0]),
              x2 = Math.max(a[0], b[0]),
              y1 = Math.min(a[1], b[1]),
              y2 = Math.max(a[1], b[1])
            assert.ok(
              !(x2 > r.x + 1 && x1 < r.x + r.w - 1 && y2 > r.y + 1 && y1 < r.y + r.h - 1),
              `${JSON.stringify(v)} @${area.w}: ${w.id} crosses ${r.id}`,
            )
          }
        }
      }
    }
})

test('a thread that went back and forth is still one card, its rounds inside it', () => {
  const c = {
    key: 'thread:x',
    path: 'server/seats.ts',
    line: 50,
    said: 'x',
    words: 'Keep one skip',
    state: 'reopened',
    updates: [{ kind: 'asked' }, { kind: 'marked' }, { kind: 'reviewer' }, { kind: 'replied' }],
  } as never
  const ns = mapNodes(tech, [c]).nodes.filter((n) => n.key === 'thread:x')
  assert.equal(ns.length, 1)
  assert.deepEqual(
    ns[0].log?.map((u) => u.kind),
    ['asked', 'marked', 'reviewer', 'replied'],
  )
})

test('the ways forward hang under the Outcome, the stack as a chain under the root', () => {
  const m = mapOf({
    title: 'fix: x',
    intent: intent as never,
    understanding: understanding as never,
    forward: [
      { title: 'Keep the flag', recommended: true, steps: ['Decide on the flag', 'Update the tests'] },
      { title: 'Ship without the flag', steps: ['Remove the flag'] },
    ],
    stack: [
      { number: 1, title: 'feat: base', here: false },
      { number: 2, title: 'fix: this', here: true },
    ],
  })
  assert.deepEqual(
    m.parts.map((p) => p.key),
    ['problem', 'solution', 'outcome', 'stack'],
  )
  const next = m.parts[2].parts.find((p) => p.key === 'outcome/next')!
  assert.deepEqual(
    next.parts.map((p) => [p.term, p.change, p.parts.length]),
    [
      ['Keep the flag', 'new', 2],
      ['Ship without the flag', undefined, 1],
    ],
  )
  assert.deepEqual(
    m.parts[3].parts.map((p) => [p.key, p.change]),
    [
      ['stack/1', undefined],
      ['stack/2', 'changed'],
    ],
  )
  // shown in the Next panel: the Outcome keeps one closed box that points there, the ways are not drawn twice
  const one = mapOf({
    title: 'fix: x',
    forwardPanel: true,
    forward: [
      { title: 'Keep the flag', steps: ['a'] },
      { title: 'Ship', steps: ['b'] },
    ],
  }).parts[2].parts.find((p) => p.key === 'outcome/next')!
  assert.deepEqual([one.term, one.parts.length], ['2 ways forward', 0])
  assert.equal(mapOf({ title: 'x', stack: [{ number: 1, title: 'a', here: true }] }).parts.length, 3) // alone: no stack
})

test('an opened box among its siblings: none squeezed below its icon and two whole words; its lines whole, wrapped', () => {
  for (const area of [
    { w: 1330, h: 760 },
    { w: 810, h: 440 },
    { w: 484, h: 320 },
  ])
    for (const v of [
      { focus: 'solution/process', open: ['solution/process/1'] },
      { open: ['solution', 'solution/process', 'solution/process/1'] },
    ]) {
      const l = laidOf(tech, v, area)
      for (const i of l.items.filter((x) => x.type === 'line' && x.node?.startsWith('solution/process/')))
        assert.ok(i.w >= 110, `${JSON.stringify(v)} @${area.w}: ${i.node} is ${Math.round(i.w)}px`)
      for (const e of l.items.filter((x) => x.type === 'text')) assert.ok(e.h >= 18 && e.h % 18 === 0 && e.h <= 54)
    }
})

test('a column of one or two boxes beside a chain keeps their names, or the row is stacked', () => {
  const open = ['solution', 'solution/given', 'solution/process', 'solution/gives']
  let sideBySide = 0
  for (let w = 480; w <= 2000; w += 20) {
    const l = laidOf(tech, { open }, { w, h: 900 })
    const boxes = l.items.filter((x) => x.type === 'line' && /^solution\/(given|gives)\/[^/]+$/.test(x.node ?? ''))
    assert.ok(boxes.length, `@${w}: the columns are drawn`)
    for (const i of boxes) assert.ok(i.w >= 110, `@${w}: ${i.node} is ${Math.round(i.w)}px`)
    const y = (k: string) => l.items.find((x) => x.type === 'region' && x.node === k)?.y
    if (y('solution/given') === y('solution/process')) sideBySide++
  }
  assert.ok(sideBySide > 0, 'the row is still a row where there is room')
})

// --- r32: what a card says by its kind, the lane never only a title, ------------------------------------------------

const find = (t: Term, k: string): Term => (t.key === k ? t : t.parts.map((p) => find(p, k)).find(Boolean)!)
test('a card says what its kind says: steps run, trigger → follow, most changed parts, one sentence', () => {
  const journey = find(biz, 'solution/journey')
  assert.deepEqual(tileOf(journey), { steps: ['Pauses a member'] })
  const long = {
    ...journey,
    parts: Array.from({ length: 6 }, (_, i) => ({ ...journey.parts[0], key: `j${i}`, term: `Step ${i + 1}` })),
  }
  assert.deepEqual(tileOf(long), { steps: ['Step 1', 'Step 2', 'Step 3'], more: 3 }) // first 3, then "+3"
  assert.deepEqual(tileOf({ ...long, parts: long.parts.slice(0, 4) }), {
    steps: ['Step 1', 'Step 2', 'Step 3', 'Step 4'],
  }) // four whole
  assert.deepEqual(tileOf(find(biz, 'solution/events/0')), { flow: ['on pause', 'Seat paused'] })
  const seats = find(biz, 'solution/seats'),
    rules = find(biz, 'solution/rules')
  assert.deepEqual(tileOf(seats).chips, [{ term: 'Seat', change: 'changed' }])
  assert.equal(tileOf(seats).does, 'm')
  // the most changed first (new, changed, removed, same), kept in their order, at most three, the rest counted
  const many = {
    ...rules,
    parts: ['same', 'added', 'same', 'changed', 'same'].map((c, i) => ({
      ...rules.parts[0],
      key: `r${i}`,
      term: `R${i}`,
      change: c === 'added' ? ('new' as const) : (c as 'same' | 'changed'),
    })),
  }
  assert.deepEqual(tileOf(many), {
    chips: [
      { term: 'R1', change: 'new' },
      { term: 'R3', change: 'changed' },
      { term: 'R0', change: 'same' },
    ].sort((a, b) => a.term.localeCompare(b.term)),
    more: 2,
  })
  assert.deepEqual(tileOf(rules.parts[0]), { does: 'An owner cannot be paused' }) // a rule: its sentence
  assert.equal(tileOf(find(tech, 'solution/process/1')).does, 'Pausing writes pausedAt.')
  // (its file is its proof, named once on the card and opened from there: never a box of its own with nothing to read)
  assert.equal(tileOf(find(tech, 'solution/process/1')).chips, undefined)
  assert.equal(find(tech, 'solution/process/1').parts.length, 0)
  assert.match(tileOf(find(tech, 'solution/process/1')).file ?? '', /^seats\.ts/)
})

test('a Term that says nothing says what it is and what it holds, never only its title', () => {
  const rules = find(biz, 'solution/rules'),
    t = (o: Partial<Term>): Term => ({ key: 'k', term: 'T', kind: 'rule', parts: [], links: [], ...o })
  assert.equal(holdsOf(rules), '1 rule, 1 changed')
  assert.equal(
    holdsOf(
      t({ parts: [t({ kind: 'rule', change: 'same' }), t({ kind: 'rule' }), t({ kind: 'rule', change: 'new' })] }),
    ),
    '3 rules, 1 changed',
  )
  assert.equal(holdsOf(t({ kind: 'entity', parts: [t({ kind: 'rule' })] })), '1 rule')
  assert.equal(
    holdsOf(t({ kind: 'step', proof: [{ file: 'server/seats.ts' }] })),
    'A step, in seats.ts, nothing more written',
  )
  assert.equal(holdsOf(t({ kind: 'rule' })), 'A rule, nothing more written')
})

test('a key the map had for the domain is known as one, so an older answer finds its page', () => {
  for (const k of ['solution/journey', 'solution/rules/3', 'solution/billing/invoice']) assert.ok(wasDomain(k), k)
  for (const k of [...keys(tech), 'solution/missing', 'thread:3']) assert.ok(!wasDomain(k), k)
})

const bigDomain = {
  ...domain,
  rules: Array.from({ length: 8 }, (_, i) => ({
    rule: `Standalone ${i} holds for the team`,
    change: i % 3 ? 'added' : 'changed',
  })),
  journey: Array.from({ length: 8 }, (_, i) => ({ actor: 'Admin', step: `Does thing ${i}`, change: 'added' })),
  events: Array.from({ length: 6 }, (_, i) => ({ name: `Event ${i}`, when: `Something ${i} happens` })),
}
const bizBig = holding(bigDomain)
const laidBiz = (view: { focus?: string; open?: string[]; at?: string }, area: { w: number; h: number }) =>
  layoutMap(
    treeOf(mapNodes(bizBig, []).nodes),
    { focus: view.focus, at: view.at, open: new Set(view.open ?? []), closed: new Set() },
    area,
  )

test('the box you look at shows its parts as cards: 260–420 wide, grown with the room, shrunk to the one-line box before anything is cut', () => {
  for (const area of [
    { w: 1400, h: 700 },
    { w: 1000, h: 520 },
    { w: 780, h: 430 },
    { w: 470, h: 270 },
  ]) {
    const l = laidBiz({ focus: 'solution', open: ['solution/rules'] }, area)
    const rules = l.items.filter((i) => i.node?.startsWith('solution/rules/'))
    if (area.w >= 780) assert.ok(rules.length >= 1, `@${area.w}: some rules are drawn`)
    for (const b of l.items)
      assert.ok(
        b.x >= 0 && b.y >= 0 && b.x + b.w <= area.w + 0.5 && b.y + b.h <= area.h + 0.5,
        `@${area.w}x${area.h}: ${b.id} off the board`,
      )
    const cards = rules.filter((i) => i.tile)
    if (cards.length)
      for (const c of cards)
        assert.ok(c.w <= 420.5 && (c.w >= 259.5 || c.w >= area.w - 40), `@${area.w}: card ${Math.round(c.w)}px wide`)
  }
  // room: all eight, as cards (two or more lines), in a grid as wide as the board allows
  const roomy = laidBiz({ focus: 'solution', open: ['solution/rules'] }, { w: 1400, h: 700 }),
    cards = roomy.items.filter((i) => i.node?.startsWith('solution/rules/') && i.tile)
  assert.equal(cards.length, 8)
  assert.ok(
    cards.every((c) => c.h >= 34 + 2 * 17),
    'two lines of what it says at least',
  )
  assert.ok(new Set(cards.map((c) => Math.round(c.x))).size >= 3, 'more than one column, by the width')
  // tight: the same eight shrink toward the one-line box rather than leave the board
  const tight = laidBiz({ focus: 'solution', open: ['solution/rules'] }, { w: 780, h: 330 }),
    t = tight.items.filter((i) => i.node?.startsWith('solution/rules/'))
  assert.ok(t.length >= 2 && t.every((i) => i.y + i.h <= 330 + 0.5))
  assert.ok(Math.max(...t.map((i) => i.h)) <= Math.max(...cards.map((c) => c.h)), 'no taller than with room')
})

test('cards never overlap, and the box the view is on is never folded into "+N more"', () => {
  for (const view of [
    { open: ['solution'] },
    { focus: 'solution', open: ['solution/journey'] },
    { focus: 'solution', open: ['solution/rules'] },
    { open: ['solution', 'solution/events'] },
  ])
    for (const area of [
      { w: 1400, h: 640 },
      { w: 900, h: 420 },
    ]) {
      const l = laidBiz(view, area),
        solid = l.items.filter((i) => i.type !== 'region' && i.type !== 'text')
      for (const a of solid)
        for (const b of solid)
          if (a !== b)
            assert.ok(
              a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5,
              `${JSON.stringify(view)} @${area.w}: ${a.id} over ${b.id}`,
            )
    }
  // (a crowded Solution at rest: Events is the last of five, so it would be "+N more"; the agent is on it: it is drawn)
  const crowded = laidBiz({ open: ['solution'], at: 'solution/events' }, { w: 560, h: 330 })
  assert.ok(
    crowded.items.some((i) => i.node === 'solution/events'),
    'the box the view is on is there',
  )
})

test('connectors collide with nothing: the root fans out of its bottom centre along the gutters, and no line runs through a box or its words', () => {
  // (the board's width and height with the lane folded, at 1440x900, 1920x1080 and 2560x1300; a box open or focused)
  for (const area of [
    { w: 760, h: 640 },
    { w: 1100, h: 760 },
    { w: 1380, h: 990 },
  ])
    for (const v of [
      {},
      { open: ['solution'] },
      { focus: 'solution', open: ['solution/process'] },
      { focus: 'solution', open: ['solution/journey'] },
    ])
      for (const parts of ['its own', 'many'] as const) {
        const l = parts === 'its own' ? laidOf(tech, v, area) : laidBiz(v, area),
          where = `${parts} ${JSON.stringify(v)} @${area.w}x${area.h}`
        const solid = l.items
          .filter((i) => i.type === 'line' || i.type === 'card' || i.type === 'more')
          .map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h }))
        const heads = l.items
          .filter((i) => i.type === 'region')
          .map((i) => ({ id: `${i.id} head`, x: i.x, y: i.y, w: i.w, h: 20 }))
        const words = l.items
          .filter((i) => i.type === 'text')
          .map((i) => ({ id: i.id, x: i.x - 8, y: i.y - 8, w: i.w + 16, h: i.h + 16 })) // (8px of room round the words)
        const root = l.items.find((i) => i.node === 'work')
        for (const w of l.wires.filter((x) => x.kind !== 'red')) {
          const pts: number[][] = []
          let p = [0, 0]
          for (const m of w.d.matchAll(/([MHVL])([^MHVL]*)/g)) {
            const n = m[2].trim().split(/[ ,]+/).map(Number)
            p = m[1] === 'H' ? [n[0], p[1]] : m[1] === 'V' ? [p[0], n[0]] : [n[0], n[1]]
            pts.push(p)
          }
          assert.ok(!/C/.test(w.d), `${where}: ${w.id} is not right-angled`)
          if (
            root &&
            (w.id === 'trunk:work' || (w.id.startsWith('fan:') && !l.wires.some((x) => x.id === 'trunk:work')))
          )
            assert.deepEqual(
              pts[0],
              [root.x + root.w / 2, root.y + root.h],
              `${where}: ${w.id} leaves the root's bottom centre`,
            )
          for (let i = 1; i < pts.length; i++) {
            const [a, b] = [pts[i - 1], pts[i]],
              x1 = Math.min(a[0], b[0]),
              x2 = Math.max(a[0], b[0]),
              y1 = Math.min(a[1], b[1]),
              y2 = Math.max(a[1], b[1])
            for (const r of [...solid, ...heads, ...words])
              assert.ok(
                !(x2 > r.x + 1 && x1 < r.x + r.w - 1 && y2 > r.y + 1 && y1 < r.y + r.h - 1),
                `${where}: ${w.id} runs through ${r.id}`,
              )
          }
        }
      }
})

test("the agent's tag keeps off the connectors when a place beside the tip is free of them (the words first)", () => {
  const tip = { x: 100, y: 100 },
    tag = { w: 50, h: 18 },
    board = { x: 0, y: 0, w: 400, h: 300 }
  // a line runs along where the tag would sit by default (right and below the tip): it goes to the other side of the tip
  const line = [{ x: 118, y: 100, w: 90, h: 6 }]
  const at = tagPlace(tip, tag, undefined, [], board, line),
    r = { x: tip.x + at.x, y: tip.y + at.y, w: tag.w, h: tag.h }
  assert.ok(!(r.x < 208 && r.x + r.w > 118 && r.y < 106 && r.y + r.h > 100), 'not on the line')
  // words and a line both in the way: the words win (it sits on the line rather than the words)
  const words = [{ x: 0, y: 0, w: 400, h: 90 }],
    none = tagPlace(tip, tag, undefined, words, board, [{ x: 0, y: 112, w: 400, h: 6 }]),
    q = { y: tip.y + none.y }
  assert.ok(q.y >= 90, 'below the words')
})

test('r37: a card is one rectangle: its head and body fit in it, siblings never meet, a group head clears its first part, brackets stand 8px off', () => {
  for (const area of [
    { w: 1000, h: 800 },
    { w: 1500, h: 1000 },
    { w: 2000, h: 1300 },
  ])
    for (const view of [{}, { open: ['solution'] }, { focus: 'solution', open: ['solution/process'] }]) {
      const laid = laidOf(tech, view, area),
        items = laid.items.filter((i) => i.type === 'line' || i.type === 'region' || i.type === 'more')
      for (const i of laid.items.filter((i) => i.type === 'line' && !i.tile && i.node && i.depth !== 9)) {
        const proof = !!i.node && !!treeOf(mapNodes(tech, concerns).nodes).nodes.get(i.node)?.term?.proof?.length
        assert.ok(i.h >= 34, `a line holds its head row: ${i.id} ${i.h}`)
        if (i.h > 34) assert.ok(i.h >= 44, `a tall line holds head 34 + file: ${i.id} ${i.h}`)
        void proof
      }
      for (const i of laid.items.filter((i) => i.tile))
        assert.ok(i.h >= 34 + 17 + 8, `a card holds its head, a line and its padding: ${i.id}`)
      for (let a = 0; a < items.length; a++)
        for (let b = a + 1; b < items.length; b++) {
          const p = items[a],
            q = items[b]
          if (p.type === 'region' || q.type === 'region') continue // (a group holds its parts)
          assert.ok(
            !(p.x < q.x + q.w - 0.5 && q.x < p.x + p.w - 0.5 && p.y < q.y + q.h - 0.5 && q.y < p.y + p.h - 0.5),
            `${p.id} meets ${q.id} at ${area.w}`,
          )
        }
      for (const r of items.filter((i) => i.type === 'region')) {
        // the head row (26) and the first thing under it
        const under = items.filter(
          (i) =>
            i !== r &&
            i.type !== 'region' &&
            i.x >= r.x - 0.5 &&
            i.x + i.w <= r.x + r.w + 0.5 &&
            i.y >= r.y &&
            i.y < r.y + r.h &&
            !items.some(
              (g) =>
                g.type === 'region' &&
                g !== r &&
                g.x >= r.x &&
                g.y >= r.y &&
                g.y + g.h <= r.y + r.h &&
                g.x + g.w <= r.x + r.w &&
                i.x >= g.x &&
                i.y >= g.y &&
                i.y < g.y + g.h &&
                g.id !== r.id &&
                g.w < r.w,
            ),
        )
        for (const u of under) assert.ok(u.y >= r.y + 26 - 0.5, `${u.id} clears the head of ${r.id}`)
      }
      for (const w of laid.wires.filter((w) => w.id.startsWith('tree:'))) {
        const m = /^M (\S+) (\S+) L (\S+) (\S+)$/.exec(w.d)!,
          endX = Number(m[3]),
          y = Number(m[4])
        const hit = items.find(
          (i) => i.type !== 'region' && i.y - 0.5 <= y && y <= i.y + i.h + 0.5 && i.x >= endX - 0.5 && i.x - endX < 40,
        )
        if (hit) assert.ok(hit.x - endX >= 8 - 0.5, `the bracket stands 8px off ${hit.id}: ${hit.x - endX}`)
      }
    }
})

test('a stacked work keeps Problem → Solution → Outcome side by side, its stack a band under them', () => {
  const stack = [
    { number: 1, title: 'feat: a', here: true },
    { number: 2, title: 'feat: b', here: false },
  ]
  const r = mapOf({
    title: 'feat: x',
    intent: intent as never,
    understanding: understanding as never,
    stack,
  })
  for (const w of [1250, 1700, 2200]) {
    const l = layoutMap(treeOf(mapNodes(r, []).nodes), { open: new Set(), closed: new Set() }, { w, h: 820 })
    const at = (k: string) => l.items.find((i) => i.id === k)!
    assert.equal(at('problem').y, at('solution').y, `${w}: one row`)
    assert.equal(at('solution').y, at('outcome').y, `${w}: one row`)
    assert.ok(at('problem').x < at('solution').x && at('solution').x < at('outcome').x, `${w}: in order`)
    const low = Math.max(...['problem', 'solution', 'outcome'].map((k) => at(k).y + at(k).h))
    assert.ok(at('stack').y >= low, `${w}: the stack under them`)
    assert.ok(at('stack').y + at('stack').h <= 820, `${w}: on the board`)
  }
  // a board under 1200 stacks the three: side by side their boxes would be stubs beside idle ground
  for (const w of [700, 900, 1100]) {
    const l = layoutMap(treeOf(mapNodes(r, []).nodes), { open: new Set(), closed: new Set() }, { w, h: 820 })
    const at = (k: string) => l.items.find((i) => i.id === k)!
    assert.ok(at('problem').y < at('solution').y && at('solution').y < at('outcome').y, `${w}: one under the other`)
  }
})

test("a point's check rides its step to the board: the run, pass or fail, what it showed; a malformed one is none", () => {
  const u = {
    ...understanding,
    points: [
      {
        ...understanding.points[0],
        proof: { run: 'node --test seats.test.ts', result: 'pass', evidence: '12 passed' },
      },
      { ...understanding.points[1], proof: { run: 'npm run e2e', result: 'fail' } },
      { ...understanding.points[2], proof: { run: '', result: 'pass' } },
    ],
  }
  const r = mapOf({ title: 't', intent: intent as never, understanding: u as never })
  const step = (k: number) => r.parts[1].parts.find((p) => p.key === 'solution/process')!.parts[k]
  assert.deepEqual(step(0).proved, { run: 'node --test seats.test.ts', result: 'pass', evidence: '12 passed' })
  assert.deepEqual(step(1).proved, { run: 'npm run e2e', result: 'fail' })
  assert.equal(step(2).proved, undefined)
  assert.equal(tech.parts[1].parts.find((p) => p.key === 'solution/process')!.parts[0].proved, undefined) // (no proof: none)
  const nodes = mapNodes(r, []).nodes
  assert.equal(nodes.find((n) => n.key === 'solution/process/0')!.term!.proved!.result, 'pass')
  for (const bad of [
    undefined,
    {},
    { proof: 'x' },
    { proof: { run: 'a', result: 'maybe' } },
    { proof: { result: 'pass' } },
  ])
    assert.equal(provedOf(bad), undefined)
})

test('a visual is a page of its own: never a box of the map, alone and large when its page is shown', () => {
  const t0 = mapNodes(tech, []).nodes
  const t = treeOf([
    ...t0,
    { key: 'pic', parent: 'solution/process', kind: 'visual', title: 'How a pause flows', visual: { ref: 'abcd1234' } },
  ])
  const view = { open: new Set(['solution/process']), closed: new Set<string>(), focus: 'solution' }
  for (const area of [
    { w: 1600, h: 1400 },
    { w: 470, h: 380 },
  ]) {
    const l = layoutMap(t, view, area)
    assert.ok(!l.items.some((i) => i.id === 'pic'), `@${area.w}: the picture is on the map`)
    assert.ok(l.rectOf('pic'), 'its key answers with the box it belongs to')
  }
  const z = layoutMap(t, { ...view, focus: 'pic' }, { w: 1200, h: 800 })
  assert.equal(z.zoom, 'pic')
  assert.deepEqual(
    z.items.map((i) => i.id),
    ['pic'],
  )
  assert.ok(z.items[0].w > VIS_W && z.items[0].y >= 36, 'under the way back, larger than its tile')
})

test('a wide board centres the map, capped: boxes are never stretched, wires move with them', () => {
  assert.equal(shiftPath('M 10 20 V 40 H 30 L 5 6', 100), 'M 110 20 V 40 H 130 L 105 6')
  assert.equal(shiftPath('M 1 2', 0), 'M 1 2')
  const fit = laidOf(tech, {}, { w: MAP_MAX + 2 * PAD, h: 800 }),
    wide = laidOf(tech, {}, { w: 2000, h: 800 })
  const dx = Math.round((2000 - MAP_MAX - 2 * PAD) / 2)
  assert.equal(wide.items.length, fit.items.length)
  wide.items.forEach((p, i) => {
    assert.equal(p.x, fit.items[i].x + dx)
    assert.equal(p.w, fit.items[i].w)
  })
  assert.ok(wide.items.every((p) => p.x >= dx + PAD - 1 && p.x + p.w <= 2000 - dx - PAD + 1))
  assert.deepEqual(
    wide.wires.map((w) => w.d),
    fit.wires.map((w) => shiftPath(w.d, dx)),
  )
  assert.equal(wide.rectOf('solution')!.x, fit.rectOf('solution')!.x + dx)
  // a part in view, on a map whose threads are in the lane: a narrower block still
  const t = treeOf(mapNodes(tech, concerns).nodes)
  const zoom = layoutMap(
    t,
    { focus: 'solution', open: new Set(), closed: new Set() },
    { w: 2000, h: 800 },
    { lane: true },
  )
  assert.equal(zoom.zoom, 'solution')
  assert.ok(zoom.items.every((p) => p.x >= (2000 - MAP_MAX_ZOOM) / 2 - 1 && p.x + p.w <= (2000 + MAP_MAX_ZOOM) / 2 + 1))
})

test('side by side, a column is as wide as what it draws and the three are centred: no count far from its boxes', () => {
  const area = { w: 1400, h: 700 }
  const l = laidOf(tech, {}, area)
  const rs = ['problem', 'solution', 'outcome'].map((k) => l.items.find((i) => i.node === k)!)
  for (const r of rs) {
    const inner = l.items.filter((i) => i.node?.startsWith(`${r.node}/`) && i.type !== 'region')
    if (r.type === 'region' && inner.length)
      assert.ok(Math.abs(r.x + r.w - Math.max(...inner.map((i) => i.x + i.w))) < 1, `${r.node} ends where its boxes do`)
  }
  // (the three close up: the same gap between them, whatever their widths)
  const g1 = rs[1].x - (rs[0].x + rs[0].w),
    g2 = rs[2].x - (rs[1].x + rs[1].w)
  assert.ok(Math.abs(g1 - g2) < 1 && g1 < 60, `one gap: ${g1} and ${g2}`)
})
