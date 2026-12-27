#!/usr/bin/env node
// Runs the suite as one slice of n, balanced by how long each file takes.
//
//   pnpm test:shard 2/4      run slice 2 of 4 (what CI does, one job per slice)
//   pnpm test                run them all: slice 1 of 1
//   pnpm test:shard 2/4 --list   only print the files of that slice
//   pnpm test:profile        time every file alone and rewrite test-durations.json (slow: a few minutes)
//
// Files are dealt out longest first, each to the slice with the least time so far (test-durations.json is the
// measure; a file missing from it counts as the median). Plain node --test --test-shard splits by position and
// ignores duration, which is why this does not use it. Regenerate the durations when a file gets much slower or
// when many are added; a stale file only makes slices less even, never wrong, and every file is always in some slice.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { root, runTests, testFiles } from './tests.mjs'

const durationsPath = join(root, 'test-durations.json')
const load = () => (existsSync(durationsPath) ? JSON.parse(readFileSync(durationsPath, 'utf8')) : {})

export function assign(files, durations, n) {
  const known = files
    .map((f) => durations[f])
    .filter((d) => typeof d === 'number')
    .sort((a, b) => a - b)
  const median = known.length ? known[Math.floor(known.length / 2)] : 1
  const weight = (f) => durations[f] ?? median
  const slices = Array.from({ length: n }, () => ({ total: 0, files: [] }))
  for (const f of [...files].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b))) {
    const s = slices.reduce((m, x) => (x.total < m.total ? x : m))
    s.files.push(f)
    s.total += weight(f)
  }
  return slices
}

const timeOne = (file) =>
  new Promise((ok) => {
    const t = performance.now()
    const p = spawn(process.execPath, ['--import', './server/test-env.ts', '--test', file], {
      cwd: root,
      stdio: 'ignore',
    })
    p.on('close', (code) => ok({ file, code, ms: Math.round(performance.now() - t) }))
  })

async function profile() {
  const files = testFiles()
  const jobs = Number(process.env.PROFILE_JOBS) || 1 // one at a time: timings stay honest (not inflated by neighbours)
  const out = {}
  let next = 0,
    failed = 0
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (next < files.length) {
        const r = await timeOne(files[next++])
        out[r.file] = r.ms
        if (r.code) failed++
        console.error(`${String(r.ms).padStart(7)} ms  ${r.file}${r.code ? '  (FAILED)' : ''}`)
      }
    }),
  )
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(durationsPath, JSON.stringify(sorted, null, 2) + '\n')
  const top = Object.entries(out)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
  console.error('\nslowest:\n' + top.map(([f, ms]) => `${String(ms).padStart(7)} ms  ${f}`).join('\n'))
  if (failed) console.error(`\n${failed} file(s) failed while profiling`)
  process.exit(failed ? 1 : 0)
}

const args = process.argv.slice(2)
if (args[0] === 'profile') await profile()
else {
  const m = /^(\d+)\/(\d+)$/.exec(args[0] ?? '')
  if (!m || +m[1] < 1 || +m[1] > +m[2]) {
    console.error('usage: shard.mjs <i>/<n> [--list]   |   shard.mjs profile')
    process.exit(2)
  }
  const files = assign(testFiles(), load(), +m[2])[+m[1] - 1].files.sort()
  if (args.includes('--list')) console.log(files.join('\n'))
  else if (!files.length) console.log(`slice ${args[0]} has no files`)
  else process.exit(await runTests(files))
}
