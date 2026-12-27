// No test can be left out: `pnpm test` and CI's slices both run the files scripts/tests.mjs finds, and every test file
// of the repository is one of them. One in a folder its rule does not cover, or named another way (`.test.tsx`), fails here.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
// @ts-expect-error a plain module of the scripts, with no types of its own
import { root, testFiles } from '../scripts/tests.mjs'

test('every test file of the repository is run', () => {
  const inRepo = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '*.test.*', '*.spec.*'],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\n')
    .filter((f) => f && existsSync(join(root, f)))
  const run = new Set<string>(testFiles())
  const left = inRepo.filter((f) => !run.has(f))
  assert.deepEqual(left, [], `test files nothing runs: ${left.join(', ')} (the rule is in scripts/tests.mjs)`)
})

test('`pnpm test` has no list of files of its own', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: { test: string } }
  assert.doesNotMatch(scripts.test, /\.test\./)
})
