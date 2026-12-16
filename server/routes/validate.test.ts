import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { bodyOf } from './validate.ts'
import * as api from '../../shared/api.ts'

// every schema behind a route, answering what it took (or what it refused), the way the routes use it
const schemas = {
  '/exec': api.StartRun,
  '/exec/action': api.TicketAction,
  '/words': api.Words,
  '/ticket-words': api.TicketWords,
  '/settings': api.SettingsBody,
  '/access': api.AccessBody,
  '/pins': api.PinBody,
  '/lane': api.LaneBody,
  '/auto-start': api.AutoStartBody,
  '/config': api.ConfigBody,
  '/level/reset': api.LevelReset,
}
const app = new Hono()
for (const [path, schema] of Object.entries(schemas))
  app.post(path, async (c) => {
    const b = await bodyOf(c, schema)
    return b.ok ? c.json({ ok: true, body: b.body }) : b.res
  })
const post = (path: string, body?: unknown, raw?: string) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  })
const refused = async (path: string, body?: unknown, raw?: string) => {
  const r = await post(path, body, raw)
  assert.equal(r.status, 400, `${path} ${raw ?? JSON.stringify(body)}`)
  const j = (await r.json()) as { error: string; code: string }
  assert.equal(j.code, 'invalid')
  assert.ok(j.error.length > 0)
  return j.error
}
const took = async (path: string, body?: unknown, raw?: string) => {
  const r = await post(path, body, raw)
  assert.equal(r.status, 200, `${path} ${raw ?? JSON.stringify(body)}`)
  return ((await r.json()) as { body: Record<string, unknown> }).body
}

test('what the page sends today is taken, as sent', async () => {
  // (the bodies built in src/: App.tsx, ExecDetail, Settings, Onboarding, PinButton, NextSteps, Standup, Moves, MobileApp)
  assert.deepEqual(
    await took('/exec', {
      ids: ['ENG-1'],
      stacks: [['ENG-1']],
      note: 'go',
      prep: { ids: ['ENG-1'], task: 't' },
      mode: 'one-pr',
    }),
    { ids: ['ENG-1'], stacks: [['ENG-1']], note: 'go', prep: { ids: ['ENG-1'], task: 't' }, mode: 'one-pr' },
  )
  await took('/exec', { ids: ['ENG-1'] })
  await took('/exec/action', { id: 'ENG-1', action: 'review' })
  await took('/exec/action', { id: 'ENG-1', action: 'review', note: null })
  await took('/words', { text: 'carry on' })
  await took('/ticket-words', { text: 'carry on', to: 'pr' })
  await took('/settings', { timezone: 'Europe/Berlin' })
  await took('/settings', { jobMachine: '' })
  await took('/settings', { maxJobs: 3, dailyBudgetUsd: null })
  await took('/access', { logins: ['a@github'] })
  await took('/pins', { key: 'pr:acme/app#1', on: true })
  await took('/lane', { text: 'fix it', asked: 'which one?' })
  await took('/auto-start', { on: false })
  await took('/config', { reviewIn: 'crit' })
  await took('/config', { skillSources: ['https://example.com/x.git'] })
  await took('/config', { repos: { 'acme/app': '/work/app' } })
  await took('/config', {
    exec: { repoByPrefix: { ENG: 'acme/app' } },
    explainBudgetUsd: 2,
    mergeOnGreen: ['acme/app'],
  })
})

test('a field this does not name passes through, and an empty body is an empty one', async () => {
  assert.deepEqual(await took('/words', { text: 'x', fromAnOlderPage: 1 }), { text: 'x', fromAnOlderPage: 1 })
  assert.deepEqual(await took('/auto-start'), {})
  assert.deepEqual(await took('/words', undefined, '  '), {})
  assert.deepEqual(await took('/settings', {}), {})
})

test('a wrong shape is a 400 with code invalid, naming the field', async () => {
  assert.match(await refused('/words', { text: 5 }), /text/)
  assert.match(await refused('/settings', { maxJobs: '3' }), /maxJobs/)
  assert.match(await refused('/settings', { timezone: 7 }), /timezone/)
  assert.match(await refused('/access', { logins: 'a@github' }), /logins/)
  assert.match(await refused('/access', {}), /logins/)
  assert.match(await refused('/pins', { on: true }), /key/)
  assert.match(await refused('/config', { reviewIn: 'elsewhere' }), /reviewIn/)
  assert.match(await refused('/config', { repos: { a: 1 } }), /repos/)
  assert.match(await refused('/config', { orgCompliance: { owner: 'x' } }), /orgCompliance/)
  assert.match(await refused('/lane', { asked: 'x' }), /text/)
})

test('a body that is not an object, or not JSON, is a 400 too', async () => {
  await refused('/words', ['text'])
  await refused('/words', 'text')
  await refused('/words', undefined, '{"text":')
  await refused('/exec', null)
})
