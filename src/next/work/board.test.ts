import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  answerFor,
  blockFor,
  blocksFor,
  checkpointsOf,
  exchangesOf,
  firstQuestion,
  firstSentence,
  gist,
  pathsIn,
  placeBox,
  pointerAt,
  stopsOf,
  totalsOf,
  type Known,
  type Rect,
} from './board.ts'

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
  assert.deepEqual(blocksFor(['server/billing/a.ts', 'server/billing/b.ts', 'server/seats.ts', 'nope'], blocks), [
    'server/billing',
    'server/seats.ts',
  ])
})

const area = { w: 1200, h: 700 },
  box = { w: 360, h: 420 }
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inArea = (p: { x: number; y: number }, s = area, pad = 12) =>
  p.x >= pad && p.y >= pad && p.x + box.w <= s.w - pad && p.y + box.h <= s.h - pad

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
  const tall = { w: 420, h: 1000 },
    wide = { x: 20, y: 40, w: 380, h: 100 }
  const p = placeBox(wide, tall, box)
  assert.equal(p.side, 'below')
  assert.ok(!overlaps({ x: p.x, y: p.y, ...box }, wide) && inArea(p, tall))
  // no room anywhere: on the board all the same
  const tiny = { w: 400, h: 300 },
    q = placeBox({ x: 100, y: 100, w: 200, h: 100 }, tiny, box)
  assert.ok(
    q.x >= 12 &&
      q.y >= 12 &&
      q.x + Math.min(box.w, tiny.w - 24) <= tiny.w - 12 &&
      q.y + Math.min(box.h, tiny.h - 24) <= tiny.h - 12,
  )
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
  nodes: {
    'server/billing': {
      summary: 'Invoices and proration.',
      responsibilities: ['Builds each cycle’s invoice', 'Prorates a resume'],
    },
  },
  touched: [
    {
      path: 'server/billing/invoice.ts',
      change: 'modified',
      before: 'Counted every seat.',
      after: 'Skips paused seats.',
      why: 'Paused seats are not billed.',
    },
    { path: 'server/seats.ts', change: 'modified', after: 'Writes pausedAt.', why: 'Everything reads it.' },
  ],
  changes: [
    { path: 'server/billing/invoice.ts', status: 'modified' },
    { path: 'server/billing/invoice.test.ts', status: 'added' },
    { path: 'server/seats.ts', status: 'modified' },
  ],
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
  assert.equal(
    answerFor('changed', file, known).body,
    '**Before** Counted every seat.\n\n**After** Skips paused seats.',
  )
  assert.equal(answerFor('why', file, known).body, 'Paused seats are not billed.')
  // not mapped and not changed: says so, never blank
  const auth = { name: 'auth', paths: ['server/auth'] }
  assert.equal(answerFor('what', auth, known).body, undefined) // no summary: nothing said in its place
  assert.deepEqual(answerFor('changed', auth, known).points, ['`session.ts` Refuses a paused seat at sign-in.'])
  assert.equal(answerFor('why', { name: 'web', paths: ['web'] }, known).title, 'web did not change')
  // the board's own line stands in for a missing summary
  assert.equal(answerFor('what', { name: 'web', paths: ['web'], summary: 'The app' }, known).body, 'The app')
  assert.equal(firstQuestion(billing, known), 'changed')
  assert.equal(firstQuestion(auth, known), 'what')
})

test('an answer names paths: whole, by a file name only one path has, or as a folder', () => {
  const all = [
    'server/seats.ts',
    'server/billing/invoice.ts',
    'server/billing/invoice.test.ts',
    'web/notify.ts',
    'server/notify.ts',
  ]
  assert.deepEqual(pathsIn('`server/billing/invoice.ts` skips it, and `seats.ts` writes pausedAt.', all), [
    'server/billing/invoice.ts',
    'server/seats.ts',
  ])
  assert.deepEqual(pathsIn('see notify.ts', all), []) // two files have that name: neither is guessed
  assert.deepEqual(pathsIn('All of server/billing/ changed.', all), ['server/billing'])
  assert.deepEqual(pathsIn('No: it is paused, not removed. e.g. and/or are words', all), [])
})

test('the tour stops: the story, each step, what does not belong', () => {
  assert.deepEqual(stopsOf(undefined), [{ key: 'story' }])
  const s = stopsOf({
    steps: [{ title: 'A', kind: 'core', what: 'x', lookFor: ['y'], paths: ['a.ts'] }],
    outOfScope: [{ path: 'package.json', reason: 'A bump' }],
  })
  assert.deepEqual(
    s.map((x) => x.key),
    ['story', 's0', 'scope'],
  )
  assert.deepEqual(s[1], {
    key: 's0',
    kind: 'core',
    title: 'A',
    what: 'x',
    why: undefined,
    check: ['y'],
    paths: ['a.ts'],
  })
  assert.deepEqual((s[2] as { paths: string[] }).paths, ['package.json'])
})

test('a line says what it is about in a few words', () => {
  const g: [string, string][] = [
    ['Smart rebase: rebased and pushed 6001', 'Rebased, pushed'],
    ['CI is still red on the current PR head', 'CI red'],
    ['Nothing has changed since my last answer.', 'Nothing changed'],
    ['You chose: Fix the test, publish, then refresh the PR body', 'You chose: fix test'],
    ['The meeting_done guard you chose is built, tested and committed.', 'meeting_done guard built'],
    ['Smart publish: pushed 5 fixes and posted 5 replies', 'Pushed 5 fixes'],
    ['## Done\n\n- I drafted the eval for the checkout flow, 12 cases.', 'Drafted eval for checkout flow'],
    ['CI is not green yet: lint fails.', 'CI not green'],
  ]
  for (const [text, want] of g) assert.equal(gist(text), want, text)
  for (const [text] of g)
    assert.ok(gist(text).split(' ').length <= 5 && gist(text).length <= 32, `short: ${gist(text)}`)
  assert.equal(firstSentence('## Done\n\nPushed it. Then more.'), 'Pushed it.')
})

const at = (m: number, d = 14) => new Date(Date.UTC(2026, 11, d, 10, m)).toISOString()
const feed = [
  { at: at(0), kind: 'section', text: 'Review' },
  { at: at(1), kind: 'tool', text: 'server/seats.ts' },
  { at: at(2), kind: 'text', text: 'Reading the diff.' },
  { at: at(3), kind: 'text', text: 'Should the seats flag stay for one more release?' },
  { at: at(4), kind: 'you', text: 'Keep it.' },
  { at: at(5), kind: 'text', text: 'Kept: `server/seats.ts` still reads it.' },
  { at: at(6), kind: 'text', text: 'The seats flag is kept for one more release.' },
  { at: at(7), kind: 'result', text: '## Done', costUsd: 0.5 },
  { at: at(8), kind: 'event', text: 'dev2 pushed 2 commits' },
  { at: at(9), kind: 'event', text: 'CI failed: 1 test failing' },
  { at: at(10), kind: 'event', text: 'CI failed: 1 test failing' },
  { at: at(11), kind: 'section', text: 'Smart rebase' },
  { at: at(12), kind: 'result', text: 'Smart rebase: rebased and pushed 6001', costUsd: 0.8 },
  { at: at(13), kind: 'section', text: 'Your reply' },
  { at: at(14), kind: 'you', text: 'Anything new?' },
  { at: at(15), kind: 'result', text: 'Nothing has changed since my last answer.', costUsd: 0.9 },
  { at: at(16), kind: 'section', text: 'Your reply' },
  { at: at(17), kind: 'you', text: 'And now?' },
  { at: at(18), kind: 'result', text: 'Nothing has changed since my last answer.', costUsd: 1 },
  { at: at(19), kind: 'section', text: 'Revise' },
  { at: at(20), kind: 'error', text: 'It stopped' },
]

test('the history as checkpoints: one line per thing that happened, its content in a few words, repeats counted', () => {
  const c = checkpointsOf(feed)
  assert.deepEqual(
    c.map((x) => [x.label, x.times ?? 1]),
    [
      ['Asked you: seats flag', 1],
      ['You: keep it', 1],
      ['Seats flag kept', 1],
      ['Pushed 2 commits', 1],
      ['CI red: 1 test', 2],
      ['Rebased, pushed', 1],
      ['You: anything new?', 1],
      ['Nothing changed', 2],
      ['Revise failed', 1],
    ],
  ) // (asked again and nothing again: one line, ×2)
  assert.ok(!c.some((x) => /Your (done|started)|started$/.test(x.label)), 'a run is one line, never "Your done"')
  assert.equal(c[5].icon, 'rebase')
  assert.equal(c[5].chapter, `${at(11)}|Smart rebase`) // it goes to its chapter of the Activity
  assert.equal(c[2].exchange, exchangesOf(feed)[1].key) // the reply's line is its exchange's
  assert.equal(c[3].exchange, undefined)
  // the run at work: one line with its name, a spinner
  const live = checkpointsOf(
    [...feed, { at: at(21), kind: 'section', text: 'Smart publish' }, { at: at(22), kind: 'tool', text: 'git push' }],
    { since: at(21) },
  )
  assert.deepEqual([live.at(-1)!.label, live.at(-1)!.live], ['Smart publish…', true])
  assert.deepEqual(checkpointsOf([]), [])
  // the same "nothing changed" one after another: one line, ×2
  const twice = checkpointsOf([
    { at: at(0), kind: 'section', text: 'Check' },
    { at: at(1), kind: 'result', text: 'Nothing changed.' },
    { at: at(2), kind: 'section', text: 'Check' },
    { at: at(3), kind: 'result', text: 'Nothing new here.' },
  ])
  assert.deepEqual(
    twice.map((x) => [x.label, x.times]),
    [['Nothing changed', 2]],
  )
})

test('the chat as exchanges: your words and the agent’s latest words, a run nobody asked for, and what was drawn', () => {
  const x = exchangesOf(feed)
  assert.deepEqual(
    x.map((e) => [e.kind, e.n, e.reply]),
    [
      ['run', 1, 'Should the seats flag stay for one more release?'],
      ['you', 2, 'The seats flag is kept for one more release.'],
      ['run', 3, 'Smart rebase: rebased and pushed 6001'],
      ['you', 4, 'Nothing has changed since my last answer.'],
      ['you', 5, 'Nothing has changed since my last answer.'],
      ['run', 6, undefined],
    ],
  )
  assert.equal(x[5].failed, true)
  assert.equal(exchangesOf([{ at: at(0), kind: 'you', text: 'Hello' }])[0].reply, undefined)
  assert.equal(
    exchangesOf([
      { at: at(0), kind: 'you', text: 'Go' },
      { at: at(1), kind: 'result', text: 'Done' },
    ])[0].reply,
    'Done',
  )
  const ops = [{ op: 'focus' as const, at: 'checks' }]
  assert.deepEqual(
    exchangesOf([
      { at: at(0), kind: 'you', text: 'Go' },
      { at: at(1), kind: 'text', text: 'Done', board: ops },
      { at: at(2), kind: 'result', text: 'Done', board: ops },
    ])[0].ops,
    ops,
  )
})

test('the totals: since when, how many exchanges, what it cost', () => {
  assert.deepEqual(totalsOf(feed), { since: at(0), exchanges: 3, cost: 1 })
})

test('real lines: a lead-in goes, ids stay whole, the page’s own id goes, and work you asked for is one line with its outcome', () => {
  const go =
    "Go ahead with:\n- Post the rewritten ship reply in Martin's SEC-415 thread\n- Mark 4980 ready for review so CI runs\n- Leave WA-1524 in progress"
  assert.equal(gist(go), 'Post rewritten ship reply +2')
  assert.equal(
    gist("Go ahead with: - Post the rewritten ship reply in Martin's SEC-415 thread - Mark 4980 ready for review"),
    'Post rewritten ship reply +1',
  )
  assert.equal(gist('WA-1524 stays In Progress until the PR merges.', 4, ['WA-1524']), 'Stays In Progress')
  assert.equal(gist('WA-1524 stays In Progress until the PR merges.'), 'WA-1524 stays In Progress')
  assert.equal(gist("I didn't move WA-1524: it waits for review.", 4, ['WA-1524']), "Didn't move")
  assert.equal(gist('Did two of three: posted the reply and marked #4980 ready.'), 'Posted reply')
  assert.equal(gist('Belongs to DA-869, not this ticket.'), 'Belongs to DA-869')
  assert.equal(gist('Mark 4980 ready for review'), 'Mark 4980 ready for review')
  for (const t of [go, 'WA-1524 stays In Progress', 'Belongs to DA-869'])
    assert.ok(!/\b[A-Z]+-(?!\d)/.test(gist(t)), `no id cut at its hyphen: ${gist(t)}`)
  const c = checkpointsOf(
    [
      { at: at(0), kind: 'section', text: 'Your reply' },
      { at: at(1), kind: 'you', text: go },
      { at: at(2), kind: 'result', text: "Posted the reply in Martin's SEC-415 thread and marked #4980 ready." },
      { at: at(3), kind: 'section', text: 'Your reply' },
      { at: at(4), kind: 'you', text: 'Is WA-1524 still in progress?' },
      { at: at(5), kind: 'result', text: 'WA-1524 stays In Progress until #4980 merges.' },
    ],
    undefined,
    ['WA-1524'],
  )
  assert.deepEqual(
    c.map((x) => [x.label, !!x.byYou]),
    [
      ['Posted reply to Martin', true],
      ['Stays In Progress', true],
    ],
  )
})

test('a gist ends on a whole phrase: never a possessive, a little word or an adjective waiting for its noun', () => {
  assert.equal(gist("Posted the reply in Martin's SEC-415 thread and marked #4980 ready."), 'Posted reply to Martin')
  assert.equal(
    gist(
      "Did two of three:\n\n- Posted the rewritten ship reply in Martin's SEC-415 thread, linking the new endpoint",
      3,
    ),
    'Posted ship reply',
  )
  assert.equal(gist('Whose seat counts toward the plan minimum?', 2), 'Whose seat')
  assert.equal(
    gist('Kept: #301 holds only the endpoint changes for server/api/meetings.ts.'),
    '#301 holds endpoint changes',
  )
  const ends = /\b(in|on|of|for|to|the|a|an|and|or|toward)$|['’]s$/i
  for (const t of [
    "Posted the reply in Martin's SEC-415 thread",
    'Holds only the endpoint changes for the meetings API',
    'Waiting for nx run lint on the CI.',
    'Whose seat counts toward the plan minimum?',
  ])
    for (const n of [2, 3, 4]) assert.ok(!ends.test(gist(t, n)), `${n}: ${gist(t, n)}`)
})
