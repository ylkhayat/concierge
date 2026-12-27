// Each kind of run's skills (skillSets.ts): inferred from the runs' logs with the always-kept rules, given to the run as
// settings that drop the rest from its listing, a run that tried a dropped one noted, and the owner's folders never written.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { trimmedSkills } from './agentHome.ts'
import {
  inference,
  inferSets,
  pluginsIn,
  pluginsOut,
  setInference,
  takeRule,
  usesOf,
  type RunUse,
} from './connectorSets.ts'
import { reach } from './launch.ts'
import { codexSkillsOff } from './providers.ts'
import {
  alwaysKept,
  askedOften,
  droppedFrom,
  keptFor,
  PROMPT_NAMED,
  setOwners,
  skillRow,
  skillSetOf,
  skillsOut,
  skillWatch,
  type SkillAsk,
} from './skillSets.ts'
import { config, state } from './store.ts'

const REPOS = { 'acme/app': 'app' }
const LISTED = [
  'mine-a', // the owner's
  'work-from-concierge', // a feature's
  'review-exchange', // named in Concierge's prompts
  'org-always', // the organization's, Always
  'org-fit', // the organization's, By fit: never loaded
  'used-x', // loaded by review runs
  'adr-review', // the repository's own (.claude/skills), never loaded
  'dataviz', // bundled, never loaded
  'vercel:deploy', // a plugin's, never loaded
  'anthropic-skills:pdf', // claude.ai's, never loaded
]
const init = (skills = LISTED) =>
  JSON.stringify({ type: 'system', subtype: 'init', timestamp: new Date().toISOString(), cwd: '/c/acme__app', skills })
const section = (s: string) => JSON.stringify({ type: 'review-deck', section: s })
const call = (name: string, input: string) =>
  `{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"${name}","input":${input}}]}}`

test('a log gives each run its loaded skills (Skill call, /command, the plan’s pick) and the listing it carried', () => {
  const listed = new Map<string, string>(),
    descs = new Map<string, number>()
  const lines = [
    section('Review'),
    JSON.stringify({ type: 'review-deck', activity: { kind: 'event', plan: { skills: [{ name: 'picked-p' }] } } }),
    init(),
    JSON.stringify({
      type: 'system',
      subtype: 'commands_changed',
      commands: [{ name: 'dataviz', description: 'x'.repeat(40) }],
    }),
    call('Skill', '{"skill":"used-x"}'),
    '{"type":"user","message":{"content":"<command-name>/typed-t</command-name>"}}',
  ]
  const [u] = usesOf(lines, { repos: REPOS, listed, descs })
  assert.deepEqual(u.skills.sort(), ['picked-p', 'typed-t', 'used-x'])
  assert.deepEqual([...listed.keys()].sort(), [...LISTED].sort())
  assert.equal(descs.get('dataviz'), 7 + 4 + 40)
})

const reviewRuns = (n = 30): RunUse[] =>
  Array.from({ length: n }, (_, i) => ({
    kind: 'review',
    repo: 'acme/app',
    at: new Date().toISOString(),
    servers: [],
    tools: {},
    used: {},
    skills: i === 0 ? ['used-x'] : [],
    missing: [],
  }))
const setup = () => {
  config.connections = {}
  config.skills = {}
  state.skillAsks = []
  setOwners(['mine-a'], { 'acme/app': ['adr-review'], 'acme/web': ['ui-compose'] })
  const at = new Date().toISOString()
  setInference(
    inferSets(reviewRuns(), { days: 45, listed: new Map(LISTED.map((n) => [n, at])), skillChars: { dataviz: 400 } }),
  )
}

test('the set: what the kind loaded, even once, plus the owner’s, the features’, the prompts’ and the Always org skills', async () => {
  setup()
  const { orgSkills } = await import('./orgSkills.ts')
  orgSkills().push(
    { name: 'org-always', mode: 'always' } as ReturnType<typeof orgSkills>[number],
    { name: 'org-fit', mode: 'auto' } as ReturnType<typeof orgSkills>[number],
  )
  try {
    assert.deepEqual(skillSetOf('review', 'acme/app'), { skills: ['used-x'], by: 'inferred', runs: 30 })
    const always = alwaysKept()
    for (const n of ['mine-a', 'org-always', ...PROMPT_NAMED]) assert.ok(always.has(n), n)
    // the repository's own skills are kept in its runs; another repository's are not its guidance
    assert.ok(alwaysKept('acme/app').has('adr-review'))
    assert.ok(!alwaysKept('acme/app').has('ui-compose'))
    assert.ok(keptFor('review', 'acme/app')!.includes('adr-review'))
    assert.ok(!always.has('org-fit'))
    assert.deepEqual(skillsOut('review', 'acme/app'), ['anthropic-skills:pdf', 'dataviz', 'org-fit', 'vercel:deploy'])
    // a kind with too few runs, or none: no set, the whole listing
    assert.equal(keptFor('exec', 'acme/app'), undefined)
    assert.equal(skillsOut('exec', 'acme/app'), undefined)
    // a name as a run calls it matches the listing's prefixed one, and back
    assert.deepEqual(droppedFrom(['anthropic-skills:pdf', 'tdd'], ['pdf', 'mattpocock-skills:tdd']), [])
    // yours (Advanced) replaces the inferred one; the always kept stay
    config.connections = { skillSets: { review: { 'acme/app': ['dataviz'] } } }
    assert.deepEqual(skillsOut('review', 'acme/app'), ['anthropic-skills:pdf', 'org-fit', 'used-x', 'vercel:deploy'])
  } finally {
    orgSkills().splice(-2)
    config.connections = {}
  }
})

const pluginHome = () => {
  const home = mkdtempSync(join(tmpdir(), 'claude-home-'))
  const vercel = join(home, 'plugins', 'vercel'),
    tdd = join(home, 'plugins', 'tdd')
  mkdirSync(join(vercel, 'skills', 'deploy'), { recursive: true })
  writeFileSync(join(vercel, 'skills', 'deploy', 'SKILL.md'), 'x')
  writeFileSync(join(vercel, '.mcp.json'), JSON.stringify({ mcpServers: { vercel: { url: 'https://x' } } }))
  mkdirSync(join(tdd, 'skills', 'tdd'), { recursive: true })
  writeFileSync(join(tdd, 'skills', 'tdd', 'SKILL.md'), 'x')
  writeFileSync(
    join(home, 'plugins', 'installed_plugins.json'),
    JSON.stringify({ plugins: { 'vercel@o': [{ installPath: vercel }], 'tdd@o': [{ installPath: tdd }] } }),
  )
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ enabledPlugins: { 'vercel@o': true, 'tdd@o': true } }))
  return home
}

test('launch: the run’s --settings hide the dropped skills; a plugin goes only with its connectors out and its skills unkept', () => {
  setup()
  const home = pluginHome(),
    was = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = home
  try {
    const list = pluginsIn(home)
    assert.deepEqual(
      list.map((p) => [p.id, p.skills]),
      [
        ['vercel@o', ['vercel:deploy']],
        ['tdd@o', ['tdd:tdd']],
      ],
    )
    // no connector set: the plugin with a connector stays; the skills-only one goes unless one of its skills is kept
    assert.deepEqual(pluginsOut(list, undefined, ['used-x']), ['tdd@o'])
    assert.deepEqual(pluginsOut(list, undefined, ['tdd']), [])
    assert.deepEqual(pluginsOut(list, ['plugin:vercel:vercel'], []), ['tdd@o'])
    assert.deepEqual(pluginsOut(list, [], undefined), ['vercel@o']) // no skill set: as before
    const args = reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'review' })
    const s = JSON.parse(args[args.indexOf('--settings') + 1])
    // vercel:deploy is a marketplace plugin's: dropped by the plugin, not by an override (which wouldn't reach it).
    // org-always is By fit here (no organization catalog in this test): dropped like org-fit
    assert.deepEqual(s.skillOverrides, {
      'anthropic-skills:pdf': 'user-invocable-only',
      dataviz: 'user-invocable-only',
      'org-always': 'user-invocable-only',
      'org-fit': 'user-invocable-only',
    })
    // review's connector set is empty (its runs called none): vercel's connector is out and its skill unkept, so it goes too
    assert.deepEqual(s.enabledPlugins, { 'vercel@o': false, 'tdd@o': false })
    // a kind with no set: no settings for skills at all
    assert.ok(!reach({ purpose: 'agent', provider: 'claude', repo: 'acme/app', kind: 'exec' }).includes('--settings'))
    // Codex and Copilot get the dropped names in the run's rule; Codex turns them off by name
    const codex = takeRule(reach({ purpose: 'agent', provider: 'openai', repo: 'acme/app', kind: 'review' })).rule
    assert.deepEqual(codex?.skillsOff, ['dataviz', 'deploy', 'org-always', 'org-fit', 'pdf'])
    assert.deepEqual(codexSkillsOff(['a', 'b']), ['skills.config=[{name="a",enabled=false},{name="b",enabled=false}]'])
    // Copilot: a folder of links without them, beside the shared one
    const shared = mkdtempSync(join(tmpdir(), 'agent-skills-'))
    for (const n of ['keep', 'dataviz']) mkdirSync(join(shared, n))
    const t = trimmedSkills(shared, ['dataviz'])
    assert.deepEqual(readdirSync(t), ['keep'])
    assert.equal(trimmedSkills(shared, ['dataviz']), t)
  } finally {
    if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = was
  }
})

test('the valve: a dropped skill a run tried or said it lacked is noted once; 3+ a week joins the set, and the page shows it', () => {
  setup()
  const noted: Omit<SkillAsk, 'at'>[] = []
  const w = skillWatch({ kind: 'review', repo: 'acme/app', out: ['dataviz', 'anthropic-skills:pdf', 'org-fit'] }, (a) =>
    noted.push(a),
  )
  w({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'pdf' } }] } })
  w({
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          content:
            '<tool_use_error>Skill dataviz is disabled for model invocation in skillOverrides settings</tool_use_error>',
        },
      ],
    },
  })
  w({
    type: 'user',
    message: { content: [{ type: 'tool_result', content: '<tool_use_error>Unknown skill: dataviz</tool_use_error>' }] },
  })
  w({
    type: 'assistant',
    message: { content: [{ type: 'text', text: "I don't have the org-fit skill here, so I read the code." }] },
  })
  assert.deepEqual(
    noted.map((n) => [n.skill, n.how]),
    [
      ['anthropic-skills:pdf', 'tool'],
      ['dataviz', 'tool'],
      ['org-fit', 'said'],
    ],
  )
  const at = new Date().toISOString()
  state.skillAsks = [1, 2, 3].map(() => ({
    at,
    kind: 'review' as const,
    repo: 'acme/app',
    skill: 'dataviz',
    how: 'tool' as const,
  }))
  assert.deepEqual(askedOften('review', 'acme/app'), ['dataviz'])
  assert.ok(!skillsOut('review', 'acme/app')!.includes('dataviz'))
  state.skillAsks = state.skillAsks.slice(0, 1)
  const row = skillRow('review', 'acme/app', [{ name: 'vercel', off: true }])!
  assert.deepEqual(row.asks, [{ skill: 'dataviz', count: 1 }])
  assert.equal(row.dropped, 5) // with org-always: no organization catalog here
  assert.equal(row.saves, 100 + 4 * 54) // dataviz's own entry (400 characters), the others the measured average
  // a listing past the budget is cut by the CLI: what dropping saves is measured against the cut one
  setInference({ ...inference()!, skillChars: Object.fromEntries(LISTED.map((n) => [n, 8000])) })
  // (each entry 2000 tokens: before and after both fill the 7.5k budget, so nothing is saved)
  assert.equal(skillRow('review', 'acme/app', [{ name: 'vercel', off: true }])!.saves, 0)
  setInference({ ...inference()!, skillChars: Object.fromEntries(LISTED.map((n) => [n, 4000])) })
  assert.equal(skillRow('review', 'acme/app', [{ name: 'vercel', off: true }])!.saves, 7500 - 5 * 1000)
  state.skillAsks = []
})

const snapshot = (dir: string) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => {
      const p = join(dir, f),
        st = statSync(p)
      return [f, st.isDirectory() ? 'dir' : `${st.mtimeMs}|${readFileSync(p, 'utf8')}`]
    }),
  )
test('the owner’s Claude home is never written: sets, launch flags and plugins only read it', () => {
  setup()
  const home = pluginHome(),
    before = snapshot(home),
    was = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = home
  try {
    for (const kind of ['review', 'exec'] as const)
      for (const provider of ['claude', 'openai', 'copilot'] as const)
        reach({ purpose: 'agent', provider, repo: 'acme/app', kind })
  } finally {
    if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = was
  }
  assert.deepEqual(snapshot(home), before)
  // the module itself writes nothing: no file call at all
  const src = readFileSync(new URL('./skillSets.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /\b(writeFile|mkdir|symlink|unlink|rm)(Sync)?\(/)
})

// --- with the real CLI: a dropped skill is absent from what it sends (skipped: a test finds a stand-in, test-env.ts) -------
const hasClaude = spawnSync('claude', ['--version'], { timeout: 20_000 }).status === 0
test(
  'with Claude Code: a dropped skill is absent from the listing it sends; typed as /name it still runs',
  { skip: !hasClaude && 'no test starts the real Claude Code (test-env.ts)', timeout: 180_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-skills-')),
      home = join(dir, 'home')
    for (const n of ['keep-me', 'drop-me']) {
      mkdirSync(join(home, 'skills', n), { recursive: true })
      writeFileSync(
        join(home, 'skills', n, 'SKILL.md'),
        `---\nname: ${n}\ndescription: ${n.toUpperCase()}SKILL\n---\nbody of ${n}\n`,
      )
    }
    const other = join(dir, 'linked')
    mkdirSync(other)
    writeFileSync(join(other, 'SKILL.md'), '---\nname: linked-drop\ndescription: LINKEDSKILL\n---\nb\n')
    symlinkSync(other, join(home, 'skills', 'linked-drop'))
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
    const sent = async (prompt: string, extra: string[]) => {
      bodies.length = 0
      await promisify(execFile)('claude', ['-p', prompt, ...extra], {
        cwd: dir,
        timeout: 90_000,
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: home,
          ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
          ANTHROPIC_API_KEY: 'sk-ant-test',
          DISABLE_TELEMETRY: '1',
        },
      }).catch(() => {})
      return bodies.join('\n')
    }
    try {
      const before = await sent('hi', [])
      assert.match(before, /DROP-MESKILL/)
      assert.match(before, /LINKEDSKILL/)
      const off = JSON.stringify({
        skillOverrides: {
          'drop-me': 'user-invocable-only',
          'linked-drop': 'user-invocable-only',
          dataviz: 'user-invocable-only',
        },
      })
      const after = await sent('hi', ['--settings', off])
      assert.match(after, /KEEP-MESKILL/)
      assert.doesNotMatch(after, /DROP-MESKILL|LINKEDSKILL|- dataviz:/)
      // a prompt that types the dropped skill still runs it
      assert.match(await sent('/drop-me go', ['--settings', off]), /body of drop-me/)
    } finally {
      api.close()
    }
    assert.ok(existsSync(home))
  },
)
