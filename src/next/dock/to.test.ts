import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Address, Routed } from '../../../shared/frontDesk.ts'
import { answerTo, keptSaid, nameOf, notSent, said, talkSaid, pageSaid, placeSaid, toPath, waitingOf } from './to.ts'

const routed = (id: string, over: Partial<Routed>): Routed =>
  ({
    id,
    text: 'keep it',
    at: `2026-01-01T00:00:0${id}.000Z`,
    verdict: 'waits',
    why: '',
    target: { key: 'pr:a/b#1', kind: 'pr', id: 'a/b#1', label: 'PR #1' },
    ...over,
  }) as Routed

test('what the box asks the server: the pick, else the open item, else the words', () => {
  assert.equal(toPath({}, ''), '/frontdesk/to')
  assert.equal(toPath({ here: 'pr:a/b#1' }, ' fix 104 '), '/frontdesk/to?text=fix+104&here=pr%3Aa%2Fb%231')
  // (words for the open item decide nothing, so typing asks nothing new)
  assert.equal(toPath({ here: 'ticket:AC-1', open: true }, 'fix 104'), '/frontdesk/to?open=1&here=ticket%3AAC-1')
  assert.equal(toPath({ here: 'ticket:AC-1', open: true }, 'x', 'new:app'), '/frontdesk/to?to=new%3Aapp')
  assert.ok(toPath({}, 'x'.repeat(9000)).length < 1100)
})
test('the words that wait are the ones for the open item, oldest first', () => {
  const all = [
    routed('3', {}),
    routed('2', { verdict: 'steer', effect: 'held' }), // still in its first seconds
    routed('1', { target: { key: 'pr:a/b#9', kind: 'pr', id: 'a/b#9', label: 'PR #9' } }),
    routed('4', { verdict: 'steer', effect: 'continues' }),
    routed('5', { verdict: 'sent', effect: 'held' }),
    routed('6', { target: { key: 'stack:a/b#1', kind: 'stack', id: 'a/b#1', label: 'Stack', part: 'a/b#7' } }),
  ]
  assert.deepEqual(
    waitingOf(all, 'pr:a/b#1').map((r) => r.id),
    ['2', '3'],
  )
  assert.deepEqual(
    waitingOf(all, 'pr:a/b#7').map((r) => r.id),
    ['6'],
  )
  assert.equal(waitingOf(all).length, 4)
})
test('a failure says why and that the words are kept', () => {
  assert.equal(notSent('no machine is online for app.'), 'Not sent: no machine is online for app. Your words are kept.')
})
test('the task and its number are one name, and every recipient says what it does and why', () => {
  assert.equal(nameOf({ task: 'Revise', name: '#118' }), 'Revise · #118')
  for (const s of [...Object.values(said), placeSaid('Settings'), pageSaid('The plan'), talkSaid('Intent')])
    assert.ok(s.name && s.does && /\.$/.test(s.why), s.name)
})
test('the line never cuts the task or its number: only the title gives way', () => {
  const css = readFileSync(new URL('./to.css', import.meta.url), 'utf8')
  assert.match(css, /\.to-chip > b \{\s*flex: none/)
  assert.match(css, /\.to-name \{\s*flex: none/)
  assert.match(css, /\.to-title \{[^}]*text-overflow: ellipsis/)
})
test('an answer to a card is never held, and says it goes to an agent only where there is one', () => {
  const at = { to: { key: 'pr:a/b#1', effect: 'held' }, why: 'It is working.' } as Address
  assert.equal(answerTo(at)?.to?.effect, 'continues')
  assert.notEqual(answerTo(at)?.why, at.why)
  assert.equal(answerTo(undefined), undefined)
  assert.equal(keptSaid.does, 'kept as a note')
  assert.ok(!/agent/i.test(Object.values(keptSaid).join(' ')))
})
