import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Intent, Understanding } from '../../../server/card.ts'
import type { Picture } from '../../../server/sequence.ts'
import { deriveFlow, flowHeight, geoOf, rowsOf, terse } from './flow.ts'
import { coverOf, diagramOf, gist, layoutOf, stepsAt, stepIn, type Diagram } from './pair.ts'

const intent: Intent = {
  status: 'x',
  problem: 'Admins removed members on leave to stop paying for them, and the drafts went with the seat (AC-198).',
  chosen: { label: 'A paused state on the seat', why: 'It keeps everything the member made.' },
  setAside: [{ label: 'A cheaper read-only seat', why: 'A new price needs finance.' }],
  open: ['Should a pause end by itself after 90 days?'],
  watch: ['Invoices that differ by a cent.'],
  sources: ['AC-198'],
  within: 'Behind the seats flag, as agreed in AC-198.',
}
const und: Understanding = {
  status: 'y',
  before: 'Removing a member was the only way to stop paying.',
  check: 'Proration when a seat resumes mid-cycle.',
  changed: 'Resume now prorates by days; it charged the whole cycle before.',
  edges: ['A team on a trial is not billed, so pausing changes nothing.'],
  points: [
    { text: 'An admin can pause a member: the seat keeps its data.' },
    { text: 'Pausing writes pausedAt on the seat and ends every session.', file: 'server/seats.ts', lines: '44-60' },
    { text: 'Resuming clears pausedAt and charges the days left in the cycle.', file: 'server/billing/prorate.ts' },
  ],
}

test('gist: a few words, from the first clause, cut at a word and never leaving a small word dangling', () => {
  assert.equal(
    gist('Teams removed members to save money and lost their data and history'),
    'Teams removed members to save money',
  )
  assert.equal(gist(intent.problem), 'Admins removed members on leave')
  assert.equal(gist('An admin can pause a member: the seat keeps its data.'), 'Admin can pause a member')
  assert.equal(gist('Should a pause end by itself after 90 days?', 5), 'Should a pause end')
  assert.equal(gist('Keep add-ons?', 5), 'Keep add-ons?')
  assert.equal(gist('`server/seats.ts` is **paused**.'), 'Server/seats.ts is paused')
  assert.equal(gist(''), '')
  for (const s of [intent.problem, und.check!, und.before!, 'one', 'a b c d e f g h i j k']) {
    const g = gist(s, 4)
    assert.ok(g.split(' ').length <= 4, g)
    for (const w of g.replace(/\?$/, '').split(' '))
      assert.ok(
        new RegExp(`(^|[^\\w])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}([^\\w]|$)`).test(
          s.toLowerCase(),
        ),
        `"${w}" is a whole word of "${s}"`,
      )
  }
})

test('the picture from the two cards: the decision, then the path; every node keeps its line id and its whole text', () => {
  const d = diagramOf(intent, und)
  assert.equal(d.why?.id, 'problem')
  assert.equal(d.chosen?.label, 'Paused state on the seat')
  assert.equal(d.chosen?.why, 'It keeps everything the member made.')
  assert.deepEqual(
    d.aside.map((x) => [x.id, x.label]),
    [['aside:0', 'Cheaper read-only seat']],
  )
  assert.deepEqual(
    d.open.map((x) => x.id),
    ['open:0'],
  )
  assert.equal(d.before?.id, 'before')
  assert.equal(d.after?.id, 'point:0') // the first point, with no name: what changes for people, where the path ends
  assert.deepEqual(
    d.steps.map((s) => [s.id, s.n, s.file]),
    [
      ['point:1', 1, 'server/seats.ts'],
      ['point:2', 2, 'server/billing/prorate.ts'],
    ],
  )
  assert.deepEqual(
    d.steps.map((s) => !!s.changed),
    [false, true],
  ) // "resume now prorates": the prorate step
  assert.deepEqual(
    d.limits.map((x) => x.kind),
    ['within', 'watch'],
  )
  assert.deepEqual(
    d.edges.map((x) => x.id),
    ['edge:0'],
  )
  assert.deepEqual(d.sources, ['AC-198'])
})

test('a missing card or field is simply not drawn', () => {
  const only = diagramOf(intent, undefined)
  assert.deepEqual(only.has, { intent: true, understanding: false })
  assert.equal(only.steps.length, 0)
  const old = diagramOf(
    { status: 'x', problem: '', chosen: { label: '', why: '' }, setAside: [], watch: [], sources: [] } as Intent,
    { status: 'y', points: [{ text: 'One thing.' }], edges: [] },
  )
  assert.equal(old.why, undefined)
  assert.equal(old.chosen, undefined)
  assert.equal(old.after, undefined)
  assert.deepEqual(
    old.steps.map((s) => s.id),
    ['point:0'],
  ) // one point alone is a step, not an "after"
  assert.ok(layoutOf(only, { w: 330, h: 600 }).boxes.some((b) => b.id === 'gap:understanding'))
  assert.ok(layoutOf(diagramOf(undefined, und), { w: 330, h: 600 }).boxes.some((b) => b.id === 'gap:intent'))
})

const rich: Diagram = diagramOf(
  {
    ...intent,
    setAside: Array.from({ length: 5 }, (_, i) => ({ label: `Another way number ${i + 1}`, why: 'Not as good.' })),
    open: ['Does a paused seat count toward the minimum?', 'Should a pause end by itself?'],
    watch: ['Rounding of invoices.'],
  },
  {
    ...und,
    points: [
      { text: 'What changes.' },
      ...Array.from({ length: 12 }, (_, i) => ({
        label: `Step ${i + 1} does a thing`,
        text: 'It does it.',
        file: `server/f${i}.ts`,
      })),
    ],
    edges: ['Trials', 'Old pauses stay billed', 'A paused owner'],
  },
)

test('the layout fits without scroll: a rich pair (12 steps, 5 set aside) at 370×900 and 300×700, a small one comfortably', () => {
  assert.equal(rich.steps.length, 12)
  assert.equal(rich.aside.length, 5)
  for (const [w, h] of [
    [370, 900],
    [300, 700],
    [352, 760],
    [256, 640],
  ]) {
    const area = { w: w - 24, h: h - 72 } // the panel's padding and its one header line
    const l = layoutOf(rich, area)
    assert.ok(l.height <= area.h, `${w}×${h}: ${l.height} > ${area.h} (${l.mode})`)
    for (const b of l.boxes)
      assert.ok(
        b.x >= 0 && b.x + b.w <= area.w + 0.5 && b.y >= 0 && b.y + b.h <= l.height + 0.5,
        `${b.id} inside at ${w}×${h}`,
      )
  }
  const tight = layoutOf(rich, { w: 276, h: 628 })
  const dense = layoutOf(rich, { w: 276, h: 400 })
  assert.equal(dense.mode, 'dense') // the diagram's rows closer
  const small = diagramOf(
    {
      status: 'x',
      problem: 'It was slow.',
      chosen: { label: 'A cache', why: '' },
      setAside: [],
      watch: [],
      sources: [],
    },
    {
      status: 'y',
      points: [{ text: 'Faster.' }, { label: 'Read', text: 'a' }, { label: 'Write', text: 'b' }],
      edges: [],
    },
  )
  const s = layoutOf(small, { w: 346, h: 828 })
  assert.equal(s.mode, 'comfortable')
  assert.ok(s.height > 300, `a small picture stands at a comfortable size (${s.height})`)
  assert.ok(s.height <= 828)
})

test('narrow, the ways set aside go under the way chosen; wide, beside it', () => {
  const at = (w: number) => layoutOf(diagramOf(intent, und), { w, h: 800 }).boxes.find((b) => b.id === 'aside:0')!
  const chosen = (w: number) => layoutOf(diagramOf(intent, und), { w, h: 800 }).boxes.find((b) => b.id === 'chosen')!
  assert.ok(at(232).y > chosen(232).y && at(232).x < 60, 'under')
  assert.ok(at(340).y === chosen(340).y && at(340).x > chosen(340).x + chosen(340).w, 'beside')
})

test('no two nodes overlap, in any mode', () => {
  for (const [w, h] of [
    [346, 828],
    [276, 628],
    [346, 400],
    [232, 650],
    [232, 420],
  ]) {
    const bs = layoutOf(rich, { w, h }).boxes
    for (let a = 0; a < bs.length; a++)
      for (let b = a + 1; b < bs.length; b++) {
        const p = bs[a],
          q = bs[b]
        assert.ok(
          p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y,
          `${p.id} and ${q.id} overlap at ${w}×${h}`,
        )
      }
  }
})

test('the keys walk the picture in reading order: the decision, the outcome, then the foot (the diagram has its own keys)', () => {
  const l = layoutOf(diagramOf(intent, und), { w: 346, h: 828 })
  assert.deepEqual(l.order, ['problem', 'chosen', 'aside:0', 'open:0', 'point:0', 'within', 'watch:0', 'edge:0'])
  assert.equal(stepIn(l.order, undefined, 1), 'problem')
  assert.equal(stepIn(l.order, 'open:0', 1), 'point:0')
  assert.equal(stepIn(l.order, 'problem', -1), 'problem')
  assert.equal(stepIn(l.order, undefined, -1), 'edge:0')
})

test('a file on the Board finds every step at it, and a folder the steps under it', () => {
  const d = diagramOf(intent, {
    ...und,
    points: [...und.points, { label: 'Resume', text: 'Resuming clears pausedAt.', file: 'server/seats.ts' }],
  })
  assert.deepEqual(stepsAt(d, 'server/seats.ts'), ['point:1', 'point:3'])
  assert.deepEqual(stepsAt(d, 'server/billing'), ['point:2'])
  assert.deepEqual(stepsAt(d, 'server'), ['point:1', 'point:2', 'point:3'])
  assert.deepEqual(stepsAt(d, 'web/x.ts'), [])
})

// --- how it works: the sequence picture --------------------------------------------------------------------------------------
const playU: Understanding = {
  status: 'y',
  before: 'A 600-token result was sent as one append and the second append was lost.',
  check: 'append.ts has a test for two appends.',
  edges: ['The retry path in retry.ts is not covered.'],
  points: [
    { text: 'Users see the full result.' },
    {
      text: 'The writer splits a long result into chunks.',
      file: 'server/writer.ts',
      example: 'A 600-token result: sent as two appends',
    },
    {
      text: 'Each append is numbered so none is lost.',
      file: 'server/append.ts',
      example: 'The second append gets number = 2',
    },
    { text: 'A retry sends the chunk again.', file: 'server/retry.ts' },
  ],
}

test('checks are attached to the steps they cover; what no step is named by goes to the foot', () => {
  const d = diagramOf(intent, playU)
  assert.equal(d.steps[1].cover, 'tested') // append.ts
  assert.equal(d.steps[2].cover, 'open') // retry.ts
  assert.equal(d.steps[0].cover, undefined)
  assert.deepEqual(d.trail.loose, []) // the check and the one not-covered both found their step
  const loose = diagramOf(intent, {
    ...playU,
    check: 'The whole flow was tried by hand.',
    edges: ['Trials are left alone.', 'Owners are refused.'],
  })
  assert.deepEqual(
    loose.trail.loose.map((x) => x.id),
    ['check', 'edge:all'],
  )
  assert.ok(layoutOf(loose, { w: 346, h: 828 }).boxes.some((b) => b.id === 'edge:all'))
  const cv = coverOf(diagramOf(intent, playU))
  assert.equal(cv['point:2'], 'tested')
  assert.equal(cv['point:3'], 'open')
  assert.equal(cv['point:1'], undefined)
})

const own: Picture = {
  actors: ['Caller', 'Vicky', 'Brain', 'Calendar'],
  before: [
    { from: 0, to: 1, say: 'asks for prep' },
    { from: 1, to: 2, say: 'which meeting' },
    { from: 2, to: 3, say: 'lists meetings', mark: 'bad' },
    { from: 1, to: 2, say: 'which meeting', end: 'came back to the same meeting' },
  ],
  now: [
    { from: 0, to: 1, say: 'asks for prep' },
    { from: 1, to: 2, say: 'which meeting', step: 1 },
    { from: 2, to: 3, say: 'lists today meetings', mark: 'changed', step: 2 },
    { from: 2, to: 2, say: 'skips done', mark: 'new', step: 3 },
    { from: 2, to: 0, say: 'sends the prep', mark: 'new', end: 'meeting prepared' },
  ],
}
const withFlow = (flow?: Picture) => diagramOf(intent, { ...playU, ...(flow && { flow }) })

test("the agent's own flow is the picture; a card without one gets a sketch drawn from its steps", () => {
  const d = withFlow(own)
  assert.equal(d.sketch, false)
  assert.deepEqual(d.flow!.actors, own.actors)
  const sk = withFlow()
  assert.equal(sk.sketch, true)
  assert.ok(sk.flow)
  assert.equal(diagramOf(intent, { status: 'y', points: [], edges: [] }).flow, undefined)
  assert.equal(diagramOf(intent, undefined).flow, undefined)
  // a malformed one is no flow, and the sketch stands in
  assert.equal(withFlow({ actors: ['A'], now: [] } as Picture).sketch, true)
})

test("the sketch: actors from the files, a message per step to the next step's actor, the before as one bad message, the end on the last", () => {
  const f = withFlow().flow!
  assert.deepEqual(f.actors, ['Writer', 'Append', 'Retry'])
  assert.deepEqual(
    deriveFlow({
      steps: [
        { id: 'point:1', label: 'a', file: 'web/members/MemberRow.tsx' },
        { id: 'point:2', label: 'b', file: 'server/seats.ts' },
      ],
    })!.actors,
    ['Member row', 'Seats'],
  )
  assert.deepEqual(
    f.now.map((m) => [m.from, m.to]),
    [
      [0, 1],
      [1, 2],
      [2, 2],
    ],
  )
  assert.deepEqual(
    f.now.map((m) => m.step),
    [1, 2, 3],
  )
  assert.equal(f.now.at(-1)!.end, 'Users see the full result')
  assert.equal(f.before!.length, 1)
  assert.equal(f.before![0].mark, 'bad')
  assert.ok(f.before![0].say.split(' ').length <= 4)
  assert.equal(f.before![0].end, '600-token result was sent')
  assert.equal(deriveFlow({ steps: [{ id: 'point:1', label: 'Reads it' }] })!.actors.length, 2) // one area alone: with a Caller
  assert.equal(deriveFlow({ steps: [] }), undefined)
  assert.equal(withFlow().flow!.before![0].from, 0)
  const noBefore = diagramOf(intent, { ...playU, before: undefined }).flow!
  assert.equal(noBefore.before, undefined)
  const many = diagramOf(intent, {
    status: 'y',
    edges: [],
    points: [
      { text: 'Done.' },
      ...Array.from({ length: 12 }, (_, i) => ({
        label: `Step ${i + 1}`,
        text: 'It does it.',
        file: `server/f${i}.ts`,
      })),
    ],
  }).flow!
  assert.ok(many.actors.length <= 4 && many.now.length <= 8)
  assert.ok(many.now.every((m) => m.from < many.actors.length && m.to < many.actors.length))
})

test("a message maps to its step: the card's point, so the hover card, the file on the Board and the remarks follow", () => {
  const d = withFlow(own)
  const ids = new Set([...d.steps, d.after!].map((n) => n.id))
  for (const m of own.now) if (m.step !== undefined) assert.ok(ids.has(`point:${m.step}`), `point:${m.step}`)
  assert.equal(d.steps.find((s) => s.id === 'point:2')!.file, 'server/append.ts')
  assert.equal(d.steps.find((s) => s.id === 'point:2')!.cover, 'tested') // the shield on its message
  assert.equal(d.steps.find((s) => s.id === 'point:3')!.cover, 'open') // the hollow ring
})

test("both sides have one height: the taller one's rows, so the switch moves nothing", () => {
  const taller = { ...own, before: own.before!.slice(0, 2) },
    shorter = { ...own, now: own.now.slice(0, 2) }
  for (const mode of ['comfortable', 'compact', 'dense'] as const) {
    assert.equal(flowHeight(taller, mode), flowHeight({ ...taller, before: undefined }, mode)) // (now has 5 either way)
    const h = flowHeight(own, mode)
    assert.equal(h, flowHeight({ ...own, now: own.before!.concat(own.now).slice(0, 5) }, mode))
    assert.equal(geoOf(own, 330, mode).h, h)
    assert.equal(rowsOf(shorter), 4)
    assert.ok(flowHeight(shorter, mode) < flowHeight(own, mode))
  }
  assert.equal(rowsOf(own), 5)
  assert.ok(
    flowHeight(own, 'dense') < flowHeight(own, 'compact') &&
      flowHeight(own, 'compact') < flowHeight(own, 'comfortable'),
  )
  // in a layout: the box is that height, and a taller flow takes more of the column
  const l = layoutOf(withFlow(own), { w: 346, h: 828 })
  assert.equal(
    l.boxes.find((b) => b.id === 'flow')!.h,
    flowHeight(own, l.mode, l.boxes.find((b) => b.id === 'flow')!.tight),
  )
})

test('the diagram fits the column with no scroll: at most 8 messages a side, at 300 to 700 wide, in every mode', () => {
  const eight: Picture = {
    actors: ['A long actor', 'Another one', 'Third', 'Fourth one'],
    now: Array.from({ length: 8 }, (_, i) => ({
      from: i % 4,
      to: (i + 1) % 4,
      say: 'a rather long message',
      ...(i === 7 && { end: 'it all worked out fine' }),
    })),
  }
  for (const [w, h] of [
    [300, 640],
    [346, 828],
    [600, 900],
    [700, 1100],
  ]) {
    const l = layoutOf(withFlow(eight), { w, h })
    assert.ok(l.height <= h || l.mode === 'dense', `${w}×${h}: ${l.height} (${l.mode})`)
    for (const mode of ['comfortable', 'compact', 'dense'] as const) {
      const g = geoOf(eight, w, mode)
      for (const it of [...g.side.now.msgs]) {
        assert.ok(it.label.x >= 3 && it.label.x + it.label.w <= w - 3, `label inside at ${w} ${mode}`)
        assert.ok(it.hit.x >= 0 && it.hit.x + it.hit.w <= w, `hit inside at ${w} ${mode}`)
        assert.ok(it.y < g.endY, 'the arrow is in its row')
      }
      if (mode === 'dense')
        assert.ok(
          g.compact &&
            g.actors.every((a) => (w < 260 ? a.text.length <= 3 && a.short : !a.short)) &&
            g.side.now.msgs.every((m) => m.label.text.split(' ').length <= 2),
          'compact form: initials, two words',
        )
    }
  }
})

test('a before that came back draws a loop-back arrow; one that did not, none', () => {
  assert.ok(geoOf(own, 330, 'comfortable').side.before.loop)
  const once: Picture = { ...own, before: [{ from: 0, to: 1, say: 'asks', mark: 'bad', end: 'was refused' }] }
  assert.equal(geoOf(once, 330, 'comfortable').side.before.loop, undefined)
  assert.equal(geoOf(own, 330, 'comfortable').side.now.loop, undefined)
  const said: Picture = {
    ...own,
    before: [
      { from: 0, to: 1, say: 'asks' },
      { from: 1, to: 2, say: 'looks', mark: 'bad', end: 'ended up back at the start' },
    ],
  }
  assert.ok(geoOf(said, 330, 'comfortable').side.before.loop)
  assert.equal(geoOf(own, 330, 'comfortable').side.before.end?.bad, true)
  assert.equal(geoOf(own, 330, 'comfortable').side.now.end?.text, 'meeting prepared')
})

test('a self-step is a loop on one lifeline, its words beside it, on the side that has room', () => {
  const g = geoOf(own, 330, 'comfortable').side.now.msgs[3]
  assert.equal(g.self, true)
  assert.ok(g.label.x > g.x1 && g.label.align === 'left')
  const edge = geoOf(
    { actors: ['A', 'B'], now: [{ from: 1, to: 1, say: 'thinks about it a lot', end: 'done' }] },
    200,
    'comfortable',
  ).side.now.msgs[0]
  assert.equal(edge.label.align, 'right') // the last lifeline: the words go to its left
})

test("r37: a derived sketch says a step in three words on its actor's lifeline, and no label crosses another label or arrow", () => {
  const steps = [
    { id: 'point:1', label: 'Callintent gives prep', file: 'server/prompts/callintent.ts' },
    { id: 'point:2', label: "Prepmeetings lists today's meetings", file: 'server/prep/prepmeetings.ts' },
    { id: 'point:3', label: 'Brainrunner reads meetingdone calls', file: 'server/brain_runner.ts' },
    { id: 'point:4', label: 'Brainrunner writes the meeting progress file', file: 'server/meeting_progress.ts' },
    {
      id: 'point:5',
      label: 'It cannot prepare the next meeting for a day',
      file: 'server/day_prep_cannot_prepare_next_meeting.json',
    },
    { id: 'point:6', label: 'A step with no file at all and many words', changed: true },
    { id: 'point:7', label: 'meeting_done() marks it', file: 'server/meeting_progress.ts' },
  ]
  const f = deriveFlow({ steps })!
  assert.ok(!f.actors.some((a) => /^(change|mp)$/i.test(a)), `no generic or initialism actor: ${f.actors}`)
  for (const m of f.now) {
    assert.ok(m.say.split(' ').length <= 3 && m.say.length <= 22, `short label: "${m.say}"`)
  }
  assert.equal(
    deriveFlow({ steps: steps.slice(2, 3).concat(steps.slice(0, 1)) })!.now[0].say,
    'reads meetingdone',
    'the actor is not repeated',
  )
  assert.equal(terse('Brainrunner reads meetingdone calls', 'Brain runner'), 'reads meetingdone')
  for (const w of [250, 300, 340])
    for (const n of [5, 6, 7, 8])
      for (const mode of ['comfortable', 'compact', 'dense'] as const) {
        const g = geoOf({ actors: f.actors, now: [...f.now, ...f.now].slice(0, n) }, w, mode)
        const arrows = g.side.now.msgs.map((it) => ({
          i: it.i,
          x0: Math.min(it.x1, it.x2) - (it.self ? 0 : 0),
          x1: Math.max(it.x1, it.x2) + (it.self ? 22 : 0),
          y0: it.y - (it.self ? 10 : 4),
          y1: it.y + 4,
        }))
        const labels = g.side.now.msgs.map((it) => ({
          i: it.i,
          x0: it.label.x,
          x1: it.label.x + Math.min(it.label.w, it.label.text.length * 6.5),
          y0: it.rowY + 1,
          y1: it.rowY + 15,
        }))
        const hit = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) =>
          a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
        for (const l of labels) {
          for (const o of labels) if (o.i !== l.i) assert.ok(!hit(l, o), `labels ${l.i}/${o.i} at ${w} ${mode}`)
          for (const a of arrows)
            if (a.i !== l.i) assert.ok(!hit(l, a), `label ${l.i} crosses arrow ${a.i} at ${w} ${mode}`)
        }
      }
  // a self-step is drawn on its own actor's lifeline
  const g = geoOf({ actors: ['A', 'B', 'C'], now: [{ from: 1, to: 1, say: 'does it' }] }, 300, 'comfortable')
  assert.ok(Math.abs(g.side.now.msgs[0].x1 - g.actors[1].x) < 1)
})
