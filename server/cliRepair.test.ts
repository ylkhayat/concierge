import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brokenCli, installed, mayHeal, repairHere, type Shell } from './cliRepair.ts'

const SAID = 'Error: claude native binary not installed. Either postinstall did not run (--ignore-scripts, some pnpm configs) or the platform-native optional dependency was not downloaded'

test('a run that died because the CLI could not start is told from one whose agent failed', () => {
  assert.equal(brokenCli(SAID), true)
  assert.equal(brokenCli('API Error: 529 overloaded'), false)
  assert.equal(brokenCli(undefined), false)
})

test('a CLI that starts is not touched; a broken one is reinstalled at the version it had, and only said repaired once it starts', async () => {
  const calls: string[] = []
  const fine: Shell = async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { code: 0, out: '2.1.0' } }
  assert.deepEqual(await repairHere(fine), { ok: true, how: 'it starts again' })
  assert.deepEqual(calls, ['claude --version'])

  let fixed = false; calls.length = 0
  const broken: Shell = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (cmd === 'claude') return fixed ? { code: 0, out: '2.1.0' } : { code: 1, out: SAID }
    if (cmd === 'which') return { code: 0, out: '/usr/bin/claude\n' }
    if (cmd === 'npm') { fixed = true; return { code: 0, out: 'added 1 package' } }
    return { code: 1, out: '' }
  }
  assert.deepEqual(await repairHere(broken, () => ({ dir: '/nowhere/claude-code', version: '2.1.0' })), { ok: true, how: 'installed it again' })
  assert.ok(calls.includes('npm install -g @anthropic-ai/claude-code@2.1.0'))

  const never: Shell = async (cmd) => (cmd === 'npm' ? { code: 1, out: 'npm error EACCES: permission denied' } : cmd === 'which' ? { code: 1, out: '' } : { code: 1, out: SAID })
  assert.deepEqual(await repairHere(never, () => undefined), { ok: false, error: 'npm error EACCES: permission denied' })
})

test('the package is found from the claude on the PATH, and a run is sent again once per repair', () => {
  const files: Record<string, string> = { '/lib/node_modules/@anthropic-ai/claude-code/package.json': JSON.stringify({ name: '@anthropic-ai/claude-code', version: '2.1.0' }) }
  const at = installed('/usr/bin/claude', (f) => f in files, (f) => files[f], () => '/lib/node_modules/@anthropic-ai/claude-code/bin/claude')
  assert.deepEqual(at, { dir: '/lib/node_modules/@anthropic-ai/claude-code', version: '2.1.0' })
  assert.equal(mayHeal('exec:1', 1_000_000), true)
  assert.equal(mayHeal('exec:1', 1_000_000 + 60_000), false)
  assert.equal(mayHeal('exec:1', 1_000_000 + 11 * 60_000), true)
})
