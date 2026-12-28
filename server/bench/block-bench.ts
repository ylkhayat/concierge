// What holds the server's one thread, and for how long, on a state the size of a real one (synthetic-state.ts):
//
//   node --import ./server/test-env.ts server/bench/block-bench.ts
//   node --import ./server/test-env.ts server/bench/block-bench.ts views sync     only the rows with these words in them
//
// Which function the time goes to (then open the .cpuprofile in a browser's performance panel, or in an editor):
//
//   node --cpu-prof --cpu-prof-dir=/tmp/block-prof --import ./server/test-env.ts server/bench/block-bench.ts views
//
// It works in a temporary folder of its own, with a home, settings and state made for it, no command on PATH but a `gh` that
// answers nothing, and a GitHub that is a function here: no agent, no git and no network call can start. Not a test: `pnpm test` runs *.test.ts only.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks'
import { StateDb } from '../db.ts'
import { put } from '../merge.ts'
import { APP, fakeGitHub, fill, isMine, newFix, prId, TOOLS, tickets } from './synthetic-state.ts'

const only = process.argv.slice(2)
const root = mkdtempSync(join(tmpdir(), 'cc-block-'))
process.on('exit', () => rmSync(root, { recursive: true, force: true }))
const folder = (name: string) => {
  mkdirSync(join(root, name), { recursive: true })
  return join(root, name)
}
// before any module that reads them is imported: hence the imports below, each at its place
process.env = {
  HOME: folder('home'),
  PATH: folder('no-commands'),
  TMPDIR: folder('tmp'),
  XDG_STATE_HOME: folder('state'),
  XDG_CONFIG_HOME: folder('config'),
  CONCIERGE_SANDBOX_RUNTIME: 'none',
  GITHUB_TOKEN: 'none',
}
const stateDir = folder('state/concierge')
writeFileSync(join(root, 'no-commands', 'gh'), '#!/bin/sh\nprintf "HTTP/2.0 404 Not Found\\r\\n\\r\\n{}"\nexit 1\n', {
  mode: 0o755,
})
const warn = console.warn
console.warn = (...said: unknown[]) => {
  if (!String(said[0]).startsWith('slow:')) warn(...said) // the table says it
}
writeFileSync(
  join(folder('config/concierge'), 'config.json'),
  JSON.stringify({
    port: 0,
    autoStart: false,
    explainAhead: false,
    repos: { [APP]: join(root, 'none/app'), [TOOLS]: join(root, 'none/tools') },
    exec: { command: '/ship {ids}', repoByPrefix: { AB: APP } },
  }),
)

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const loop = monitorEventLoopDelay({ resolution: 1 })
loop.enable()
const pauses: number[] = []
new PerformanceObserver((l) => pauses.push(...l.getEntries().map((e) => e.duration))).observe({ entryTypes: ['gc'] })

type Row = {
  what: string
  runs: number
  'median ms': number
  'worst ms': number
  'cpu ms': number
  'longest block ms': number
}
const rows: Row[] = []
const round = (n: number) => Math.round(n * 10) / 10
const median = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]
/** Time `run`: how long it took, how much of that the thread computed (what holds on a machine busy with something else; needs
 *  Node 23.9), and the longest the event loop could not turn. */
async function measure(what: string, run: () => unknown, o: { runs?: number; before?: () => unknown } = {}) {
  if (only.length && !only.some((w) => what.includes(w))) return
  const took: number[] = [],
    cpu: number[] = [],
    blocked: number[] = []
  for (let i = 0; i < (o.runs ?? 5); i++) {
    await o.before?.()
    loop.reset()
    await wait(20) // the monitor measures from its last turn, so it needs one after a reset
    const from = process.threadCpuUsage(),
      t = performance.now()
    await run()
    took.push(performance.now() - t)
    const used = process.threadCpuUsage(from)
    cpu.push((used.user + used.system) / 1000)
    await wait(20) // the monitor counts a block once the loop turns again
    blocked.push(loop.max / 1e6)
  }
  rows.push({
    what,
    runs: took.length,
    'median ms': round(median(took)),
    'worst ms': round(Math.max(...took)),
    'cpu ms': round(median(cpu)),
    'longest block ms': round(Math.max(...blocked)),
  })
}

// --- start-up --------------------------------------------------------------------------------------------------------
const file = join(stateDir, 'state.db')
const made = new StateDb(file)
const size = fill(made)
made.close()
console.log(
  `state: ${size.entries} entries, ${round(size.mb)} MB of JSON, ${round(size.fixesMb)} MB of it in fixes; and 20,000 changes kept\n`,
)
let opened!: StateDb, rowsRead!: Map<string, string>
await measure('start: open the file and check it', () => (opened = new StateDb(file, undefined, { check: true })), {
  runs: 1,
})
await measure('start: read every entry', () => (rowsRead = opened.all()), { runs: 1 })
await measure(
  'start: parse every entry',
  () => {
    const into = {}
    for (const [k, j] of rowsRead) put(into, k, JSON.parse(j))
  },
  { runs: 1 },
)
opened?.close()
rowsRead?.clear()
for (const m of ['config', 'fleet', 'lifecycle', 'jobs', 'conductors']) await import(`../${m}.ts`) // their own cost is not the state's
let store!: typeof import('../store.ts')
await measure('start: store.ts, whole', async () => (store = await import('../store.ts')), { runs: 1 })
store ??= await import('../store.ts')
const { state, db, prune, saveNow } = store

// --- saves -----------------------------------------------------------------------------------------------------------
await wait(1500) // the save a start asks for
await measure('save: every entry (before a stop)', saveNow)
// what store.ts's timer runs, a second after a save(): the changes found, then written
const { Saver } = await import('../saves.ts')
const { entriesOf } = await import('../merge.ts')
const live = state as unknown as Record<string, unknown>
const saver = new Saver(live, new Map([...entriesOf(live)].map(([k, v]) => [k, JSON.stringify(v)])))
const pass = () => db.write(saver.changes())
const settled = () => {
  while (saver.owes()) pass()
}
pass() // its first reads everything
let edits = 0
const edit = () => (state.prs[prId(0)].job!.summary = `edit ${++edits}`)
await measure(
  'save: one small change, named',
  () => {
    saver.touch(`prs/${prId(0)}`)
    pass()
  },
  { before: edit },
)
await measure(
  'save: one small change, not named',
  () => {
    saver.unnamed()
    pass()
  },
  {
    before: () => {
      settled()
      edit()
    },
  },
)
await measure('save: one later pass over quiet entries', pass, {
  runs: 15,
  before: () => {
    if (saver.owes()) return
    saver.unnamed()
    pass()
  },
})
const fixes = state.fixes!
for (const mb of [1, 12]) {
  await measure(
    `save: a ${mb} MB fix added, not named`,
    () => {
      saver.unnamed()
      pass()
    },
    {
      before: () => {
        settled()
        fixes[`new${mb}`] = newFix(`new${mb}-${++edits}`, mb)
      },
    },
  )
  await measure(
    `save: one small change while that ${mb} MB fix waits`,
    () => {
      saver.unnamed()
      pass()
    },
    {
      before: () => {
        settled()
        edit()
      },
    },
  )
  delete fixes[`new${mb}`]
  settled()
}
await measure('state: prune()', () => prune())
await measure('state: the change log trimmed (every 10 min)', () => db.trim(), {
  before: () => {
    for (let i = 0; i < 600; i++) {
      saver.touch(`prs/${prId(i % 50)}`)
      state.prs[prId(i % 50)].heardAt = String(++edits)
      if (i % 50 === 49) pass()
    }
  },
})

// --- what a page is sent ---------------------------------------------------------------------------------------------
globalThis.fetch = fakeGitHub()
const core = await import('../app/core.ts') // entered the way server/index.ts enters the parts; none of them is started
const { prsHub } = await import('../app/stream.ts')
const board = await import('../app/ticketBoard.ts')
const { server } = await import('../app/align.ts')
const { driveTick, toldStack } = await import('../app/drive.ts')
const { auditFind } = await import('../app/selfCheck.ts')
const { replanTick } = await import('../app/drivers.ts')
server.close()
board.execBoard.tickets = tickets()
// agents at work: three PRs' own, and one on a whole stack (told already what its PRs need, so nothing is sent to it)
for (const i of [41, 42, 43]) state.prs[prId(i)].job!.state = 'running'
const stackRun = state.execs.run0
Object.assign(stackRun, { state: 'running', queuedAt: new Date().toISOString(), endedAt: undefined })
for (let i = 0; i < 4; i++) for (const s of ['revise', 'fix', 'push']) toldStack.add(`${stackRun.id}:${prId(i)}:${s}`)

// each update finds the half-second caches of the ticket list and the stacks' runs lapsed, as a real one does
const lapsed = () => {
  board.dropTicketCache()
  return wait(600)
}
const page = () => {}
await measure('views: the pull requests alone', () => core.baseViews(), { before: lapsed })
await measure('views: with each stack and its plan', () => core.views(), { before: lapsed })
await measure(
  'views (live update): one pull request changed',
  () => {
    prsHub.join(page) // the first page to join has the list brought up to date: the update every change makes
    prsHub.leave(page)
  },
  {
    before: () => {
      edit()
      return lapsed()
    },
  },
)
const { bus } = await import('../runner.ts')
await measure(
  'views: a change with no page open',
  async () => {
    bus.emit('change')
    bus.emit('exec')
    await wait(1300) // past the pauses that make a burst one update; the cpu is what it cost
  },
  {
    before: () => {
      edit()
      return lapsed()
    },
  },
)
await measure('views: a page connects, its list as text', () => JSON.stringify(prsHub.join(page)), {
  before: () => prsHub.join(page),
})
prsHub.leave(page)
await measure(
  'execView (live update): the ticket board',
  () => {
    board.execHub.join(page)
    board.execHub.leave(page)
  },
  { before: lapsed },
)
await measure('views: health', () => core.healthView())

// --- the ticks -------------------------------------------------------------------------------------------------------
await measure('tick: drive, one stack at work', driveTick, { before: lapsed })
await measure('tick: re-plan (every 30 s)', () => replanTick(), { runs: 3, before: lapsed })
await measure('tick: audit (every 5 min)', auditFind, { before: lapsed })
for (const i of [41, 42, 43]) state.prs[prId(i)].job!.state = 'done'
stackRun.state = 'done'
const sync = async () => {
  await core.doPoll()
  if (core.health.pollError) throw new Error(`the sync failed: ${core.health.pollError}`)
}
if (!only.length || only.some((w) => 'tick: sync'.includes(w))) {
  await measure('tick: sync, every pull request read (every 10 min)', sync, { runs: 1 })
  const read = Object.values(state.prs).filter((p) => !p.closed && p.mine && p.threads?.length === 20).length
  if (read !== Array.from({ length: 100 }, (_, i) => i).filter(isMine).length)
    throw new Error(`the sync read ${read} PRs`)
  await measure('tick: sync, nothing moved (every minute)', sync, { runs: 3, before: () => wait(1500) })
}

// --- whole copies ----------------------------------------------------------------------------------------------------
let copies = 0
const whole = db.all()
await measure('copy: the daily copy of the state', () => db.snapshotAside(join(root, `copy${++copies}.db`)), {
  runs: 3,
})
await measure(
  'copy: one that must be there first (a change of the shape, a state replaced)',
  () => db.snapshot(join(root, `copy${++copies}.db`)),
  { runs: 3 },
)
const { changesSince } = await import('../replica.ts')
await measure('copy: the whole state, for another machine', () => JSON.stringify(changesSince(0)), { runs: 3 })
await measure(
  'copy: another machine takes the whole state',
  () => {
    const theirs = new StateDb(join(root, `theirs${++copies}.db`))
    for (const c of theirs.replace(whole)) JSON.parse(c.value!)
    theirs.close()
  },
  { runs: 3 },
)

console.table(rows)
const memory = process.memoryUsage()
console.log(
  `memory: ${Math.round(memory.heapUsed / 1e6)} MB of heap, ${Math.round(memory.rss / 1e6)} MB in all; ` +
    `garbage collection: ${pauses.length} pauses, ${Math.round(pauses.reduce((a, b) => a + b, 0))} ms together, the longest ${round(Math.max(0, ...pauses))} ms`,
)
process.exit(0) // the app's parts keep timers of their own
