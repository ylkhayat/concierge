import assert from 'node:assert/strict'
import { test } from 'node:test'
import { away, isKey, prSig, snoozedView, snoozeOf, stillAway, ticketSig, type Snooze } from './snooze.ts'

const NOW = Date.parse('2026-03-02T10:00:00Z')
type Marks = Parameters<typeof prSig>[0][number]
const pr = (over: Partial<Marks> = {}): Marks =>
  ({ id: 'acme/app#1', headSha: 'a', base: 'main', awaiting: 1, ...over }) as Marks
const none = () => ({ fixes: 0, replies: 0 })

test('until it changes: away while its facts read the same, back when one moves', () => {
  const was = prSig([pr()], none),
    s = snoozeOf(undefined, was, NOW) as Snooze
  assert.deepEqual(
    snoozedView(s, () => prSig([pr()], none), NOW + 9e9),
    {},
  )
  for (const now of [
    prSig([pr({ headSha: 'b' })], none),
    prSig([pr({ awaiting: 2 })], none),
    prSig([pr({ reviewDecision: 'APPROVED' })], none),
    prSig([pr({ mergeable: 'CONFLICTING' })], none),
    prSig([pr()], () => ({ fixes: 1, replies: 0 })),
  ])
    assert.equal(
      snoozedView(s, () => now, NOW),
      undefined,
    )
})

test('what is no news brings nothing back', () => {
  const was = prSig([pr({ mergeable: 'MERGEABLE' })], none)
  assert.equal(prSig([pr({ mergeable: 'UNKNOWN' })], none), was)
  // a stack's pull requests in another order are the same stack
  const two = [pr(), pr({ id: 'acme/app#2' })]
  assert.equal(prSig(two, none), prSig(two.toReversed(), none))
})

test('until a time: away until then, whatever changes', () => {
  const s = snoozeOf('2026-03-03T09:00:00Z', undefined, NOW) as Snooze
  assert.deepEqual(
    snoozedView(s, () => 'other', NOW),
    { until: '2026-03-03T09:00:00.000Z' },
  )
  assert.equal(
    away(s, () => 'other', Date.parse('2026-03-03T09:00:00Z')),
    false,
  )
})

test('not read yet is no change', () => {
  const s: Snooze = { at: new Date(NOW).toISOString(), sig: 'x' }
  assert.equal(
    away(s, () => undefined, NOW),
    true,
  )
  const t = { id: 'AC-1', stateType: 'started', prs: [{ repo: 'acme/app', number: 1 }] }
  assert.equal(ticketSig([t]), undefined)
  assert.ok(ticketSig([{ ...t, prs: [{ ...t.prs[0], ci: 'success' }] }]))
})

test('a time that is none is refused', () => {
  assert.match((snoozeOf('soon', 'x', NOW) as { error: string }).error, /must be a time/)
  assert.match((snoozeOf('2026-03-01T09:00:00Z', 'x', NOW) as { error: string }).error, /passed/)
  assert.match((snoozeOf('2030-03-01T09:00:00Z', 'x', NOW) as { error: string }).error, /a year/)
  assert.ok('error' in snoozeOf(undefined, undefined, NOW))
})

test('what is back leaves the record, and nothing is written when nothing is', () => {
  const at = new Date(NOW).toISOString()
  const all: Record<string, Snooze> = {
    'pr:a': { at, sig: 'same' },
    'pr:b': { at, sig: 'was' },
    'ticket:C-1': { at, until: new Date(NOW + 1000).toISOString() },
    'pr:gone': { at, sig: 'was' },
  }
  const sig = (k: string) => (k === 'pr:gone' ? undefined : 'same')
  assert.deepEqual(Object.keys(stillAway(all, sig, NOW)), ['pr:a', 'ticket:C-1', 'pr:gone'])
  assert.deepEqual(Object.keys(stillAway(all, sig, NOW + 2000)), ['pr:a', 'pr:gone'])
  // (not seen for months: it is forgotten)
  assert.deepEqual(Object.keys(stillAway(all, sig, NOW + 100 * 86_400_000)), ['pr:a'])
  const kept = { 'pr:a': all['pr:a'] }
  assert.equal(stillAway(kept, sig, NOW), kept)
})

test('a key names a pull request, a stack or a ticket', () => {
  for (const k of ['pr:acme/app#1', 'stack:acme/app#1', 'ticket:AC-1', 'stack:ticket:AC-1']) assert.ok(isKey(k), k)
  for (const k of ['acme/app#1', 'pr:', 'pr:a b', 'run:1']) assert.ok(!isKey(k), k)
})
