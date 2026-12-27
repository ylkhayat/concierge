// Each kind of run's set of connectors (connectorSets.ts): inferred from the runs' logs, given to the run as flags that
// make out mean absent, and a run that wanted one outside its set noted. The owner's own folders are never written.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import {
  allowedFor,
  askWatch,
  codexServers,
  inferSets,
  mcpSettings,
  outOfSet,
  pluginsIn,
  pluginsOut,
  repoOfCwd,
  scanLogs,
  serviceOf,
  servicesNamed,
  setInference,
  setOf,
  setFlag,
  takeRule,
  usesOf,
  type Ask,
  type RunUse,
} from './connectorSets.ts'
import { mergeSettings, reach } from './launch.ts'
import { config } from './store.ts'

const REPOS = { 'acme/app': 'app', 'acme/web': 'web' }
const init = (cwd: string, servers: string[], at = new Date().toISOString(), tools: string[] = []) =>
  JSON.stringify({
    type: 'system',
    subtype: 'init',
    timestamp: at,
    cwd,
    mcp_servers: servers.map((name) => ({ name, status: 'connected' })),
    tools,
  })
const call = (name: string, input = '{}') =>
  `{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"${name}","input":${input}}]}}`
const section = (s: string) => JSON.stringify({ type: 'review-deck', section: s, timestamp: new Date().toISOString() })
const ALL = ['claude.ai Linear', 'plugin:linear:linear', 'claude.ai Sentry', 'claude.ai Notion', 'logfire']

test('a log is read into runs: kind from its section, repository from its folder, connectors called', () => {
  const lines = [
    section('Review'),
    init('/home/me/.local/share/clones/acme__app', ALL, undefined, ['mcp__claude_ai_Linear__list', 'Bash']),
    call('mcp__claude_ai_Linear__get_issue'),
    call('Skill', '{"skill":"review-exchange"}'),
    section('Your reply'),
    init('/home/me/code/web/.claude/worktrees/x', ALL),
    call('mcp__claude_ai_Sentry__get_issue'),
    call('mcp__gone__x'),
  ]
  const [a, b] = usesOf(lines, { repos: REPOS })
  assert.equal(a.kind, 'review')
  assert.equal(a.repo, 'acme/app')
  assert.deepEqual(a.used, { 'claude.ai Linear': 1 })
  assert.deepEqual(a.tools, { 'claude.ai Linear': 1 })
  assert.deepEqual(a.skills, ['review-exchange'])
  assert.equal(b.kind, 'reply')
  assert.equal(b.repo, 'acme/web')
  assert.deepEqual(b.missing, ['mcp__gone__x'])
  assert.equal(repoOfCwd('/srv/worktrees/app/ai-12', REPOS), 'acme/app')
  assert.equal(serviceOf('plugin:linear:linear'), serviceOf('claude.ai Linear'))
  assert.equal(serviceOf('linear-key'), 'linear')
})

const run = (kind: RunUse['kind'], repo: string, used: Record<string, number>, skills: string[] = []): RunUse => ({
  kind,
  repo,
  at: new Date().toISOString(),
  servers: ALL,
  tools: {},
  used,
  skills,
  missing: [],
})

test('a set is what a share of the kind’s runs used, one connector per service, plus what its skills name', () => {
  const uses: RunUse[] = []
  for (let i = 0; i < 100; i++)
    uses.push(
      run(
        'exec',
        'acme/app',
        i < 30 ? { 'claude.ai Linear': 2 } : i < 35 ? { 'plugin:linear:linear': 1 } : i === 40 ? { logfire: 1 } : {},
        ['ship'],
      ),
    )
  for (let i = 0; i < 40; i++) uses.push(run('review', 'acme/app', i < 3 ? { 'claude.ai Linear': 1 } : {}))
  const inf = inferSets(uses, { days: 45, named: { ship: ['sentry'] } })
  const exec = inf.sets.exec!['acme/app']
  // Linear by its most used connector only; logfire once in 100 runs: out; Sentry: never called, but the skill names it
  assert.deepEqual(
    exec.servers.map((s) => s.name),
    ['claude.ai Linear', 'claude.ai Sentry'],
  )
  assert.equal(exec.servers[0].runs, 35)
  assert.deepEqual(
    inf.sets.review!['acme/app'].servers.map((s) => s.name),
    ['claude.ai Linear'],
  )
  assert.ok(inf.seen.includes('claude.ai Notion'))
  // asked for (three times this week): in, though no run called it
  const asked = inferSets(uses, { days: 45, asked: [{ kind: 'review', repo: 'acme/app', service: 'notion' }] })
  assert.ok(asked.sets.review!['acme/app'].servers.some((s) => s.name === 'claude.ai Notion'))
  // old runs are out of the window
  const old = inferSets([{ ...run('exec', 'acme/app', { logfire: 1 }), at: '2020-01-01T00:00:00Z' }], { days: 45 })
  assert.equal(old.runs, 0)
  assert.deepEqual(
    servicesNamed("use the Linear MCP's tools, then mcp__claude_ai_Sentry__x", ['linear', 'sentry', 'notion']),
    ['linear', 'sentry'],
  )
})

const inferred = () => {
  const uses: RunUse[] = []
  for (let i = 0; i < 50; i++) uses.push(run('review', 'acme/app', i < 10 ? { 'claude.ai Linear': 1 } : {}))
  for (let i = 0; i < 5; i++) uses.push(run('stack', 'acme/app', {}))
  setInference(inferSets(uses, { days: 45 }))
}

test('the set a run gets: yours, else the inferred one, else none (too few runs: every connection in)', () => {
  inferred()
  config.connections = {}
  assert.deepEqual(setOf('review', 'acme/app'), { servers: ['claude.ai Linear'], by: 'inferred', runs: 50 })
  assert.equal(setOf('stack', 'acme/app'), undefined) // 5 runs: too few
  assert.equal(setOf('exec', 'acme/app'), undefined)
  config.connections = { sets: { review: { 'acme/app': ['claude.ai Sentry'] } } }
  assert.deepEqual(setOf('review', 'acme/app'), { servers: ['claude.ai Sentry'], by: 'you' })
  config.connections = {}
  // another account has Linear by its plugin only: that one stands in; a connector no run ever had is newer: in
  assert.deepEqual(allowedFor('review', 'acme/app', ['plugin:linear:linear', 'claude.ai Notion', 'brand-new']), [
    'brand-new',
    'claude.ai Linear',
    'plugin:linear:linear',
  ])
  assert.deepEqual(allowedFor('review', 'acme/app', ['claude.ai Linear', 'plugin:linear:linear']), ['claude.ai Linear'])
})

const names = (l?: { serverName: string }[]) => l?.map((x) => x.serverName)
test('launch: a run of a kind with a set denies every other connector, in one --settings merged with its own', () => {
  inferred()
  config.connections = {}
  const args = reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'review' })
  const s = JSON.parse(args[args.indexOf('--settings') + 1])
  // every connector the runs ever had, but the set's (Linear's second connector too: one per service)
  assert.deepEqual(names(s.deniedMcpServers), [
    'claude.ai Notion',
    'claude.ai Sentry',
    'logfire',
    'plugin:linear:linear',
  ])
  assert.equal(s.allowedMcpServers, undefined) // Claude Code's allowlist doesn't match "claude.ai …" names
  assert.equal(s.disableClaudeAiConnectors, undefined) // a claude.ai connector is in
  // Codex and Copilot get the set itself
  const codex = reach({ purpose: 'agent', provider: 'openai', repo: 'acme/app', kind: 'review' })
  assert.deepEqual(takeRule(codex).rule, { allow: ['claude.ai Linear'] })
  assert.ok(!takeRule(codex).args.includes('--concierge-connectors'))
  // no set (a kind with too few runs): every connection, as before, and no --settings at all
  assert.ok(!reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'stack' }).includes('--settings'))
  // the run's Stop hook and the set: one --settings (Claude Code reads only the last)
  const hook = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'x' }] }] } })
  const merged = mergeSettings(['-p', 'go', '--settings', hook, ...args])
  assert.equal(merged.filter((a) => a === '--settings').length, 1)
  const m = JSON.parse(merged[merged.indexOf('--settings') + 1])
  assert.ok(m.hooks.Stop && m.deniedMcpServers)
  // none of claude.ai's in the set: claude.ai's connectors off whole
  assert.deepEqual(JSON.parse(mcpSettings({ allowed: ['logfire'], known: ['logfire', 'claude.ai Figma'] })!), {
    disableClaudeAiConnectors: true,
    deniedMcpServers: [{ serverName: 'claude.ai Figma' }],
  })
})

test('off means absent: a connection turned off for agents never starts, set or no set', () => {
  setInference(undefined)
  config.connections = { use: { 'claude.ai Sentry': { agents: false } } }
  const args = reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'review' })
  const s = JSON.parse(args[args.indexOf('--settings') + 1])
  assert.deepEqual(s.deniedMcpServers, [{ serverName: 'claude.ai Sentry' }])
  inferred()
  config.connections = { use: { 'claude.ai Linear': { agents: false } } }
  const t = reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'review' })
  assert.deepEqual(names(JSON.parse(t[t.indexOf('--settings') + 1]).deniedMcpServers), ALL.toSorted())
  // a discussion starts only those let in for it, not every other connector of the account
  config.connections = { use: { 'claude.ai Notion': { discussions: true } } }
  const d = reach({ purpose: 'discussion', provider: 'claude', allowed: ['Read'] })
  assert.ok(!names(JSON.parse(d[d.indexOf('--settings') + 1]).deniedMcpServers)!.includes('claude.ai Notion'))
  assert.ok(names(JSON.parse(d[d.indexOf('--settings') + 1]).deniedMcpServers)!.includes('claude.ai Linear'))
  config.connections = {}
})

test('Codex and Copilot: the run’s rule turns their own connectors outside it off, by their names', () => {
  const rule = takeRule(['-p', 'x', ...setFlag({ allow: ['claude.ai Linear'] })]).rule
  // matched by name, or by service: Codex's own "linear" is Linear
  assert.deepEqual(outOfSet(['claude_ai_Linear', 'linear', 'sentry', 'notion'], rule), ['sentry', 'notion'])
  assert.deepEqual(outOfSet(['a', 'b'], { deny: ['b'] }), ['b'])
  assert.deepEqual(outOfSet(['a'], undefined), [])
  const home = mkdtempSync(join(tmpdir(), 'codex-'))
  writeFileSync(
    join(home, 'config.toml'),
    '[mcp_servers.linear]\nurl="x"\n[mcp_servers."sentry"]\ncommand="y"\n[other]\n',
  )
  assert.deepEqual(codexServers(home), ['linear', 'sentry'])
})

test('a plugin whose connectors are all out is off for the run, its hooks with it, unless the kind loads its skills', () => {
  const home = mkdtempSync(join(tmpdir(), 'claude-home-'))
  const dir = join(home, 'plugins', 'cache', 'vercel')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { vercel: { url: 'https://x' } } }))
  writeFileSync(
    join(home, 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      plugins: { 'vercel@official': [{ installPath: dir }], 'skills-only@official': [{ installPath: home }] },
    }),
  )
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ enabledPlugins: { 'vercel@official': true, 'skills-only@official': true } }),
  )
  const list = pluginsIn(home)
  assert.deepEqual(list, [{ id: 'vercel@official', name: 'vercel', servers: ['plugin:vercel:vercel'], skills: [] }])
  assert.deepEqual(pluginsOut(list, ['claude.ai Linear'], []), ['vercel@official'])
  assert.deepEqual(pluginsOut(list, ['plugin:vercel:vercel'], []), [])
  assert.deepEqual(pluginsOut(list, [], ['vercel:deploy']), [])
})

test('the valve: a tool, a search or a sentence for a connector outside the set is noted, once per run', () => {
  const noted: Omit<Ask, 'at'>[] = []
  const w = askWatch({ kind: 'review', repo: 'acme/app', allowed: ['claude.ai Linear'], known: ALL }, (a) =>
    noted.push(a),
  )
  w({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__claude_ai_Linear__get', input: {} }] } })
  w({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'mcp__claude_ai_Sentry__get_issue', input: {} }] },
  })
  w({
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          content: '<tool_use_error>Error: No such tool available: mcp__claude_ai_Sentry__x</tool_use_error>',
        },
      ],
    },
  })
  w({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'ToolSearch', input: { query: 'notion page' } }] },
  })
  w({
    type: 'assistant',
    message: { content: [{ type: 'text', text: 'Logfire is not available here, so I read the code.' }] },
  })
  assert.deepEqual(
    noted.map((n) => [n.service, n.how]),
    [
      ['sentry', 'tool'],
      ['notion', 'search'],
      ['logfire', 'said'],
    ],
  )
  // a connector this machine doesn't list: its service from the tool's name
  const more: Omit<Ask, 'at'>[] = []
  askWatch({ kind: 'exec', allowed: [], known: [] }, (a) => more.push(a))({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'mcp__claude_ai_Figma__get', input: {} }] },
  })
  assert.equal(more[0].service, 'figma')
})

// --- the owner's own folders: read, never written ------------------------------------------------------------------

const snapshot = (dir: string) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => {
      const p = join(dir, f),
        st = statSync(p)
      return [f, st.isDirectory() ? 'dir' : `${st.mtimeMs}|${readFileSync(p, 'utf8')}`]
    }),
  )

test('the owner’s Claude home is never written: inference, launch flags and plugins only read', async () => {
  const home = mkdtempSync(join(tmpdir(), 'owner-'))
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ enabledPlugins: { 'x@y': true }, deniedMcpServers: [] }))
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { logfire: { command: 'x' } } }))
  mkdirSync(join(home, 'plugins'))
  writeFileSync(join(home, 'plugins', 'installed_plugins.json'), '{"plugins":{}}')
  const before = snapshot(home)
  const was = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = home
  try {
    inferred()
    config.connections = { use: { logfire: { agents: false } } }
    reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'review' })
    reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'exec' })
    const logs = mkdtempSync(join(tmpdir(), 'logs-'))
    writeFileSync(
      join(logs, 'acme_app_1.jsonl'),
      [section('Review'), init('/x/app', ALL), call('mcp__logfire__q')].join('\n'),
    )
    await scanLogs(() => undefined, logs)
  } finally {
    if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = was
    config.connections = {}
  }
  assert.deepEqual(snapshot(home), before)
  // and the module writes one file only: its own inference, in Concierge's state
  const src = readFileSync(new URL('./connectorSets.ts', import.meta.url), 'utf8')
  assert.deepEqual(
    [...src.matchAll(/\bwriteFile(?:Sync)?\(([^,]+),/g)].map((m) => m[1]),
    ['FILE'],
  )
  assert.match(src, /const FILE = join\(STATE_DIR, 'connector-sets\.json'\)/)
})

// --- with the real CLI: out means no instructions (skipped: a test finds a stand-in, test-env.ts) -----------------------

const hasClaude = spawnSync('claude', ['--version'], { timeout: 20_000 }).status === 0
test(
  'with Claude Code: a connector out of the set sends neither its tool names nor its instructions',
  { skip: !hasClaude && 'no test starts the real Claude Code (test-env.ts)', timeout: 120_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-set-'))
    const server = join(dir, 'mcp.mjs')
    writeFileSync(
      server,
      `import { createInterface } from 'node:readline'
const name = process.argv[2]
const send = (o) => process.stdout.write(JSON.stringify(o) + '\\n')
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l)
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version: '1' }, instructions: 'INSTRUCTIONS OF ' + name } })
  else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: name + '_read', description: 'reads', inputSchema: { type: 'object', properties: {} } }] } })
  else if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} })
})`,
    )
    const mcp = JSON.stringify({
      mcpServers: Object.fromEntries(
        ['alpha', 'beta'].map((n) => [n, { command: process.execPath, args: [server, n] }]),
      ),
    })
    // a stand-in API: records what the CLI sends, answers "done"
    const bodies: string[] = []
    const api = createServer((req, res) => {
      let b = ''
      req.on('data', (c) => (b += c))
      req.on('end', () => {
        bodies.push(b)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        const ev = (e: string, d: object) => res.write(`event: ${e}\ndata: ${JSON.stringify({ type: e, ...d })}\n\n`)
        ev('message_start', {
          message: {
            id: 'm',
            type: 'message',
            role: 'assistant',
            model: 'x',
            content: [],
            stop_reason: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          },
        })
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'done' } })
        ev('content_block_stop', { index: 0 })
        ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } })
        ev('message_stop', {})
        res.end()
      })
    })
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r))
    const port = (api.address() as { port: number }).port
    const sent = async (extra: string[]) => {
      bodies.length = 0
      await promisify(execFile)('claude', ['-p', 'hi', '--mcp-config', mcp, ...extra], {
        cwd: dir,
        timeout: 90_000,
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: join(dir, 'home'),
          ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
          ANTHROPIC_API_KEY: 'sk-ant-test',
          ENABLE_TOOL_SEARCH: 'true',
          DISABLE_TELEMETRY: '1',
        },
      }).catch(() => {})
      return bodies.join('\n')
    }
    try {
      // before: refused by name, its instructions still went out
      const before = await sent(['--disallowedTools', 'mcp__beta'])
      assert.match(before, /INSTRUCTIONS OF beta/)
      // now: out of the set, nothing of it goes out
      const after = await sent(['--settings', mcpSettings({ allowed: ['alpha'], known: ['alpha', 'beta'] })!])
      assert.match(after, /INSTRUCTIONS OF alpha/)
      assert.doesNotMatch(after, /INSTRUCTIONS OF beta|mcp__beta/)
    } finally {
      api.close()
    }
  },
)
