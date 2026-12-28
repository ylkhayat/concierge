import assert from 'node:assert/strict'
import test from 'node:test'
import {
  concernOf,
  concernsOf,
  concernWords,
  linesOf,
  progressOf,
  ROUND_WORD,
  settled,
  UPDATE_WORD,
} from './feedback.ts'

const T = (o: Record<string, unknown> = {}) => ({
  thread: 1,
  path: 'a.ts',
  line: 4,
  resolved: false,
  by: 'rev',
  at: '2026-12-01T10:00:00Z',
  said: 'Why not reuse the helper here?',
  talk: [{ by: 'rev', at: '2026-12-01T10:00:00Z' }],
  ...o,
})
const state = (t: ReturnType<typeof T>, pr = {}) => concernOf(t as never, pr).state

test('a concern’s state, from what the page has', () => {
  assert.equal(state(T()), 'open')
  assert.equal(state(T({ resolved: true })), 'resolved')
  assert.equal(state(T({ outdated: true })), 'outdated')
  // a reply drafted after the reviewer's word, a fix waiting: Fix marked; a draft alone stays Open
  assert.equal(
    state(T(), { replied: { 1: { state: 'draft', at: '2026-12-01T11:00:00Z' } }, fixWaiting: true }),
    'marked',
  )
  assert.equal(state(T(), { replied: { 1: { state: 'draft', at: '2026-12-01T11:00:00Z' } } }), 'open')
  // posted: Published; your word last and no fix landed: Answered; a fix landed after it was asked: Published
  assert.equal(state(T(), { replied: { 1: { state: 'posted', at: '2026-12-01T11:00:00Z' } } }), 'published')
  const answered = T({
    talk: [
      { by: 'rev', at: '2026-12-01T10:00:00Z' },
      { by: 'me', at: '2026-12-01T12:00:00Z', mine: true },
    ],
  })
  assert.equal(state(answered), 'answered')
  assert.equal(state(answered, { fixLandedAt: '2026-12-01T11:30:00Z' }), 'published')
  // the reviewer spoke after your answer: Reopened
  assert.equal(
    state(
      T({
        talk: [
          { by: 'rev', at: '1' },
          { by: 'me', at: '2', mine: true },
          { by: 'rev', at: '3' },
        ],
      }),
    ),
    'reopened',
  )
  // a draft older than the reviewer's newest word answers nothing new
  assert.equal(
    state(
      T({
        talk: [
          { by: 'rev', at: '2026-12-01T10:00:00Z' },
          { by: 'rev', at: '2026-12-02T10:00:00Z' },
        ],
      }),
      { replied: { 1: { state: 'draft', at: '2026-12-01T11:00:00Z' } }, fixWaiting: true },
    ),
    'open',
  )
})

test('missing fields: Open, never settled on a guess', () => {
  assert.equal(state({ resolved: false, talk: [] } as never), 'open')
  assert.equal(state({ resolved: false } as never), 'open')
  // an older server: no threads, only the comments waiting on you
  const cs = concernsOf({
    waitingRefs: [
      { id: 'c1', db: 5, thread: 7, path: 'a.ts', line: 3, said: 'Rename this' },
      { id: 'c2', db: 6 },
    ],
  })
  assert.deepEqual(
    cs.map((c) => c.state),
    ['open', 'open'],
  )
  assert.equal(cs[1].words, 'A comment on the PR')
})

test('the updates, newest last', () => {
  const u = concernOf(
    T({
      talk: [
        { by: 'rev', at: '2026-12-01T10:00:00Z' },
        { by: 'me', at: '2026-12-01T12:00:00Z', mine: true },
      ],
      resolved: true,
    }) as never,
    {},
  ).updates.map((x) => x.kind)
  assert.deepEqual(u, ['asked', 'replied', 'resolved'])
})

test('the board’s order and the progress bar', () => {
  const cs = concernsOf({
    threads: [
      T({ thread: 1, resolved: true }),
      T({ thread: 2 }),
      T({
        thread: 3,
        talk: [
          { by: 'r', at: '1' },
          { by: 'm', at: '2', mine: true },
          { by: 'r', at: '3' },
        ],
      }),
    ] as never,
    waitingRefs: [{ id: 'x', db: 9, said: 'And the docs?' }],
  })
  assert.deepEqual(
    cs.map((c) => c.state),
    ['reopened', 'open', 'open', 'resolved'],
  )
  const p = progressOf(cs)
  assert.equal(p.done, 1)
  assert.equal(p.all, 4)
  assert.equal(p.segs.length, 4)
  assert.ok(settled('answered') && !settled('marked'))
  assert.equal(linesOf({ line: 48, start: 42 }), 'L42–48')
  assert.equal(linesOf({ line: 9 }), 'L9')
  assert.equal(linesOf({}), undefined)
})

test('a concern in a few words: its first clause, never ending on a little word', () => {
  assert.equal(
    concernWords('Round after summing, not per line: cents drift on long invoices.'),
    'Round after summing, not per line',
  )
  assert.equal(concernWords('Name this rate, a bare 0.5 says nothing.'), 'Name this rate, a bare 0.5 says')
  assert.equal(concernWords('nit: typo in the comment.'), 'typo in the comment')
  assert.equal(concernWords('This test name says nothing about the paused case.'), 'This test name says nothing')
})

test('1, 6 and 24 concerns fit the board focused on the review, at 1440 and 1920, nothing over anything', async () => {
  const { feedbackNodes } = await import('./feedback.ts')
  const { layoutBoard, treeOf } = await import('./whiteboard.ts')
  const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts']
  for (const n of [1, 6, 24])
    for (const area of [
      { w: 470, h: 380 },
      { w: 860, h: 560 },
    ]) {
      const cs = concernsOf({
        threads: Array.from({ length: n }, (_, i) =>
          T({
            thread: i + 1,
            path: files[i % 4],
            line: 10 + i,
            resolved: i % 3 === 2,
            said: `Concern number ${i + 1} about this line`,
          }),
        ) as never,
      })
      const t = treeOf([
        { key: 'change', kind: 'component', title: 'Change' },
        { key: 'review', kind: 'component', title: 'Review' },
        ...feedbackNodes(cs, files),
      ])
      const laid = layoutBoard(t, [], { focus: 'review', open: new Set(), closed: new Set() }, area)
      const boxes = laid.items.filter((i) => i.type === 'card')
      for (const b of laid.items)
        assert.ok(
          b.x >= 0 && b.y >= 0 && b.x + b.w <= area.w + 0.5 && b.y + b.h <= area.h + 0.5,
          `${n} @${area.w}: ${b.id} off the board`,
        )
      for (const a of boxes)
        for (const b of boxes)
          if (a !== b)
            assert.ok(
              a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
              `${n} @${area.w}: ${a.id} over ${b.id}`,
            )
      // every concern that asks for something is on the board (a box, or counted in a "+N more")
      const shown = new Set(laid.items.map((i) => i.node)),
        more = laid.items.some((i) => i.type === 'more')
      const open = cs.filter((c) => !settled(c.state))
      assert.ok(open.every((c) => shown.has(c.key)) || more, `${n} @${area.w}`)
      if (n <= 6)
        assert.ok(
          open.every((c) => shown.has(c.key)),
          `${n} @${area.w}: all shown`,
        )
    }
})

test('your reply is said as yours: "you replied", and beside "You" the word alone', () => {
  assert.equal(UPDATE_WORD.replied, 'you replied')
  assert.equal(`You ${ROUND_WORD.replied}`, 'You replied')
})
