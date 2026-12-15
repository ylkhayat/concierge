import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { bodyOf } from './validate.ts'
import * as api from '../../shared/api.ts'

// the shapes behind the plans routes: what the page sends today is taken (three machines run mixed versions), a wrong type is refused
const schemas = {
  '/plans': api.NewPlanBody,
  '/plans/x': api.PlanFields,
  '/plans/x/project': api.PlanProject,
  '/plans/x/edit': api.PlanOps,
  '/plan-rules': api.PlanRulesBody,
  '/workspaces': api.WorkspaceBody,
  '/orgs': api.TrackerBody,
}
const app = new Hono()
for (const [path, schema] of Object.entries(schemas))
  app.post(path, async (c) => {
    const b = await bodyOf(c, schema)
    return b.ok ? c.json({ ok: true }) : b.res
  })
const status = async (path: string, body?: unknown) =>
  (
    await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).status

test('what the plans page sends today is taken', async () => {
  for (const [path, body] of [
    ['/plans', { title: 'T', brief: 'B', method: 'agile', appetite: 0 }],
    ['/plans', { title: 'T', brief: 'B', method: 'waterfall', appetite: 4, org: 'acme' }],
    ['/plans', undefined],
    ['/plans/x', { title: 'New name' }],
    ['/plans/x', { people: 3 }],
    ['/plans/x', { appetite: null }],
    ['/plans/x', { appetite: 6 }],
    ['/plans/x', { vision: '' }],
    ['/plans/x', { skill: '', team: 't1', org: 'acme', method: 'agile' }],
    ['/plans/x/project', { project: 'p1' }],
    ['/plans/x/edit', { ops: [{ op: 'remove', id: 'a' }] }],
    ['/plans/x/edit', { ops: [] }],
    ['/plan-rules', { owner: 'acme', rules: { priorities: [1, 2] } }],
    ['/workspaces', { owner: 'acme', on: false }],
    ['/orgs', { owner: 'acme', tracker: 'github' }],
  ] as const)
    assert.equal(await status(path, body), 200, `${path} ${JSON.stringify(body)}`)
})

test('a wrong type is refused', async () => {
  for (const [path, body] of [
    ['/plans', { title: 5 }],
    ['/plans', { method: 'kanban' }],
    ['/plans/x', { people: 'many' }],
    ['/plans/x/edit', { ops: 'remove' }],
    ['/plan-rules', { owner: 3 }],
    ['/orgs', { tracker: 1 }],
  ] as const)
    assert.equal(await status(path, body), 400, `${path} ${JSON.stringify(body)}`)
})
