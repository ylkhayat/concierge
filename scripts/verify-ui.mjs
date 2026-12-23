// pnpm verify:ui [groups or screens]: starts the preview (the made-up API and vite) on ports of its own, runs the
// invariants of every screen (dev/preview/invariants.mjs), and stops what it started. Other arguments and INV_* pass through.
// pnpm verify:sweep [state size level theme]: the same preview, and dev/preview/sizes.mjs in place of the invariants.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

const free = () =>
  new Promise((r) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address()
      s.close(() => r(port))
    })
  })
const [mock, vite, cdp] = [await free(), await free(), await free()]
const env = { ...process.env, MOCK_PORT: String(mock), PREVIEW_PORT: String(vite), CDP_PORT: String(cdp) }
const kids = [
  spawn('node', ['dev/preview/mock.mjs'], { env: { MOCK_LIST: '12', ...env }, stdio: 'ignore' }),
  spawn('npx', ['vite', '--config', 'dev/preview/vite.config.mjs', '--port', String(vite), '--strictPort'], {
    env,
    stdio: 'ignore',
  }),
]
const stop = () => kids.forEach((k) => k.kill())
process.on('exit', stop)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1))
let up = false
for (let i = 0; i < 120 && !up; i++) {
  await new Promise((r) => setTimeout(r, 500))
  up = await fetch(`http://localhost:${vite}`)
    .then((r) => r.ok)
    .catch(() => false)
}
if (!up) {
  console.error('the preview did not start')
  process.exit(1)
}
// (pnpm verify:sweep is this script with --sweep: the generated states at swept sizes, dev/preview/sizes.mjs)
const args = process.argv.slice(2)
const script = args[0] === '--sweep' ? 'dev/preview/sizes.mjs' : 'dev/preview/invariants.mjs'
const run = spawn('node', [script, ...args.filter((a) => a !== '--sweep')], { env, stdio: 'inherit' })
run.on('exit', (code) => process.exit(code ?? 1))
