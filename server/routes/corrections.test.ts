import { test, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'

process.env.GITHUB_TOKEN = 'a-test-token'
const { bus } = await import('../run/base.ts')
const { config, state } = await import('../store.ts')
const { replaceUser, userConfig } = await import('../config.ts')
const { correctionRoutes, playbookProblem, sendCorrections } = await import('./corrections.ts')

// GitHub, as these tests need it: what was asked, and the answer to the next asks
type Ask = { method: string; path: string; body?: { message: string; content: string } }
const real = globalThis.fetch
let asked: Ask[] = [],
  answer: { status: number; json: unknown } = { status: 201, json: {} }
globalThis.fetch = (async (url: string, o: RequestInit = {}) => {
  asked.push({
    method: o.method ?? 'GET',
    path: String(url).replace('https://api.github.com', ''),
    ...(o.body ? { body: JSON.parse(String(o.body)) } : {}),
  })
  return new Response(JSON.stringify(answer.json), { status: answer.status })
}) as typeof fetch
after(() => {
  globalThis.fetch = real
})

const app = new Hono()
correctionRoutes(app, { workOf: (key) => [key] })
const page = { 'sec-fetch-mode': 'cors' }
const type = (text: string, headers: Record<string, string> = page) =>
  app.request('/typed', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ text, on: 'pr:acme/app#7' }),
  })
const says = (quote: string) =>
  `Done.\n\`\`\`deck-next\n${JSON.stringify({ directions: [], corrections: [{ quote, rule: 'Name the unit in a field.', domain: 'engineering' }] })}\n\`\`\``
const words = 'always name the unit in a field'
const settled = () => new Promise((r) => setTimeout(r, 30))
const only = () => Object.values(state.corrections ?? {})
beforeEach(() => {
  Object.assign(state, { typed: {}, corrections: {}, conditions: {} })
  state.prs['acme/app#7'] = { id: 'acme/app#7', repo: 'acme/app', number: 7, mine: true, url: 'https://x/7' } as never
  config.playbook = 'me/playbook'
  asked = []
  answer = { status: 201, json: {} }
})

test('a correction you typed goes to the playbook once, as one new file, with the publishing switch off', async () => {
  assert.equal((await type(`No: ${words}.`)).status, 200)
  bus.emit('corrections', 'acme/app#7', says(words))
  await settled()
  bus.emit('corrections', 'acme/app#7', says(words)) // (the run went on and said it again)
  await settled()
  assert.equal(asked.length, 1)
  assert.equal(asked[0].method, 'PUT')
  assert.match(asked[0].path, /^\/repos\/me\/playbook\/contents\/inbox\/[\d-]+-concierge-[0-9a-f]{12}\.md$/)
  assert.match(Buffer.from(asked[0].body!.content, 'base64').toString(), /rule: "Name the unit in a field\."/)
  assert.equal(only()[0].state, 'sent')
})

test('nothing is kept or sent with no playbook, and words that are not yours are not kept', async () => {
  config.playbook = undefined
  await type(words)
  assert.deepEqual(state.typed, {})
  config.playbook = 'me/playbook'
  config.access = { logins: ['me@x', 'guest@x'] }
  await type(words, { ...page, 'tailscale-user-login': 'guest@x' })
  assert.deepEqual(state.typed, {})
  await type(words, { ...page, 'tailscale-user-login': 'me@x' })
  assert.equal(Object.keys(state.typed!).length, 1)
  config.access = undefined
  // a program on this machine, an agent's among them, is not you in a page
  state.typed = {}
  await type(words, {})
  assert.deepEqual(state.typed, {})
})

test('refused by GitHub: kept, said in Settings, and sent once it can be', async () => {
  await type(words)
  answer = { status: 404, json: { message: 'Not Found' } }
  bus.emit('corrections', 'acme/app#7', says(words))
  await settled()
  assert.equal(only()[0].state, 'held')
  assert.match(state.conditions!.playbook.text, /me\/playbook/)
  answer = { status: 201, json: {} }
  await sendCorrections()
  assert.equal(only()[0].state, 'sent')
  assert.equal(state.conditions!.playbook, undefined)
})

test('taken off on another machine, it is off here too', () => {
  const before = userConfig()
  replaceUser({ ...before, playbook: 'me/playbook' })
  assert.equal(config.playbook, 'me/playbook')
  replaceUser(before)
  assert.equal(config.playbook, undefined)
})

test('a playbook must be private and writable by your sign-in', async () => {
  const of = (json: unknown, status = 200) => {
    answer = { status, json }
    return playbookProblem('me/playbook')
  }
  assert.equal(await of({ private: true, permissions: { push: true } }), undefined)
  assert.match((await of({ private: false, permissions: { push: true } }))!, /public/)
  assert.match((await of({ private: true, permissions: { push: false } }))!, /can't write/)
  assert.match((await of({}, 404))!, /can't see/)
})
