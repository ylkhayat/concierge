import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Hono } from 'hono'
import type { ExecRun } from './store.ts'

// the conductor plans with a model: here that is a fake `claude` on PATH and an empty HOME, never a real account
const tmp = mkdtempSync(join(tmpdir(), 'rd-condwire-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
for (const d of ['home', 'state', 'bin']) mkdirSync(join(tmp, d), { recursive: true })
writeFileSync(
  join(tmp, 'bin', 'claude'),
  `#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('0.0.0 (fake)'); process.exit(0) }
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init' }) + '\\n')
process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { steps: [{ id: 's1', kind: 'start_run', ticket: 'NOT-A-TARGET' }] }, total_cost_usd: 0.001 }) + '\\n')
`,
)
chmodSync(join(tmp, 'bin', 'claude'), 0o755)
process.env.PATH = `${join(tmp, 'bin')}:${process.env.PATH}`
process.env.DECK_STANDBY = '0'
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) delete process.env[k]

// the app's modules bind the server's port when loaded: this test takes any free one, never the running server's
process.env.CONCIERGE_PORT = '0'
const { conductors, state } = await import('./store.ts')
const { children } = await import('./runner.ts')
const { realDeps, engine } = await import('./conductorWire.ts')
const { conductorRoutes } = await import('./routes/conductor.ts')
const { changesSince } = await import('./replica.ts')
const { config } = await import('./config.ts')

// loading the app's modules starts its server and loops: end the process once the tests are done (as starts.test.ts)
after(() => {
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})

const run = (id: string, o: Partial<ExecRun> = {}): ExecRun =>
  ({
    id,
    ids: ['A-1'],
    repo: 'o/r',
    sessionId: id,
    state: 'running',
    queuedAt: new Date().toISOString(),
    phases: {},
    outcomes: {},
    prs: [],
    stack: [],
    ...o,
  }) as ExecRun

test('stop everything ends the linked runs through the children registry, and a tagged run is found again', async () => {
  const killed: string[] = []
  state.execs.k1 = run('k1', { conductor: 'c1', step: 's1', attempt: 1 })
  children.set('exec:k1', { kill: (sig?: NodeJS.Signals | number) => (killed.push(`k1 ${String(sig)}`), true) })
  assert.equal(realDeps.tagged({ conductor: 'c1', step: 's1', attempt: 1 }), 'exec:k1')
  assert.equal(realDeps.tagged({ conductor: 'c1', step: 's1', attempt: 2 }), undefined)
  const c = await engine.create({
    goal: 'ship',
    targets: { tickets: ['A-1'] },
    approve: true,
    steps: [{ id: 's1', kind: 'start_run', args: { ticket: 'A-1', kind: 'work' } }],
  })
  conductors.update(c.id, (x) => {
    x.runs.push('exec:k1')
  })
  const r = await engine.stop(c.id)
  assert.deepEqual(killed, ['k1 SIGTERM'])
  assert.deepEqual(r.stopped!.cancelled, ['exec:k1'])
  assert.equal(r.status, 'stopped')
  delete state.execs.k1
  children.delete('exec:k1')
})

test('routes: create, get, edit-plan and caps are Advanced, the rest is open; the replica answer carries the rows', async () => {
  const app = new Hono()
  conductorRoutes(app)
  const post = (path: string, body: unknown, method = 'POST') =>
    app.request(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  config.level = 'basic'
  const bad = await post('/conductors', { goal: '' })
  assert.equal(bad.status, 400)
  const plan = await post('/conductors/plan', { goal: 'ship it', targets: { tickets: ['A-1'] } })
  assert.equal(((await plan.json()) as { steps: unknown[] }).steps.length, 3)
  assert.equal((await post('/conductors', { goal: 'x', caps: { usd: 3 } })).status, 403)
  const made = await post('/conductors', { goal: 'ship it', targets: { tickets: ['A-1'] } })
  const v = (await made.json()) as {
    id: string
    status: string
    canEdit: boolean
    holder: boolean
    steps: { id: string }[]
  }
  assert.equal(v.status, 'draft')
  assert.equal(v.canEdit, false)
  assert.equal(v.holder, true)
  assert.equal((await post(`/conductors/${v.id}/plan`, { steps: [{ id: 'a', kind: 'report' }] }, 'PUT')).status, 403)
  config.level = 'advanced'
  const ed = await post(`/conductors/${v.id}/plan`, { steps: [{ id: 'a', kind: 'report' }] }, 'PUT')
  assert.equal(ed.status, 200)
  assert.equal((await post(`/conductors/${v.id}/steps/a/press`, {})).status, 409)
  const got = (await (await app.request(`/conductors/${v.id}`)).json()) as { canEdit: boolean }
  assert.equal(got.canEdit, true)
  assert.equal((await app.request('/conductors/nope')).status, 404)
  const list = (await (await app.request('/conductors')).json()) as { conductors: { id: string }[] }
  assert.ok(list.conductors.some((c) => c.id === v.id))
  assert.ok(changesSince(1, 'x', 0, 0).conductors!.some((c) => c.id === v.id))
  config.level = 'basic'
})
