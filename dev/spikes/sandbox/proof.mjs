// Spike: egress allowlist, write confinement and secret masking with @anthropic-ai/sandbox-runtime.
// Run inside the spike container (see run.sh); needs the echo server from go.sh. No real credentials.
import { SandboxManager } from '/usr/local/lib/node_modules/@anthropic-ai/sandbox-runtime/dist/index.js'
import { execFile } from 'node:child_process'
import fs from 'node:fs'

const weaker = process.env.WEAKER === '1'
process.env.SPIKE_TOKEN = 'sk-REAL-not-a-real-key-123456' // made up; the echo server's log shows who got it

await SandboxManager.initialize({
  enableWeakerNestedSandbox: weaker,
  network: {
    allowedDomains: ['example.com', 'spike.test', 'other.test'],
    deniedDomains: [],
    tlsTerminate: {},
  },
  filesystem: { denyRead: [], allowWrite: ['/tmp/sandbox-ok'], denyWrite: [] },
  credentials: {
    envVars: [{ name: 'SPIKE_TOKEN', mode: 'mask', injectHosts: ['spike.test'] }],
  },
})

const run = async (label, cmd) => {
  const wrapped = await SandboxManager.wrapWithSandbox(cmd)
  // async on purpose: the proxies live in this process, a spawnSync would freeze them
  const r = await new Promise((res) =>
    execFile('bash', ['-c', wrapped], { encoding: 'utf8', env: process.env, timeout: 40000 }, (e, stdout, stderr) =>
      res({ status: e ? (e.code ?? 'killed') : 0, stdout, stderr }),
    ),
  )
  console.log(`--- ${label}\n$ ${cmd}\n[exit ${r.status}]\n${(r.stdout + r.stderr).trim()}\n`)
  return r
}

fs.mkdirSync('/tmp/sandbox-ok', { recursive: true })
await run(
  '0. what the sandbox sees',
  'id -u; env | grep -E "^(https?_proxy|HTTPS?_PROXY|SPIKE_TOKEN|SSL_CERT_FILE|NODE_EXTRA_CA_CERTS)=" | sed -E "s#//[^@]*@#//<proxy-user:pass>@#"',
)
await run(
  'a1. allowed host (example.com)',
  'curl -sS -o /dev/null -w "http %{http_code}\\n" --max-time 15 https://example.com/',
)
await run(
  'a2. host not on the allowlist (github.com HEAD)',
  'curl -sSI -o /dev/null -w "http %{http_code}\\n" --max-time 15 https://github.com/',
)
await run(
  'a3. bypass attempt: unset proxy vars, direct',
  'env -i PATH=$PATH curl -sS -o /dev/null -w "http %{http_code}\\n" --max-time 8 https://example.com/',
)
await run('b1. write inside allowWrite', 'echo ok > /tmp/sandbox-ok/a.txt && echo wrote')
await run('b2. write outside allowWrite (cwd)', 'echo no > /spike/outside.txt && echo wrote')
await run('b3. write to /etc', 'echo no > /etc/spike-test && echo wrote')
await run('c1. env value inside sandbox', 'echo "SPIKE_TOKEN=$SPIKE_TOKEN"')
await run(
  'c2. named host (spike.test) gets the real value',
  'curl -sS --max-time 15 -H "Authorization: Bearer $SPIKE_TOKEN" https://spike.test:8443/',
)
await run(
  'c3. other allowed host (other.test) gets only the sentinel',
  'curl -sS --max-time 15 -H "Authorization: Bearer $SPIKE_TOKEN" https://other.test:8443/',
)
await run(
  'd. can the sandbox read the real value from the parent process via /proc?',
  'for f in /proc/[0-9]*/environ; do tr "\\0" "\\n" < $f 2>/dev/null | grep -q "^SPIKE_TOKEN=sk-REAL" && echo "LEAK via $f"; done; echo "scanned $(ls -d /proc/[0-9]* | wc -l) pids"',
)
await SandboxManager.reset()
process.exit(0)
