import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Alert } from '../../../server/alerts.ts'
import { countsOf, groupsOf, lineOf, startFilter } from './alertRows.ts'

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
