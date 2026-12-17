// POST /assistant/ask against a fake `claude` on PATH: no model is called. It records the arguments it was started with and
// answers with canned structured output.
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const tmp = mkdtempSync(join(tmpdir(), 'rd-assistant-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
mkdirSync(join(tmp, 'home'), { recursive: true })
mkdirSync(join(tmp, 'state'), { recursive: true })
mkdirSync(join(tmp, 'bin'))
process.env.STUB_ARGS = join(tmp, 'args.jsonl')
writeFileSync(process.env.STUB_ARGS, '')
writeFileSync(
  join(tmp, 'bin', 'claude'),
  `#!/usr/bin/env node
import { appendFileSync } from 'node:fs'
const args = process.argv.slice(2)
if (args.includes('--version')) { console.log('0.0.0 (fake)'); process.exit(0) }
appendFileSync(process.env.STUB_ARGS, JSON.stringify(args) + '\\n')
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init' }) + '\\n')
process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: JSON.parse(process.env.STUB_OUT), total_cost_usd: Number(process.env.STUB_COST ?? 0.002) }) + '\\n')
`,
)
chmodSync(join(tmp, 'bin', 'claude'), 0o755)
process.env.PATH = `${join(tmp, 'bin')}:${process.env.PATH}`
process.env.DECK_STANDBY = '0'
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) delete process.env[k]

const { Hono } = await import('hono')
const { assistantRoutes, realDeps } = await import('./assistant.ts')
const { emptySource } = await import('../assistantSnapshot.ts')
const { forgetAnswers, stopStandby } = await import('../ask.ts')
const { addSecret } = await import('../scrub.ts')
after(() => {
  stopStandby()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})

addSecret('sk-route-canary-98765432')
const use = { usd: {} as Record<string, number>, asks: [] as number[] }
const spent: number[] = []
const deps = {
  ...realDeps,
  route: async () => ({ ok: true as const, provider: 'claude', auto: true }),
  source: async () => ({
    ...emptySource(),
    prs: [{ id: 'acme/web#104', title: 'Billing sk-route-canary-98765432', state: 'open' }],
  }),
  overBudget: () => false,
  use: () => use,
  saved: () => {},
  addSpend: (usd: number) => void spent.push(usd),
}
const app = new Hono()
assistantRoutes(app, deps)
const post = (body: unknown, q = '') =>
  app.request(`/assistant/ask${q}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
const argv = () =>
  readFileSync(process.env.STUB_ARGS!, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as string[])

test('a question gets a validated answer, its cost, and the model has no tools', async () => {
  process.env.STUB_OUT = JSON.stringify({
    answer: 'PR 104 is open.',
    intents: [
      { kind: 'open-pr', id: 'acme/web#104' },
      { kind: 'merge', id: 'acme/web#104' },
    ],
  })
  const res = await post({ text: 'what is open?', page: { view: 'work' } })
  assert.equal(res.status, 200)
  const b = (await res.json()) as any
  assert.equal(b.ok, true)
  assert.equal(b.answer, 'PR 104 is open.')
  assert.deepEqual(b.intents, [{ kind: 'open-pr', id: 'acme/web#104' }])
  assert.equal(b.dropped, 1)
  assert.equal(b.cost.usd, 0.002)
  assert.deepEqual(spent, [0.002])
  const a = argv().at(-1)!
  // no tools at all, no connectors, no session, a cap of five cents
  assert.equal(a[a.indexOf('--tools') + 1], '')
  assert.ok(a.includes('--strict-mcp-config'))
  assert.ok(
    !a.includes('--allowedTools') && !a.includes('--mcp-config') && !a.includes('--dangerously-skip-permissions'),
  )
  assert.ok(a.includes('--no-session-persistence'))
  assert.equal(a[a.indexOf('--max-budget-usd') + 1], '0.05')
  // the snapshot the model saw was scrubbed
  const prompt = a[a.indexOf('-p') + 1]
  assert.ok(prompt.includes('<data>') && prompt.includes('acme/web#104'))
  assert.ok(!prompt.includes('sk-route-canary-98765432'))
})

test('a body that is not the shape is a 400; an empty question is unavailable in words', async () => {
  assert.equal((await post({ text: 5 })).status, 400)
  const r = (await (await post({ text: '' })).json()) as any
  assert.deepEqual([r.ok, r.unavailable, r.why], [false, true, 'empty'])
})

test('streamed: partial lines, then the whole as the last', async () => {
  forgetAnswers()
  process.env.STUB_OUT = JSON.stringify({ answer: 'Streamed.', intents: [] })
  const res = await post({ text: 'again please', page: { view: 'inbox' } }, '?stream=1')
  assert.match(res.headers.get('content-type') ?? '', /ndjson/)
  const lines = (await res.text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  const last = lines.at(-1)
  assert.equal(last.done.ok, true)
  assert.equal(last.done.answer, 'Streamed.')
})

test('the day cap is kept: spent, the route answers unavailable and starts nothing', async () => {
  const before = argv().length
  use.usd[new Date().toLocaleDateString('en-CA')] = 0.5
  const r = (await (await post({ text: 'one more' })).json()) as any
  assert.deepEqual([r.ok, r.why], [false, 'cap'])
  assert.equal(argv().length, before)
})
