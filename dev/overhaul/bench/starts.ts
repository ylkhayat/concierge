// How long a start takes, from the call that asks for it to the agent's process and its first word, with the stub
// `claude` beside this file standing in for the CLI (no model is called, nothing is paid). Run:
//   node dev/overhaul/bench/starts.ts
// Each scenario prints the milliseconds from the request to: the agent's process starting, and its first word.
// STUB_SMALL_MS (1900) is how long a small-model call takes in the stub; STUB_FIRST_MS (50) the agent's first word.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url)),
  tmp = mkdtempSync(join(tmpdir(), 'bench-starts-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.PATH = `${here}:${process.env.PATH}`
process.env.STUB_LOG = join(tmp, 'stub.jsonl')
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'DECK_SLOTS', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
  delete process.env[k]
mkdirSync(join(tmp, 'home', '.claude', 'skills', 'bench-skill'), { recursive: true })
mkdirSync(join(tmp, 'state'), { recursive: true })
writeFileSync(
  join(tmp, 'home', '.claude', 'skills', 'bench-skill', 'SKILL.md'),
  '---\nname: bench-skill\ndescription: A skill for the bench\n---\n',
)
const repoDir = join(tmp, 'repo')
mkdirSync(repoDir)
execFileSync('git', ['init', '-q', repoDir])
writeFileSync(process.env.STUB_LOG, '')

const { state, config } = await import('../../../server/store.ts')
const runner = await import('../../../server/runner.ts')
const { planFor } = await import('../../../server/router.ts')
config.repos['bench/repo'] = repoDir
config.exec.command = '/ship {ids}'
state.settings.maxJobs = 8
// as index.ts sets it: a fresh ticket run is planned from the ticket and the skills there are
runner.planRunsWith(async (run) => {
  const plan = await planFor({
    id: run.ids[0],
    title: 'Make the list sortable',
    description: 'People want to sort the list by date.',
  })
  if (plan) run.plan = plan
})

const lines = () =>
  readFileSync(process.env.STUB_LOG!, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { t: number; what: string; small: boolean; for?: string })
const until = async <T>(f: () => T | undefined, ms = 30_000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = f()
    if (v !== undefined) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
const pr = (n: number, mine: boolean, job?: object) =>
  (state.prs[`bench/repo#${n}`] = {
    id: `bench/repo#${n}`,
    repo: 'bench/repo',
    number: n,
    title: 'A pull request',
    url: `https://github.com/bench/repo/pull/${n}`,
    head: `b${n}`,
    base: 'main',
    headSha: 'a'.repeat(40),
    mine,
    closed: false,
    ...(job && { job }),
  } as never)
const done = (n: number) => ({
  kind: 'revise',
  sessionId: `00000000-0000-4000-8000-00000000000${n}`,
  state: 'done',
  headSha: 'a'.repeat(40),
  queuedAt: new Date(Date.now() - 60_000).toISOString(),
  endedAt: new Date().toISOString(),
  summary: 'I renamed the helper and the tests pass.',
  sessionCostUsd: 0.4,
})

async function timed(name: string, keyOf: string | (() => string), ask: () => unknown) {
  // one at a time: a machine short on memory holds the queue while anything runs, which is not what is measured here
  await until(() => (runner.running() === 0 ? true : undefined), 60_000)
  const t0 = Date.now()
  ask()
  const key = typeof keyOf === 'string' ? keyOf : keyOf()
  const start = await until(() => lines().find((l) => !l.small && l.for === key && l.what === 'start' && l.t >= t0))
  const word = await until(() => lines().find((l) => !l.small && l.for === key && l.what === 'first word' && l.t >= t0))
  const small = lines().filter((l) => l.small && l.what === 'start' && l.t >= t0 && l.t <= word.t).length
  console.log(
    `${name.padEnd(58)} process ${String(start.t - t0).padStart(5)} ms   first word ${String(word.t - t0).padStart(5)} ms   small calls before it ${small}`,
  )
  return { name, processMs: start.t - t0, firstWordMs: word.t - t0 }
}

await until(() => (runner.waitReason() === undefined ? true : undefined)).catch(() => {})
await new Promise((r) => setTimeout(r, 300)) // the agents' home folder is made ready at start
const out = []
out.push(await timed('a review (no model call on its way)', 'bench/repo#1', () => runner.enqueue(pr(1, false))))
out.push(
  await timed('a reply that asks for a change ("rename foo to bar")', 'bench/repo#2', () =>
    runner.enqueue(pr(2, true, done(2)), 'reply', 'rename foo to bar', 'rename foo to bar'),
  ),
)
out.push(
  await timed('a reply that asks a question ("why did the test fail?")', 'bench/repo#3', () =>
    runner.enqueue(pr(3, true, done(3)), 'reply', 'why did the test fail?', 'why did the test fail?'),
  ),
)
let ticket: { id: string } | undefined
out.push(
  await timed(
    'a ticket run, planned by the small model',
    () => `exec:${ticket!.id}`,
    () => {
      ticket = runner.enqueueExec(['BEN-1'], 'bench/repo')
    },
  ),
)
console.log(JSON.stringify(out))
// the same starts as the server keeps them (startTimes.ts, GET /api/debug/starts), stage by stage
const kept = await import('../../../server/startTimes.ts').then(
  (m) => m.starts(),
  () => undefined,
)
if (kept)
  for (const s of [...kept.starts].reverse())
    console.log(
      `  ${s.kind.padEnd(8)} wait ${s.waitMs} prep ${s.prepMs ?? '-'} spawn ${s.spawnMs ?? '-'} first line ${s.firstLineMs ?? '-'} first word ${s.firstWordMs ?? '-'} total ${s.totalMs ?? '-'}${s.ended ? ` (${s.ended})` : ''}`,
    )
runner.stopAll()
setTimeout(() => process.exit(0), 500)
