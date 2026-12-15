// Two routes with the same method and path: only the first ever answers, so the second is dead code that looks alive
// (a new "add to a GitHub project" route sat behind the Linear project link and sent it an empty project).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

test('no two routes share a method and a path', () => {
  // the app's parts (server/app) and the route files (server/routes) all add to the one app
  const src = ['app', 'routes']
    .flatMap((d) =>
      readdirSync(new URL(`./${d}/`, import.meta.url))
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .map((f) => readFileSync(new URL(`./${d}/${f}`, import.meta.url), 'utf8')),
    )
    .join('\n')
  const seen = new Map<string, number>(),
    twice: string[] = []
  for (const m of src.matchAll(/^\s*app\.(get|post|put|patch|delete)\('([^']+)'/gm)) {
    const k = `${m[1].toUpperCase()} ${m[2]}`
    seen.set(k, (seen.get(k) ?? 0) + 1)
    if (seen.get(k) === 2) twice.push(k)
  }
  assert.ok(seen.size > 200, `only ${seen.size} routes were found: the scan no longer reads where they are`)
  assert.deepEqual(twice, [])
})
