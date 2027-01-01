import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ModelsView } from '../work/modelPick.ts'
import { chipOf, sectionsOf } from './modelChip.ts'

const view: ModelsView = {
  advanced: true,
  auto: { account: 'a1', kind: 'claude', model: 'sonnet', label: 'Claude Code · Sonnet' },
  accounts: [
    {
      id: 'a1',
      label: 'work',
      kind: 'claude',
      tool: 'Claude Code',
      usable: true,
      takesModel: true,
      default: 'sonnet',
      models: [
        { id: 'sonnet', label: 'Sonnet', name: 'sonnet' },
        { id: 'opus', label: 'Opus', tier: 'slow', name: 'opus' },
      ],
    },
    {
      id: 'a2',
      label: 'own',
      kind: 'openai',
      tool: 'Codex',
      usable: false,
      why: 'signed out',
      takesModel: false,
      models: [],
    },
  ],
}

test('the chip says Auto, the provider alone, or the provider and its model', () => {
  assert.deepEqual(chipOf(undefined, undefined), { label: 'Auto' })
  assert.deepEqual(chipOf(view, undefined), { label: 'Auto', kind: 'claude' })
  assert.deepEqual(chipOf(view, { account: 'a1' }), { label: 'Claude Code', kind: 'claude' })
  assert.deepEqual(chipOf(view, { account: 'a1', model: 'opus' }), { label: 'Claude Code · Opus', kind: 'claude' })
  const two = { ...view, accounts: [...view.accounts, { ...view.accounts[0], id: 'a3', label: 'home' }] }
  assert.equal(chipOf(two, { account: 'a3', model: 'opus' }).label, 'home · Opus') // (which of the two, whole)
  assert.deepEqual(chipOf(view, { account: 'gone' }), { label: 'Auto', kind: 'claude' }) // (a choice the server no longer lists)
})

test('Auto: the first section marks Auto, the second is one row that is off and says why', () => {
  const s = sectionsOf(view, undefined)
  assert.deepEqual(
    s.who.map((r) => [r.label, r.on, !!r.disabled]),
    [
      ['Auto', true, false],
      ['Claude Code', false, false],
      ['Codex', false, true],
    ],
  )
  assert.equal(s.who[0].choice, undefined)
  assert.deepEqual(s.who[1].choice, { account: 'a1' })
  assert.equal(s.who[2].hint, 'signed out')
  assert.deepEqual(
    s.model.map((r) => [r.label, r.disabled]),
    [['Sonnet', true]],
  )
  assert.equal(s.why, 'Auto picks the model too')
})

test('a provider with models: its default first, the picked one marked, each row choosing it', () => {
  const s = sectionsOf(view, { account: 'a1', model: 'opus' })
  assert.deepEqual(
    s.model.map((r) => [r.label, r.on, r.hint]),
    [
      ['Default (Sonnet)', false, undefined],
      ['Sonnet', false, undefined],
      ['Opus', true, 'slow'],
    ],
  )
  assert.deepEqual([s.who[0].label, s.who[0].choice, s.who[0].on], ['Reset to the app’s choice', undefined, false])
  assert.deepEqual(s.model[0].choice, { account: 'a1' })
  assert.deepEqual(s.model[2].choice, { account: 'a1', model: 'opus' })
  assert.equal(s.why, undefined)
  assert.equal(s.who[1].on, true)
})
