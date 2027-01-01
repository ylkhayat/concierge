// What Plans tells the dock: the keys of a plan's draft, the answers picked as the box's attachment, the pane's "changing now" line.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { answersSaid } from '../answersSaid.ts'
import { draftOf, setDraft } from '../draft.ts'
import { MODES } from '../next/work/chatModes.ts'
import { aboutItem, answered, isPlanKey, lastOf, NEW_PLAN, nowOf, picksOf, planKey, saidWith } from './dock.ts'

test('a plan, and a plan to be made, each have their own key; no other target has one that looks like it', () => {
  assert.equal(planKey('p1'), 'plan:p1')
  assert.equal(planKey(NEW_PLAN), 'plan:new')
  assert.ok(isPlanKey(planKey('p1')))
  for (const k of ['acme/app#104', 'ticket:AC-200', 'pr:acme/app#104', 'app:plans'])
    assert.equal(isPlanKey(k), false, k)
})

test('a draft typed in one plan is not in another, and is back when you return (src/draft.ts)', () => {
  setDraft(planKey('a'), 'split the billing epic')
  assert.equal(draftOf(planKey('b')), '')
  assert.equal(draftOf(planKey(NEW_PLAN)), '')
  setDraft(planKey('b'), 'who builds it?')
  assert.equal(draftOf(planKey('a')), 'split the billing epic')
  assert.equal(draftOf(planKey('b')), 'who builds it?')
  setDraft(planKey('a'), '')
  setDraft(planKey('b'), '')
  assert.equal(draftOf(planKey('a')), '')
})

const asks = [
  { q: 'Emails?', options: ['All', 'Billing only', 'None'], pick: 1 },
  { q: 'Owner can pause?', options: ['Yes', 'No'] },
]
test('the planner’s own picks stand; an unpicked question is not answered', () => {
  assert.deepEqual(picksOf(asks), { 0: 1 })
  assert.deepEqual(answered(asks, picksOf(asks)), [{ q: 'Emails?', a: 'Billing only' }])
  assert.deepEqual(answered(asks, { 0: 1, 1: 0 }).length, 2)
  assert.deepEqual(answered(asks, { 1: 9 }), []) // (a pick that is not an option)
})

test('answers and words are one message that the feed reads back as answers and notes', () => {
  const said = saidWith(asks, { 0: 1, 1: 1 }, 'keep it small')
  assert.deepEqual(answersSaid(said), {
    pairs: [
      { q: 'Emails?', a: 'Billing only' },
      { q: 'Owner can pause?', a: 'No' },
    ],
    notes: 'keep it small',
  })
  assert.equal(saidWith(asks, {}, 'just words'), 'Notes: just words') // (no picks: the box sends plain words, not this)
})

test('the pane says one thing at a time: writing, working, what changed, or nothing', () => {
  const base = { made: 0, total: 8, changed: 0 }
  assert.deepEqual(nowOf({ ...base, creating: true, made: 3 }), {
    kind: 'creating',
    text: 'Writing the tickets · 3 of 8',
  })
  assert.deepEqual(nowOf({ ...base, busy: true, last: { verb: 'add', name: 'Spike: zero-seat cycle' }, changed: 2 }), {
    kind: 'working',
    text: 'Adding “Spike: zero-seat cycle”',
  })
  assert.equal(nowOf({ ...base, busy: true, changed: 4 }).text, 'Working on the plan…')
  assert.equal(nowOf({ ...base, busy: true }).text, 'Working on the plan…')
  // a challenge under way is said over what changed; the planner's own work over both
  assert.equal(nowOf({ ...base, challenging: true, changed: 3 }).kind, 'challenging')
  assert.equal(nowOf({ ...base, challenging: true, busy: true }).kind, 'working')
  assert.equal(nowOf({ ...base, changed: 1 }).text, '1 change')
  assert.equal(nowOf({ ...base, changed: 3 }).kind, 'changed')
  assert.deepEqual(nowOf(base), { kind: 'idle', text: 'Nothing changing' })
  assert.ok(nowOf({ ...base, busy: true, last: { verb: 'cut', name: 'x'.repeat(200) } }).text.length < 70) // (one line)
})

test('an op becomes the verb and the ticket it is about', () => {
  const name = (id: string) => ({ t1: 'Resume' })[id]
  assert.deepEqual(lastOf({ op: 'move', id: 't1', cut: true }, name), { verb: 'cut', name: 'Resume' })
  assert.deepEqual(lastOf({ op: 'move', id: 't1' }, name), { verb: 'move', name: 'Resume' })
  assert.deepEqual(lastOf({ op: 'add', id: 'n', title: 'New one' }, name), { verb: 'add', name: 'New one' })
  assert.deepEqual(lastOf({ op: 'link', to: 't1' }, name), { verb: 'link', name: 'Resume' })
  assert.equal(lastOf({ op: 'tbd' }, name)?.verb, 'other')
  assert.equal(lastOf(undefined, name), undefined)
})

test('Plans is a plan mode of the one dock: the planner is the target, its account can be picked, and publishing is not lit', () => {
  const m = MODES.plan
  assert.equal(m.label, 'Plan')
  assert.deepEqual([...m.controls], ['to', 'model', 'hints'])
  const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const view = src('./view.tsx'),
    list = src('./list.tsx'),
    chat = src('./chat.tsx')
  // registered like any page; no composer of its own in chat; the shell no longer hides the dock for Plans
  assert.equal(view.match(/useRegisterDock\(/g)?.length, 1)
  assert.equal(list.match(/useRegisterDock\(/g)?.length, 1)
  assert.match(view, /mode: MODES\.plan/)
  assert.match(view, /thread=\{dockKey\}/)
  assert.doesNotMatch(src('../next/NextApp.tsx'), /hide: [^\n]*'plans'/)
  const nx = chat.slice(
    chat.indexOf('  if (nx)\n    return ('),
    chat.indexOf(
      '  return (\n    <div className="flex min-h-0 flex-1 flex-col">\n      {settings}\n      <div className="flex min-h-0 flex-1">',
    ),
  )
  assert.doesNotMatch(nx, /<textarea|\{composer\}/)
})

test('a box of the plan pressed on the board: the planner is told which one the words are about', () => {
  assert.equal(aboutItem({ id: 'n3', title: 'Seat pausing' }, 'split it'), 'About “Seat pausing” (n3): split it')
})
