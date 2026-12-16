#!/usr/bin/env node
// A quick local PRE-CHECK, never the gate: runs only the test files whose static import graph reaches a file
// changed against the base branch (committed since the merge-base, plus staged, unstaged and new files). CI and
// `pnpm check` still run everything, and so should you before pushing. It can miss what imports cannot show
// (a test reading a file by path, dynamic import of a computed name), so a green result here is not a green suite.
//
//   pnpm test:affected             base is origin/main, else main
//   pnpm test:affected --base X    another base ref (e.g. plan-flow)
//   pnpm test:affected --list      print what would run
//
// Runs EVERYTHING when the change touches server/test-env.ts, package.json, pnpm-lock.yaml, tsconfig*, scripts/,
// the CI workflow, or any file that is not TypeScript/Markdown (fixtures, shell scripts, config).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { root, runTests, testFiles } from './tests.mjs'

const args = process.argv.slice(2)
const baseArg = args.indexOf('--base') >= 0 ? args[args.indexOf('--base') + 1] : undefined
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim()
const ok = (ref) => {
  try {
    git('rev-parse', '--verify', '--quiet', ref)
    return true
  } catch {
    return false
  }
}
const base = baseArg ?? ['origin/main', 'main'].find(ok)
if (!base || !ok(base)) {
  console.error('no base ref found; pass --base <ref>. Running everything.')
  process.exit(await runTests(testFiles()))
}

const lines = (s) => s.split('\n').filter(Boolean)
const changed = new Set([
  ...lines(git('diff', '--name-only', `${git('merge-base', base, 'HEAD')}`)), // committed + working tree vs merge-base
  ...lines(git('ls-files', '--others', '--exclude-standard')),
])

const forceAll = (f) =>
  /^(server\/test-env\.ts|package\.json|pnpm-lock\.yaml|tsconfig.*\.json|\.github\/|scripts\/)/.test(f) ||
  !/\.(tsx?|mts|md)$/.test(f)
const trigger = [...changed].find(forceAll)
const all = testFiles()
let files
if (trigger) {
  console.error(`${trigger} changed: running the full suite`)
  files = all
} else {
  // imports of one file: static `from '...'`, bare `import '...'`, and import('...') with a relative literal
  const re = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g
  const deps = new Map()
  const importsOf = (f) => {
    if (deps.has(f)) return deps.get(f)
    const out = []
    deps.set(f, out)
    if (!existsSync(join(root, f))) return out
    const src = readFileSync(join(root, f), 'utf8')
    for (const m of src.matchAll(re)) {
      const p = relative(root, resolve(root, dirname(f), m[1]))
      for (const c of [p, p.replace(/\.js$/, '.ts'), p + '.ts', p + '.tsx', join(p, 'index.ts')])
        if (/\.tsx?$/.test(c) && existsSync(join(root, c))) {
          out.push(c)
          break
        }
    }
    return out
  }
  const reaches = (t) => {
    const seen = new Set([t]),
      todo = [t]
    while (todo.length) for (const d of importsOf(todo.pop())) if (!seen.has(d)) (seen.add(d), todo.push(d))
    return seen
  }
  files = all.filter((t) => [...reaches(t)].some((f) => changed.has(f)))
}
console.error(`${files.length} of ${all.length} test files affected (base ${base}); this is a pre-check, not the gate`)
if (args.includes('--list')) console.log(files.join('\n'))
else if (files.length) process.exit(await runTests(files))
