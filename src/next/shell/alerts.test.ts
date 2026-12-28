import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Alert } from '../../../server/alerts.ts'
import { statusTone } from '../../../shared/alerts.ts'
import { countsOf, groupsOf, lineOf, startFilter } from './alertRows.ts'
import { DEFAULT_PREFS, decide, iconOf, tagOf, wordsOf, wanted, type Env } from './notify.ts'

const at = (m: number) => new Date(Date.UTC(2026, 11, 14, 12, 0) - m * 60_000).toISOString()
const alert = (key: string, updates: Alert['updates'], seen?: string): Alert => ({
  key,
  kind: key.startsWith('pr') ? 'pr' : key.startsWith('ticket') ? 'ticket' : 'system',
  target: key.split(':')[1],
  label: key.startsWith('pr') ? '#6001' : 'WA-1524',
  title: 'Paused seat billing',
  updates,
  at: updates.at(-1)!.at,
  ...(seen && { seen }),
})
const ask = (m: number) => ({
  at: at(m),
  text: 'Review asks you: keep it?',
  tone: 'you' as const,
  needs: true,
  action: 'asks-you' as const,
  source: { kind: 'agent' as const, name: 'Review' },
  detail: 'keep it?',
})
const done = (m: number) => ({
  at: at(m),
  text: 'Review finished',
  tone: 'ok' as const,
  action: 'run-finished' as const,
  source: { kind: 'agent' as const, name: 'Review' },
})
const old = (m: number, tone: 'info' | 'you' = 'info') => ({ at: at(m), text: 'Something changed', tone })

test('a line: structured, or an older one that has only its text', () => {
  const a = alert('pr:o/r#1', [ask(5), old(9)])
  const l = lineOf(a, a.updates[0], true)
  assert.deepEqual(
    [l.icon, l.source.name, l.words, l.detail, l.needs, l.tone],
    ['Hand', 'Review', 'asks you', 'keep it?', true, 'you'],
  )
  const o = lineOf(a, a.updates[1], true)
  assert.deepEqual([o.icon, o.words, o.action, o.needs], ['Info', 'Something changed', undefined, false]) // neutral icon, the text itself
  const r = alert('pr:o/r#2', [
    {
      at: at(1),
      text: 'lee approved',
      tone: 'info',
      action: 'review-posted',
      detail: 'approved',
      source: { kind: 'person', name: 'lee', avatar: 'u' },
    },
  ])
  assert.deepEqual(
    [lineOf(r, r.updates[0], true).words, lineOf(r, r.updates[0], true).source.avatar],
    ['approved', 'u'],
  )
})

test('rows: items with several fresh updates are one group (three shown, the rest earlier), one is a plain row, a seen one is dimmed in All only', () => {
  const many = alert('pr:o/r#1', [done(50), ask(40), done(30), ask(20), done(10)])
  const one = alert('ticket:WA-1', [done(15)])
  const seen = alert('pr:o/r#3', [done(90)], at(80))
  const all = groupsOf([many, one, seen], 'all')
  assert.deepEqual(
    all.map((g) => [g.key, g.grouped, g.shown.length, g.earlier, g.seen]),
    [
      ['pr:o/r#1', true, 3, 2, false],
      ['ticket:WA-1', false, 1, 0, false],
      ['pr:o/r#3', false, 1, 0, true],
    ],
  )
  assert.equal(all[0].shown[0].at, at(10)) // newest first
  const needs = groupsOf([many, one, seen], 'needs')
  assert.deepEqual(
    needs.map((g) => [g.key, g.lines.length, g.grouped]),
    [['pr:o/r#1', 2, true]],
  ) // only the updates that need you; nothing else
  assert.deepEqual(groupsOf([], 'all'), [])
})

test('counts and the filter the panel opens on', () => {
  const a = [alert('pr:o/r#1', [ask(5)]), alert('pr:o/r#2', [done(5)]), alert('pr:o/r#3', [ask(5)], at(1))]
  assert.deepEqual(countsOf(a), { needs: 1, other: 1 }) // the seen one counts for neither
  assert.equal(startFilter(a), 'needs')
  assert.equal(startFilter([a[1]]), 'all')
})

const env = (over: Partial<Env> = {}): Env => ({
  away: false,
  onItem: false,
  permission: 'granted',
  prefs: { ...DEFAULT_PREFS, on: true },
  ...over,
})
test('notify: hidden tab is a desktop notification, another item a toast, this item nothing', () => {
  const a = alert('pr:o/r#1', [done(1)]),
    u = a.updates[0]
  assert.equal(decide(a, u, env({ away: true })), 'desktop')
  assert.equal(decide(a, u, env()), 'toast')
  assert.equal(decide(a, u, env({ onItem: true })), 'none')
  assert.equal(decide(a, u, env({ away: true, permission: 'default' })), 'none') // never asks by itself
  assert.equal(decide(a, u, env({ away: true, permission: 'denied' })), 'none')
  assert.equal(decide(a, u, env({ away: true, prefs: { ...DEFAULT_PREFS, on: false } })), 'none') // the switch is off
  assert.equal(decide(a, u, env({ away: true, held: true })), 'none') // a focus block
})
test('notify: starting is not an end; categories; a bookmark ignores them; no repeats', () => {
  const a = alert('pr:o/r#1', [{ at: at(1), text: 'Review started', tone: 'info', action: 'run-started' }])
  assert.equal(decide(a, a.updates[0], env({ away: true })), 'none')
  const ci = alert('pr:o/r#1', [
    { at: at(1), text: 'CI turned red', tone: 'warn', action: 'ci-red', source: { kind: 'ci' } },
  ]).updates[0]
  const noCi = { ...DEFAULT_PREFS, on: true, cats: { ...DEFAULT_PREFS.cats, ci: false } }
  assert.equal(wanted(ci, noCi), false)
  assert.equal(wanted({ ...ci, pin: true }, noCi), true) // bookmarked: still tells
  const ask1 = ask(1),
    onlyReviews = {
      ...DEFAULT_PREFS,
      on: true,
      cats: { needs: false, reviews: true, runs: false, ci: false, machines: false },
    }
  assert.equal(wanted(ask1, onlyReviews), false)
  const req = { at: at(1), text: 'x', tone: 'you' as const, needs: true, action: 'review-requested' as const }
  assert.equal(wanted(req, { ...onlyReviews, cats: { ...onlyReviews.cats, reviews: false, needs: true } }), true) // it needs you: "Needs me" covers it
  const b = alert('pr:o/r#9', [done(1)])
  assert.equal(decide(b, b.updates[0], env({ away: true }), new Set([tagOf(b, b.updates[0])])), 'none')
  assert.equal(wanted(old(1, 'you'), DEFAULT_PREFS), true) // an older update that needs you
  assert.equal(wanted(old(1), DEFAULT_PREFS), false)
})
test('notify: the words and the icon', () => {
  const a = alert('pr:o/r#1', [ask(1)])
  assert.deepEqual(wordsOf(a, a.updates[0]), { title: 'Review asks you', body: '#6001 Paused seat billing\nkeep it?' })
  const r = alert('pr:o/r#1', [
    {
      at: at(1),
      text: '',
      tone: 'info',
      action: 'review-posted',
      detail: 'approved',
      source: { kind: 'person', name: 'lee' },
    },
  ])
  assert.deepEqual(wordsOf(r, r.updates[0]), { title: 'lee approved', body: '#6001 Paused seat billing' })
  assert.deepEqual(wordsOf(alert('pr:o/r#1', [old(1, 'you')]), old(1, 'you')), {
    title: '#6001 needs you',
    body: 'Paused seat billing\nSomething changed',
  })
  assert.ok(iconOf('fail').startsWith('data:image/svg+xml'))
})

test('a warning is amber, as what needs you; red is for what failed', () => {
  for (const action of ['run-stuck', 'degraded', 'machine-asks', 'stack-unlinked', undefined])
    assert.equal(statusTone({ tone: 'warn', action }), 'wait', String(action))
  for (const action of ['run-failed', 'job-failed', 'ci-red', 'publish-failed', 'signin-broken', 'refused'])
    assert.equal(statusTone({ tone: 'warn', action }), 'fail', action)
  assert.equal(statusTone({ tone: 'you' }), 'wait')
  assert.equal(statusTone({ tone: 'ok', action: 'run-finished' }), 'ok')
})

import { troublesOf } from './statusState.ts'
test('health: nothing is said while all is well; what is wrong comes worst first, each with its fix', () => {
  const ok = { connected: true, syncFailed: false, syncPaused: false, claude: true, machinesDown: 0, budgetPct: 40 }
  assert.deepEqual(troublesOf(ok), [])
  assert.deepEqual(troublesOf({ ...ok, claude: undefined, budgetPct: undefined }), []) // not read yet is not a problem
  // another machine being off is nothing to say while one answers: only when none does
  assert.deepEqual(troublesOf({ ...ok, machinesDown: 2, machinesUp: 1 }), [])
  assert.deepEqual(
    troublesOf({ ...ok, machinesDown: 1, machinesUp: 0, budgetPct: 91, syncPaused: true }).map((t) => [t.id, t.fix]),
    [
      ['machines', 'machines'],
      ['budget', 'usage'],
      ['paused', undefined],
    ],
  )
  assert.equal(troublesOf({ ...ok, connected: false, syncFailed: true, machinesDown: 2 })[0].id, 'offline')
  assert.equal(troublesOf({ ...ok, connected: false, syncFailed: true }).length, 1) // offline: the sync is not known
  assert.equal(troublesOf({ ...ok, claude: false, budgetPct: 100 })[0].id, 'claude')
  assert.equal(troublesOf({ ...ok, budgetPct: 100 })[0].tone, 'fail')
  // a tab older than its server reloads; only when it is current is a newer release offered
  assert.deepEqual(
    troublesOf({ ...ok, stale: true, behind: true }).map((t) => t.id),
    ['reload'],
  )
  assert.deepEqual(
    troublesOf({ ...ok, behind: true }).map((t) => t.id),
    ['update'],
  )
})
