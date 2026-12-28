// The dock's pure parts: the store (per-target state survives a switch; a hand-over is one step), focus rules, slash navigation.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendDraft, draftOf, setDraft } from '../../draft.ts'
import {
  changeOf,
  escAction,
  keyAction,
  liftOf,
  pageKeys,
  takesFocus,
  type FocusFacts,
  type KeyFacts,
  type Spot,
} from './focus.ts'
import { movedTo, navItems, parseNav, routeCtxOf, toAction, type NavCtx } from './nav.ts'
import { createDock, CHIP_MS, NOTE_MS, type Reg } from './store.ts'

// ── the store ───────────────────────────────────────────────────────────────────────────────────────────────────────
const timers = () => {
  const q: { f: () => void; ms: number }[] = []
  return { q, set: (f: () => void, ms: number) => (q.push({ f, ms }), q.length), clear: () => {} }
}
type C = Reg & { mode: string }
test('drafts are per target and survive switching', () => {
  setDraft('pr:a/b#1', 'one')
  setDraft('ticket:AC-1', 'two')
  assert.equal(draftOf('pr:a/b#1'), 'one')
  assert.equal(draftOf('ticket:AC-1'), 'two')
  setDraft('pr:a/b#1', '')
  assert.equal(draftOf('pr:a/b#1'), '')
  assert.equal(draftOf('ticket:AC-1'), 'two')
  ;(globalThis as { dispatchEvent?: unknown }).dispatchEvent = () => true // (no window in node)
  appendDraft('ticket:AC-1', 'quoted')
  assert.equal(draftOf('ticket:AC-1'), 'two\n\nquoted')
})
test('state per target stays with its target', () => {
  const d = createDock<C>()
  d.patch('pr:1', { sentTo: 'agent' })
  d.patch('pr:2', { placing: 'words' })
  d.patch('pr:1', { placing: undefined })
  assert.deepEqual(d.slice('pr:1'), { sentTo: 'agent', placing: undefined })
  assert.deepEqual(d.slice('pr:2'), { placing: 'words' })
  assert.equal(d.slice('pr:3'), undefined)
})
test('a hidden page hands over in one step: the last registrant wins, never two at once, never an empty frame', () => {
  const d = createDock<C>()
  let renders = 0,
    empty = 0
  d.subscribe(() => {
    renders++
    if (!d.get().ctx) empty++
  })
  d.publish({ id: 'pr:1', key: 'pr:1', mode: 'activity' })
  // React ends the hidden page's effects, then runs the visible one's, in one commit
  d.release('pr:1')
  d.publish({ id: 'pr:2', key: 'pr:2', mode: 'board' })
  assert.equal(d.get().ctx?.id, 'pr:2')
  assert.deepEqual(d.registrants(), ['pr:2'])
  assert.equal(d.stats.maxRegistrants, 1)
  assert.equal(d.stats.handovers, 0) // (released first: it was a gap inside one commit, which no paint sees)
  assert.equal(d.stats.gaps, 1)
  assert.ok(renders >= 1 && empty === 1) // the empty notice is inside the commit; ChatDock reads the final state
})
test('a page that is no longer the owner cannot take the box away when it goes', () => {
  const d = createDock<C>()
  d.publish({ id: 'a', key: 'a', mode: 'x' })
  d.publish({ id: 'b', key: 'b', mode: 'x' })
  d.release('a')
  assert.equal(d.get().ctx?.id, 'b')
  d.release('b')
  assert.equal(d.get().ctx, undefined)
})
test('publishing the same thing again changes nothing', () => {
  const d = createDock<C>()
  const c = { id: 'a', key: 'a', mode: 'x' }
  d.publish(c)
  const rev = d.get().rev
  d.publish({ ...c })
  assert.equal(d.get().rev, rev)
  d.publish({ ...c, mode: 'y' })
  assert.equal(d.get().rev, rev + 1)
})
test('the "Moved to" note lasts 4 s, Back runs once, and a chip goes with its page', () => {
  const t = timers()
  const d = createDock<C>(t)
  d.publish({ id: 'a', key: 'a', mode: 'x' })
  let back = 0
  d.say('Moved to Board', () => back++)
  assert.equal(t.q.at(-1)!.ms, NOTE_MS)
  assert.equal(d.undo(), true)
  assert.equal(d.undo(), false)
  assert.equal(back, 1)
  assert.equal(d.get().note, undefined)
  d.offer({ label: 'Open Board?', go: () => {}, routeId: 'r1' })
  assert.equal(t.q.at(-1)!.ms, CHIP_MS)
  d.publish({ id: 'a', key: 'a', mode: 'y' }) // same target: the chip stays
  assert.ok(d.get().chip)
  d.publish({ id: 'b', key: 'b', mode: 'y' }) // another target: it is gone
  assert.equal(d.get().chip, undefined)
})

// ── focus ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const PR: Spot = { page: 'work', item: true, pr: true }
const on = (page: string): Spot => ({ page, item: false, pr: false })
const k = (key: string, o: Partial<KeyFacts> = {}, at = PR): KeyFacts => ({
  key,
  mod: false,
  typing: false,
  dialog: false,
  popover: false,
  touring: false,
  owns: false,
  filter: false,
  sinceG: 1e9,
  keys: pageKeys(at),
  ...o,
})
test("the page's keys win over type-to-focus; any other printable key types; c focuses", () => {
  for (const key of ['j', 'k', 'g', 'o', 'r', 's', 'p', '1', '2', '.', '[', ']', '?', 'z'])
    assert.equal(keyAction(k(key)), 'none', key)
  for (const key of ['a', 'b', 'w', 'ä', '4', '#', 'J']) assert.equal(keyAction(k(key)), 'type', key)
  assert.equal(keyAction(k('c')), 'focus')
  assert.equal(keyAction(k('/')), 'type')
  assert.equal(keyAction(k('/', { filter: true })), 'none') // the page's filter gets "/"
})
test('a page keeps the keys that act on it, and only there', () => {
  // the second x of "stop twice", c that copies the standup, n and i that start a plan
  for (const [page, keys] of [
    ['agents', 'xo'],
    ['standup', 'cths123'],
    ['plans', 'ni'],
    ['inbox', 'oehz'],
  ])
    for (const key of keys) assert.equal(keyAction(k(key, {}, on(page))), 'none', `${key} in ${page}`)
  for (const key of 'xnt') assert.equal(keyAction(k(key, {}, on('inbox'))), 'type', key)
  // (with an item open over the Inbox its list is not what the keys act on)
  for (const key of 'eh') assert.equal(keyAction(k(key, {}, { page: 'inbox', item: true, pr: false })), 'type', key)
  assert.equal(keyAction(k('c', {}, on('inbox'))), 'focus')
})
test('never over a field, a dialog, a popover, a tour, a key-owning control, a chord or a modifier', () => {
  for (const o of [
    { typing: true },
    { dialog: true },
    { popover: true },
    { touring: true },
    { owns: true },
    { mod: true },
    { sinceG: 200 },
  ])
    assert.equal(keyAction(k('a', o)), 'none', JSON.stringify(o))
  assert.equal(keyAction(k('Enter')), 'none')
  assert.equal(keyAction(k('ArrowDown')), 'none')
  assert.equal(keyAction(k(' ')), 'none')
})
const f = (o: Partial<FocusFacts> = {}): FocusFacts => ({
  active: 'none',
  dialog: false,
  popover: false,
  touring: false,
  coarse: false,
  ...o,
})
test('the box takes the focus on a change, unless something else holds it', () => {
  for (const why of ['target', 'mode', 'place', 'sent', 'closed', 'mount'] as const) {
    assert.equal(takesFocus(why, f()), true)
    assert.equal(takesFocus(why, f({ active: 'dock' })), true)
    assert.equal(takesFocus(why, f({ active: 'other' })), true)
    assert.equal(takesFocus(why, f({ active: 'field' })), false)
    assert.equal(takesFocus(why, f({ dialog: true })), false)
    assert.equal(takesFocus(why, f({ popover: true })), false)
    assert.equal(takesFocus(why, f({ touring: true })), false)
  }
  // a list worked with keys keeps them when the page turns to it; another item is another subject
  assert.equal(takesFocus('mode', f({ active: 'other', keyed: true })), false)
  assert.equal(takesFocus('place', f({ active: 'other', keyed: true })), false)
  assert.equal(takesFocus('target', f({ active: 'other', keyed: true })), true)
  assert.equal(takesFocus('target', f({ coarse: true })), false) // a phone: no keyboard by itself
  assert.equal(takesFocus('sent', f({ coarse: true, active: 'dock' })), true)
})
test('what changed picks the reason; nothing changed, no focus', () => {
  const a = { key: 'pr:1', mode: 'activity', place: 'activity:' }
  assert.equal(changeOf(undefined, a), 'mount')
  assert.equal(changeOf(a, a), undefined)
  assert.equal(changeOf(a, { ...a, key: 'pr:2' }), 'target')
  assert.equal(changeOf(a, { ...a, mode: 'board' }), 'mode')
  assert.equal(changeOf(a, { ...a, place: 'activity:check' }), 'place')
  // the Inbox with nothing open is worked with bare keys: arriving there leaves the keyboard to its list
  const inbox = { key: 'app:inbox', mode: 'app', place: '' }
  assert.equal(changeOf(undefined, inbox), undefined)
  assert.equal(changeOf(a, inbox), undefined)
  assert.equal(changeOf(inbox, a), 'target')
})
test('Esc: menu, then Back, then leave (the draft stays)', () => {
  assert.equal(escAction({ menu: true, note: true, focused: true }), 'close-menu')
  assert.equal(escAction({ menu: false, note: true, focused: true }), 'undo')
  assert.equal(escAction({ menu: false, note: false, focused: true }), 'blur')
  assert.equal(escAction({ menu: false, note: false, focused: false }), 'none')
  // an agent is focused: Esc is the front desk, after a move's Back and never from outside the box
  assert.equal(escAction({ menu: false, note: false, focused: true, agent: true }), 'desk')
  assert.equal(escAction({ menu: false, note: true, focused: true, agent: true }), 'undo')
  assert.equal(escAction({ menu: false, note: false, focused: false, agent: true }), 'none')
  assert.equal(liftOf(800, { height: 500, offsetTop: 0 }), 300)
  assert.equal(liftOf(800, undefined), 0)
})

// ── slash navigation ────────────────────────────────────────────────────────────────────────────────────────────────
const go = () => () => {}
const nav: NavCtx = {
  page: {
    panes: [
      { id: 'activity', label: 'Activity' },
      { id: 'board', label: 'Board' },
      { id: 'check', label: 'Check' },
    ],
    mode: 'activity',
    go: () => {},
  },
  shell: {
    dest: 'work',
    prs: [
      { id: 'acme/web#104', title: 'Fix the cart' },
      { id: 'acme/web#9', title: 'Docs' },
    ],
    tickets: [{ id: 'AC-200', title: 'Billing' }],
    dests: [
      { id: 'work', label: 'Work' },
      { id: 'inbox', label: 'Inbox' },
      { id: 'plans', label: 'Plans' },
      { id: 'codebase', label: 'Codebase' },
    ],
    settings: [{ id: 'limits', label: 'Limits' }],
    hasList: true,
    openPr: 'acme/web#9',
    goPr: go(),
    goTicket: go(),
    goDest: go(),
    openSettings: go(),
    toList: go(),
    here: go,
  },
  find: (q) => (q.startsWith('lim') ? [{ page: 'limits', say: 'Spending limit' }] : []),
}
test('slash parsing: panes, ids, places, settings', () => {
  assert.deepEqual(parseNav('/board', nav), { action: { kind: 'pane', id: 'board' } })
  assert.deepEqual(parseNav('/pr 104', nav), { action: { kind: 'pr', id: 'acme/web#104' } })
  assert.deepEqual(parseNav('/pr acme/web#104', nav), { action: { kind: 'pr', id: 'acme/web#104' } })
  assert.deepEqual(parseNav('/pr #104', nav), { action: { kind: 'pr', id: 'acme/web#104' } })
  assert.deepEqual(parseNav('/ticket ac-200', nav), { action: { kind: 'ticket', id: 'AC-200' } })
  assert.deepEqual(parseNav('/plans', nav), { action: { kind: 'dest', id: 'plans' } })
  assert.deepEqual(parseNav('/codebase acme/web', nav), { action: { kind: 'dest', id: 'codebase', arg: 'acme/web' } })
  assert.deepEqual(parseNav('/settings', nav), { action: { kind: 'settings' } })
  assert.deepEqual(parseNav('/settings limits', nav), { action: { kind: 'settings', page: 'limits' } })
  assert.deepEqual(parseNav('/settings lim', nav), { action: { kind: 'settings', page: 'limits' } })
})
test('slash parsing: what does not exist is said, never sent; what is not a navigation is left alone', () => {
  assert.ok('error' in parseNav('/pr 9999', nav)!)
  assert.ok('error' in parseNav('/ticket AC-1', nav)!)
  assert.ok('error' in parseNav('/board', { ...nav, page: { ...nav.page!, mode: 'board' } })!) // already there
  assert.equal(parseNav('/explain', nav), undefined) // this page has no Explain
  assert.equal(parseNav('/smart-rebase', nav), undefined)
  assert.equal(parseNav('hello', nav), undefined)
  assert.equal(parseNav('/pr', nav), undefined)
})
test('the suggestions while you type "/"', () => {
  const ids = (t: string) => navItems(t, nav).map((i) => i.label)
  assert.deepEqual(ids('/bo'), ['Board'])
  assert.ok(
    ids('/').includes('Check') &&
      ids('/').includes('Inbox') &&
      !ids('/').includes('Activity') &&
      !ids('/').includes('Work'),
  )
  assert.deepEqual(ids('/pr 10'), ['PR 104'])
  assert.deepEqual(ids('/pr '), ['PR 104']) // the open one (9) is not offered
  assert.deepEqual(ids('/ticket '), ['Ticket AC-200'])
  assert.deepEqual(ids('/settings lim'), ['Settings Spending limit'])
  assert.deepEqual(ids('not slash'), [])
})
test('the router’s whitelist comes from the page and the shell', () => {
  const c = routeCtxOf(nav, 'pr')
  assert.deepEqual(c.panes, ['activity', 'board', 'check'])
  assert.deepEqual(c.prs, ['acme/web#104', 'acme/web#9'])
  assert.ok(c.settings.includes('index') && c.settings.includes('limits'))
  assert.deepEqual(c.filters, ['list'])
  assert.equal(c.here?.pr, 'acme/web#9')
})
test('what a move is called', () => {
  assert.equal(movedTo({ kind: 'pane', id: 'board' }, nav), 'Board')
  assert.equal(movedTo({ kind: 'pr', id: 'acme/web#104' }, nav), 'PR 104')
  assert.equal(movedTo({ kind: 'settings', page: 'limits' }, nav), 'Settings: Limits')
  assert.deepEqual(toAction({ kind: 'filter', id: 'list' }), { kind: 'list' })
  assert.equal(toAction({ kind: 'filter', id: 'red' }), undefined)
})
