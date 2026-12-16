// ACP `initialize` handshake only: prints each installed agent's declared capabilities. It sends NO prompt and creates NO
// session, so no model is called. Each agent runs with an empty HOME, so it can neither read nor use any login.
// usage: node handshake.mjs            (tries copilot, and the adapters if installed in ./node_modules/.bin)
import { spawn } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const bin = (n) => (existsSync(join(here, 'node_modules/.bin', n)) ? join(here, 'node_modules/.bin', n) : null)
const which = (n) => {
  for (const d of (process.env.PATH ?? '').split(':')) if (d && existsSync(join(d, n))) return join(d, n)
  return null
}
const AGENTS = {
  copilot: [which('copilot'), ['--acp', '--stdio']],
  gemini: [which('gemini'), ['--acp']],
  opencode: [which('opencode'), ['acp']],
  'claude-agent-acp': [bin('claude-agent-acp'), []],
  'codex-acp': [bin('codex-acp'), []],
}

function handshake(name, cmd, args) {
  return new Promise((resolve) => {
    const home = mkdtempSync(join(tmpdir(), 'acp-home-'))
    const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), CI: '1' }
    const child = spawn(cmd, args, { env, cwd: home, stdio: ['pipe', 'pipe', 'pipe'] })
    let buf = '',
      err = ''
    const done = (r) => {
      clearTimeout(t)
      child.kill()
      resolve(r)
    }
    const t = setTimeout(
      () => done({ error: 'timeout (no initialize response in 20s)', stderr: err.slice(0, 300) }),
      20000,
    )
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => done({ error: String(e) }))
    child.stdout.on('data', (d) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        try {
          const m = JSON.parse(line)
          if (m.id === 1) return done(m.result ? { result: m.result } : { error: m.error })
        } catch {}
      }
    })
    const req = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'concierge-acp-spike', version: '0' },
      },
    }
    child.stdin.write(JSON.stringify(req) + '\n')
  })
}

for (const [name, [cmd, args]] of Object.entries(AGENTS)) {
  if (!cmd) {
    console.log(`\n== ${name}: not installed here, skipped`)
    continue
  }
  const r = await handshake(name, cmd, args)
  console.log(`\n== ${name} (${cmd})`)
  if (r.error) {
    console.log('error:', typeof r.error === 'string' ? r.error : JSON.stringify(r.error), r.stderr ?? '')
    continue
  }
  const x = r.result
  console.log(
    JSON.stringify(
      {
        protocolVersion: x.protocolVersion,
        agentInfo: x.agentInfo,
        agentCapabilities: x.agentCapabilities,
        authMethods: x.authMethods?.map((a) => a.id ?? a.type),
      },
      null,
      2,
    ),
  )
}
