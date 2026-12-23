// proofs.json lists the flows that are proved, not only tested: each names its code, the one `*.rules.ts` beside that
// code which states what must hold (a function and a sentence per rule: the flow's spec), and the proof that plays
// generated sequences against those rules (`pnpm prove <flow>`). This fails when a listed flow has lost one of the three,
// so the list can grow flow by flow and never rot.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
type Flow = { code: string[]; rules: string; proof: string }
const { flows } = JSON.parse(readFileSync(join(root, 'proofs.json'), 'utf8')) as { flows: Record<string, Flow> }

for (const [name, f] of Object.entries(flows))
  test(`proved flow ${name}: its code, its rules beside it, and a proof that asks every rule`, async () => {
    assert.ok(f.code.length > 0, 'it lists no code')
    for (const p of [...f.code, f.proof]) assert.ok(existsSync(join(root, p)), `${p} is not there`)
    assert.match(f.rules, /\.rules\.ts$/, `${f.rules} is not a *.rules.ts`)
    assert.ok(existsSync(join(root, f.rules)), `${f.rules} is not there: ${f.code.join(', ')} have no rules`)
    for (const p of f.code) assert.equal(dirname(p), dirname(f.rules), `${f.rules} is not beside ${p}`)
    const rules = Object.entries((await import(pathToFileURL(join(root, f.rules)).href)) as Record<string, unknown>).filter(
      ([, v]) => typeof v === 'function' && 'says' in v,
    ) as [string, { says: string }][]
    assert.ok(rules.length > 0, `${f.rules} states no rule`)
    const proof = readFileSync(join(root, f.proof), 'utf8')
    assert.match(proof, /from 'fast-check'/, `${f.proof} generates nothing`)
    for (const [rule, { says }] of rules) {
      assert.match(says, /^[A-Z].{20,}\.$/, `${rule} has no sentence`)
      assert.ok(new RegExp(`\\bR\\.${rule}\\b`).test(proof), `${f.proof} never asks ${rule}`)
    }
  })
