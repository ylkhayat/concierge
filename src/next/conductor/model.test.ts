// The conductor's pure parts: how a step is drawn, its one button and what it sends, which run it opens, a goal's words to
// targets, the plan edits the server would accept, which conductor the card shows, the watch strip's lines.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  capsBody,
  capsLine,
  conductorWatchLines,
  current,
  editable,
  goalOf,
  linkOf,
  move,
  noteOf,
  optionsOf,
  pressBody,
  pressOf,
  progress,
  refusalOf,
  shipOf,
  sideOf,
  specsOf,
  stoppedLine,
  targetsOf,
  toneOf,
  whyKept,
  without,
  type Known,
  type Step,
  type View,
} from './model.ts'
import { conductorSubmit } from './target.ts'

const step = (id: string, over: Partial<Step> = {}): Step => ({
  id,
  kind: 'start_run',
  label: `Step ${id}`,
  state: 'pending',
  after: [],
  args: {},
  attempt: 0,
  ...over,
})
const caps = { usd: 2, runs: 6, spentUsd: 0.7, runsStarted: 2 }
const view = (id: string, status: View['status'], steps: Step[], over: Partial<View> = {}): View => ({
  id,
  goal: `goal ${id}`,
  targets: {},
  status,
  line: status,
  steps,
  caps,
  runs: [],
  canEdit: true,
  holder: true,
  modelUsd: 0,
  created: 1,
  updated: 1,
  ...over,
})
const known: Known = {
  prs: [{ id: 'acme/app#104' }, { id: 'acme/app#110' }, { id: 'acme/web#104' }],
  tickets: [{ id: 'AI-1659' }, { id: 'AC-200' }],
}

test('a step state is drawn as one tone, with the words at its right', () => {
  assert.equal(toneOf(step('a', { state: 'blocked-needs-you' })), 'needs')
  assert.equal(toneOf(step('a', { state: 'running' })), 'running')
  assert.equal(sideOf(step('a')), '')
  assert.equal(sideOf(step('a', { state: 'waiting', waitingOn: 'waiting on run 3f2a' })), 'waiting on run 3f2a')
  assert.equal(sideOf(step('a', { state: 'running' })), 'now')
  assert.equal(sideOf(step('a', { state: 'done', result: 'PR opened' })), 'PR opened')
  assert.equal(sideOf(step('a', { state: 'failed' })), 'failed')
  assert.equal(
    sideOf(step('a', { state: 'blocked-needs-you', needs: { kind: 'press', text: 'land #12' } })),
    'land #12',
  )
})

test('a step note from stage B is read when it is a sentence, never required', () => {
  assert.equal(noteOf(step('a')), undefined)
  assert.equal(noteOf(step('a', { note: '  it chose to wait  ' })), 'it chose to wait')
  assert.equal(noteOf(step('a', { decision: 'retry' })), 'retry')
  assert.equal(noteOf(step('a', { note: 4 })), undefined)
})

test('the one button of a step that needs you, and what it sends', () => {
  const land = step('l', {
    kind: 'land',
    args: { pr: 'a/b#1' },
    state: 'blocked-needs-you',
    needs: { kind: 'press', text: 'land' },
  })
  assert.equal(pressOf(land, caps)?.label, 'Press to land')
  assert.deepEqual(pressBody(land, caps), {})
  const mach = step('m', {
    args: { machine: 'studio' },
    state: 'blocked-needs-you',
    needs: { kind: 'machine', text: 'x' },
  })
  assert.equal(pressOf(mach, caps)?.label, 'Run on studio')
  const other = step('o', { state: 'blocked-needs-you', needs: { kind: 'press', text: 'not yours' } })
  assert.equal(pressOf(other, caps)?.label, 'Run it')
  const money = step('c', {
    state: 'blocked-needs-you',
    needs: { kind: 'cap', text: 'blocked: cap ($2.00 of $2.00 spent)' },
  })
  assert.equal(pressOf(money, caps)?.label, 'Raise cap')
  assert.deepEqual(pressBody(money, caps), { raiseUsd: 2 })
  const runs = step('r', {
    state: 'blocked-needs-you',
    needs: { kind: 'cap', text: 'blocked: cap (6 of 6 runs started)' },
  })
  assert.deepEqual(pressBody(runs, caps), { raiseRuns: 3 })
  assert.deepEqual(pressBody(runs, { ...caps, runs: 1 }), { raiseRuns: 2 })
  const ask = step('q', { state: 'blocked-needs-you', needs: { kind: 'ask', text: 'which?' } })
  assert.equal(pressOf(ask, caps)?.kind, 'answer')
  assert.deepEqual(pressBody(ask, caps, '  main '), { answer: 'main' })
  assert.equal(pressOf(step('p'), caps), undefined) // not waiting for you: no button
})

test('a failed step offers its ways (stage B): one button each, the known ones only, sent as choose', () => {
  const f = step('f', {
    state: 'blocked-needs-you',
    needs: { kind: 'press', text: 'the run failed', options: ['retry', 'retry_large', 'skip', 'stop', 'nuke'] },
  })
  assert.deepEqual(
    optionsOf(f).map((o) => o.value),
    ['retry', 'retry_large', 'skip', 'stop'],
  )
  assert.equal(pressOf(f, caps)?.kind, 'choose')
  assert.deepEqual(pressBody(f, caps, undefined, 'skip'), { choose: 'skip' })
  assert.deepEqual(optionsOf(step('x')), [])
})

test('a step opens the run, PR or ticket it is about, only when it exists here', () => {
  assert.deepEqual(linkOf(step('a', { run: 'pr:acme/app#104' }), known), { kind: 'pr', id: 'acme/app#104' })
  assert.deepEqual(linkOf(step('a', { args: { pr: 'acme/app#110' } }), known), { kind: 'pr', id: 'acme/app#110' })
  assert.deepEqual(linkOf(step('a', { args: { ticket: 'ai-1659' }, run: 'exec:3f2a' }), known), {
    kind: 'ticket',
    id: 'AI-1659',
  })
  assert.equal(linkOf(step('a', { args: { pr: 'gone/x#9' } }), known), undefined)
  assert.equal(linkOf(step('a'), known), undefined)
})

test('a goal’s words become targets that exist; /ship and /conductor say why not', () => {
  assert.deepEqual(targetsOf('ship AI-1659', known), { tickets: ['AI-1659'] })
  assert.deepEqual(targetsOf('ship ZZ-9', known), {})
  assert.deepEqual(targetsOf('land #110 and review PR 104 of acme/web#104', known), {
    prs: ['acme/web#104', 'acme/app#110'],
  })
  assert.deepEqual(targetsOf('review acme/app#104', known), { prs: ['acme/app#104'] })
  assert.deepEqual(shipOf('AI-1659', known), { goal: 'Ship AI-1659', targets: { tickets: ['AI-1659'] } })
  assert.deepEqual(shipOf('110', known), { goal: 'Ship 110', targets: { prs: ['acme/app#110'] } })
  assert.ok('error' in shipOf('nothing', known))
  assert.ok('error' in shipOf('', known))
  assert.deepEqual(goalOf('review my queue', known), { goal: 'review my queue', targets: {} })
  assert.ok('error' in goalOf('  ', known))
})

test('plan edits: only what has not started moves or goes; what waited on a step waits on what it waited on', () => {
  const a = step('a'),
    b = step('b', { after: ['a'] }),
    c = step('c', { after: ['b'], kind: 'wait_for', args: { what: 'run', step: 'b' } }),
    started = step('s', { state: 'running' })
  const plan = [started, a, b, c]
  assert.deepEqual(
    move(plan, 'b', -1)?.map((s) => s.id),
    ['s', 'b', 'a', 'c'],
  )
  assert.equal(move(plan, 'a', -1), undefined) // (the one above has started)
  assert.equal(move(plan, 'c', 1), undefined) // (the last)
  assert.equal(move(plan, 's', 1), undefined) // (it started)
  assert.equal(editable(started), false)
  assert.equal(whyKept(plan, 's'), 'It has started')
  assert.match(whyKept(plan, 'b') ?? '', /uses it/) // c waits on b's run
  assert.equal(whyKept(plan, 'a'), undefined)
  assert.equal(whyKept([a], 'a'), 'A plan keeps one step')
  assert.deepEqual(
    without(plan, 'a')?.map((s) => [s.id, s.after]),
    [
      ['s', []],
      ['b', []],
      ['c', ['b']],
    ],
  )
  const mid = [a, step('m', { after: ['a'] }), step('z', { after: ['m'] })]
  assert.deepEqual(without(mid, 'm')?.find((s) => s.id === 'z')?.after, ['a'])
  assert.deepEqual(specsOf([b]), [{ id: 'b', kind: 'start_run', args: {}, after: ['a'] }])
})

test('caps: what is typed is checked like the route does', () => {
  assert.deepEqual(capsBody('3', '8'), { usd: 3, runs: 8 })
  assert.deepEqual(capsBody('2,5', '6'), { usd: 2.5, runs: 6 })
  assert.ok('error' in capsBody('0', '6'))
  assert.ok('error' in capsBody('501', '6'))
  assert.ok('error' in capsBody('2', '0'))
  assert.ok('error' in capsBody('2', '1.5'))
  assert.ok('error' in capsBody('x', '2'))
  assert.equal(capsLine(caps), '$0.70 of $2.00 · 2 of 6 runs')
})

test('a refusal is read quietly: follower, advanced, stale, daily', () => {
  assert.equal(refusalOf({ code: 'follower' }), 'follower')
  assert.equal(refusalOf({ code: 'advanced' }), 'advanced')
  for (const code of ['frozen', 'state', 'nothing-to-press', 'unknown']) assert.equal(refusalOf({ code }), 'stale')
  assert.equal(refusalOf({ code: 'daily' }), 'daily')
  assert.equal(refusalOf(new Error('x')), 'other')
})

test('what stop did, and the progress', () => {
  assert.equal(stoppedLine(view('a', 'running', [])), undefined)
  assert.equal(
    stoppedLine(view('a', 'stopped', [], { stopped: { at: 1, cancelled: [], notUndone: [] } })),
    'Nothing was running',
  )
  assert.equal(
    stoppedLine(
      view('a', 'stopped', [], { stopped: { at: 1, cancelled: ['exec:1', 'exec:2'], notUndone: ['a reply'] } }),
    ),
    '2 runs ended · 1 can’t be undone',
  )
  assert.deepEqual(progress({ steps: [step('a', { state: 'done' }), step('b', { state: 'skipped' }), step('c')] }), {
    done: 2,
    total: 3,
  })
})

test('the card shows the picked one, else what needs you, what runs, a draft, the newest', () => {
  const list = [
    view('new', 'done', []),
    view('run', 'running', []),
    view('need', 'blocked', []),
    view('draft', 'draft', []),
  ]
  assert.equal(current(list, 'draft')?.id, 'draft')
  assert.equal(current(list)?.id, 'need')
  assert.equal(current(list.filter((c) => c.id !== 'need'))?.id, 'run')
  assert.equal(current([view('d', 'done', []), view('dr', 'draft', [])])?.id, 'dr')
  assert.equal(current([view('d', 'done', []), view('e', 'failed', [])])?.id, 'd')
  assert.equal(current([]), undefined)
})

test('watch lines: one per live conductor, one per step running a run, none for the finished', () => {
  const list = [
    view('a', 'running', [step('s1', { state: 'running', run: 'pr:acme/app#104', label: 'Revise 104' })], {
      line: 'Revise 104',
      goal: 'ship AI-1659',
    }),
    view('b', 'blocked', [step('s2', { state: 'blocked-needs-you', needs: { kind: 'press', text: 'land #12' } })], {
      goal: 'a very long goal that should be cut short',
    }),
    view('c', 'done', []),
    view('d', 'draft', []),
  ]
  const lines = conductorWatchLines(list, known)
  assert.deepEqual(
    lines.map((l) => [l.key, l.tone]),
    [
      ['conductor:a', 'run'],
      ['conductor:a:s1', 'run'],
      ['conductor:b', 'need'],
    ],
  )
  assert.equal(lines[0].text, 'ship AI-1659 · Revise 104')
  assert.deepEqual(lines[1].link, { kind: 'pr', id: 'acme/app#104' })
  assert.match(lines[2].text, /…· land #12|… · land #12/)
  assert.deepEqual(conductorWatchLines([]), [])
})

test('words for the conductor: the two slash commands anywhere, plain words only while it is the target', () => {
  const said: string[] = [],
    made: unknown[] = []
  const go = (t: string, on: boolean) =>
    conductorSubmit(
      t,
      { on, known },
      (g, tg) => made.push([g, tg]),
      (m) => said.push(m),
    )
  assert.equal(go('hello there', false), undefined)
  assert.equal(go('/board', true), undefined)
  const plain = go('ship AI-1659', true)
  assert.equal(plain?.kind, 'consume')
  if (plain?.kind === 'consume') (assert.equal(plain.clear, true), plain.run())
  const ship = go('/ship AC-200', false)
  if (ship?.kind === 'consume') ship.run()
  const conductor = go('/conductor review my queue', false)
  if (conductor?.kind === 'consume') conductor.run()
  assert.deepEqual(made, [
    ['ship AI-1659', { tickets: ['AI-1659'] }],
    ['Ship AC-200', { tickets: ['AC-200'] }],
    ['review my queue', {}],
  ])
  const bad = go('/ship nope', false)
  if (bad?.kind === 'consume') (assert.equal(bad.clear, false), bad.run()) // (the words stay in the box, the reason is said)
  assert.match(said[0], /No ticket or PR/)
})

test('the structure: the card is an overlay, the target is a dock mode, every write goes through the quiet helpers', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const css = read('./conductor.css'),
    card = read('./ConductorCard.tsx'),
    dock = read('../dock/ChatDock.tsx'),
    data = read('./data.ts')
  assert.match(read('../work/work.css'), /\.dock-card \{[^}]*position: absolute/) // (the card takes the assistant's overlay: no room)
  assert.match(card, /className="dock-card cond-card"/)
  assert.doesNotMatch(css, /border[^;]*(?:accent|tint|st-)/, 'no coloured borders')
  assert.doesNotMatch(card, /\btitle=/)
  assert.doesNotMatch(card, /<button\b/, 'a button is the kit’s Button')
  assert.match(dock, /MODES\.conductor/)
  assert.match(dock, /\[data-assistant\], \[data-conductor-card\]/) // (Esc is heard on both cards)
  assert.match(data, /refetchInterval/)
  assert.doesNotMatch(data, /setInterval/)
})
