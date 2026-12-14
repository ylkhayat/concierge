import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutMap } from './mapLayout.ts'
import { attach, mapNodes, mapOf, resolveKey, rollUp, termOf, type Term } from './mindmap.ts'
import { treeOf } from './whiteboard.ts'

const intent = { status: 's', problem: 'Admins removed members on leave to stop paying, and lost their history.', chosen: { label: 'A paused state on the seat', why: 'It keeps everything.' },
  setAside: [{ label: 'A cheaper read-only seat', why: 'Needs finance.' }], watch: ['Invoices may differ by a cent.'], sources: [], open: ['Does a paused seat count toward the minimum?'] }
const understanding = { status: 's', before: 'Removing was the only way to stop paying.', check: 'Proration on resume, to the cent.', changed: 'Resume prorates by days.', edges: ['1 → 3: the pause feeds the invoice'],
  points: [{ text: 'An admin pauses a seat.', label: 'Pause on the row', file: 'web/members/MemberRow.tsx', lines: '40-58' }, { text: 'Pausing writes pausedAt.', file: 'server/seats.ts', lines: '44-60' },
    { text: 'The invoice counts active seats.', file: 'server/billing/invoice.ts', lines: '88-104' }] }
const domain = { headSha: 'x', at: '', costUsd: 0, headline: 'h', outcome: 'Teams keep a member\'s history', contexts: [{ name: 'Seats', meaning: 'm', touched: true }, { name: 'Billing', meaning: 'm', touched: true }],
  entities: [{ name: 'Seat', context: 'Seats', change: 'changed', meaning: 'm' }, { name: 'Invoice', context: 'Billing', change: 'changed', meaning: 'm' }],
  rules: [{ rule: 'A paused seat is not billed', change: 'added' }, { rule: 'An owner cannot be paused', change: 'added' }], journey: [{ actor: 'Admin', step: 'Pauses a member', change: 'added' }],
  events: [{ name: 'Seat paused', when: 'on pause' }], screens: [], glossary: [], questions: [] }
const keys = (t: Term): string[] => [t.key, ...t.parts.flatMap(keys)]
const tech = mapOf({ lens: 'technical', title: 'feat(billing): pause a seat', intent: intent as never, understanding: understanding as never, checks: [{ name: 'lint', tone: 'fail' }] })
const biz = mapOf({ lens: 'business', title: 'feat(billing): pause a seat', intent: intent as never, understanding: understanding as never, domain: domain as never })

test('the work as one Term: Problem, Solution, Outcome are its parts, the lens cuts the Solution', () => {
  assert.deepEqual(tech.parts.map((p) => p.key), ['problem', 'solution', 'outcome'])
  assert.equal(tech.term, 'pause a seat')
  assert.equal(tech.parts[1].term, 'A paused state')
  assert.deepEqual(tech.parts[1].parts.map((p) => p.key), ['solution/given', 'solution/process', 'solution/gives'])
  assert.deepEqual(keys(tech).filter((k) => k.startsWith('solution/process/')), ['solution/process/0', 'solution/process/1', 'solution/process/2'])
  assert.equal(tech.parts[1].parts[1].parts[0].term, 'Pause on the row')
  assert.deepEqual(tech.parts[1].parts[1].parts[0].links, [{ to: 'solution/process/2', label: 'the pause feeds' }])
  assert.ok(keys(tech).includes('solution/gives/check/lint'))
  assert.deepEqual(biz.parts[1].parts.map((p) => p.key), ['solution/seats', 'solution/billing', 'solution/rules', 'solution/journey', 'solution/events'])
  assert.equal(biz.parts[1].parts[0].parts[0].parts[0]?.term, 'A paused seat') // the rule naming the seat hangs under it
  // the Problem and the Outcome are the same in both lenses
  assert.deepEqual(keys(tech.parts[0]), keys(biz.parts[0]))
})

test('anything missing: fewer parts, one quiet "not written yet" with its action, never a crash', () => {
  const go = () => {}
  const none = mapOf({ lens: 'business', title: 'fix: x', write: { business: { label: 'Write it', go } } })
  assert.deepEqual(none.parts[1].parts.map((p) => [p.key, p.kind]), [['solution/missing', 'missing']])
  assert.equal(none.parts[1].parts[0].act?.go, go)
  assert.deepEqual(none.parts[0].parts, []); assert.deepEqual(none.parts[2].parts, [])
  assert.equal(mapOf({ lens: 'technical', title: '' }).parts[1].parts[0].key, 'solution/missing')
  assert.equal(termOf('Round after summing, not per line'), 'Round after summing')
})

test('a concern goes to the most specific term that owns it, and up when unsure', () => {
  const c = (path?: string, line?: number, said = 'Why?') => ({ path, line, said })
  assert.equal(attach(c('server/seats.ts', 50), tech, 'technical'), 'solution/process/1') // its file, at its line
  assert.equal(attach(c('server/seats.ts', 999), tech, 'technical'), 'solution/process/1') // its file
  assert.equal(attach(c('server/billing/prorate.ts', 3), tech, 'technical'), 'solution/process/2') // its folder's step
  assert.equal(attach(c('docs/readme.md', 3), tech, 'technical'), 'solution/process') // nothing near: Process
  assert.equal(attach(c(undefined), tech, 'technical'), 'solution') // on the PR as a whole
  assert.equal(attach(c(undefined, undefined, 'Is this in the scope of the ticket?'), tech, 'technical'), 'problem')
  assert.equal(attach(c('x.ts', 1), mapOf({ lens: 'technical', title: 't' }), 'technical'), 'solution') // no steps: the Solution
  assert.equal(attach(c('server/billing.ts', 1, 'A paused seat should still be billed'), biz, 'business'), 'solution/seats/seat/rule-0')
  assert.equal(attach(c('server/billing.ts', 1, 'The invoice total drifts'), biz, 'business'), 'solution/billing/invoice')
  assert.equal(attach(c('server/x.ts', 1, 'Rename this'), biz, 'business'), 'solution')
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
  const red = rollUp(tech, new Map([['solution/process/1', [c('a', 'open'), c('b', 'resolved')]], ['solution/process', [c('c', 'reopened')]], ['problem', [c('d', 'answered')]]]))
  assert.equal(red.get('solution/process/1'), 1); assert.equal(red.get('solution/process'), 2); assert.equal(red.get('solution'), 2); assert.equal(red.get('work'), 2); assert.equal(red.get('problem'), 0)
})

const concerns = Array.from({ length: 24 }, (_, i) => ({ key: `thread:${i}`, path: ['server/seats.ts', 'server/billing/invoice.ts', undefined][i % 3], line: 50, said: 'x', words: `Concern ${i}`, state: i % 4 ? 'open' : 'resolved', updates: [] })) as never[]
const laidOf = (root: Term, view: { focus?: string; open?: string[] }, area: { w: number; h: number }) => {
  const t = treeOf(mapNodes(root, concerns, 'technical').nodes)
  return layoutMap(t, { focus: view.focus, open: new Set(view.open ?? []), closed: new Set() }, area)
}

test('the layout: nothing over anything, nothing off the board, at every room, open or closed', () => {
  for (const area of [{ w: 470, h: 380 }, { w: 860, h: 560 }, { w: 300, h: 600 }]) for (const view of [{}, { open: ['solution'] }, { focus: 'solution', open: ['solution/process'] }]) {
    const laid = laidOf(tech, view, area)
    const solid = laid.items.filter((i) => i.type !== 'region' && i.type !== 'text')
    for (const b of laid.items) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= area.w + 0.5 && b.y + b.h <= area.h + 0.5, `${JSON.stringify(view)} @${area.w}: ${b.id} off the board`)
    for (const a of solid) for (const b of solid) if (a !== b) assert.ok(a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5, `${JSON.stringify(view)} @${area.w}: ${a.id} over ${b.id}`)
    for (const b of solid) assert.ok(b.h >= 28, `${b.id} too small to read`)
  }
})

test('the lens re-lays the Solution only; opening a part keeps its siblings in order', () => {
  const area = { w: 860, h: 560 }
  const a = laidOf(tech, {}, area), b = laidOf(biz, {}, area)
  for (const k of ['problem', 'outcome']) assert.deepEqual(a.rectOf(k), b.rectOf(k), k)
  const o = laidOf(tech, { open: ['solution'] }, area), xs = ['problem', 'solution', 'outcome'].map((k) => o.rectOf(k)!.x)
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2], 'Problem, Solution, Outcome left to right')
  const p = laidOf(tech, { focus: 'solution', open: ['solution/process'] }, area), ys = ['solution/given', 'solution/gives'].map((k) => p.rectOf(k)!)
  assert.ok(ys[0].x < p.rectOf('solution/process')!.x && ys[1].x > p.rectOf('solution/process')!.x, 'Input left of the open Process, Output right of it')
})
