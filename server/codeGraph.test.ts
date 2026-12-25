// The code graph (codeGraph.ts): built for the default branch's head in a folder of Concierge's own, kept current, one
// build at a time, never an error when it is missing; and the agents' command, which lets only the read commands through.
import './test-env.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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
  assert.match(readFileSync(join(GRAPHS, cg.slugOf(REPO), 'asks.log'), 'utf8'), /^\d+ r1 callers\n$/)
  for (const no of ['install', 'hook', 'uninstall', 'update', 'watch', 'add'])
    assert.equal(run(clone, [no], { CONCIERGE_REPO: REPO }).code, 2, no)
  const none = run(clone, ['def', 'a'], { CONCIERGE_REPO: 'acme/none' })
  assert.deepEqual([none.code, /read the code/.test(none.out)], [4, true])
})

test('the tool is started with no key, token or secret', () => {
  const e = cg.quietEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'a', GH_TOKEN: 'b', X_SECRET: 'c', HOME: '/h' })
  assert.deepEqual(Object.keys(e).sort(), ['HOME', 'PATH'])
})
