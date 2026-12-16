import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { config, state, today } = await import('./store.ts')
const { spawnAgent } = await import('./providers.ts')
const t = await import('./telemetry.ts')

// a fake `claude`: prints its env as JSON and exits, or (SLEEP=1 in its args) waits until it is killed
const bin = mkdtempSync(join(tmpdir(), 'otel-bin-'))
writeFileSync(
  join(bin, 'claude'),
  `#!/usr/bin/env node
if (process.argv.includes('--wait')) { process.on('SIGTERM', () => process.exit(143)); setInterval(() => {}, 1000) }
else { process.stdout.write(JSON.stringify(process.env)); }
`,
)
chmodSync(join(bin, 'claude'), 0o755)
const base: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
delete base.CONCIERGE_OTEL
delete base.REVIEW_DECK_OTEL

const run = (args: string[], o: { runId?: string } = {}) =>
  new Promise<{ out: string; code: number | null; signal: string | null }>((resolve) => {
    const child = spawnAgent('claude', args, { cwd: tmpdir(), env: base, ...o })
    let out = ''
    child.stdout.on('data', (c: Buffer) => (out += c))
    child.on('close', (code: number | null, signal: string | null) => resolve({ out, code, signal }))
  })
// the env a child got, minus what differs on every spawn; failures name keys, never print values (it is the real env)
const clean = (e: Record<string, string>) =>
  Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'CONCIERGE_RUN'))
const envOfRun = async (args = ['-p', 'hi']) => clean(JSON.parse((await run(args)).out) as Record<string, string>)
const differ = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k])
const post = (port: number, path: string, body: unknown) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const metricCost = (usd: number) => ({
  resourceMetrics: [
    {
      scopeMetrics: [
        {
          metrics: [
            {
              name: 'claude_code.cost.usage',
              sum: { aggregationTemporality: 1, dataPoints: [{ asDouble: usd, attributes: [] }] },
            },
          ],
        },
      ],
    },
  ],
})

after(() => t.stopTelemetry())

test('off: no listener, and the child gets the very same env', async () => {
  config.telemetry = 'off'
  assert.equal(t.telemetryOn(), false)
  const off = await envOfRun()
  assert.equal(t.telemetryPort(), 0)
  assert.deepEqual(
    Object.keys(off).filter((k) => /^OTEL_|^CLAUDE_CODE_ENABLE_TELEMETRY$/.test(k)),
    [],
  )
  // switched on in config but nothing listening yet: still no change
  config.telemetry = 'on'
  assert.deepEqual(differ(await envOfRun(), off), [])
  config.telemetry = 'off'
  assert.deepEqual(differ(await envOfRun(), off), [])
})

test('on: the env is merged per CLI; Codex gets nothing; the listener is loopback only', async () => {
  config.telemetry = 'on'
  const port = await t.startTelemetry(0)
  assert.ok(port > 0)
  const on = await run(['-p', 'hi'], { runId: 'run-a' }).then((r) => clean(JSON.parse(r.out) as Record<string, string>))
  assert.equal(on.CLAUDE_CODE_ENABLE_TELEMETRY, '1')
  assert.equal(on.OTEL_EXPORTER_OTLP_ENDPOINT, `http://127.0.0.1:${port}/r/run-a`)
  assert.equal(on.OTEL_LOG_USER_PROMPTS, '0')
  // an id with odd characters is cleaned; none given: a fresh one the receiver accepts
  assert.equal(t.runIdOf('a b/c'), 'a_b_c')
  assert.match(t.runIdOf(), /^[\w.-]{1,64}$/)
  assert.equal(t.telemetryEnv('r1', 'gemini').GEMINI_TELEMETRY_ENABLED, 'true')
  assert.equal(t.telemetryEnv('r1', 'copilot').COPILOT_OTEL_ENABLED, 'true')
  assert.deepEqual(t.telemetryEnv('r1', 'codex'), {})
  assert.deepEqual(t.telemetryEnv('r1', 'llama'), {})
  // nothing else changed: the on env is the off env plus the OTel keys
  config.telemetry = 'off'
  const off = await envOfRun()
  const changed = differ(on, off)
  assert.ok(
    changed.every((k) => /^OTEL_|^CLAUDE_CODE_ENABLE_TELEMETRY$/.test(k)),
    `only OTel keys differ: ${changed}`,
  )
  assert.deepEqual(t.telemetryEnv('r1', 'claude'), {}) // off again: nothing merged, though still listening
})

test('on by default; config off or CONCIERGE_OTEL=0 turns it off', () => {
  delete config.telemetry
  assert.equal(t.telemetryOn(), true)
  config.telemetry = 'off'
  assert.equal(t.telemetryOn(), false)
  delete config.telemetry
  process.env.CONCIERGE_OTEL = '0'
  assert.equal(t.telemetryOn(), false)
  delete process.env.CONCIERGE_OTEL
  assert.equal(t.telemetryOn(), true)
})

test('the writer: Claude is cross-check only, Copilot tokens fill the gap once, dollars are never added', async () => {
  const port = t.telemetryPort()
  const day = today()
  const before = JSON.stringify(state.spendBy?.[day] ?? {})
  const spend = state.spend[day] ?? 0
  // a watched Claude run: its OTel cost lands in the store but never in the spend
  const stopC = t.watchRun('c1', { provider: 'claude', kind: 'claude', abort: () => {} })
  await post(port, '/r/c1/v1/metrics', metricCost(0.25))
  assert.equal(t.store.costUsd('c1'), 0.25)
  assert.equal(JSON.stringify(state.spendBy?.[day] ?? {}), before)
  assert.equal(state.spend[day] ?? 0, spend)
  stopC()
  // Copilot: the invoke_agent span's tokens are added, once, with no dollars and no extra run
  const stopP = t.watchRun('p1', { provider: 'copilot', kind: 'copilot', abort: () => {} })
  const span = {
    resourceSpans: [
      {
        scopeSpans: [
          {
            spans: [
              {
                name: 'invoke_agent copilot',
                attributes: [
                  { key: 'gen_ai.usage.input_tokens', value: { intValue: '300' } },
                  { key: 'gen_ai.usage.output_tokens', value: { intValue: '40' } },
                ],
              },
              // a child chat span repeats the numbers; it is not read
              { name: 'chat gpt', attributes: [{ key: 'gen_ai.usage.input_tokens', value: { intValue: '300' } }] },
            ],
          },
        ],
      },
    ],
  }
  await post(port, '/r/p1/v1/traces', span)
  const c = state.spendBy![day].copilot
  assert.deepEqual([c.usd, c.input, c.output, c.runs], [0, 300, 40, 0])
  // a run nobody watches is read and kept by the receiver, but writes nothing
  await post(port, '/r/nobody/v1/traces', span)
  assert.equal(state.spendBy![day].copilot.input, 300)
  stopP()
  // Gemini: its own output has the tokens, so OTel is cross-check only
  const stopG = t.watchRun('g1', { provider: 'gemini', kind: 'gemini', abort: () => {} })
  await post(port, '/r/g1/v1/traces', span)
  assert.equal(state.spendBy![day].gemini, undefined)
  stopG()
})

test('over budget: the run is aborted once its OTel cost passes the cap it already carries', async () => {
  config.telemetry = 'on'
  assert.equal(t.capOf(['-p', 'x', '--max-budget-usd', '2.5']), 2.5)
  assert.equal(t.capOf(['-p', 'x']), undefined) // no flag, no soft cap
  const port = t.telemetryPort()
  const pending = run(['-p', 'x', '--wait', '--max-budget-usd', '1'], { runId: 'cap1' })
  await new Promise((r) => setTimeout(r, 400))
  await post(port, '/r/cap1/v1/metrics', metricCost(0.6))
  await new Promise((r) => setTimeout(r, 100))
  await post(port, '/r/cap1/v1/metrics', metricCost(0.6)) // 1.2 in all, past the 1
  const r = await Promise.race([pending, new Promise<null>((res) => setTimeout(() => res(null), 8000))])
  assert.ok(r, 'the child was stopped')
  assert.ok(r.signal === 'SIGTERM' || r.code === 143 || r.code === null, `ended by the abort: ${r.code} ${r.signal}`)
  config.telemetry = 'off'
})

test('a run without a cap is never aborted by cost', async () => {
  let aborted = false
  const stop = t.watchRun('n1', { provider: 'claude', kind: 'claude', abort: () => (aborted = true) })
  await post(t.telemetryPort(), '/r/n1/v1/metrics', metricCost(500))
  assert.equal(aborted, false)
  stop()
})
