import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply, chosen, diff, parts, resolve, same, type Settings } from './settingsLog.ts'

const base: Settings = {
  accounts: [
    { id: 'claude-2', label: 'Claude (work)', kind: 'claude' },
    { id: 'gem', label: 'Gemini', kind: 'gemini' },
  ],
  repos: { 'acme/app': { path: '~/code/app' }, 'acme/site': { path: '~/code/site' } },
  stopAt: 90,
  fallback: ['claude', 'openai'],
  agent: { model: 'opus' },
}
// (a thing that comes back to a list goes to its end: the order of a list is not carried, only what is in it)
const byId = (u: Settings): Settings =>
  Object.fromEntries(
    Object.entries(u).map(([k, v]) => [
      k,
      Array.isArray(v) && v.every((x) => x?.id) ? [...v].sort((x, y) => String(x.id).localeCompare(String(y.id))) : v,
    ]),
  )
const replay = (from: Settings, to: Settings) => byId(diff(from, to).reduce((u, c) => apply(u, c), from))

test('the settings are cut into what changes by itself: an account, a repository, a field, a plain value', () => {
  assert.deepEqual(
    [...parts(base)].map(([k, p]) => `${p.shape} ${k}`),
    [
      'item accounts/claude-2',
      'item accounts/gem',
      'field repos/acme/app',
      'field repos/acme/site',
      'whole stopAt',
      'whole fallback',
      'field agent/model',
    ],
  )
})

test('a change is one entry for the thing that changed, and applying the entries gives the same settings', () => {
  const renamed = {
    ...base,
    accounts: [{ id: 'claude-2', label: 'Work', kind: 'claude' }, (base.accounts as object[])[1]],
  }
  assert.deepEqual(diff(base, renamed), [
    {
      key: 'accounts/claude-2',
      shape: 'item',
      value: { id: 'claude-2', label: 'Work', kind: 'claude' },
      was: { id: 'claude-2', label: 'Claude (work)', kind: 'claude' },
    },
  ])
  assert.deepEqual(diff(base, base), [])
  const cases: Settings[] = [
    renamed,
    { ...base, accounts: [(base.accounts as object[])[1]] }, // one removed
    { ...base, accounts: [] }, // all removed: the list is now a plain empty value
    { ...base, repos: { ...(base.repos as object), 'acme/new': { path: '~/code/new' } }, stopAt: 80 },
    { repos: {}, agent: { model: 'opus', effort: 'high' } },
    {},
  ]
  for (const to of cases) {
    assert.ok(same(replay(base, to), Object.fromEntries(Object.entries(to))), JSON.stringify(to))
    assert.ok(same(replay(to, base), base), `back from ${JSON.stringify(to)}`)
  }
  assert.equal(apply(base, { key: 'stopAt', shape: 'whole', value: 90 }), base, 'nothing changes: the same object')
})

test('a change that saw the latest goes in; the same change made twice is nothing', () => {
  assert.deepEqual(resolve({ ver: 4, value: 'a' }, { base: 4, was: 'a', value: 'b' }), { value: 'b' })
  assert.deepEqual(resolve({ ver: 9, value: 'b' }, { base: 4, was: 'a', value: 'b' }), {})
  assert.deepEqual(
    resolve({ ver: 9, value: 'a' }, { base: 4, was: 'a', value: 'b' }),
    { value: 'b' },
    'changed and put back since',
  )
})

test('two machines change different fields of one account: both are kept, nobody is asked', () => {
  const was = { id: 'gem', label: 'Gemini', kind: 'gemini' }
  const r = resolve(
    { ver: 7, value: { ...was, budget: 5 } }, // the log: a budget was set
    { base: 3, was, value: { ...was, label: 'Gemini (work)' } }, // elsewhere, unseen: it was renamed
  )
  assert.deepEqual(r, { value: { id: 'gem', label: 'Gemini (work)', kind: 'gemini', budget: 5 } })
})

test('the same field set to two values: the log stands, the other waits for a choice, the rest still goes in', () => {
  const was = { id: 'gem', label: 'Gemini', kind: 'gemini' }
  const r = resolve(
    { ver: 7, value: { ...was, label: 'Google' } },
    { base: 3, was, value: { ...was, label: 'Gemini (work)', budget: 5 } },
  )
  assert.deepEqual(r, {
    value: { id: 'gem', label: 'Google', kind: 'gemini', budget: 5 },
    conflict: { ours: { label: 'Google' }, theirs: { label: 'Gemini (work)' }, fields: ['label'] },
  })
  assert.deepEqual(chosen(r.value!, r.conflict!), { id: 'gem', label: 'Gemini (work)', kind: 'gemini', budget: 5 })
  assert.deepEqual(resolve({ ver: 7, value: 80 }, { base: 3, was: 90, value: 70 }), {
    conflict: { ours: 80, theirs: 70 },
  })
  assert.equal(chosen(80, { theirs: 70 }), 70)
})

test('removed on one side, edited on the other: the removal stands and the edit is kept to bring back', () => {
  const was = { id: 'gem', label: 'Gemini' },
    edited = { id: 'gem', label: 'Google' }
  assert.deepEqual(resolve({ ver: 7, value: null }, { base: 3, was, value: edited }), {
    conflict: { ours: null, theirs: edited },
  })
  assert.deepEqual(resolve({ ver: 7, value: edited }, { base: 3, was, value: null }), {
    value: null,
    conflict: { ours: null, theirs: edited },
  })
})
