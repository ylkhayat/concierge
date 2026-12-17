import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modelsView, nameOf, resolve, scoped, takenPick, type AccountView } from './modelChoice.ts'

const acct = (id: string, kind: AccountView['kind'], o: Partial<AccountView> = {}): AccountView => ({
  id,
  label: id,
  kind,
  usable: true,
  models: [],
  ...o,
})
const ACCOUNTS: AccountView[] = [
  acct('claude', 'claude', {
    label: 'Claude',
    default: 'sonnet',
    models: [
      { id: 'opus', label: 'Opus', tier: 'deepest' },
      { id: 'sonnet', label: 'Sonnet', tier: 'balanced' },
      { id: 'haiku', label: 'Haiku', tier: 'fastest' },
    ],
  }),
  acct('openai', 'openai', { label: 'OpenAI', default: 'gpt-5', models: [{ id: 'gpt-5', label: 'GPT-5' }] }),
  acct('gemini', 'gemini', {
    usable: false,
    why: 'not signed in with Google',
    models: [{ id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' }],
  }),
  acct('copilot', 'copilot', { default: 'auto', models: [] }), // can't list its models
]
const AUTO = { account: 'claude', model: 'sonnet' }
const ok = (r: ReturnType<typeof resolve>) => {
  assert.ok(r.ok, JSON.stringify(r))
  return r
}
const refused = (r: ReturnType<typeof resolve>) => {
  assert.ok(!r.ok, 'it should be refused')
  return r as Extract<typeof r, { ok: false }>
}

test('no choice, or an empty one, is Auto: the routing as Settings has it', () => {
  for (const c of [undefined, {}]) {
    const r = ok(resolve(AUTO, c, ACCOUNTS))
    assert.deepEqual([r.auto, r.account, r.model], [true, 'claude', 'sonnet'])
  }
})

test('an override: a model of a usable account, another provider, a provider alone', () => {
  let r = ok(resolve(AUTO, { account: 'claude', model: 'opus' }, ACCOUNTS))
  assert.deepEqual([r.auto, r.account, r.model], [false, 'claude', 'opus'])
  r = ok(resolve(AUTO, { provider: 'openai', model: 'gpt-5' }, ACCOUNTS))
  assert.deepEqual([r.auto, r.account, r.model], [false, 'openai', 'gpt-5'])
  r = ok(resolve(AUTO, { provider: 'openai' }, ACCOUNTS)) // the provider alone: what it runs for this work
  assert.deepEqual([r.account, r.model], ['openai', 'gpt-5'])
  r = ok(resolve(AUTO, { model: 'haiku' }, ACCOUNTS)) // a model alone: on the account Auto picks
  assert.deepEqual([r.account, r.model], ['claude', 'haiku'])
  r = ok(resolve(AUTO, { account: 'claude', model: 'sonnet' }, ACCOUNTS)) // what Auto picks anyway is Auto
  assert.equal(r.auto, true)
})

test('a provider with several accounts: the one Auto uses, else the first that can run', () => {
  const two = [acct('work', 'claude', { models: [{ id: 'opus', label: 'Opus' }] }), ...ACCOUNTS]
  assert.equal(ok(resolve({ account: 'claude', model: 'sonnet' }, { provider: 'claude' }, two)).account, 'claude')
  assert.equal(ok(resolve({ account: 'openai' }, { provider: 'claude' }, two)).account, 'work')
})

test('a signed-out or limited account is refused, and says why', () => {
  const r = refused(resolve(AUTO, { account: 'gemini', model: 'gemini-2.5-pro' }, ACCOUNTS))
  assert.equal(r.code, 'signed-out')
  assert.equal(r.status, 422)
  assert.match(r.error, /not signed in with Google/)
  assert.equal(refused(resolve(AUTO, { provider: 'gemini' }, ACCOUNTS)).code, 'signed-out')
})

test('an unknown model, an unknown account, a provider that does not match are refused', () => {
  assert.equal(refused(resolve(AUTO, { account: 'claude', model: 'gpt-5' }, ACCOUNTS)).code, 'unknown-model')
  assert.equal(refused(resolve(AUTO, { account: 'nobody' }, ACCOUNTS)).code, 'unknown-account')
  assert.equal(refused(resolve(AUTO, { provider: 'llama' }, ACCOUNTS)).code, 'unknown-account')
  assert.equal(refused(resolve(AUTO, { account: 'claude', provider: 'openai' }, ACCOUNTS)).code, 'wrong-provider')
})

test('an account that cannot list its models takes no model by hand, only itself', () => {
  assert.equal(refused(resolve(AUTO, { account: 'copilot', model: 'gpt-5' }, ACCOUNTS)).code, 'no-model-pick')
  const r = ok(resolve(AUTO, { account: 'copilot' }, ACCOUNTS))
  assert.deepEqual([r.account, r.model], ['copilot', 'auto'])
})

test('the picker lists accounts with their models in words, and what Auto picks', () => {
  const v = modelsView(true, AUTO, ACCOUNTS)
  assert.equal(v.advanced, true)
  assert.equal(v.auto.label, 'Claude Code · Sonnet')
  assert.deepEqual(
    v.accounts.map((a) => [a.id, a.usable, a.takesModel]),
    [
      ['claude', true, true],
      ['openai', true, true],
      ['gemini', false, true],
      ['copilot', true, false],
    ],
  )
  assert.equal(v.accounts[0].models[0].name, 'Claude Code · Opus')
  assert.equal(v.accounts[2].why, 'not signed in with Google')
  // in Basic nothing is listed: Auto is always used
  assert.deepEqual(modelsView(false, AUTO, ACCOUNTS).accounts, [])
  // two accounts of one tool: the account is named
  const two = [acct('work', 'claude', { label: 'Work', models: [{ id: 'opus', label: 'Opus' }] }), ...ACCOUNTS]
  assert.equal(nameOf(two[0], 'opus', true), 'Claude Code (Work) · Opus')
})

test('a pick rides with the message that starts a run, and says whether a run took it', async () => {
  assert.equal(takenPick(), undefined) // outside a message: none
  const pick = { account: 'openai', model: 'gpt-5' }
  const a = await scoped(pick, async () => {
    await new Promise((r) => setTimeout(r, 1))
    return takenPick() // across an await, as a route's work is
  })
  assert.deepEqual(a.out, pick)
  assert.equal(a.used, true)
  const b = await scoped(pick, () => 'told to a running agent') // nothing made a run
  assert.equal(b.used, false)
  const c = await scoped(undefined, () => takenPick())
  assert.deepEqual([c.out, c.used], [undefined, false])
})
