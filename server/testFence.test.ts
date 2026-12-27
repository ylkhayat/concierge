// No test can start a real agent or the real gh: test-env.ts puts a stand-in that refuses before each of them on the PATH.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { AGENT_CLIS } from './agentName.ts'
// @ts-expect-error a plain module of the scripts, with no types of its own
import { root, testFiles } from '../scripts/tests.mjs'

const NAMES = [...new Set([...Object.values(AGENT_CLIS), 'gh'])]

test('every agent command, and gh, is a stand-in that refuses', () => {
  for (const name of NAMES)
    for (const [cmd, args] of [
      [name, ['--version']],
      ['sh', ['-c', `${name} --version`]],
    ] as const) {
      const r = spawnSync(cmd, args, { encoding: 'utf8' })
      assert.deepEqual(
        [r.status, r.stdout, r.stderr],
        [1, '', `a test reached for the real ${name}: give it a stand-in\n`],
        `${name}, started by ${cmd}`,
      )
    }
})

// What the PATH cannot stop is a command named by where it is installed. Seen here: one written out as the command of a
// call that starts a process. Not seen: a path put together from parts, or read from somewhere.
const STARTS = new RegExp(
  `\\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|execa|capture|launch|run)\\(\\s*['"\`][~/][^'"\`\\s]*/(?:${NAMES.join('|')})(?=['"\`\\s])`,
)

test('no test starts one of them by its full path', () => {
  assert.match("spawn('/usr/local/bin/claude', [])", STARTS)
  assert.match('execSync(`~/.local/bin/codex exec hi`)', STARTS)
  assert.doesNotMatch("spawn('/tmp/claude-home/x', [])", STARTS)
  const own = 'server/testFence.test.ts'
  const by = (testFiles() as string[]).filter((f) => f !== own && STARTS.test(readFileSync(join(root, f), 'utf8')))
  assert.deepEqual(by, [], 'a stand-in on the PATH is started by its name')
})
