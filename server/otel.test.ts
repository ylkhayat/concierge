import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { createStore, envForRun, isLocalAddress, MAX_BODY, otelApp, overBudget } from './otel.ts'

const S = (stringValue: string) => ({ stringValue })
const res = (run: string) => ({ attributes: [{ key: 'concierge.run_id', value: S(run) }] })
const dp = (v: number, a: Record<string, string> = {}) => ({
  asDouble: v,
  attributes: Object.entries(a).map(([key, x]) => ({ key, value: S(x) })),
})
// shapes as in Claude Code's monitoring docs: delta sums, claude_code.cost.usage and claude_code.token.usage
const metrics = (run: string, cost: number, input: number, output: number, temporality = 1) => ({
  resourceMetrics: [
    {
      resource: res(run),
      scopeMetrics: [
        {
          metrics: [
            {
              name: 'claude_code.cost.usage',
              unit: 'USD',
              sum: { aggregationTemporality: temporality, dataPoints: [dp(cost, { model: 'claude-sonnet' })] },
            },
            {
              name: 'claude_code.token.usage',
              sum: {
                aggregationTemporality: temporality,
                dataPoints: [
                  dp(input, { type: 'input' }),
                  dp(output, { type: 'output' }),
                  dp(7, { type: 'cacheRead' }),
                ],
              },
            },
            { name: 'claude_code.session.count', sum: { dataPoints: [dp(1)] } },
          ],
        },
      ],
    },
  ],
})
const apiRequest = (run: string, extra: Record<string, string> = {}) => ({
  resourceLogs: [
    {
      resource: res(run),
      scopeLogs: [
        {
          logRecords: [
            {
              body: S('claude_code.api_request'),
              attributes: Object.entries({
                'event.name': 'api_request',
                model: 'claude-sonnet',
                cost_usd: '0.0123',
                input_tokens: '100',
                output_tokens: '50',
                cache_read_tokens: '10',
                ...extra,
              }).map(([key, v]) => ({ key, value: S(v) })),
            },
          ],
        },
      ],
    },
  ],
})
const local = () => '127.0.0.1'
const post = (app: ReturnType<typeof otelApp>, path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' || body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body),
  })
const setup = () => {
  const store = createStore()
  return { store, app: otelApp({ store, remote: local }) }
}

test('Claude cost and token metrics are summed per run', async () => {
  const { store, app } = setup()
  assert.equal((await post(app, '/v1/metrics', metrics('r1', 0.5, 1000, 200))).status, 200)
  await post(app, '/v1/metrics', metrics('r1', 0.25, 10, 5))
  assert.equal(store.costUsd('r1'), 0.75)
  assert.deepEqual(store.tokens('r1'), { input: 1010, output: 205, cacheRead: 14, cacheWrite: 0 })
})

test('an api_request event gives cost and tokens; with metrics too, cost is not counted twice', async () => {
  const { store, app } = setup()
  await post(app, '/v1/logs', apiRequest('r1'))
  assert.equal(store.costUsd('r1'), 0.0123)
  assert.equal(store.tokens('r1').input, 100)
  await post(app, '/v1/metrics', metrics('r1', 0.0123, 100, 50))
  assert.equal(store.costUsd('r1'), 0.0123)
})

test('cumulative counters add only the difference', async () => {
  const { store, app } = setup()
  await post(app, '/v1/metrics', metrics('r1', 1, 10, 1, 2))
  await post(app, '/v1/metrics', metrics('r1', 1.5, 10, 1, 2))
  assert.equal(store.costUsd('r1'), 1.5)
})

test('two runs interleaved stay apart, by resource attribute and by path', async () => {
  const { store, app } = setup()
  await post(app, '/v1/metrics', metrics('a', 1, 1, 1))
  await post(app, '/v1/metrics', metrics('b', 2, 2, 2))
  await post(app, '/v1/metrics', metrics('a', 1, 1, 1))
  await post(app, '/r/c/v1/metrics', metrics('ignored-by-path', 4, 4, 4)) // the path names the run
  assert.equal(store.costUsd('a'), 2)
  assert.equal(store.costUsd('b'), 2)
  assert.equal(store.costUsd('c'), 4)
  assert.equal(store.costUsd('ignored-by-path'), 0)
})

test('malformed, wrong type, unknown run id: refused or ignored, nothing stored', async () => {
  const { store, app } = setup()
  assert.equal((await post(app, '/v1/metrics', '{nope')).status, 400)
  assert.equal((await post(app, '/v1/metrics', '[1]')).status, 400)
  assert.equal((await post(app, '/v1/metrics', '{}', { 'content-type': 'application/x-protobuf' })).status, 415)
  assert.equal((await post(app, '/r/bad%20id/v1/metrics', metrics('x', 1, 1, 1))).status, 400)
  await post(app, '/v1/metrics', {
    resourceMetrics: [
      {
        resource: { attributes: [] },
        scopeMetrics: [{ metrics: [{ name: 'claude_code.cost.usage', sum: { dataPoints: [dp(9)] } }] }],
      },
    ],
  })
  await post(app, '/v1/metrics', metrics('r', -5, 1, 1)) // a negative cost is not a number we take
  assert.equal(store.rows.filter((r) => r.costUsd).length, 0)
})

test('an oversized body is refused, also gzipped and also with no content-length', async () => {
  const { store, app } = setup()
  const big = JSON.stringify({ pad: 'x'.repeat(MAX_BODY + 10) })
  assert.equal((await post(app, '/v1/metrics', big)).status, 413)
  assert.equal((await post(app, '/v1/metrics', gzipSync(big), { 'content-encoding': 'gzip' })).status, 400) // inflates past the limit
  const ok = gzipSync(JSON.stringify(metrics('g', 1, 1, 1)))
  assert.equal((await post(app, '/v1/metrics', ok, { 'content-encoding': 'gzip' })).status, 200)
  assert.equal(store.costUsd('g'), 1)
})

test('content fields in a payload are dropped, never stored', async () => {
  const { store, app } = setup()
  const secret = 'SECRET-PROMPT rm -rf /'
  const ev = apiRequest('r1', { prompt: secret, tool_input: secret, tool_parameters: secret, response: secret })
  ev.resourceLogs[0].scopeLogs[0].logRecords.push(
    { body: S('claude_code.user_prompt'), attributes: [{ key: 'prompt', value: S(secret) }] } as never,
    { body: S('claude_code.tool_result'), attributes: [{ key: 'tool_input', value: S(secret) }] } as never,
  )
  await post(app, '/v1/logs', ev)
  const m = metrics('r1', 1, 1, 1)
  ;(m.resourceMetrics[0].scopeMetrics[0].metrics[0].sum.dataPoints[0] as any).attributes.push({
    key: 'prompt',
    value: S(secret),
  })
  await post(app, '/v1/metrics', m)
  assert.ok(store.rows.length >= 2)
  assert.ok(!JSON.stringify(store.rows).includes('SECRET'))
  assert.ok(!JSON.stringify(store.rows).includes('rm -rf'))
})

test('only the loopback and private networks may post; a forwarded request may not', async () => {
  const store = createStore()
  for (const [addr, ok] of [
    ['127.0.0.1', true],
    ['::1', true],
    ['::ffff:127.0.0.1', true],
    ['172.18.0.3', true],
    ['10.0.0.5', true],
    ['8.8.8.8', false],
    ['172.32.0.1', false],
    ['100.101.1.1', false],
    [undefined, false],
  ] as const) {
    assert.equal(isLocalAddress(addr), ok, String(addr))
    const r = await post(otelApp({ store, remote: () => addr }), '/v1/metrics', metrics('x', 0, 0, 0))
    assert.equal(r.status === 200, ok)
  }
  const r = await post(otelApp({ store, remote: local }), '/v1/metrics', {}, { 'x-forwarded-for': '1.2.3.4' })
  assert.equal(r.status, 403)
})

test('Copilot: tokens and AIU come from the root invoke_agent span only', async () => {
  const { store, app } = setup()
  const span = (name: string, nano: number) => ({
    name,
    attributes: [
      { key: 'gen_ai.usage.input_tokens', value: { intValue: '300' } },
      { key: 'gen_ai.usage.output_tokens', value: { intValue: '40' } },
      { key: 'github.copilot.nano_aiu', value: { intValue: String(nano) } },
    ],
  })
  await post(app, '/r/cp/v1/traces', {
    resourceSpans: [{ scopeSpans: [{ spans: [span('invoke_agent', 2e9), span('chat gpt', 2e9)] }] }],
  })
  assert.equal(store.aiu('cp'), 2)
  assert.equal(store.tokens('cp').input, 300)
})

test('envForRun: content logging off, run tagged, http/json, bad ids refused', () => {
  const e = envForRun('run-1', 4318)
  assert.equal(e.claude.OTEL_EXPORTER_OTLP_PROTOCOL, 'http/json')
  assert.equal(e.claude.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://127.0.0.1:4318/r/run-1')
  assert.equal(e.claude.OTEL_LOG_USER_PROMPTS, '0')
  assert.equal(e.gemini.GEMINI_TELEMETRY_LOG_PROMPTS, 'false')
  assert.equal(e.copilot.OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT, 'NO_CONTENT')
  assert.match(e.copilot.OTEL_RESOURCE_ATTRIBUTES, /concierge\.run_id=run-1/)
  assert.deepEqual(e.codex, {})
  assert.throws(() => envForRun('a,b=c', 1))
})

test('overBudget: soft cap from collected cost', async () => {
  const { store, app } = setup()
  assert.equal(overBudget(store, 'r', 1), false)
  await post(app, '/v1/metrics', metrics('r', 0.6, 1, 1))
  assert.equal(overBudget(store, 'r', 1), false)
  await post(app, '/v1/metrics', metrics('r', 0.4, 1, 1))
  assert.equal(overBudget(store, 'r', 1), true)
  assert.equal(overBudget(store, 'other', 1), false)
})

test('the writer sees every record', async () => {
  const seen: unknown[] = []
  const store = createStore((r) => seen.push(r))
  await post(otelApp({ store, remote: local }), '/v1/metrics', metrics('w', 1, 1, 1))
  assert.equal(seen.length, store.rows.length)
  assert.ok(seen.length >= 4)
})
