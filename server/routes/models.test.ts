import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Hono } from 'hono'
import * as v from 'valibot'
import { Words, TicketWords } from '../../shared/api.ts'
import type { AccountView } from '../modelChoice.ts'
import { modelNote, modelsRoutes, pickOf, type Deps } from './models.ts'

const ACCOUNTS: AccountView[] = [
  {
    id: 'claude',
    label: 'Claude',
    kind: 'claude',
    usable: true,
    default: 'sonnet',
    models: [
      { id: 'opus', label: 'Opus', tier: 'deepest' },
      { id: 'sonnet', label: 'Sonnet', tier: 'balanced' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    usable: false,
    why: 'not signed in',
    default: 'gpt-5',
    models: [{ id: 'gpt-5', label: 'GPT-5' }],
  },
  {
    id: 'gemini',
    label: 'Gemini',
    kind: 'gemini',
    usable: true,
    default: 'gemini-2.5-pro',
    models: [{ id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' }],
  },
]
const deps = (advanced: boolean): Deps => ({
  advanced: () => advanced,
  accounts: async (lean) => ACCOUNTS.map((a) => (lean ? { ...a, models: [] } : a)),
  auto: () => ({ account: 'claude', model: 'sonnet' }),
})
// a route as the three message routes use it: the body is checked, then the pick, then it answers
const app = (advanced: boolean) => {
  const a = new Hono(),
    d = deps(advanced)
  modelsRoutes(a, d)
  a.post('/say', async (c) => {
    const r = v.safeParse(Words, await c.req.json())
    if (!r.success) return c.json({ error: 'invalid', code: 'invalid' }, 400)
    const chosen = await pickOf(c, r.output.model, 'revise', undefined, d)
    if (!chosen.ok) return chosen.res
    return c.json({ started: true, ...modelNote(chosen.pick, true) })
  })
  return a
}
const say = (a: Hono, body: unknown) =>
  a.request('/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('GET /models lists the accounts, their models in words and what Auto picks now (Advanced)', async () => {
  const j = (await (await app(true).request('/models?work=revise')).json()) as any
  assert.equal(j.advanced, true)
  assert.equal(j.auto.label, 'Claude Code · Sonnet')
  assert.deepEqual(
    j.accounts.map((a: any) => [a.id, a.usable]),
    [
      ['claude', true],
      ['openai', false],
      ['gemini', true],
    ],
  )
  assert.equal(j.accounts[0].models[0].name, 'Claude Code · Opus')
  assert.equal(j.accounts[1].why, 'not signed in')
})

test('in Basic /models lists nothing: Auto is always used', async () => {
  const j = (await (await app(false).request('/models')).json()) as any
  assert.equal(j.advanced, false)
  assert.deepEqual(j.accounts, [])
})

test('the model field is optional on the words bodies and must have the right shape', () => {
  assert.ok(v.safeParse(Words, { text: 'hi' }).success)
  assert.ok(v.safeParse(Words, { text: 'hi', model: { account: 'claude', model: 'opus' } }).success)
  assert.ok(v.safeParse(TicketWords, { text: 'hi', to: 'pr', model: { provider: 'openai' } }).success)
  assert.ok(!v.safeParse(Words, { text: 'hi', model: { provider: 'nope' } }).success)
  assert.ok(!v.safeParse(Words, { text: 'hi', model: { model: 3 } }).success)
  assert.ok(!v.safeParse(Words, { text: 'hi', model: { surprise: 1 } }).success)
})

test('a message without a model, or with the one Auto picks, is Auto: no pick', async () => {
  for (const body of [
    { text: 'x' },
    { text: 'x', model: {} },
    { text: 'x', model: { account: 'claude', model: 'sonnet' } },
  ]) {
    const r = await say(app(true), body)
    assert.equal(r.status, 200)
    assert.equal(((await r.json()) as any).model, undefined, JSON.stringify(body))
  }
})

test('a model picked by hand is taken for that message and said back', async () => {
  const r = await say(app(true), { text: 'x', model: { account: 'claude', model: 'opus' } })
  assert.equal(r.status, 200)
  assert.deepEqual(((await r.json()) as any).model, { used: true, account: 'claude', model: 'opus' })
  const g = await say(app(true), { text: 'x', model: { provider: 'gemini' } })
  assert.equal(((await g.json()) as any).model.account, 'gemini')
})

test('a choice that cannot be used is a 422 with why, and starts nothing', async () => {
  for (const [model, code] of [
    [{ account: 'openai', model: 'gpt-5' }, 'signed-out'],
    [{ account: 'claude', model: 'gpt-5' }, 'unknown-model'],
    [{ account: 'nobody' }, 'unknown-account'],
  ] as const) {
    const r = await say(app(true), { text: 'x', model })
    assert.equal(r.status, 422, JSON.stringify(model))
    const j = (await r.json()) as any
    assert.equal(j.code, code)
    assert.equal(j.started, undefined)
    assert.ok(j.error.length > 10)
  }
})

test('in Basic a model field is ignored: Auto is always used', async () => {
  const r = await say(app(false), { text: 'x', model: { account: 'openai', model: 'gpt-5' } })
  assert.equal(r.status, 200)
  assert.equal(((await r.json()) as any).model, undefined)
})

test('the answer says when no run took the pick', () => {
  assert.deepEqual(modelNote(undefined, false), {})
  const n = modelNote({ account: 'claude', model: 'opus' }, false).model as any
  assert.equal(n.used, false)
  assert.match(n.why, /already working or waiting/)
})

test('what can answer follows the repository and its machines: an account that runs nowhere it does is off, and with none the box is off', async () => {
  const { offWhy } = await import('./models.ts')
  // (the real deps ask machines.ts whyNowhere per account; here: as it would answer for two repositories)
  const forRepo = (repo?: string): AccountView[] =>
    ACCOUNTS.map((a) =>
      repo === 'acme/app' && a.id !== 'openai'
        ? { ...a, usable: false, why: 'acme/app runs on windows, where it isn’t signed in' }
        : repo === 'acme/off'
          ? { ...a, usable: false, why: 'x' }
          : a,
    )
  const d: Deps = {
    ...deps(true),
    accounts: async (_lean, repo) => forRepo(repo),
    held: (repo) => (repo === 'acme/off' ? 'acme/off is only allowed on windows, which isn’t online' : undefined),
  }
  const a = new Hono()
  modelsRoutes(a, d)
  const get = async (q: string) => (await (await a.request(`/models?work=revise${q}`)).json()) as any
  assert.equal((await get('')).off, undefined)
  const app1 = await get('&repo=acme/app')
  assert.deepEqual(
    app1.accounts.map((x: any) => x.usable),
    [false, false, false],
  )
  assert.match(app1.off, /^no account can run now/)
  assert.equal((await get('&repo=acme/off')).off, 'acme/off is only allowed on windows, which isn’t online')
  assert.equal(offWhy('r', forRepo(), {}), undefined)
})
