import assert from 'node:assert/strict'
import { test } from 'node:test'
import { band, healthByName, healthOf, tokensNowAndAfter, usageName, waits, type HealthRow } from './join.ts'

const places = [
  { key: 'acme-skills', kind: 'source' as const, label: 'acme/skills', owned: true, commit: 'abc' },
  { key: 'mine', kind: 'mine' as const, label: '~/.claude/skills', owned: false, commit: 'def' },
  { key: 'plugin:vercel@claude-plugins-official', kind: 'plugin' as const, label: 'vercel', owned: false, commit: '1' },
]
const row = (place: string, name: string, extra: Partial<HealthRow> = {}) =>
  ({
    key: `${place}/${name}`,
    name,
    place,
    tokens: 1000,
    counts: { high: 0, medium: 0, low: 0 },
    versions: 1,
    held: false,
    removed: false,
    ...extra,
  }) as HealthRow

test('usageName: a plugin skill goes by <plugin>:<name>, the rest by their name', () => {
  assert.equal(usageName(row('plugin:vercel@claude-plugins-official', 'ai-sdk'), places), 'vercel:ai-sdk')
  assert.equal(usageName(row('acme-skills', 'review'), places), 'review')
})

test('healthByName: the copy of the kind the runs read, else the owned source, then yours', () => {
  const view = { places, skills: [row('mine', 'review'), row('acme-skills', 'review'), row('mine', 'notes')] }
  assert.equal(healthByName(view).get('review')?.place, 'acme-skills')
  assert.equal(healthByName(view, new Map([['review', 'mine']])).get('review')?.place, 'mine')
  assert.equal(healthByName(view).get('notes')?.place, 'mine')
})

test('band: one threshold for the whole view', () => {
  assert.deepEqual(
    [band(95), band(80), band(79), band(60), band(59), band()],
    ['ok', 'ok', 'wait', 'wait', 'fail', 'idle'],
  )
})

test('waits, healthOf and tokensNowAndAfter: only a live pending change counts', () => {
  const p = (x: object) => ({
    status: 'pending',
    origin: 'rules',
    edits: 2,
    rejected: 0,
    tokensBefore: 1000,
    tokensAfter: 400,
    ...x,
  })
  const a = row('acme-skills', 'a', { proposal: p({}) as HealthRow['proposal'], score: { overall: 60, axes: [] } })
  const b = row('acme-skills', 'b', {
    proposal: p({ stale: true }) as HealthRow['proposal'],
    score: { overall: 90, axes: [] },
  })
  const c = row('acme-skills', 'c', { proposal: p({ rejected: 2 }) as HealthRow['proposal'] })
  assert.deepEqual([waits(a), waits(b), waits(c), waits(undefined)], [true, false, false, false])
  assert.equal(healthOf([a, b, c, undefined]), 75)
  assert.equal(healthOf([c]), undefined)
  const h = new Map([
    ['a', a],
    ['b', b],
  ])
  assert.deepEqual(
    tokensNowAndAfter(
      [
        { name: 'a', runs: 10, tokens: 1000 },
        { name: 'b', runs: 5, tokens: 1000 },
        { name: 'z', runs: 1 },
      ],
      h,
    ),
    { now: 15000, after: 9000 },
  )
})
