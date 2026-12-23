// Shared by shard.mjs and affected.mjs: which files are tests, and how to run a list of them.
import { globSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The same set the package.json `test` script names.
const patterns = [
  'server/*.test.ts',
  'server/routes/*.test.ts',
  'src/*.test.ts',
  'src/design/*.test.ts',
  'src/thread/*.test.ts',
  'src/next/*/*.test.ts',
  'src/plans/*.test.ts',
  'src/settings/*/*.test.ts',
  'src/components/*/*.test.ts',
  'dev/preview/*.test.ts',
]
export const testFiles = () => patterns.flatMap((p) => globSync(p, { cwd: root })).sort()

/** Runs node --test on the files (with the same preload as `pnpm test`); resolves to the exit code. */
export const runTests = (files, extra = []) =>
  new Promise((ok) => {
    const p = spawn(process.execPath, ['--import', './server/test-env.ts', '--test', ...extra, ...files], {
      cwd: root,
      stdio: 'inherit',
    })
    p.on('close', (c) => ok(c ?? 1))
  })
