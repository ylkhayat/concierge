import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Domain } from '../../../server/domain.ts'
import { boardHint, boardTour } from '../../../shared/board.ts'
import { addressesOf, keyOfId } from '../../../shared/boardAddress.ts'
import { besideOf, cardAt, partsOf, placesOf } from './domainCards.ts'

const d: Domain = {
  headSha: 'sha1',
  at: '2026-01-05T10:00:00Z',
  costUsd: 0,
  headline: 'An admin can pause a member',
  outcome: 'Teams keep their history',
  contexts: [
    { name: 'Seats', meaning: 'Who takes a seat', touched: true },
    { name: 'Billing', meaning: 'What a team pays', touched: true },
    { name: 'Members', meaning: 'The people of a team', touched: true },
    { name: 'Plans', meaning: 'What a team bought', touched: false },
  ],
  entities: [
    { name: 'Seat', context: 'Seats', change: 'changed', meaning: 'A place in the team' },
    { name: 'Invoice', context: 'Billing', change: 'changed', meaning: 'Counts active seats' },
    { name: 'Member', context: 'Members', change: 'changed', meaning: 'Keeps drafts' },
  ],
  rules: [
    { rule: 'A paused owner is refused', change: 'added' },
    { rule: 'Refunds are never automatic', change: 'changed' },
  ],
  journey: [{ actor: 'Admin', step: 'Pauses a member', change: 'added' }],
  events: [{ name: 'Seat paused', when: 'An admin pauses a member' }],
  screens: [{ name: 'Members', change: 'A paused member is greyed', states: 'active, paused' }],
  glossary: [{ term: 'Cycle', meaning: 'The month a team pays for' }],
  questions: ['Can a team pause its last admin?'],
}
const ids = (p: ReturnType<typeof partsOf>) => p.map((x) => x.id)

test('the parts come in the order of whose reading it is, the questions first for both; an empty part is not there', () => {
  assert.deepEqual(ids(partsOf(d, 'product')), ['questions', 'areas', 'journey', 'rules', 'events', 'screens', 'words'])
  assert.deepEqual(ids(partsOf(d, 'design')).slice(0, 4), ['questions', 'journey', 'screens', 'words'])
  assert.deepEqual(ids(partsOf({ ...d, questions: [], screens: [], glossary: [] }, 'product')), [
    'areas',
    'journey',
    'rules',
    'events',
  ])
})

test('a card is named by its words, whoever reads it; two with the same words stay two', () => {
  const keys = (eye: 'product' | 'design') => placesOf(partsOf(d, eye)).map((c) => c.key)
  assert.ok(keys('product').includes('domain/rules/a-paused-owner-is-refused'))
  assert.ok(keys('product').includes('domain/areas/billing/invoice'))
  assert.deepEqual([...keys('product')].sort(), [...keys('design')].sort())
  const twice = partsOf({ ...d, questions: ['Who signs it?', 'Who signs it?'] }, 'product')[0].cards
  assert.deepEqual(
    twice.map((c) => c.key),
    ['domain/questions/who-signs-it', 'domain/questions/who-signs-it-2'],
  )
  assert.equal(new Set(keys('product')).size, keys('product').length)
})

test('an area only a thing names is one too; an area the work leaves alone is beside', () => {
  const more: Domain = {
    ...d,
    entities: [...d.entities, { name: 'Tax', context: 'Accounts', change: 'added', meaning: '' }],
  }
  const areas = partsOf(more, 'product').find((p) => p.id === 'areas')!.cards
  assert.deepEqual(
    areas.map((a) => a.title),
    ['Seats', 'Billing', 'Members', 'Accounts'],
  )
  assert.deepEqual(
    besideOf(d).map((c) => c.name),
    ['Plans'],
  )
})

test('what did not change carries no mark', () => {
  const steps = [{ actor: 'Admin', step: 'Opens the table', change: 'same' as const }, ...d.journey]
  const journey = partsOf({ ...d, journey: steps }, 'product').find((p) => p.id === 'journey')!.cards
  assert.deepEqual(
    journey.map((c) => c.change),
    [undefined, 'added'],
  )
})

test('a card that is gone is its area, else the page; a page not written has no places', () => {
  const keys = new Set(placesOf(partsOf(d, 'product')).map((c) => c.key))
  assert.equal(cardAt('domain/areas/billing/refund', keys), 'domain/areas/billing')
  assert.equal(cardAt('domain/rules/gone', keys), 'domain')
  assert.equal(cardAt('solution/process/2', keys), undefined)
  assert.deepEqual(placesOf([]), [])
})

test('the agent is told the cards after a full map, and its step on one comes back as that card', () => {
  const map = Array.from({ length: 110 }, (_, i) => ({ key: `b${i}` }))
  const all = [...map, ...placesOf(partsOf(d, 'product'))]
  const keys = all.map((n) => n.key)
  const card = 'domain/rules/a-paused-owner-is-refused',
    id = addressesOf(all).find((a) => a.key === card)!.id
  assert.equal(keyOfId(addressesOf(all)).get(id), card)
  const hint = boardHint({ keys, tour: true, nodes: all.map((n) => ({ k: n.key })) }, 'why is it refused?')
  assert.ok(hint.includes(id), 'the last places are told too')
  const said = `\`\`\`board\n${JSON.stringify({ tour: [{ node: id, text: 'An owner cannot be paused.' }] })}\n\`\`\``
  assert.equal(boardTour(said, keys)?.[0].at, card)
})
