// Which machine picks up the runs a restart cut: only the one that may write the state. Each case starts the store in a
// process of its own, as one machine of several (testdata/fleet-test.mjs), on a state where a run was going.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const here = import.meta.dirname
const began = new Date(Date.now() - 60_000).toISOString()
/** Start the store as `win`, with the lease as `holder` says ('' : not known yet), run `then`, and say how the runs stand. */
function boot(holder: string, then = '') {
  const dir = mkdtempSync(join(tmpdir(), 'rd-follower-'))
  mkdirSync(join(dir, 'review-deck'), { recursive: true })
  writeFileSync(join(dir, 'holder'), holder)
  writeFileSync(
    join(dir, 'review-deck', 'state.json'),
    JSON.stringify({
      prs: {
        'a/b#1': {
          id: 'a/b#1',
          job: { kind: 'review', sessionId: 's', state: 'running', headSha: 'a', queuedAt: began, startedAt: began },
        },
      },
      execs: {
        r1: {
          id: 'r1',
          ids: ['A-1'],
          repo: 'a/b',
          sessionId: 's-run',
          state: 'running',
          queuedAt: began,
          startedAt: began,
          phases: {},
          outcomes: {},
          prs: [],
          stack: [],
        },
      },
    }),
  )
  const out = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const { state, recoverRuns } = await import(${JSON.stringify(join(here, 'store.ts'))})
       const { eventsWritten } = await import(${JSON.stringify(join(here, 'lifecycle.ts'))})
       ${then}
       await eventsWritten()
       console.log('RUNS ' + JSON.stringify([state.prs['a/b#1'].job, state.execs.r1].map((r) => [r.state, !!r.continuing])))
       process.exit(0)`,
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        XDG_STATE_HOME: dir,
        XDG_CONFIG_HOME: join(dir, 'config'),
        CONCIERGE_FLEET: join(here, 'testdata', 'fleet-test.mjs'),
        DECK_NAME: 'win',
        HOLDER_FILE: join(dir, 'holder'),
      },
    },
  )
  const events = join(dir, 'review-deck', 'events.win.jsonl')
  return {
    dir,
    runs: JSON.parse(/^RUNS (.*)$/m.exec(out)![1]) as [string, boolean][],
    said: existsSync(events) ? readFileSync(events, 'utf8') : '',
  }
}

test('a machine that restarts while another holds the lease leaves the runs alone: they are that one’s, and it writes no word about them', () => {
  const b = boot('mac')
  assert.deepEqual(b.runs, [
    ['running', false],
    ['running', false],
  ])
  assert.equal(b.said, '') // the holder's next start would read "queued, restart" from here as news on its way
})

test('the machine that holds the lease picks them up, as before', () => {
  const b = boot('win')
  assert.deepEqual(b.runs, [
    ['queued', true],
    ['queued', true],
  ])
  assert.equal(b.said.split('\n').filter((l) => /"cause":"restart"/.test(l)).length, 2)
})

test('a machine that does not know yet who holds the lease waits, and picks them up once it is the one', () => {
  const b = boot(
    '',
    `if (recoverRuns() || state.prs['a/b#1'].job.state !== 'running') throw new Error('it did not wait')
     ;(await import('node:fs')).writeFileSync(process.env.HOLDER_FILE, 'win')
     if (!recoverRuns() || !recoverRuns()) throw new Error('it still waits')`,
  )
  assert.deepEqual(b.runs, [
    ['queued', true],
    ['queued', true],
  ])
  assert.equal(b.said.split('\n').filter((l) => /"cause":"restart"/.test(l)).length, 2) // once each, however often it is asked
})
