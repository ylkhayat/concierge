import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// the state file as a deploy leaves it: runs that were going when the server stopped, in a throwaway state dir
const dir = mkdtempSync(join(tmpdir(), 'rd-restart-'))
process.env.XDG_STATE_HOME = dir
process.env.RESUME_HOURS = '0' // (these runs are from January: the limit on how old a run may be to resume is tested in storeResume.test.ts)
mkdirSync(join(dir, 'review-deck'), { recursive: true })
const at = '2026-01-01T00:00:00.000Z',
  began = '2026-01-01T00:01:00.000Z'
const job = (o: object = {}) => ({
  kind: 'review',
  sessionId: 's-pr',
  state: 'running',
  headSha: 'a',
  queuedAt: at,
  startedAt: began,
  ...o,
})
const run = (o: object = {}) => ({
  ids: ['A-1'],
  repo: 'a/b',
  sessionId: 's-run',
  state: 'running',
  queuedAt: at,
  startedAt: began,
  phases: {},
  outcomes: {},
  prs: [],
  stack: [],
  ...o,
})
writeFileSync(
  join(dir, 'review-deck', 'state.json'),
  JSON.stringify({
    prs: {
      'a/b#1': { id: 'a/b#1', job: job(), explain: { state: 'running', headSha: 'a', queuedAt: at } },
      'a/b#2': { id: 'a/b#2', job: job({ continued: 3 }) },
      'a/b#3': { id: 'a/b#3', job: job({ state: 'queued', startedAt: undefined }) },
      'a/b#4': { id: 'a/b#4', job: job({ kind: 'post', state: 'done' }) },
      'a/b#5': { id: 'a/b#5', job: job({ continued: 3, deployStop: true }) },
      'a/b#6': { id: 'a/b#6', job: job({ queuedAt: '2026-01-01T00:00:06.000Z' }) }, // ended, by the event log: only its last state wasn't saved
      'a/b#7': {
        id: 'a/b#7',
        job: job({ queuedAt: '2026-01-01T00:00:07.000Z', endedAt: '2026-01-01T00:09:00.000Z', summary: 'All done.' }),
      }, // has an end time
      'a/b#8': { id: 'a/b#8', job: job({ queuedAt: '2026-01-01T00:00:08.000Z' }) }, // the log's end is from before this start: it is still open
    },
    execs: {
      r1: run({ id: 'r1' }),
      r2: run({ id: 'r2', state: 'interrupted', startedAt: undefined }),
      r3: run({ id: 'r3', ids: ['A-3'] }),
    },
    base: { 'a/b': { state: 'running', queuedAt: at } },
  }),
)
const ev = (o: object) => JSON.stringify({ entity: 'job', from: 'running', cause: 'result', ...o })
writeFileSync(
  join(dir, 'review-deck', 'events.jsonl'),
  [
    'a line cut by a cra',
    ev({
      at: '2026-01-01T00:02:00.000Z',
      id: 'a/b#6',
      run: '2026-01-01T00:00:06.000Z',
      from: 'queued',
      to: 'running',
      cause: 'started',
    }),
    ev({ at: '2026-01-01T00:08:00.000Z', id: 'a/b#6', run: '2026-01-01T00:00:06.000Z', to: 'done' }),
    ev({ at: '2026-01-01T00:00:30.000Z', id: 'a/b#8', run: '2026-01-01T00:00:08.000Z', to: 'failed', cause: 'exit 1' }),
    ev({
      at: '2026-01-01T00:07:00.000Z',
      entity: 'exec',
      id: 'A-3',
      run: 'r3',
      to: 'cancelled',
      cause: 'cancelled by you',
    }),
  ].join('\n') + '\n',
)
const { state, MAX_CONTINUES } = await import('./store.ts')

test('a review the restart stopped goes back in the queue to continue its own session, ahead of newer work', () => {
  const j = state.prs['a/b#1'].job!
  assert.equal(j.state, 'queued')
  assert.equal(j.continuing, true)
  assert.equal(j.continued, 1)
  assert.equal(j.sessionId, 's-pr') // the same session, so the agent keeps what it had done
  assert.equal(j.queuedAt, at) // its place in the queue
})

test('a run stopped by restart after restart waits for you instead of costing on', () => {
  const j = state.prs['a/b#2'].job!
  assert.equal(MAX_CONTINUES, 3)
  assert.equal(j.state, 'interrupted')
  assert.equal(j.continuing, false)
  assert.match(j.error!, /3 restarts in a row/)
})

test('queued work that never started just waits on, and finished work is left alone', () => {
  assert.equal(state.prs['a/b#3'].job!.state, 'queued')
  assert.equal(state.prs['a/b#3'].job!.continuing, undefined) // nothing to continue: it starts with its command
  assert.equal(state.prs['a/b#4'].job!.state, 'done')
  assert.equal(state.execs.r2.state, 'queued') // older state marked never-started runs interrupted
})

test('an exec run continues its session too; explanations and the codebase map simply run again', () => {
  assert.equal(state.execs.r1.state, 'queued')
  assert.equal(state.execs.r1.continuing, true)
  assert.equal(state.execs.r1.sessionId, 's-run')
  assert.equal(state.prs['a/b#1'].explain!.state, 'queued')
  assert.equal(state.base['a/b'].state, 'queued')
})

test('a deploy that stopped a run does not count toward the limit: it continues', () => {
  const j = state.prs['a/b#5'].job!
  assert.equal(j.state, 'queued')
  assert.equal(j.continuing, true)
  assert.equal(j.continued, 3) // unchanged
  assert.equal(j.deployStop, undefined)
})

test('a run that had ended is never put back in the queue by a restart: the event log, or its end time, says so', () => {
  const j = state.prs['a/b#6'].job!
  assert.equal(j.state, 'done')
  assert.equal(j.endedAt, '2026-01-01T00:08:00.000Z')
  assert.equal(j.continuing, false)
  assert.equal(j.continued, undefined) // not counted as a restart
  assert.equal(state.prs['a/b#7'].job!.state, 'done')
  assert.equal(state.execs.r3.state, 'cancelled')
  // an end the log has from before this start is not this start's: it continues as any stopped run
  assert.equal(state.prs['a/b#8'].job!.state, 'queued')
  assert.equal(state.prs['a/b#8'].job!.continuing, true)
})
