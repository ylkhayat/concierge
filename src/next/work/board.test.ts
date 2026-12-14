import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerFor, areasOf, blockAnswer, blockFor, blockOfExchange, blocksFor, checkpointsOf, exchangesOf, firstQuestion, layoutBoard, pathsIn, placeBox, pointerAt, stopsOf, type BoardBlock, type Known, type Rect } from './board.ts'

const blocks = [
  { id: 'server', paths: ['server'] },
  { id: 'server/billing', paths: ['server/billing'] },
  { id: 'server/seats.ts', paths: ['server/seats.ts'] },
  { id: 'web', paths: ['web', 'apps/web'] },
]

test('a path lands on its own block, else on the nearest drawn ancestor, else on none', () => {
  assert.equal(blockFor('server/seats.ts', blocks), 'server/seats.ts')
  assert.equal(blockFor('server/billing/invoice.ts', blocks), 'server/billing') // not drawn: its folder
  assert.equal(blockFor('server/auth/session.ts', blocks), 'server') // its folder isn't drawn either: the system
  assert.equal(blockFor('apps/web/members/Row.tsx', blocks), 'web') // a system of several paths
  assert.equal(blockFor('server-old/x.ts', blocks), undefined) // a prefix of a name is not a folder
  assert.equal(blockFor('package.json', blocks), undefined)
  assert.equal(blockFor('package.json', [...blocks, { id: 'root', paths: [''] }]), 'root') // the root holds everything, last
  assert.deepEqual(blocksFor(['server/billing/a.ts', 'server/billing/b.ts', 'server/seats.ts', 'nope'], blocks), ['server/billing', 'server/seats.ts'])
})

const area = { w: 1200, h: 700 }, box = { w: 360, h: 420 }
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inArea = (p: { x: number; y: number }, s = area, pad = 12) => p.x >= pad && p.y >= pad && p.x + box.w <= s.w - pad && p.y + box.h <= s.h - pad

test('the box goes beside the block where it fits: never over it, never off the board', () => {
  const cases: [Rect, string][] = [
    [{ x: 100, y: 100, w: 236, h: 100 }, 'right'], // room at the right
    [{ x: 800, y: 300, w: 236, h: 100 }, 'left'], // the right edge is near: the left
    [{ x: 60, y: 560, w: 236, h: 100 }, 'right'], // low on the board: lifted to stay on it
  ]
  for (const [b, side] of cases) {
    const p = placeBox(b, area, box)
    assert.equal(p.side, side)
    assert.ok(!overlaps({ x: p.x, y: p.y, ...box }, b), `over the block at ${JSON.stringify(b)}`)
    assert.ok(inArea(p), `off the board at ${JSON.stringify(b)}: ${JSON.stringify(p)}`)
  }
  // a narrow, tall board with a wide block: below it, centred on it
  const tall = { w: 420, h: 1000 }, wide = { x: 20, y: 40, w: 380, h: 100 }
  const p = placeBox(wide, tall, box)
  assert.equal(p.side, 'below')
  assert.ok(!overlaps({ x: p.x, y: p.y, ...box }, wide) && inArea(p, tall))
  // no room anywhere: on the board all the same
  const tiny = { w: 400, h: 300 }, q = placeBox({ x: 100, y: 100, w: 200, h: 100 }, tiny, box)
  assert.ok(q.x >= 12 && q.y >= 12 && q.x + Math.min(box.w, tiny.w - 24) <= tiny.w - 12 && q.y + Math.min(box.h, tiny.h - 24) <= tiny.h - 12)
})

test('the pointer rests inside the block, on the side of the box', () => {
  const b = { x: 100, y: 100, w: 236, h: 100 }
  for (const side of ['right', 'left', 'below', 'above'] as const) {
    const p = pointerAt(b, side)
    assert.ok(p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h, side)
  }
  assert.ok(pointerAt(b, 'right').x > pointerAt(b, 'left').x)
})

const known: Known = {
  nodes: { 'server/billing': { summary: 'Invoices and proration.', responsibilities: ['Builds each cycle’s invoice', 'Prorates a resume'] } },
  touched: [
    { path: 'server/billing/invoice.ts', change: 'modified', before: 'Counted every seat.', after: 'Skips paused seats.', why: 'Paused seats are not billed.' },
    { path: 'server/seats.ts', change: 'modified', after: 'Writes pausedAt.', why: 'Everything reads it.' },
  ],
  changes: [{ path: 'server/billing/invoice.ts', status: 'modified' }, { path: 'server/billing/invoice.test.ts', status: 'added' }, { path: 'server/seats.ts', status: 'modified' }],
  impact: [{ path: 'server/auth/session.ts', reason: 'Refuses a paused seat at sign-in.' }],
}

test('a block answers what it is, what changed and why from what is loaded', () => {
  const billing = { name: 'billing', paths: ['server/billing'] }
  const what = answerFor('what', billing, known)
  assert.match(what.body!, /Invoices and proration/)
  assert.deepEqual(what.points, ['Builds each cycle’s invoice', 'Prorates a resume'])
  const changed = answerFor('changed', billing, known)
  assert.equal(changed.title, '2 files changed in billing')
  assert.deepEqual(changed.points, ['`invoice.ts` modified: Skips paused seats.', '`invoice.test.ts` added'])
  assert.deepEqual(answerFor('why', billing, known).points, ['Paused seats are not billed.'])
  // a file: its own before and after, and its why
  const file = { name: 'invoice.ts', paths: ['server/billing/invoice.ts'] }
  assert.equal(answerFor('changed', file, known).body, '**Before** Counted every seat.\n\n**After** Skips paused seats.')
  assert.equal(answerFor('why', file, known).body, 'Paused seats are not billed.')
  // not mapped and not changed: says so, never blank
  const auth = { name: 'auth', paths: ['server/auth'] }
  assert.match(answerFor('what', auth, known).body!, /no summary/)
  assert.deepEqual(answerFor('changed', auth, known).points, ['`session.ts` Refuses a paused seat at sign-in.'])
  assert.equal(answerFor('why', { name: 'web', paths: ['web'] }, known).title, 'web did not change')
  // the board's own line stands in for a missing summary
  assert.equal(answerFor('what', { name: 'web', paths: ['web'], summary: 'The app' }, known).body, 'The app')
  assert.equal(firstQuestion(billing, known), 'changed')
  assert.equal(firstQuestion(auth, known), 'what')
})

test('an answer names paths: whole, by a file name only one path has, or as a folder', () => {
  const all = ['server/seats.ts', 'server/billing/invoice.ts', 'server/billing/invoice.test.ts', 'web/notify.ts', 'server/notify.ts']
  assert.deepEqual(pathsIn('`server/billing/invoice.ts` skips it, and `seats.ts` writes pausedAt.', all), ['server/billing/invoice.ts', 'server/seats.ts'])
  assert.deepEqual(pathsIn('see notify.ts', all), []) // two files have that name: neither is guessed
  assert.deepEqual(pathsIn('All of server/billing/ changed.', all), ['server/billing'])
  assert.deepEqual(pathsIn('No: it is paused, not removed. e.g. and/or are words', all), [])
})

test('the tour stops: the story, each step, what does not belong', () => {
  assert.deepEqual(stopsOf(undefined), [{ key: 'story' }])
  const s = stopsOf({ steps: [{ title: 'A', kind: 'core', what: 'x', lookFor: ['y'], paths: ['a.ts'] }], outOfScope: [{ path: 'package.json', reason: 'A bump' }] })
  assert.deepEqual(s.map((x) => x.key), ['story', 's0', 'scope'])
  assert.deepEqual(s[1], { key: 's0', kind: 'core', title: 'A', what: 'x', why: undefined, check: ['y'], paths: ['a.ts'] })
  assert.deepEqual((s[2] as { paths: string[] }).paths, ['package.json'])
})

const at = (m: number) => new Date(Date.UTC(2026, 11, 14, 10, m)).toISOString()
const feed = [
  { at: at(0), kind: 'section', text: 'Review' },
  { at: at(1), kind: 'tool', text: 'server/seats.ts' },
  { at: at(2), kind: 'text', text: 'Reading the diff.' },
  { at: at(3), kind: 'text', text: 'Keep the seats flag for one more release?' },
  { at: at(4), kind: 'you', text: 'Keep it.' },
  { at: at(5), kind: 'text', text: 'Kept: `server/seats.ts` still reads it.' },
  { at: at(6), kind: 'text', text: 'More words.' },
  { at: at(7), kind: 'result', text: '## Done' },
  { at: at(8), kind: 'event', text: 'dev2 pushed 2 commits' },
  { at: at(9), kind: 'event', text: 'CI failed: test (unit)' },
  { at: at(10), kind: 'event', text: 'CI failed again' },
  { at: at(11), kind: 'section', text: 'Revise' },
  { at: at(12), kind: 'error', text: 'It stopped' },
  { at: at(13), kind: 'you', text: 'Why?', lane: 'understanding' },
  { at: at(14), kind: 'text', text: 'Because.', lane: 'understanding' },
]

test('the activity as checkpoints: a few words each, never a tool call, the same one twice in a row once', () => {
  const c = checkpointsOf(feed)
  assert.deepEqual(c.map((x) => x.label), ['Review started', 'Asked you', 'You answered', 'Agent replied', 'Review done', 'Pushed 2 commits', 'CI red', 'Revise started', 'Revise failed', 'You asked', 'Understanding answered'])
  assert.ok(c.every((x) => x.label.split(' ').length <= 3), 'at most three words')
  assert.equal(c[6].index, 10) // the CI red twice: one checkpoint, at the later line
  const live = checkpointsOf(feed, { since: at(15) })
  assert.deepEqual(live.at(-1), { key: 'live', icon: 'working', label: 'Working', at: at(15), index: feed.length - 1, live: true })
  assert.deepEqual(checkpointsOf([]), [])
})

test('the chat as exchanges: your words and the agent’s latest words after them', () => {
  const x = exchangesOf(feed)
  assert.deepEqual(x.map((e) => [e.n, e.ask, e.reply]), [[1, 'Keep it.', 'More words.'], [2, 'Why?', 'Because.']])
  // asked, not answered yet: no reply (the agent is thinking)
  assert.equal(exchangesOf([{ at: at(0), kind: 'you', text: 'Hello' }])[0].reply, undefined)
  // a run's end says "Done" only when nothing was said before it
  assert.equal(exchangesOf([{ at: at(0), kind: 'you', text: 'Go' }, { at: at(1), kind: 'result', text: 'Done' }])[0].reply, 'Done')
})

const blocksB: BoardBlock[] = [
  { id: 'subject', kind: 'subject', title: '#107', paths: [] },
  ...areasOf([{ path: 'server/seats.ts', status: 'modified' }, { path: 'server/billing/invoice.ts', status: 'modified' }, { path: 'server/billing/invoice.test.ts', status: 'added' }, { path: 'web/members/Row.tsx', status: 'modified' }, { path: 'package.json', status: 'modified' }]),
  { id: 'checks', kind: 'checks', title: 'Checks', sub: '2 failing', tone: 'fail', paths: [] },
  { id: 'q:intent', kind: 'question', title: 'Intent', sub: '2 open', paths: [], points: ['A?', 'B?'] },
]

test('the areas of a change: its files by folder, as deep as keeps them few', () => {
  const a = areasOf([{ path: 'server/seats.ts', status: 'modified' }, { path: 'server/billing/invoice.ts', status: 'modified' }, { path: 'server/billing/invoice.test.ts', status: 'added' }, { path: 'web/members/Row.tsx', status: 'modified' }, { path: 'package.json', status: 'modified' }])
  assert.deepEqual(a.map((b) => b.paths[0]), ['server/billing', 'server', 'web/members', 'package.json'])
  assert.equal(a[0].sub, '2 files · server/billing')
  assert.equal(areasOf(Array.from({ length: 20 }, (_, i) => ({ path: `d${i}/f.ts`, status: 'added' }))).length, 6)
})

test('a reply lands on the block it names, else where you asked, else on the work', () => {
  const ex = { key: 'k', n: 1, ask: 'x', at: at(0), index: 0 }
  assert.equal(blockOfExchange({ ...ex, reply: 'See `server/billing/invoice.ts`.' }, blocksB), 'area:server/billing')
  assert.equal(blockOfExchange({ ...ex, reply: 'Nothing named.' }, blocksB, 'checks'), 'checks')
  assert.equal(blockOfExchange({ ...ex, reply: 'Nothing named.' }, blocksB), 'subject')
  assert.equal(blockOfExchange(ex, blocksB, 'gone'), 'subject')
  assert.deepEqual(blockAnswer(blocksB.at(-1)!, 'what'), { title: 'Intent: 2 open', points: ['A?', 'B?'] })
})

test('the board: the work at the centre, every block on it, none over another, at every size', () => {
  for (const area of [{ w: 1100, h: 700 }, { w: 700, h: 600 }, { w: 420, h: 480 }, { w: 900, h: 300 }]) {
    const r = layoutBoard(blocksB, area)
    assert.equal(r.size, blocksB.length)
    const all = [...r.values()]
    for (const x of all) assert.ok(x.x >= 0 && x.y >= 0 && x.x + x.w <= area.w + 0.5 && x.y + x.h <= area.h + 0.5, `off the board at ${area.w}x${area.h}: ${JSON.stringify(x)}`)
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b), `two blocks overlap at ${area.w}x${area.h}`)))
    const c = r.get('subject')!
    assert.ok(Math.abs(c.x + c.w / 2 - area.w / 2) < 1, 'centred across')
    assert.ok(all.filter((x) => x !== c && x.y < c.y).length === 4 && all.filter((x) => x.y > c.y).length === 2, 'areas above, the rest below')
  }
})
