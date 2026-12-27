import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { LONG_MS, patience, READ_MS, tooLate, within, WRITE_MS } from './patience.ts'

test('a read, a write, and the few that hold their request for long', () => {
  assert.equal(patience('/prs/o%2Fr%2312/diff', false), READ_MS)
  assert.equal(patience('/prs/o%2Fr%2312/reply', true), WRITE_MS)
  assert.equal(patience('/ollama/check?account=llama', false), WRITE_MS)
  for (const p of ['/setup/clone', '/worktrees/clean', '/plans/p1/create', '/skills/change/land'])
    assert.equal(patience(p, true), LONG_MS, p)
  assert.ok(LONG_MS > 15 * 60_000) // (a clone's own limit on the server)
})

test('the slow ones named here are routes of the server', () => {
  const server = globSync('server/{app,routes}/*.ts')
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n')
  for (const p of [
    "post('/setup/clone'",
    "post('/setup/skills'",
    "post('/worktrees/clean'",
    "post('/plans/:id/create'",
    "act('/skills/change/land'",
    "act('/skills/health/approve'",
    "get('/ollama/check'",
    "get('/org-skills'",
    "get('/compliance/suggest'",
    "get('/connections/sets'",
  ])
    assert.ok(server.includes(p), p)
})

test('a request nobody answers fails with a sentence; one that fails otherwise keeps its own', async () => {
  const srv = createServer(() => {}) // hears, never answers
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`
  try {
    await assert.rejects(
      within(40, true, (signal) => fetch(url, { signal })),
      (e: Error & { code?: string }) => e.code === 'timeout' && /It may have gone through/.test(e.message),
    )
  } finally {
    srv.closeAllConnections()
    srv.close()
  }
  await assert.rejects(
    within(1000, false, () => Promise.reject(new Error('Unknown PR'))),
    /^Error: Unknown PR$/,
  )
  assert.equal(await within(1000, false, async () => 1), 1)
  assert.equal(tooLate(READ_MS, false), 'No answer from Concierge after a minute')
})
