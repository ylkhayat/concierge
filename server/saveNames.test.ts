// The writers that save often say what they changed: their saves read those entries and nothing else (saves.ts).
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
const { addSpend, addTokens, db, saveNow, state, STATE_DIR } = await import('./store.ts')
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
