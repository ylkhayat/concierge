// Shared by shard.mjs and affected.mjs: which files are tests, and how to run a list of them.
import { globSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// Every test under these folders, however deep: the one rule for `pnpm test`, CI's slices and the affected ones
// (server/testFiles.test.ts fails on a test file it does not find).
export const testFiles = () => globSync('{server,src,shared,dev}/**/*.test.ts', { cwd: root }).sort()

/** Runs node --test on the files (with the same preload as `pnpm test`); resolves to the exit code. */
export const runTests = (files, extra = []) =>
  new Promise((ok) => {
    const p = spawn(process.execPath, ['--import', './server/test-env.ts', '--test', ...extra, ...files], {
      cwd: root,
      stdio: 'inherit',
    })
    p.on('close', (c) => ok(c ?? 1))
  })
