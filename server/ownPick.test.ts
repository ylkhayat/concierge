// The account picked for one piece of work: kept on it, taken by its runs while it can run, undone by a reset.
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { beforeEach, test } from 'node:test'
import type { AccountView } from './modelChoice.ts'
import { ownPick, seatOf, setOwnPick } from './ownPick.ts'
import { markLimited } from './providers.ts'
import { modelsRoutes, type Deps } from './routes/models.ts'
import { config, state } from './store.ts'

const PICK = { account: 'second', model: 'opus' }
beforeEach(() => {
  config.level = 'advanced'
  config.providers = {
    use: { review: 'claude', revise: 'claude', exec: 'claude' },
    fallback: ['claude'],
  }
  config.accounts = [{ id: 'second', label: 'Second', kind: 'claude' }]
  state.plans = { p1: { id: 'p1' }, p2: { id: 'p2' } } as never
})

test('a plan’s own account answers for it and for no other plan; reset, the app’s choice is back', () => {
  setOwnPick('plan:p1', PICK)
  assert.deepEqual(seatOf('plan:p1', 'review'), PICK)
  assert.deepEqual(seatOf('plan:p2', 'review'), { account: 'claude' })
  setOwnPick('plan:p1', undefined)
  assert.deepEqual(seatOf('plan:p1', 'review'), { account: 'claude' })
  assert.throws(() => setOwnPick('plan:none', PICK), /no such work/)
})
test('at its limit, a run goes to the app’s choice and the pick stays for the next', () => {
  setOwnPick('plan:p1', PICK)
  markLimited('second', Date.now() + 60_000)
  assert.deepEqual(seatOf('plan:p1', 'review'), { account: 'claude' })
  assert.deepEqual(ownPick('plan:p1'), PICK)
  markLimited('second', 0)
  assert.deepEqual(seatOf('plan:p1', 'review'), PICK)
})
test('in Basic, and for an account that is gone, there is no pick', () => {
  setOwnPick('plan:p1', PICK)
  config.level = 'basic'
  assert.equal(ownPick('plan:p1'), undefined)
  config.level = 'advanced'
  setOwnPick('plan:p1', { account: 'removed' })
  assert.equal(ownPick('plan:p1'), undefined)
})

const ACCOUNTS: AccountView[] = ['claude', 'second'].map((id) => ({
  id,
  label: id,
  kind: 'claude',
  usable: true,
  default: 'sonnet',
  models: [
    { id: 'opus', label: 'Opus' },
    { id: 'sonnet', label: 'Sonnet' },
  ],
}))
const deps = (advanced = true): Deps => ({
  advanced: () => advanced,
  accounts: async () => ACCOUNTS,
  auto: () => ({ account: 'claude', model: 'sonnet' }),
})
const post = (body: unknown, d = deps()) => {
  const app = new Hono()
  modelsRoutes(app, d)
  return app.request('/pick', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
test('POST /pick keeps it, even where it is what the app would choose now, and without a model puts it back', async () => {
  const same = await post({ on: 'plan:p1', model: { account: 'claude', model: 'sonnet' } })
  assert.deepEqual(await same.json(), { model: { account: 'claude', model: 'sonnet' }, covers: ['this plan'] })
  assert.deepEqual(await (await post({ on: 'plan:p1' })).json(), { covers: ['this plan'] })
  assert.equal(ownPick('plan:p1'), undefined)
})
test('POST /pick refuses what can’t be used, work that isn’t there, and Basic', async () => {
  const code = async (body: unknown, d?: Deps) => (await post(body, d)).status
  assert.equal(await code({ on: 'plan:p1', model: { account: 'nobody' } }), 422)
  assert.equal(await code({ on: 'plan:none', model: PICK }), 404)
  assert.equal(await code({ on: 'plan:p1', model: PICK }, deps(false)), 422)
  assert.equal(ownPick('plan:p1'), undefined)
})
