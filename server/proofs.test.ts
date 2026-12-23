// proofs.json lists the flows that are proved, not only tested (pnpm prove <flow>): each names its code and the tests that
// play generated cases against its rules. This fails when a listed file has no `*.rules.ts` beside it (its rules as
// named functions: the flow's spec), or a listed test is gone or generates nothing, so the list grows flow by flow.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
type Flow = { what: string; files: string[]; tests: string[] }
const flows = JSON.parse(readFileSync(join(root, 'proofs.json'), 'utf8')) as Record<string, Flow>

for (const [name, f] of Object.entries(flows))
  test(`proved flow ${name}: every file has its rules beside it, and a test that generates cases`, () => {
    assert.ok(f.files.length > 0 && f.tests.length > 0, 'it lists no file or no test')
    for (const p of f.files) {
      assert.ok(existsSync(join(root, p)), `${p} is not there`)
      const rules = p.replace(/\.tsx?$/, '.rules.ts')
      assert.ok(existsSync(join(root, rules)), `${p} has no ${rules}`)
      assert.match(readFileSync(join(root, rules), 'utf8'), /^export (const|function) /m, `${rules} states no rule`)
    }
    for (const t of f.tests) {
      assert.ok(existsSync(join(root, t)), `${t} is not there`)
      assert.match(readFileSync(join(root, t), 'utf8'), /fast-check|shared\/prove/, `${t} generates nothing`)
    }
  })
