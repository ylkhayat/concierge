// Loaded before every test file (npm test: node --import): each test process gets its own empty state folder, so
// nothing a test opens or saves (the state database, logs) can reach the real one in ~/.local/state.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.XDG_STATE_HOME ??= mkdtempSync(join(tmpdir(), 'rd-test-'))
// The same for the config folder: a test that saves a setting must never write the owner's real config.json.
process.env.XDG_CONFIG_HOME ??= mkdtempSync(join(tmpdir(), 'rd-test-config-'))
// The sandbox (sandbox.ts) is always on; a test that is not about it must not start the real sandbox-runtime (bubblewrap or
// sandbox-exec) around its fake children. server/sandbox.test.ts swaps in its own fake manager.
process.env.CONCIERGE_SANDBOX_RUNTIME ??= 'none'
