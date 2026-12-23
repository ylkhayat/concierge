#!/usr/bin/env node
// pnpm prove <flow> [--runs N] [--seed S] [--path P]: a long run of one flow's proof (proofs.json names its tests).
// The suite runs the same tests with a fixed seed and a small count; here the count is yours and the seed is new each
// time unless you give one. A failure prints the line that replays it (shared/prove.ts).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofs = JSON.parse(readFileSync(join(root, 'proofs.json'), 'utf8'))
const [flow, ...rest] = process.argv.slice(2)
const arg = (name) => {
  const i = rest.indexOf(`--${name}`)
  return i >= 0 ? rest[i + 1] : undefined
}
if (!flow || !proofs[flow]) {
  console.error(`pnpm prove <flow> [--runs N] [--seed S]\nflows: ${Object.keys(proofs).join(', ')}`)
  process.exit(2)
}
const env = {
  ...process.env,
  PROVE_RUNS: arg('runs') ?? process.env.PROVE_RUNS ?? '2000',
  PROVE_SEED: arg('seed') ?? process.env.PROVE_SEED ?? String(Date.now() % 2147483647),
  ...((arg('path') ?? process.env.PROVE_PATH) && { PROVE_PATH: arg('path') ?? process.env.PROVE_PATH }),
}
console.log(`prove ${flow}: ${env.PROVE_RUNS} runs a property, seed ${env.PROVE_SEED}`)
const r = spawnSync(process.execPath, ['--import', './server/test-env.ts', '--test', ...proofs[flow].tests], {
  cwd: root,
  env,
  stdio: 'inherit',
})
process.exit(r.status ?? 1)
