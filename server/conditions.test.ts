// What is wrong with Concierge itself: there while it lasts, gone once it is over, and each told in one place.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONDITIONS, conditionOf, setupOf, setupRows, type ConditionId } from '../shared/setup.ts'
import { lookOf } from '../shared/workState.ts'
import { condition, conditions, dropPutRight, happened, lasting, setupNow, storageCondition } from './conditions.ts'

const ids = Object.keys(CONDITIONS) as ConditionId[]
const clear = () => conditions().forEach((c) => condition(c.id, undefined, c.key.slice(c.id.length + 1) || undefined))

test('each condition has one place: what stops work or asks for a decision is in Setup, the rest on Machines', () => {
  for (const id of ids) condition(id, `${id} says why`)
  const setup = setupNow().map((s) => s.key)
  assert.deepEqual(
    setup.toSorted(),
    ['github', 'claude-login', 'login-lapsed', 'logins', 'plan', 'accounts', 'budget', 'storage', 'placement', 'alignment', 'state-apart'].toSorted(), // prettier-ignore
  )
  assert.deepEqual(
    ids.filter((id) => conditionOf(id).home === 'machines').toSorted(),
    ids.filter((id) => !setup.includes(id)).toSorted(),
  )
  clear()
  assert.deepEqual(conditions(), [])
})

test('a broken sign-in is a row of Setup with the way to sign in, until it works', () => {
  condition('claude-login', 'Agents use the token instead.')
  const [row] = setupRows(setupNow())
  assert.equal(lookOf(row.state.state).word, 'Sign-in broke')
  assert.equal(row.detail, 'Agents use the token instead.')
  assert.equal(setupNow()[0].act, 'Sign in')
  assert.equal(setupNow()[0].page, 'accounts')
  condition('claude-login', undefined)
  assert.deepEqual(setupNow(), [])
})

test('other words keep when it started; one for each machine is ended alone', () => {
  condition('state-apart', 'one', 'mini')
  const at = conditions()[0].at
  condition('state-apart', { title: 'mini and air', text: 'two' }, 'mini')
  condition('state-apart', 'three', 'air')
  assert.deepEqual(
    conditions()
      .map((c) => [c.key, c.text])
      .toSorted(),
    [['state-apart:air', 'three'], ['state-apart:mini', 'two']], // prettier-ignore
  )
  assert.equal(conditions().find((c) => c.key === 'state-apart:mini')!.at, at)
  condition('state-apart', undefined, 'mini')
  assert.deepEqual(
    conditions().map((c) => c.key),
    ['state-apart:air'],
  )
  clear()
})

test('a moment’s trouble is not said; one that lasts is, and stays until it is over', () => {
  assert.equal(lasting('github', 'down', 60_000, 0), undefined)
  assert.equal(lasting('github', undefined, 60_000, 30_000), undefined)
  assert.equal(lasting('github', 'down', 60_000, 50_000), undefined) // (it starts again)
  assert.equal(lasting('github', 'down', 60_000, 110_000), 'down')
  assert.equal(lasting('github', undefined, 60_000, 120_000), undefined)
})

test('what happened once is kept once, the newest twelve of its kind', () => {
  assert.equal(happened('state-differed', 'a and b', 'n0'), true)
  assert.equal(happened('state-differed', 'a and b', 'n0'), false)
  for (let i = 1; i < 15; i++) happened('state-differed', 'a and b', `n${i}`)
  assert.equal(conditions().length, 12)
  clear()
})

test('a difference a machine put right itself, told by a version before, is taken back; one that cost work stays', () => {
  const again =
    "a was at the same change as b without holding the state b has, so it took b's whole state again: 3 of its entries differed."
  happened('state-differed', 'a and b', `${again} What it held is kept.`)
  happened('state-differed', 'a and b', `${again} It held work b had never taken (its own).`)
  dropPutRight()
  assert.deepEqual(conditions().map((c) => c.text), [`${again} It held work b had never taken (its own).`]) // prettier-ignore
  clear()
})

test('who asks to join comes first, then the newest', () => {
  const at = (m: number) => `2026-01-01T00:0${m}:00.000Z`
  const all = setupOf(
    [
      { id: 'plan', key: 'plan', at: at(1), text: 'p' },
      { id: 'github', key: 'github', at: at(5), text: 'g' },
      { id: 'memory', key: 'memory', at: at(6), text: 'm' },
    ],
    [{ id: 'j', name: 'mini', ip: '1', code: '1234', at: at(0) }],
  )
  assert.deepEqual(
    all.map((s) => s.key),
    ['join:j', 'github', 'plan'],
  )
})

test('the disk the state is on: said when little is left, kept while it stays near the line, over when there is room again', () => {
  const GB = 1024 ** 3
  const storage = () => conditions().find((x) => x.key === 'storage')
  storageCondition(200 * GB)
  storageCondition(undefined) // it could not be read: nothing is said
  assert.equal(storage(), undefined)
  storageCondition(9 * GB)
  const { at } = storage()!
  assert.match(storage()!.text, /^Under 10 GB left on the disk of /)
  storageCondition(11 * GB) // just over the line: not over yet, or it would come and go each minute
  storageCondition(undefined)
  assert.equal(storage()?.at, at)
  storageCondition(12 * GB)
  assert.equal(storage(), undefined)
  storageCondition(11 * GB) // and from there, that is room enough
  assert.equal(storage(), undefined)
})
