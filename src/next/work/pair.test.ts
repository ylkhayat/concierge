import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Intent, Understanding } from '../../../server/card.ts'
import { beatsOf, coverOf, diagramOf, gist, layoutOf, stepsAt, stepIn, subjectOf, valueOf, type Diagram } from './pair.ts'

const intent: Intent = {
  status: 'x', problem: 'Admins removed members on leave to stop paying for them, and the drafts went with the seat (AC-198).',
  chosen: { label: 'A paused state on the seat', why: 'It keeps everything the member made.' },
  setAside: [{ label: 'A cheaper read-only seat', why: 'A new price needs finance.' }], open: ['Should a pause end by itself after 90 days?'],
  watch: ['Invoices that differ by a cent.'], sources: ['AC-198'], within: 'Behind the seats flag, as agreed in AC-198.',
}
const und: Understanding = {
  status: 'y', before: 'Removing a member was the only way to stop paying.', check: 'Proration when a seat resumes mid-cycle.',
  changed: 'Resume now prorates by days; it charged the whole cycle before.', edges: ['A team on a trial is not billed, so pausing changes nothing.'],
  points: [
    { text: 'An admin can pause a member: the seat keeps its data.' },
    { text: 'Pausing writes pausedAt on the seat and ends every session.', file: 'server/seats.ts', lines: '44-60' },
    { text: 'Resuming clears pausedAt and charges the days left in the cycle.', file: 'server/billing/prorate.ts' },
  ],
}

test('gist: a few words, from the first clause, cut at a word and never leaving a small word dangling', () => {
  assert.equal(gist('Teams removed members to save money and lost their data and history'), 'Teams removed members to save money')
  assert.equal(gist(intent.problem), 'Admins removed members on leave')
  assert.equal(gist('An admin can pause a member: the seat keeps its data.'), 'Admin can pause a member')
  assert.equal(gist('Should a pause end by itself after 90 days?', 5), 'Should a pause end')
  assert.equal(gist('Keep add-ons?', 5), 'Keep add-ons?')
  assert.equal(gist('`server/seats.ts` is **paused**.'), 'Server/seats.ts is paused')
  assert.equal(gist(''), '')
  for (const s of [intent.problem, und.check!, und.before!, 'one', 'a b c d e f g h i j k']) {
    const g = gist(s, 4)
    assert.ok(g.split(' ').length <= 4, g)
    for (const w of g.replace(/\?$/, '').split(' ')) assert.ok(new RegExp(`(^|[^\\w])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}([^\\w]|$)`).test(s.toLowerCase()), `"${w}" is a whole word of "${s}"`)
  }
})

test('the picture from the two cards: the decision, then the path; every node keeps its line id and its whole text', () => {
  const d = diagramOf(intent, und)
  assert.equal(d.why?.id, 'problem')
  assert.equal(d.chosen?.label, 'Paused state on the seat')
  assert.equal(d.chosen?.why, 'It keeps everything the member made.')
  assert.deepEqual(d.aside.map((x) => [x.id, x.label]), [['aside:0', 'Cheaper read-only seat']])
  assert.deepEqual(d.open.map((x) => x.id), ['open:0'])
  assert.equal(d.before?.id, 'before')
  assert.equal(d.after?.id, 'point:0') // the first point, with no name: what changes for people, where the path ends
  assert.deepEqual(d.steps.map((s) => [s.id, s.n, s.file]), [['point:1', 1, 'server/seats.ts'], ['point:2', 2, 'server/billing/prorate.ts']])
  assert.deepEqual(d.steps.map((s) => !!s.changed), [false, true]) // "resume now prorates": the prorate step
  assert.deepEqual(d.limits.map((x) => x.kind), ['within', 'watch'])
  assert.deepEqual(d.edges.map((x) => x.id), ['edge:0'])
  assert.deepEqual(d.sources, ['AC-198'])
})

test('a missing card or field is simply not drawn', () => {
  const only = diagramOf(intent, undefined)
  assert.deepEqual(only.has, { intent: true, understanding: false })
  assert.equal(only.steps.length, 0)
  const old = diagramOf({ status: 'x', problem: '', chosen: { label: '', why: '' }, setAside: [], watch: [], sources: [] } as Intent, { status: 'y', points: [{ text: 'One thing.' }], edges: [] })
  assert.equal(old.why, undefined); assert.equal(old.chosen, undefined); assert.equal(old.after, undefined)
  assert.deepEqual(old.steps.map((s) => s.id), ['point:0']) // one point alone is a step, not an "after"
  assert.ok(layoutOf(only, { w: 330, h: 600 }).boxes.some((b) => b.id === 'gap:understanding'))
  assert.ok(layoutOf(diagramOf(undefined, und), { w: 330, h: 600 }).boxes.some((b) => b.id === 'gap:intent'))
})

const rich: Diagram = diagramOf({
  ...intent, setAside: Array.from({ length: 5 }, (_, i) => ({ label: `Another way number ${i + 1}`, why: 'Not as good.' })),
  open: ['Does a paused seat count toward the minimum?', 'Should a pause end by itself?'], watch: ['Rounding of invoices.'],
}, { ...und, points: [{ text: 'What changes.' }, ...Array.from({ length: 12 }, (_, i) => ({ label: `Step ${i + 1} does a thing`, text: 'It does it.', file: `server/f${i}.ts` }))],
  edges: ['Trials', 'Old pauses stay billed', 'A paused owner'] })

test('the layout fits without scroll: a rich pair (12 steps, 5 set aside) at 370×900 and 300×700, a small one comfortably', () => {
  assert.equal(rich.steps.length, 12); assert.equal(rich.aside.length, 5)
  for (const [w, h] of [[370, 900], [300, 700], [352, 760], [256, 640]]) {
    const area = { w: w - 24, h: h - 72 } // the panel's padding and its one header line
    const l = layoutOf(rich, area)
    assert.ok(l.height <= area.h, `${w}×${h}: ${l.height} > ${area.h} (${l.mode})`)
    for (const b of l.boxes) assert.ok(b.x >= 0 && b.x + b.w <= area.w + 0.5 && b.y >= 0 && b.y + b.h <= l.height + 0.5, `${b.id} inside at ${w}×${h}`)
  }
  const tight = layoutOf(rich, { w: 276, h: 628 })
  assert.equal(tight.mode, 'compact') // every step still has its words, one line each
  assert.ok(tight.boxes.some((b) => b.id === 'aside:all')) // "5 set aside"
  const dense = layoutOf(rich, { w: 276, h: 480 })
  assert.equal(dense.mode, 'dense') // the steps as numbered dots
  assert.equal(dense.boxes.filter((b) => b.kind === 'step').every((b) => b.w === b.h), true)
  const small = diagramOf({ status: 'x', problem: 'It was slow.', chosen: { label: 'A cache', why: '' }, setAside: [], watch: [], sources: [] }, { status: 'y', points: [{ text: 'Faster.' }, { label: 'Read', text: 'a' }, { label: 'Write', text: 'b' }], edges: [] })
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
  for (const [w, h] of [[346, 828], [276, 628], [346, 400], [232, 650], [232, 420]]) {
    const bs = layoutOf(rich, { w, h }).boxes
    for (let a = 0; a < bs.length; a++) for (let b = a + 1; b < bs.length; b++) {
      const p = bs[a], q = bs[b]
      assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${p.id} and ${q.id} overlap at ${w}×${h}`)
    }
  }
})

test('the keys walk the picture in reading order: the decision, then the path (the ✕ under the step it parts at), then the foot', () => {
  const l = layoutOf(diagramOf(intent, und), { w: 346, h: 828 })
  assert.deepEqual(l.order, ['problem', 'chosen', 'aside:0', 'open:0', 'point:1', 'before', 'point:2', 'point:0', 'within', 'watch:0', 'edge:0'])
  assert.equal(stepIn(l.order, undefined, 1), 'problem')
  assert.equal(stepIn(l.order, 'open:0', 1), 'point:1')
  assert.equal(stepIn(l.order, 'problem', -1), 'problem')
  assert.equal(stepIn(l.order, undefined, -1), 'edge:0')
})

test('a file on the Board finds every step at it, and a folder the steps under it', () => {
  const d = diagramOf(intent, { ...und, points: [...und.points, { label: 'Resume', text: 'Resuming clears pausedAt.', file: 'server/seats.ts' }] })
  assert.deepEqual(stepsAt(d, 'server/seats.ts'), ['point:1', 'point:3'])
  assert.deepEqual(stepsAt(d, 'server/billing'), ['point:2'])
  assert.deepEqual(stepsAt(d, 'server'), ['point:1', 'point:2', 'point:3'])
  assert.deepEqual(stepsAt(d, 'web/x.ts'), [])
})

test('dots only when a line per step cannot fit; then on balanced rows, evenly spaced', () => {
  assert.equal(layoutOf(rich, { w: 328, h: 540 }).mode, 'compact') // the board beside a list at 1920: still a line per step
  const l = layoutOf(rich, { w: 232, h: 420 })
  assert.equal(l.mode, 'dense')
  const dots = l.boxes.filter((b) => b.kind === 'step'), rows = [...new Set(dots.map((b) => b.y))]
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map((y) => dots.filter((b) => b.y === y).length), [6, 6])
  const xs = dots.filter((b) => b.y === rows[0]).map((b) => b.x), gaps = xs.slice(1).map((x, i) => x - xs[i])
  assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, 'evenly spaced')
})

// --- the case through the steps --------------------------------------------------------------------------------------
const playU: Understanding = {
  status: 'y', before: 'A 600-token result was sent as one append and the second append was lost.', check: 'append.ts has a test for two appends.',
  edges: ['The retry path in retry.ts is not covered.'],
  points: [
    { text: 'Users see the full result.' },
    { text: 'The writer splits a long result into chunks.', file: 'server/writer.ts', example: 'A 600-token result: sent as two appends' },
    { text: 'Each append is numbered so none is lost.', file: 'server/append.ts', example: 'The second append gets number = 2' },
    { text: 'A retry sends the chunk again.', file: 'server/retry.ts' },
  ],
}
test('valueOf: what the case is after the step, in a few characters', () => {
  assert.equal(valueOf('Adding Mira makes it 5,001'), '5,001')
  assert.equal(valueOf('Paused on day 3 of 30: counted. Paused the cycle before: skipped.'), 'counted')
  assert.equal(valueOf('paused = true'), 'true')
  assert.equal(valueOf('Resumed on day 10: charged 20 days'), 'charged 20')
  for (const t of ['The admin clicks Pause on her row in the table', 'supercalifragilisticexpialidocious']) assert.ok(valueOf(t).length <= 11, valueOf(t))
  assert.equal(valueOf('The admin clicks Pause on her row'), 'admin')
})
test('the case enters as a chip: the example\'s words before its colon', () => {
  assert.equal(subjectOf('Mira goes on leave on the 3rd: she is billed this cycle'), 'Mira goes on leave')
  assert.equal(diagramOf(intent, playU).trail.subject, '600-token result')
})
test('the divergence step: where the card\'s "before" shares words with a step; the first when none; none without a before', () => {
  const d = diagramOf(intent, playU)
  assert.equal(d.trail.fork, 0) // the writer / appends: "result", "append"
  const other = diagramOf(intent, { ...playU, before: 'Nothing at all of the sort.' })
  assert.equal(other.trail.fork, 0)
  const later = diagramOf(intent, { ...playU, before: 'A retry sent nothing and the chunk was lost for good in retry.ts.' })
  assert.equal(later.trail.fork, 2)
  assert.equal(diagramOf(intent, { ...playU, before: undefined }).trail.fork, undefined)
})
test('values are shortened and sit on the steps that have an example, not on the others', () => {
  const d = diagramOf(intent, playU)
  assert.deepEqual(d.steps.map((s) => s.value), ['sent as two', '2', undefined])
})
test('checks are attached to the steps they cover; what no step is named by goes to the foot', () => {
  const d = diagramOf(intent, playU)
  assert.equal(d.steps[1].cover, 'tested') // append.ts
  assert.equal(d.steps[2].cover, 'open') // retry.ts
  assert.equal(d.steps[0].cover, undefined)
  assert.deepEqual(d.trail.loose, []) // the check and the one not-covered both found their step
  const loose = diagramOf(intent, { ...playU, check: 'The whole flow was tried by hand.', edges: ['Trials are left alone.', 'Owners are refused.'] })
  assert.deepEqual(loose.trail.loose.map((x) => x.id), ['check', 'edge:all'])
  assert.ok(layoutOf(loose, { w: 346, h: 828 }).boxes.some((b) => b.id === 'edge:all'))
  const cv = coverOf(diagramOf(intent, playU))
  assert.equal(cv['point:2'], 'tested'); assert.equal(cv['point:3'], 'open'); assert.equal(cv['point:1'], undefined)
})
test('the layout: the chip, the steps with their values, the fork lane and the ✕ row under the step it parts at', () => {
  const l = layoutOf(diagramOf(intent, playU), { w: 346, h: 828 })
  const at = (id: string) => l.boxes.find((b) => b.id === id)!
  assert.equal(l.spineX, 27) // the Now track, its lane to the right of the Before track's
  assert.ok(at('case') && at('before') && at('point:1'))
  assert.ok(at('case').y < at('point:1').y && at('point:1').y < at('before').y && at('before').y < at('point:2').y, 'chip, fork step, ✕, next step')
  assert.equal(at('before').x, 0)
  assert.ok(at('point:1').x >= 16)
  assert.ok(l.wires.some((x) => x.id === 'before'))
  assert.equal(at('point:1').bare, undefined) // room for its value
})
test('no "before": one track, no lane, no ✕', () => {
  const l = layoutOf(diagramOf(intent, { ...playU, before: undefined }), { w: 346, h: 828 })
  assert.equal(l.spineX, 11)
  assert.ok(!l.boxes.some((b) => b.id === 'before') && !l.wires.some((x) => x.id === 'before'))
})
test('no example: the two tracks from the steps\' names alone, no values', () => {
  const d = diagramOf(intent, { ...playU, points: playU.points.map(({ example, ...p }) => p) })
  assert.ok(d.steps.every((s) => !s.value))
  assert.equal(d.trail.subject, 'Admins removed members') // the problem stands in for the case
  const l = layoutOf(d, { w: 346, h: 828 })
  assert.ok(l.boxes.some((b) => b.id === 'before') && l.boxes.some((b) => b.id === 'case'))
})
test('compact drops the values before it drops the names', () => {
  const rich2 = diagramOf(intent, { ...playU, points: [{ text: 'Done.' }, ...Array.from({ length: 12 }, (_, i) => ({ label: `Step ${i + 1} does a thing`, text: 'It does it.', file: `server/f${i}.ts`, example: 'count = 5,001' }))] })
  const l = layoutOf(rich2, { w: 346, h: 560 })
  assert.ok(l.height <= 560)
  const tight = layoutOf(rich2, { w: 346, h: 470 })
  assert.ok(tight.mode === 'dense' || tight.boxes.filter((b) => b.kind === 'step').every((b) => b.bare), 'values go first')
})
test('beats: the chip, each step in order, then the end', () => {
  const d = diagramOf(intent, playU)
  const beats = beatsOf(d)
  assert.deepEqual(beats.map((b) => b.mark), ['start', 'pass', 'pass', 'pass', 'end'])
  assert.deepEqual(beats.map((b) => b.at), ['case', 'point:1', 'point:2', 'point:3', 'point:0'])
  assert.deepEqual(beatsOf(diagramOf(intent, undefined)), [])
})
test('where the value does not fit beside the name, comfortable puts it under the name; compact drops it', () => {
  const d = diagramOf(intent, { ...playU, points: [{ text: 'Done.' }, { label: 'Count on every write', text: 'It counts.', example: 'Adding Mira: count 5,001', file: 'a.ts' }, { label: 'Read it', text: 'It reads.', file: 'b.ts' }] })
  const step = (w: number, h: number) => layoutOf(d, { w, h }).boxes.find((b) => b.id === 'point:1')!
  const c = step(210, 900)
  assert.ok(c.two && c.h > 40, 'under the name')
  assert.ok(step(210, 300).bare === true || step(210, 300).two === undefined)
  assert.ok(!step(400, 900).two && !step(400, 900).bare, 'beside the name when it fits')
})
