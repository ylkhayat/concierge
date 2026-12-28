import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v from 'valibot'
import {
  boardHint,
  boardOps,
  boardTour,
  boardVisuals,
  depthOf,
  dropBoardHint,
  VISUAL_MAX,
  withoutBoard,
} from '../shared/board.ts'
import { TicketWords, Words } from '../shared/api.ts'
import { fromAgent, proseOf } from './next.ts'
import { parseLine } from './runner.ts'

const ops = [
  { op: 'focus', at: 'server/billing/invoice.ts' },
  { op: 'box', id: 'b1', in: 'change', title: 'Proration rule', text: 'One rule, read by both', keep: true },
  { op: 'note', at: 'checks', text: 'Red on the head commit' },
  { op: 'link', from: 'b1', to: 'checks', label: 'breaks' },
  { op: 'remove', id: 'old' },
]
const reply = (block: unknown, after = '') =>
  `The rule now lives in \`server/billing/invoice.ts\`.\n\n\`\`\`board\n${JSON.stringify(block)}\n\`\`\`${after}`

test('the board block is read as operations, each checked, and cut from what is shown', () => {
  const text = reply([...ops, { op: 'teleport', at: 'x' }, { op: 'box', id: 'b2', title: 'no parent' }, 'nonsense'])
  assert.deepEqual(boardOps(text), ops) // the unknown op, the box without `in` and the string are dropped
  assert.equal(withoutBoard(text), 'The rule now lives in `server/billing/invoice.ts`.\n')
  assert.equal(proseOf(text), 'The rule now lives in `server/billing/invoice.ts`.')
  // none, or one that does not parse: nothing
  assert.equal(boardOps('No block here.'), undefined)
  assert.equal(boardOps('```board\n[not json\n```'), undefined)
  // at most eight
  assert.equal(boardOps(reply(Array.from({ length: 12 }, (_, i) => ({ op: 'focus', at: `k${i}` }))))?.length, 8)
})

test('a board block after the deck-next block still leaves the decisions readable, and neither is shown', () => {
  const next = '\n\n```deck-next\n{"steps":[{"text":"Fix the test","kind":"do"}]}\n```'
  const text = `Done.${next}\n\n\`\`\`board\n[{"op":"focus","at":"checks"}]\n\`\`\``
  const r = fromAgent(text)
  assert.equal(r.text, 'Done.')
  assert.equal(r.steps?.steps[0]?.text, 'Fix the test')
  assert.equal(proseOf(text), 'Done.')
})

test('a feed line carries the operations beside its text (the text and the result alike)', () => {
  const at = '2026-12-14T10:00:00.000Z'
  const said = parseLine(
    JSON.stringify({
      timestamp: at,
      type: 'assistant',
      message: { content: [{ type: 'text', text: reply(ops.slice(0, 2)) }] },
    }),
  )
  assert.equal(said[0].text, 'The rule now lives in `server/billing/invoice.ts`.')
  assert.deepEqual(said[0].board, ops.slice(0, 2))
  const end = parseLine(
    JSON.stringify({ timestamp: at, type: 'result', result: reply(ops.slice(2, 3)), total_cost_usd: 0.1 }),
  )
  assert.equal(end[0].kind, 'result')
  assert.ok(!end[0].text.includes('```board'))
  assert.deepEqual(end[0].board, ops.slice(2, 3))
  // a line without a block has no field at all
  assert.equal(
    'board' in
      parseLine(
        JSON.stringify({ timestamp: at, type: 'assistant', message: { content: [{ type: 'text', text: 'Plain.' }] } }),
      )[0],
    false,
  )
})

test('the routes take an old body and a new one; the Board note goes only to the agent', () => {
  // an old page (no board) and a new one (board with keys) both pass; a board that is not what we expect is never refused
  for (const S of [Words, TicketWords]) {
    assert.ok(v.safeParse(S, { text: 'fix it' }).success)
    assert.ok(v.safeParse(S, { text: 'fix it', board: { keys: ['change', 'checks'] } }).success)
    assert.ok(v.safeParse(S, { text: 'fix it', board: true }).success)
    assert.ok(v.safeParse(S, { text: 'fix it', board: { keys: 'nope', more: 1 } }).success)
  }
  assert.equal(boardHint(undefined), '')
  assert.equal(boardHint(true), '')
  assert.equal(boardHint({ keys: 'nope' }), '')
  const hint = boardHint({ keys: ['change', 'checks', 'server/billing/invoice.ts', 'change'] })
  assert.match(hint, /```board/)
  assert.match(hint, /change, checks, server\/billing\/invoice\.ts\./) // each key once
  // the feed shows your words as you wrote them, wherever the note sits among the other notes
  const words = 'Why does the invoice skip it?'
  assert.equal(dropBoardHint(words + hint), words)
  assert.equal(
    dropBoardHint(`About #3, from the person: ${words}${hint}\n\n(Said on #3: part of the same work.)`),
    `About #3, from the person: ${words}\n\n(Said on #3: part of the same work.)`,
  )
  assert.equal(dropBoardHint(words), words)
})

const tour = [
  { at: 'work', say: 'Pausing a seat keeps the member and stops the charge.', title: 'The whole change', look: 'out' },
  { at: 'solution', say: 'Two files carry it: the seat and the invoice.', look: 'in' },
  {
    at: 'solution/process/2/deeper/still',
    say: 'Here `asked = left0` is set once per loop.',
    title: 'The bug',
    ops: [{ op: 'note', at: 'solution/process/2', text: 'counted twice' }, { op: 'teleport' }],
  },
  { at: 'thread:8700', say: 'The first review thread says the same.' },
  { at: 'outcome', say: 'A fifth step is one too many.' },
]
const keys = ['work', 'solution', 'solution/process', 'solution/process/2', 'thread:8700', 'outcome']

test('a board block may hold a tour: each step checked, placed on the longest key, at most four', () => {
  const text = reply({
    tour: [
      ...tour.slice(0, 2),
      { at: 'nowhere', say: 'not a place' },
      { at: 'work', say: '' },
      { at: 'work', say: 'x'.repeat(321) },
      { at: 'work', say: 'ok', title: 'one two three four five six seven' },
      ...tour.slice(2),
    ],
  })
  const t = boardTour(text, keys)!
  assert.equal(t.length, 4) // the bad steps dropped, then the fifth good one
  assert.deepEqual(
    t.map((s) => s.at),
    ['work', 'solution', 'solution/process/2', 'thread:8700'],
  )
  assert.deepEqual(t[2].ops, [{ op: 'note', at: 'solution/process/2', text: 'counted twice' }]) // the unknown op dropped
  assert.equal(t[0].look, 'out')
  // no step stands: no tour; none in an op array; without keys the places are kept as written
  assert.equal(boardTour(reply({ tour: [{ at: 'nowhere', say: 'x' }] }), keys), undefined)
  assert.equal(boardTour(reply(ops)), undefined)
  assert.equal(boardTour(reply({ tour }))!.length, 4)
  // the steps' ops still reach a page that only reads operations
  assert.deepEqual(boardOps(text), [{ op: 'note', at: 'solution/process/2', text: 'counted twice' }])
  // and the tour is cut from what everyone reads
  assert.equal(proseOf(text), 'The rule now lives in `server/billing/invoice.ts`.')
  assert.ok(!withoutBoard(text).includes('tour'))
})

test('a feed line carries the tour beside its text, and no tour JSON reaches the text', () => {
  const at = '2026-12-14T10:00:00.000Z'
  const said = parseLine(
    JSON.stringify({
      timestamp: at,
      type: 'assistant',
      message: { content: [{ type: 'text', text: reply({ tour }) }] },
    }),
  )
  assert.equal(said[0].tour?.length, 4)
  assert.ok(!/tour|"say"|```/.test(said[0].text))
  const end = parseLine(
    JSON.stringify({ timestamp: at, type: 'result', result: reply({ tour: tour.slice(0, 1) }), total_cost_usd: 0.1 }),
  )
  assert.equal(end[0].tour?.[0].at, 'work')
  assert.ok(!/tour|"say"/.test(end[0].text))
})

test('the tour note goes only to a page that asks for it, sized to the question', () => {
  // an old page's { keys }: the old note, no tour
  assert.doesNotMatch(boardHint({ keys }), /tour/)
  const deep = boardHint({ keys, tour: true }, 'Why does the invoice skip it?')
  assert.match(deep, /\{"tour":/)
  assert.match(deep, /2 to 4 steps/)
  assert.match(boardHint({ keys, tour: true }, 'Is CI green?'), /in 1 step/)
  assert.match(boardHint({ keys, tour: true }, 'Where is the proration?'), /1 or 2 steps/)
  assert.equal(dropBoardHint('Why?' + deep), 'Why?')
  // the depth of a question
  assert.equal(depthOf('Is it green?'), 1)
  assert.equal(depthOf('Where is the bug?'), 2)
  assert.equal(depthOf('Walk me through the change'), 4)
  assert.equal(depthOf('Summarise the seat pause for the release notes'), 3)
})

test('a tour step names a node by its address: unknown ids dropped, never invented, up to 12, old shape still read', () => {
  const ids = ['solution.process.step-3', 'thread.8700', 'outcome']
  const steps = [
    { node: 'outcome', text: 'It ends here.' },
    { node: 'solution.process.step-3', text: 'The loop counts twice.', look: 'in' },
    { node: 'solution.process.step-9', text: 'Not on the board.' },
    { node: 'x', text: 'y', at: 'work' }, // (an id that is not one: dropped even with a key beside it)
    { node: 'thread.8700', text: 'z'.repeat(400) }, // (too long: dropped)
    { at: 'work', say: 'An old step.' },
    { node: 'thread.8700', text: 'Last.', x: 1, coordinates: { x: 4, y: 5 } },
  ]
  const t = boardTour(reply({ tour: steps }), keys)!
  assert.deepEqual(
    t.map((s) => [s.at, s.node, s.say]),
    [
      ['outcome', 'outcome', 'It ends here.'],
      ['solution/process/2', 'solution.process.step-3', 'The loop counts twice.'],
      ['work', undefined, 'An old step.'],
      ['thread:8700', 'thread.8700', 'Last.'],
    ],
  )
  assert.equal(ids.length, 3)
  assert.ok(t.every((s) => !('coordinates' in s) && !('x' in s)))
  // no keys sent (a run's message, read as it streams): the address is kept as written, and the page judges it
  assert.deepEqual(boardTour(reply({ tour: [{ node: 'outcome', text: 'a' }] })), [
    { at: 'outcome', node: 'outcome', say: 'a' },
  ])
  // a step may stand on a box or a visual made in the same answer
  const own = [{ node: 'v1', text: 'See it.', ops: [{ op: 'visual', id: 'v1', in: 'work', title: 'Flow' }] }]
  assert.equal(boardTour(reply({ tour: own }), keys)![0].at, 'v1')
  // up to 12 steps by address
  const many = Array.from({ length: 15 }, (_, i) => ({ node: 'outcome', text: `s${i}` }))
  assert.equal(boardTour(reply({ tour: many }), keys)!.length, 12)
})

test('a long box title is cut, never a reason to drop the whole note', () => {
  const h = boardHint({ keys, tour: true, nodes: [{ k: 'work', t: 'x'.repeat(90) }] }, 'Why?')
  assert.match(h, /\(x{60}\)/)
})

test('the tour note lists the node ids the agent may name, with their titles, and asks for node and text', () => {
  const h = boardHint({ keys, tour: true, nodes: [{ k: 'solution/process/2', t: 'Vendored sources' }] }, 'Why?')
  assert.match(h, /\{"node":ID,"text":TEXT/)
  assert.match(h, /solution\.process\.step-3 \(Vendored sources\)/)
  assert.match(h, /thread\.8700/)
})

test('a visual op allocates a spot; its ```visual block fills it, and neither block reaches the text', () => {
  const op = { op: 'visual', id: 'v1', in: 'change', title: 'Before and after', brief: 'The old and the new order' }
  const html = '<div style="color:var(--fg-1)">A → B</div>'
  const text = `${reply([op])}\n\n\`\`\`visual v1\n${html}\n\`\`\`\n\n\`\`\`visual stray\n<p>no op</p>\n\`\`\``
  assert.deepEqual(boardOps(text), [op])
  assert.deepEqual(boardVisuals(text), [{ id: 'v1', title: 'Before and after', brief: op.brief, html }])
  assert.equal(withoutBoard(text).trim(), 'The rule now lives in `server/billing/invoice.ts`.')
  assert.equal(proseOf(text), 'The rule now lives in `server/billing/invoice.ts`.')
  // no block: the maker draws it; one over the cap is dropped, not cut
  assert.deepEqual(boardVisuals(reply([op])), [{ id: 'v1', title: 'Before and after', brief: op.brief }])
  const big = `${reply([op])}\n\`\`\`visual v1\n${'x'.repeat(VISUAL_MAX + 1)}\n\`\`\``
  assert.equal(boardVisuals(big)[0].html, undefined)
  // in a tour step's ops too; at most three, the same id once; no title: no visual
  const many = Array.from({ length: 5 }, (_, i) => ({ ...op, id: `v${i}` }))
  const toured = reply({
    tour: [{ node: 'outcome', text: 'a', ops: [...many, many[0], { ...op, id: 'x', title: '' }] }],
  })
  assert.deepEqual(
    boardVisuals(toured).map((x) => x.id),
    ['v0', 'v1', 'v2'],
  )
  assert.deepEqual(boardVisuals('No block.'), [])
})

test('both board notes tell the agent it may allocate a visual, and to write in Simplified Technical English', () => {
  for (const hint of [boardHint({ keys }), boardHint({ keys, tour: true }, 'Why?')]) {
    assert.match(hint, /"op":"visual"/)
    assert.match(hint, /```visual NEW/)
    assert.match(hint, /prefers-reduced-motion/)
    assert.match(hint, /Simplified Technical English/)
    assert.equal(dropBoardHint('Why?' + hint), 'Why?')
  }
})

test('a feed line names each visual by a ref fixed by the message, the same for its text and result lines', async () => {
  const { drawer, entryOf } = await import('./boardVisuals.ts')
  let calls = 0
  drawer.draw = async () => {
    calls++
    return '<p>drawn</p>'
  }
  const op = { op: 'visual', id: 'v1', in: 'change', title: 'Flow' }
  const own = { op: 'visual', id: 'v2', in: 'change', title: 'Own' }
  const text = `${reply([op, own])}\n\`\`\`visual v2\n<p>own</p>\n\`\`\``
  const said = parseLine(
    JSON.stringify({
      timestamp: '2026-12-14T10:00:00.000Z',
      type: 'assistant',
      message: { content: [{ type: 'text', text }] },
    }),
  )
  const end = parseLine(JSON.stringify({ timestamp: '2026-12-14T10:00:05.000Z', type: 'result', result: text }))
  const again = parseLine(
    JSON.stringify({
      timestamp: '2026-12-14T10:00:00.000Z',
      type: 'assistant',
      message: { content: [{ type: 'text', text }] },
    }),
  )
  const refs = said[0].visuals!
  assert.deepEqual(
    refs.map((x) => x.id),
    ['v1', 'v2'],
  )
  for (const x of refs) assert.match(x.ref, /^[a-z0-9]{8,40}$/)
  assert.deepEqual(end[0].visuals, refs)
  assert.deepEqual(again[0].visuals, refs)
  assert.ok(!said[0].text.includes('<p>own</p>'))
  // the drawing starts by itself after the line is read: waited for, not slept for (a loaded machine took over 100 ms)
  for (let i = 0; i < 100 && (await entryOf(refs[0].ref))?.html !== '<p>drawn</p>'; i++)
    await new Promise((r) => setTimeout(r, 50))
  await new Promise((r) => setTimeout(r, 100)) // a second drawing would have started by now
  assert.equal(calls, 1) // only v1 is drawn, and once
  assert.equal((await entryOf(refs[0].ref))?.html, '<p>drawn</p>')
  assert.equal((await entryOf(refs[1].ref))?.html, '<p>own</p>')
})

test('a visual made in a tour gets its own step, looked into', () => {
  const t = boardTour(
    '```board\n' +
      JSON.stringify({
        tour: [
          {
            node: 'work',
            text: 'The flow.',
            ops: [{ op: 'visual', id: 'flow', in: 'work', title: 'Flow', brief: 'Before and after.' }],
          },
          { node: 'work', text: 'Then this.' },
        ],
      }) +
      '\n```',
  )!
  assert.deepEqual(
    t.map((s) => [s.at, s.look]),
    [
      ['work', undefined],
      ['flow', 'in'],
      ['work', undefined],
    ],
  )
  assert.equal(t[1].say, 'Before and after.')
})

test('a visual with a spec is drawn by Concierge itself; a spec that does not hold leaves the visual to the maker', async () => {
  const { diagramOf } = await import('../shared/diagram.ts')
  const spec = {
    kind: 'sequence',
    actors: ['Caller', 'Brain'],
    panels: [{ title: 'After', steps: [{ from: 1, to: 0, label: 'Asks <the> offer', state: 'new' }] }],
  }
  const block = (s: unknown) =>
    '```board\n' + JSON.stringify([{ op: 'visual', id: 'f', in: 'work', title: 'Flow', spec: s }]) + '\n```'
  const [v] = boardVisuals(block(spec))
  assert.match(v.html!, /<svg viewBox/)
  assert.match(v.html!, /Asks &lt;the&gt; offer/) // (its words are text, never markup)
  const [bad] = boardVisuals(block({ ...spec, kind: 'nope' }))
  assert.equal(bad.id, 'f')
  assert.equal(bad.html, undefined)
  assert.ok(diagramOf('```json\n' + JSON.stringify(spec) + '\n```'))
})

test('a visual with a flow spec is played by Concierge; a flow whose moves name no box is refused', () => {
  const note = (spec: unknown) =>
    '```board\n' + JSON.stringify([{ op: 'visual', id: 'f', in: 'work', title: 'Flow', spec }]) + '\n```'
  const flow = {
    kind: 'flow',
    nodes: [
      { id: 'a', label: 'Caller', col: 0, row: 0 },
      { id: 'b', label: 'Brain', col: 1, row: 0 },
    ],
    scenes: [{ say: 'The caller asks.', moves: [{ path: ['a', 'b'] }] }],
  }
  const ok = boardVisuals(note(flow))
  assert.equal(ok.length, 1)
  assert.match(ok[0].html ?? '', /class="fl"/)
  const bad = boardVisuals(note({ ...flow, scenes: [{ say: 'x', moves: [{ path: ['a', 'nope'] }] }] }))
  assert.equal(bad[0]?.html, undefined)
})
