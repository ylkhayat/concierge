import assert from 'node:assert/strict'
import test from 'node:test'
import { customs, levelNote, planLevelNote, resetOf } from './level.ts'
import { DEFAULTS } from './config.ts'

test('a fresh setup has nothing custom', () => {
  assert.deepEqual(customs({}, { maxJobs: DEFAULTS.maxJobs, dailyBudgetUsd: 20 }), [])
  // the defaults written back as they are are not custom either
  assert.deepEqual(
    customs({ explainBudgetUsd: DEFAULTS.explainBudgetUsd, agent: { review: DEFAULTS.agent.review } }, {}),
    [],
  )
})

test('settings made in Advanced are listed with their value and where they are set', () => {
  const cs = customs(
    {
      skills: { brief: 'my-brief', plan: '' },
      providers: { use: { review: 'openai' }, stopAt: 80 },
      repoAccounts: { 'acme/web': 'work' },
      explainBudgetUsd: 4,
      exec: { syncStatus: false },
    },
    { replanCapUsd: 10, maxJobs: 5 },
  )
  const by = Object.fromEntries(cs.map((c) => [c.id, c]))
  assert.equal(by.skills.value, 'brief: my-brief')
  assert.equal(by.skills.page, 'skills')
  assert.equal(by.routing.value, 'review on openai')
  assert.equal(by.pause.value, '80%')
  assert.equal(by.repoAccounts.value, 'acme/web on work')
  assert.equal(by.explainBudget.value, '$4')
  assert.equal(by.replan.value, '$10')
  assert.equal(by.parallel.value, '5 at once')
  assert.equal(by.statusSync.value, 'off')
})

test('a custom setting goes back to automatic, and only that one', () => {
  const u = { providers: { use: { review: 'openai' }, stopAt: 80, models: { claude: { large: 'x' } } } }
  const r = resetOf('routing', u)!
  const providers = (r.config as { providers: Record<string, unknown> }).providers
  assert.equal(providers.use, undefined)
  assert.equal(providers.stopAt, 80)
  assert.deepEqual(providers.models, { claude: { large: 'x' } })
  assert.deepEqual(resetOf('replan', {}), { settings: { replanCapUsd: undefined } })
  assert.equal(resetOf('nope', {}), undefined)
})

test('the agents and the planner are told the level', () => {
  assert.match(levelNote('basic'), /never ask them to change a setting/)
  assert.match(levelNote('advanced'), /name it/)
  assert.match(planLevelNote('basic'), /at most two questions/)
  assert.match(planLevelNote('advanced'), /what-if/)
})

test('the explain tier and background explaining are listed only when changed from automatic', () => {
  assert.deepEqual(customs({ explainTier: 'auto' }, {}), [])
  const by = Object.fromEntries(customs({ explainTier: 'small', explainAhead: false }, {}).map((c) => [c.id, c]))
  assert.equal(by.explainTier.value, 'small model')
  assert.equal(by.explainAhead.value, 'off')
  assert.deepEqual(resetOf('explainTier', { explainTier: 'small' })!.config, { explainTier: undefined })
})
