// Loaded before every test file (npm test: node --import): each test process gets its own empty state folder, so
// nothing a test opens or saves (the state database, logs) can reach the real one in ~/.local/state.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { AGENT_CLIS } from './agentName.ts'
process.env.XDG_STATE_HOME ??= mkdtempSync(join(tmpdir(), 'rd-test-'))
// The same for the config folder: a test that saves a setting must never write the owner's real config.json.
process.env.XDG_CONFIG_HOME ??= mkdtempSync(join(tmpdir(), 'rd-test-config-'))
// The sandbox (sandbox.ts) is always on; a test that is not about it must not start the real sandbox-runtime (bubblewrap or
// sandbox-exec) around its fake children. server/sandbox.test.ts swaps in its own fake manager.
process.env.CONCIERGE_SANDBOX_RUNTIME ??= 'none'
// No test starts a real agent or the real gh: a folder of stand-ins that only refuse comes first on the PATH, here and in
// every process that is handed this PATH. A test that needs an answer puts a stand-in of its own before it.
// (the runner makes it, and the test files it starts have it from the runner)
const STAND_INS = join(tmpdir(), 'rd-test-clis-')
if (!process.env.PATH?.startsWith(STAND_INS)) {
  const dir = mkdtempSync(STAND_INS)
  for (const name of new Set([...Object.values(AGENT_CLIS), 'gh']))
    writeFileSync(
      join(dir, name),
      `#!/bin/sh\necho 'a test reached for the real ${name}: give it a stand-in' >&2\nexit 1\n`,
      { mode: 0o755 },
    )
  process.env.PATH = `${dir}${delimiter}${process.env.PATH ?? ''}`
}
