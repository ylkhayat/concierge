// The code graph (codeGraph.ts): built for the default branch's head in a folder of Concierge's own, kept current, one
// build at a time, never an error when it is missing; and the agents' command, which lets only the read commands through.
import './test-env.ts'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const box = mkdtempSync(join(tmpdir(), 'cg-'))
// a stand-in for graphify: `update .` writes a graph and says how big, anything else answers; it notes what it was given
const tool = join(box, 'graphify')
writeFileSync(
  tool,
  `#!/bin/sh
echo "$@" >> "${box}/calls"
env | grep -c '_API_KEY=' >> "${box}/keys"
[ -f "${box}/break" ] && { echo "boom" >&2; exit 1; }
case "$1" in
  update) mkdir -p graphify-out && echo '{}' > graphify-out/graph.json && echo "[graphify watch] Rebuilt: 3 nodes, 2 edges" ;;
  *) echo "answer: $*" ;;
esac
`,
)
chmodSync(tool, 0o755)
process.env.CONCIERGE_GRAPHIFY = tool
process.env.FAKE_API_KEY = 'x'

const { config } = await import('./config.ts')
const { CODE_SCRIPT, GRAPHS } = await import('./gate.ts')
const cg = await import('./codeGraph.ts')
const { depOf } = await import('./deps.ts')

const sh = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()
const up = join(box, 'up'),
  clone = join(box, 'clone')
mkdirSync(up)
sh(up, 'init', '-q', '-b', 'main')
sh(up, 'config', 'user.email', 't@t')
sh(up, 'config', 'user.name', 't')
writeFileSync(join(up, 'a.ts'), 'export const a = 1\n')
writeFileSync(join(up, 'gone.ts'), 'export const g = 1\n')
sh(up, 'add', '.')
sh(up, 'commit', '-qm', 'one')
sh(box, 'clone', '-q', up, clone)
const REPO = 'acme/x'
config.repos[REPO] = clone
cg.readBranchWith(async () => 'main')

test('built for the head of the default branch, in a folder of our own, with no key of any model', async () => {
  assert.equal((await cg.viewOf(REPO)).state, 'none')
  assert.equal(cg.graphFact(REPO), '')
  const [one, same] = [cg.build(REPO), cg.build(REPO)]
  assert.equal(one, same) // one build at a time
  assert.equal((await cg.viewOf(REPO)).state, 'building')
  const m = await one
  assert.equal(m.head, sh(clone, 'rev-parse', 'origin/main'))
  assert.deepEqual([m.nodes, m.edges, m.branch], [3, 2, 'main'])
  assert.ok(existsSync(join(cg.srcOf(REPO), 'a.ts')))
  assert.ok(cg.srcOf(REPO).startsWith(GRAPHS))
  assert.equal(sh(clone, 'status', '--porcelain'), '') // nothing written into the clone
  assert.match(readFileSync(join(box, 'keys'), 'utf8'), /^(0\n)+$/) // every start of the tool so far
  const v = await cg.viewOf(REPO)
  assert.deepEqual([v.state, v.behind], ['ready', undefined])
  assert.match(cg.graphFact(REPO), /concierge-code callers NAME/)
  assert.match((await depOf(`code-graph:${REPO}`))?.value ?? '', new RegExp(m.head.slice(0, 9)))
  assert.match((await cg.ask(REPO, 'def', 'a')) ?? '', /answer: def a/)
})

test('a head that moved is built again; a file that is gone leaves the folder', async () => {
  assert.deepEqual(await cg.tick(), []) // nothing moved
  sh(up, 'rm', '-q', 'gone.ts')
  writeFileSync(join(up, 'b.ts'), 'export const b = 2\n')
  sh(up, 'add', '.')
  sh(up, 'commit', '-qm', 'two')
  sh(clone, 'fetch', '-q', 'origin')
  let told = 0
  assert.deepEqual(await cg.tick(() => told++), [REPO])
  await cg.build(REPO) // (the one the tick started)
  assert.equal(cg.metaFor(REPO)?.head, sh(clone, 'rev-parse', 'origin/main'))
  assert.ok(existsSync(join(cg.srcOf(REPO), 'b.ts')) && !existsSync(join(cg.srcOf(REPO), 'gone.ts')))
  assert.equal(told, 1)
})

test('a build that fails keeps the graph there was, says why, and is not tried again for the same head', async () => {
  const before = cg.metaFor(REPO)!.head
  writeFileSync(join(up, 'c.ts'), 'export const c = 3\n')
  sh(up, 'add', '.')
  sh(up, 'commit', '-qm', 'three')
  sh(clone, 'fetch', '-q', 'origin')
  writeFileSync(join(box, 'break'), '')
  await assert.rejects(cg.build(REPO))
  const v = await cg.viewOf(REPO)
  assert.deepEqual([v.state, v.meta?.head, v.behind], ['failed', before, sh(clone, 'rev-parse', 'origin/main')])
  assert.match(v.error ?? '', /boom|failed/i)
  assert.match(cg.graphFact(REPO), new RegExp(before.slice(0, 9))) // the older graph is still the one told
  assert.deepEqual(await cg.tick(), [])
  execFileSync('rm', [join(box, 'break')])
  await cg.build(REPO, true) // Rebuild
  assert.equal((await cg.viewOf(REPO)).state, 'ready')
})

test('a branch gets a graph of its own once a run needs it, kept at its head, and goes when the branch does', async () => {
  sh(up, 'switch', '-q', '-c', 'feat/base')
  writeFileSync(join(up, 'only-here.ts'), 'export const o = 1\n')
  sh(up, 'add', '.')
  sh(up, 'commit', '-qm', 'on the branch')
  sh(up, 'switch', '-q', 'main')
  sh(clone, 'fetch', '-q', 'origin')
  // until it is there the default one answers, and the run is told so
  assert.match(cg.graphFact(REPO, 'feat/base'), /sits on feat\/base; its graph is being built/)
  assert.doesNotMatch(cg.graphFact(REPO, 'main'), /Your work sits on/) // (a PR on the default branch: the first graph is its own)
  await new Promise<void>((done) => cg.want(REPO, 'feat/base', done))
  const m = cg.metaFor(REPO, 'feat/base')!
  assert.deepEqual([m.branch, m.head], ['feat/base', sh(clone, 'rev-parse', 'origin/feat/base')])
  assert.ok(existsSync(join(cg.srcOf(REPO, 'feat/base'), 'only-here.ts')))
  assert.ok(!existsSync(join(cg.srcOf(REPO), 'only-here.ts'))) // the default branch's graph is untouched
  assert.equal(cg.metaFor(REPO, 'main')?.branch, 'main')
  assert.match(cg.graphFact(REPO, 'feat/base'), /concierge-code --of feat\/base callers NAME/)
  assert.deepEqual(
    (await cg.viewOf(REPO)).branches?.map((b) => b.branch),
    ['feat/base'],
  )
  // its head moves: the tick builds it again
  sh(up, 'switch', '-q', 'feat/base')
  writeFileSync(join(up, 'more.ts'), 'export const m = 1\n')
  sh(up, 'add', '.')
  sh(up, 'commit', '-qm', 'more')
  sh(up, 'switch', '-q', 'main')
  sh(clone, 'fetch', '-q', 'origin')
  assert.deepEqual(await cg.tick(), [`${REPO}@feat/base`])
  await cg.build(REPO, false, undefined, 'feat/base')
  assert.ok(existsSync(join(cg.srcOf(REPO, 'feat/base'), 'more.ts')))
  // the branch is gone (merged, deleted): so is its graph
  sh(up, 'branch', '-qD', 'feat/base')
  sh(clone, 'fetch', '-q', '--prune', 'origin')
  assert.deepEqual(await cg.tick(), [])
  assert.equal(cg.metaFor(REPO, 'feat/base'), undefined)
  assert.equal((await cg.viewOf(REPO)).branches, undefined)
})

test('an agent that asks for a branch with no graph gets the default one, is told, and the branch is built next', async () => {
  sh(up, 'switch', '-q', '-c', 'stack/one')
  writeFileSync(join(up, 's.ts'), 'export const s = 1\n')
  sh(up, 'add', '.')
  sh(up, 'commit', '-qm', 'stack')
  sh(up, 'switch', '-q', 'main')
  sh(clone, 'fetch', '-q', 'origin')
  const script = join(box, 'cc')
  writeFileSync(script, CODE_SCRIPT(GRAPHS, tool))
  chmodSync(script, 0o755)
  const env = { ...process.env, CONCIERGE_REPO: REPO }
  const first = spawnSync(script, ['--of', 'stack/one', 'def', 's'], { cwd: clone, encoding: 'utf8', env })
  assert.match(first.stdout, /answer: def s/)
  assert.match(first.stderr, /not built yet: this answer is from the default branch/)
  // asked by the default branch's name: that is the first graph, nothing to build and nothing said
  assert.equal(spawnSync(script, ['--of', 'main', 'def', 's'], { cwd: clone, encoding: 'utf8', env }).stderr, '')
  assert.deepEqual(await cg.tick(), [`${REPO}@stack/one`])
  await cg.build(REPO, false, undefined, 'stack/one')
  const then = spawnSync(script, ['--of', 'stack/one', 'def', 's'], { cwd: clone, encoding: 'utf8', env })
  assert.deepEqual([then.stderr, /answer: def s/.test(then.stdout)], ['', true])
  assert.match(readFileSync(join(GRAPHS, `${cg.slugOf(REPO)}@stack_one`, 'asks.log'), 'utf8'), /def\n$/)
})

test('switched off: no graph is told, nothing is built, nothing is answered', async () => {
  config.codeGraph = { off: [REPO] }
  assert.equal((await cg.viewOf(REPO)).state, 'off')
  assert.equal(cg.graphFact(REPO), '')
  assert.equal(await cg.ask(REPO, 'def', 'a'), undefined)
  assert.deepEqual(await cg.tick(), [])
  assert.equal(await depOf(`code-graph:${REPO}`), undefined)
  config.codeGraph = {}
})

test('concierge-code: the read commands on the graph of the repository you stand in, and nothing else', () => {
  const script = join(box, 'concierge-code')
  writeFileSync(script, CODE_SCRIPT(GRAPHS, tool))
  chmodSync(script, 0o755)
  const run = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) => {
    try {
      return {
        code: 0,
        out: execFileSync(script, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, stdio: 'pipe' }),
      }
    } catch (e) {
      const x = e as { status: number; stderr: string }
      return { code: x.status, out: x.stderr }
    }
  }
  // (the repository is read from the folder's remote: here it is named, as a run's environment may)
  assert.match(run(clone, ['callers', 'a'], { CONCIERGE_REPO: REPO, CONCIERGE_RUN: 'r1' }).out, /answer: callers a/)
  assert.match(readFileSync(join(GRAPHS, cg.slugOf(REPO), 'asks.log'), 'utf8'), /\n\d+ r1 callers\n$/)
  for (const no of ['install', 'hook', 'uninstall', 'update', 'watch', 'add'])
    assert.equal(run(clone, [no], { CONCIERGE_REPO: REPO }).code, 2, no)
  const none = run(clone, ['def', 'a'], { CONCIERGE_REPO: 'acme/none' })
  assert.deepEqual([none.code, /read the code/.test(none.out)], [4, true])
})

test('the picture: the biggest folders, the names most used in each, and what crosses between them', () => {
  const n = (id: string, file: string, label = id) => ({ id, label, file_type: 'code', source_file: file })
  const shape = cg.shapeFrom({
    nodes: [
      n('a', 'server/app/a.ts'),
      n('b', 'server/app/b.ts'),
      n('f', 'server/app/a.ts', 'a.ts'),
      n('c', 'src/next/kit/c.tsx'),
      n('r', 'README.ts'),
      { id: 'doc', label: 'doc', file_type: 'document', source_file: 'docs/x.md' },
    ],
    links: [
      { source: 'c', target: 'a', relation: 'calls' },
      { source: 'c', target: 'a', relation: 'imports' },
      { source: 'b', target: 'a', relation: 'calls' }, // inside one folder: no link, but a use of `a`
      { source: 'f', target: 'a', relation: 'contains' }, // not a use
      { source: 'doc', target: 'a', relation: 'references' }, // not code
    ],
  })
  assert.deepEqual(
    shape.areas.map((a) => [a.path, a.files, a.symbols, a.hubs]),
    [
      ['server/app', 2, 3, ['a']],
      ['src/next', 1, 1, []],
      ['.', 1, 1, []],
    ],
  )
  assert.deepEqual(shape.links, [{ from: 'src/next', to: 'server/app', count: 2 }])
  assert.equal(shape.more, 0)
})

test('a question is given what is known before anything is read: where its names are defined and where its subject lives', async () => {
  assert.deepEqual(
    cg.namesIn('where is `planStack` defined, and who calls PageHead or fix_ref and save()? Not Concierge.'),
    ['planStack', 'PageHead', 'fix_ref'],
  )
  assert.deepEqual(cg.namesIn('how does billing work?'), [])
  assert.deepEqual(
    cg.topicsIn('where does all skills exist and in which language are they? do we have any antipatterns?'),
    ['skill'],
  )
  const defs = new Map([
    ['loadSkill', [{ file: 'server/skills.ts', line: 12 }]],
    ['other', [{ file: 'server/x.ts', line: 1 }]],
  ])
  const notes = cg.topicNotes(
    'skill',
    ['skills/review/SKILL.md', 'skills/plan/SKILL.md', 'skills/plan/run.py', 'server/skills.ts', 'server/x.ts'],
    defs,
  )
  assert.equal(
    notes,
    [
      '"skill": 4 files have it in their path (by kind: .md 2, .py 1, .ts 1)',
      '  skills/  3 files',
      '  server/  1 file',
      '  names: loadSkill (server/skills.ts:12)',
    ].join('\n'),
  )
  assert.equal(cg.topicNotes('billing', ['server/x.ts'], defs), '')
  assert.equal(await cg.graphNotes('acme/none', 'who calls `aa`?'), '')
})

test('a question that names a symbol is answered from the graph alone: where it is, who calls it, where to look', () => {
  const def = [
    'server/pipeline.ts:48  export function planStack(ms: Member[]): Plan {',
    'docs/notes.md:3  planStack',
  ].join('\n')
  const callers = [
    'server/app/drive.ts:77  planOf()',
    'rg found 3 call line(s) the graph has no edge for (graph-miss):',
    '  server/app/selfCheck.ts:662  return planStack(items)',
    '  server/pipeline.test.ts:17  const p = planStack([',
    '  server/pipeline.ts:48  export function planStack(ms: Member[]): Plan {', // the definition itself: not a call
  ].join('\n')
  const q = cg.quickFrom('planStack', def, [callers])!
  assert.equal(
    q.answer,
    '`planStack` is defined in server/pipeline.ts:48. 3 call sites in 3 files reach it, most in server/app (2), server (1). 1 of them is a test. A change to it reaches those files.',
  )
  assert.deepEqual(q.steps, [
    { at: 'server', say: '`planStack` is defined here: pipeline.ts, line 48.' },
    { at: 'server/app', say: '2 call sites here: drive.ts, selfCheck.ts.' },
    { at: 'server', say: '1 call site here: pipeline.test.ts.' },
  ])
  assert.match(cg.quickFrom('lonely', 'src/a.ts:1  const lonely = 1', [''])!.answer, /No call site was found for it/)
  assert.equal(cg.quickFrom('nope', "not found: no symbol matching 'nope'", ['']), undefined)
})

test('where a name is defined is read from the graph once, and who calls it from one search: no tool is started', () => {
  const n = (label: string, file: string, loc: string) => ({
    id: label + file,
    label,
    file_type: 'code',
    source_file: file,
    source_location: loc,
  })
  const defs = cg.defsFrom({
    nodes: [
      n('planStack()', 'server/pipeline.ts', 'L48'),
      n('planStack()', 'server/stackPlan.ts', 'L197'),
      n('.info()', 'server/log.ts', 'L9'),
      n('Classed', 'server/errors.ts', 'L148'),
      n('pipeline.ts', 'server/pipeline.ts', 'L1'), // the file's own node
      { id: 'd', label: 'planStack', file_type: 'document', source_file: 'docs/x.md', source_location: 'L3' },
    ],
    links: [],
  })
  assert.deepEqual(defs.get('planStack'), [
    { file: 'server/pipeline.ts', line: 48 },
    { file: 'server/stackPlan.ts', line: 197 },
  ])
  assert.deepEqual([defs.get('info')?.length, defs.get('Classed')?.[0].line, defs.has('pipeline.ts')], [1, 148, false])
  const calls = cg.callsIn(
    'planStack',
    [
      './server/pipeline.ts:48:export function planStack(ms: Member[]): Plan {', // declared here: not a call
      './server/app/drive.ts:77:  const p = planStack(members)',
      './server/pipeline.test.ts:17:  const p = planStack([',
      'not a match line',
    ].join('\n'),
  )
  assert.deepEqual(calls, [
    { file: 'server/app/drive.ts', line: 77 },
    { file: 'server/pipeline.test.ts', line: 17 },
  ])
  const q = cg.quickOf('planStack', defs.get('planStack')!, calls)!
  assert.match(
    q.answer,
    /^`planStack` is defined in server\/pipeline.ts:48 and server\/stackPlan.ts:197\. 2 call sites in 2 files/,
  )
  assert.match(q.answer, /1 of them is a test/)
})

test('the tool is started with no key, token or secret', () => {
  const e = cg.quietEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'a', GH_TOKEN: 'b', X_SECRET: 'c', HOME: '/h' })
  assert.deepEqual(Object.keys(e).sort(), ['HOME', 'PATH'])
})
