// The writers that save often say what they changed: their saves read those entries and nothing else (saves.ts).
import './test-port.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { after, test } from 'node:test'
import type { Direction, Go } from './moves.ts'
import type { ExecRun, Pr } from './store.ts'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-save-names-'))
process.env.LINEAR_API_KEY = 'none'
process.env.GITHUB_TOKEN = 'none'
// Linear as syncStatuses reads it: the ticket already where it would be moved, its team's statuses
const linear = {
  issue: {
    id: 'i1',
    state: { id: 's2', name: 'In Progress', type: 'started' },
    team: { states: { nodes: [{ id: 's2', name: 'In Progress', type: 'started', position: 1 }] } },
  },
  issueUpdate: { success: true },
}
globalThis.fetch = async () => Response.json({ data: linear })
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
server.close()
const { addSpend, addTokens, config, db, saveNow, state, STATE_DIR } = await import('./store.ts')
const { alert, seeAlerts } = await import('./alerts.ts')
const background = await import('./background.ts')
const { pin } = await import('./pins.ts')
const { goWith, once, settleGo, startAlertsFeed } = await import('./app/alertsFeed.ts')
const { driveTick } = await import('./app/drive.ts')
const { replanTick } = await import('./app/drivers.ts')
const { sweep } = await import('./app/ticketBoard.ts')
const { remindUpstream } = await import('./app/webhookSetup.ts')
const { app } = await import('./app/works.ts')
const { linkStacks, markBehind, ops } = await import('./actions.ts')
const { realDeps } = await import('./conductorWire.ts')
const { syncStatuses } = await import('./linearSync.ts')
const { bus } = await import('./runner.ts')
const { start } = await import('./run/prRuns.ts')
const { startExec } = await import('./run/execRuns.ts')
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref())

const onDisk = (key: string) => JSON.parse(db.all().get(key) ?? 'null')
const task = { id: 't1', kind: 'detached' as const, cmd: 'pnpm eval', at: '2026-01-01T00:00:00Z' }
const pr = (o: Partial<Pr>) =>
  (state.prs['a/b#1'] = {
    id: 'a/b#1',
    repo: 'a/b',
    number: 1,
    title: 'one',
    head: 'h',
    base: 'main',
    headSha: 's',
    ...o,
  } as Pr)
const go = (step: object): Go =>
  ({
    id: 'g1',
    dir: 'd',
    at: '2026-01-01T00:00:00Z',
    steps: [{ i: 0, act: 'job', text: 'old', ...step }],
    results: [],
  }) as unknown as Go
const direction = (act: string, text: string) =>
  ({ title: 'd', steps: [{ act, text, action: 'rerun-ci', need: 'must' }] }) as unknown as Direction
const ticket = { id: 'AB-1', title: 'a ticket', prs: [] } as unknown as Parameters<typeof syncStatuses>[0][number]
const writers: { what: string; write: () => unknown; written: () => unknown }[] = [
  {
    what: 'an alert raised',
    write: () => alert({ kind: 'pr', id: 'a/b#1', label: '#1', title: 'one' }, 'its run ended'),
    written: () => onDisk('alerts/pr:a/b#1')?.updates.at(-1).text === 'its run ended',
  },
  { what: 'alerts seen', write: () => seeAlerts(), written: () => !!onDisk('alerts/pr:a/b#1')?.seen },
  {
    what: "a run's command that ended",
    write: () => {
      const list = ((state.background ??= {})['a/b#1'] = [{ ...task }])
      background.ended('a/b#1', list, [{ id: 't1', alive: false, gone: true }])
    },
    written: () => !!onDisk('background/a/b#1')?.[0].endedAt,
  },
  { what: 'an act done once', write: () => once('told:a/b#1'), written: () => !!onDisk('effects/told:a/b#1') },
  { what: 'a bookmark', write: () => pin('pr:a/b#1', true), written: () => onDisk('pinned/pr:a/b#1') === '' },
  {
    what: 'a bookmark taken away',
    write: () => pin('pr:a/b#1', false),
    written: () => !db.all().has('pinned/pr:a/b#1'),
  },
  {
    what: 'the old Drive marks let go',
    write: () => {
      state.driven = { 'a/b#1': { at: '', runs: 0 } }
      driveTick()
    },
    written: () => Object.keys(state.driven!).length === 0 && !db.all().has('driven/a/b#1'),
  },
  {
    what: 'a go the new answer has no more use for',
    write: () => {
      ;(state.goes ??= {})['a/b#1'] = go({ watch: 'w1', state: 'running' })
      return settleGo('a/b#1', [direction('agent', 'new')], '2026-01-02T00:00:00Z')
    },
    written: () => onDisk('goes/a/b#1')?.steps[0].state === 'cancelled',
  },
  {
    what: "a go's action that ended",
    write: () => {
      state.goes!['a/b#1'] = go({ op: 'a/b#2', state: 'running' })
      ops.set('a/b#2', { action: 'rerun-ci', label: 'x', state: 'done', at: '', result: 'ran' })
      bus.emit('change')
    },
    written: () => onDisk('goes/a/b#1')?.steps[0].state === 'done',
  },
  {
    what: 'a go, while its first step still runs',
    write: () => {
      app.request = () => new Promise<Response>(() => {})
      void goWith('a/b#1', 'a/b', pr({ mine: true }), direction('action', 'again'), {}, {}, '')
    },
    written: () => onDisk('goes/a/b#1')?.steps[0]?.text === 'again',
  },
  {
    what: 'the re-plan tick',
    write: () => {
      state.replans = { gone: { day: '', spent: 0, runs: 0 } }
      ;(state.works ??= {}).w1 = { id: 'w1', at: '', said: [], links: [] }
      ;(state.workOf ??= {})['pr:a/b#9'] = 'w1'
      pr({ mine: true, closed: true })
      return replanTick()
    },
    written: () => !!onDisk('works/w1') && onDisk('workOf/pr:a/b#9') === 'w1' && !db.get('replans/gone'),
  },
  {
    what: "a run's command its stream tells of",
    write: () =>
      background.watch('a/b#1', {
        type: 'system',
        subtype: 'task_started',
        task_type: 'local_agent',
        tool_use_id: 'u1',
        task_id: 'k1',
        is_backgrounded: true,
        description: 'look around',
      }),
    written: () => onDisk('background/a/b#1')?.some((t: { id: string }) => t.id === 'u1'),
  },
  {
    what: 'a command you stopped',
    write: () => background.stop('a/b#1', { task: 'u1' }),
    written: () => !!onDisk('background/a/b#1')?.find((t: { id: string }) => t.id === 'u1').stoppedAt,
  },
  {
    what: 'what an earlier run left in the background',
    write: () => background.newRun('a/b#1'),
    written: () => onDisk('background/a/b#1')?.length === 0,
  },
  {
    what: "the conductor's ledger",
    write: () => {
      realDeps.ledger['conductor:1'] = '2026-01-01T00:00:00Z'
      realDeps.saved()
    },
    written: () => !!onDisk('effects/conductor:1'),
  },
  {
    what: 'a ticket moved in Linear',
    write: () => {
      state.linearMoved = {}
      state.execs.r1 = {
        id: 'r1',
        ids: ['AB-1'],
        state: 'done',
        prs: [],
        startedAt: '2026-01-01',
      } as unknown as ExecRun
      return syncStatuses([ticket])
    },
    written: () => onDisk('linearMoved/AB-1') === 'progress',
  },
  {
    what: 'the hourly sweep',
    write: () => {
      state.autoClean = true
      state.lastSweepAt = undefined
      sweep()
    },
    written: () => !!onDisk('lastSweepAt'),
  },
  // what is changed after the save of the work it belongs to, and once waited for somebody else's
  {
    what: 'a PR no longer behind its base',
    write: () => markBehind([pr({ behindBase: true, predictedConflict: ['f'], builtOn: [2] })]),
    written: () => onDisk('prs/a/b#1')?.behindBase === false && !onDisk('prs/a/b#1').predictedConflict,
  },
  {
    what: 'a PR linked into its stack since',
    write: () => linkStacks([pr({ unlinked: true })]),
    written: () => onDisk('prs/a/b#1')?.unlinked === false,
  },
  {
    what: 'an action that starts',
    write: () => ops.set('a/b#3', { action: 'publish', label: 'x', state: 'running', at: '' }),
    written: () => onDisk('ops/a/b#3')?.state === 'running',
  },
  { what: 'an action let go', write: () => ops.delete('a/b#3'), written: () => !db.get('ops/a/b#3') },
  {
    what: 'what a call cost',
    write: () => addSpend(1, 'claude', { input: 5 }),
    written: () =>
      Object.keys(state.spend).every((d) => onDisk(`spend/${d}`) === 1 && onDisk(`spendBy/${d}`)?.claude.input === 5),
  },
  {
    what: 'tokens counted alone',
    write: () => addTokens('claude', { input: 2 }),
    written: () => Object.keys(state.spend).every((d) => onDisk(`spendBy/${d}`)?.claude.input === 7),
  },
  {
    what: 'the reminder that the original moved on',
    write: () => {
      writeFileSync(join(STATE_DIR, 'upstream'), '3 2026-01-01T00:00:00Z https://x/y.git\nabc one\n')
      return remindUpstream()
    },
    written: () => onDisk('upstreamTold')?.behind === 3 || onDisk('upstreamTold/behind') === 3,
  },
]

test('a save by a writer that names its entries reads no other', { timeout: 120_000 }, async () => {
  startAlertsFeed()
  state.base['a/b'] = { state: 'done', queuedAt: '' }
  await wait(1300) // the save a start asks for reads everything: let it be over
  saveNow()
  assert.ok(onDisk('base/a/b'))
  let edits = 0
  const wrong: string[] = []
  for (const w of writers) {
    state.base['a/b'].done = ++edits // changed here and said by nobody: a save that reads everything writes it
    await w.write()
    await wait(1300)
    if (!w.written()) wrong.push(`${w.what}: not written`)
    if (onDisk('base/a/b').done !== undefined) {
      wrong.push(`${w.what}: read more than it changed`)
      state.base['a/b'].done = undefined
      saveNow()
    }
  }
  assert.deepEqual(wrong, [])
})

test(
  'what a turn left is saved when it ends, though the run goes on for what it left in the background',
  { timeout: 60_000 },
  async () => {
    // a stand-in for the agent's CLI: it says the next line of its script each time the test lets it, and stays
    const dir = mkdtempSync(join(tmpdir(), 'rd-save-runs-'))
    writeFileSync(
      join(dir, 'claude'),
      `#!${process.execPath}
const { existsSync, readFileSync } = require('node:fs')
const at = process.env.CONCIERGE_RUN_FOR.replace(/\\W/g, '-')
const script = () => JSON.parse(readFileSync('${dir}/' + at + '.json', 'utf8'))
process.on('SIGTERM', () => {})
let n = 0
console.log(JSON.stringify({ type: 'system', subtype: 'init' }))
const t = setInterval(() => {
  if (existsSync('${dir}/end')) process.exit(0)
  const lines = script()
  while (n < lines.length) console.log(JSON.stringify(lines[n++]))
}, 50)
`,
    )
    chmodSync(join(dir, 'claude'), 0o755)
    process.env.PATH = `${dir}${delimiter}${process.env.PATH}`
    const says = (key: string, ...lines: object[]) => {
      const file = join(dir, `${key.replace(/\W/g, '-')}.json`)
      writeFileSync(`${file}.new`, JSON.stringify(lines)) // (never half of it: the stand-in reads it as it is written)
      renameSync(`${file}.new`, file)
    }
    const block = (o: object) => `Done.\n\n\`\`\`deck-next\n${JSON.stringify(o)}\n\`\`\``
    const result = (o: object) => ({ type: 'result', result: block(o), num_turns: 1, total_cost_usd: 1 })
    // (background: the turn's result comes, and its process stays for this)
    const left = {
      type: 'system',
      subtype: 'task_started',
      task_id: 'k',
      tool_use_id: 'u',
      is_backgrounded: true,
      description: 'an eval',
    }
    const directions = [{ title: 'go on', steps: [{ act: 'agent', text: 'more', need: 'must' }] }]
    config.repos['a/b'] = dir
    state.works ??= {}
    state.workOf ??= {}
    state.base['a/b'] = { state: 'done', queuedAt: '' }
    const mine = pr({ mine: true, waitingIds: ['c1'] } as Partial<Pr>)
    const job = { kind: 'revise', state: 'queued', queuedAt: '2026-01-01', sessionId: randomUUID(), said: 'go' }
    mine.job = job as unknown as Pr['job']
    state.prs['a/b#2'] = { ...mine, id: 'a/b#2', number: 2, job: undefined }
    const run = {
      id: 'stack1',
      ids: ['AB-1'],
      repo: 'a/b',
      role: 'stack',
      label: 'Stack',
      prompt: 'go',
      sessionId: randomUUID(),
      state: 'running',
      queuedAt: '2026-01-01',
      phases: {},
      outcomes: {},
      prs: [],
      stack: [],
    } as unknown as ExecRun
    state.execs.stack1 = run
    const wrong: string[] = []
    const check = async (what: string, seen: () => unknown, written: () => unknown) => {
      for (let i = 0; !seen(); i++) {
        assert.ok(i < 200, `${what}: never heard`)
        await wait(20)
      }
      await wait(1500)
      if (!written()) wrong.push(what)
    }
    try {
      says('a/b#1')
      says('exec:stack1')
      const ended = new Promise((ok) => bus.once('exec-finished', ok))
      start(mine)
      startExec(run)
      await wait(2500) // (a start saves too: let it be over)
      saveNow()
      says('a/b#1', left, result({ directions, replies: [{ pr: 1, comment: 5, body: 'done' }] }))
      await check(
        "a PR's run: its answer, and the reply it drafted",
        () => mine.lastSaid,
        () =>
          onDisk('prs/a/b#1')?.job.summary &&
          onDisk('prs/a/b#1').job.next &&
          onDisk('prs/a/b#1').lastSaid &&
          [...db.all()].some(([k, v]) => k.startsWith('replies/') && v.includes('"done"')),
      )
      const said = {
        type: 'assistant',
        message: { content: [{ type: 'text', text: block({ prs: [{ n: 2, state: 'working' }] }) }] },
      }
      says('exec:stack1', left, said)
      await check(
        "a stack's word on a PR, on the way",
        () => state.prs['a/b#2'].byStack,
        () => onDisk('prs/a/b#2')?.byStack?.state === 'working',
      )
      says('exec:stack1', left, said, result({ directions, handovers: [{ to: 'AB-9', brief: 'do it' }] }))
      await check(
        "a stack's run: its answer, and what it hands over",
        () => run.summary,
        () =>
          onDisk('execs/stack1')?.summary && onDisk('execs/stack1').next && onDisk('execs/stack1').handovers?.length,
      )
      assert.equal(run.state, 'running') // (none of it is what a run's end saves)
      assert.equal(mine.job!.state, 'running')
      assert.deepEqual(wrong, [])
      writeFileSync(join(dir, 'end'), '')
      await ended
    } finally {
      writeFileSync(join(dir, 'end'), '')
    }
  },
)
