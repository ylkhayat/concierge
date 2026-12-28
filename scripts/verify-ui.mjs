// pnpm verify:ui [groups or screens]: starts the preview (the made-up API and vite) on ports of its own, runs the
// invariants of every screen (dev/preview/invariants.mjs), and stops what it started. Other arguments and INV_* pass through.
// pnpm verify:sweep [state size level theme]: the same preview, and dev/preview/sizes.mjs in place of the invariants.
import { spawn } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guard } from '../dev/preview/chrome.mjs'

// One run on a machine at a time: each starts a preview and a browser at five widths, and several at once (agents in
// their worktrees, a person in a terminal) made the machine swap until screens failed for want of time. A run waits
// for the one before it; the mark names its process, so one left by a run that died is taken over. Not on CI: each
// job has its own machine.
const MARK = join(tmpdir(), 'concierge-verify.lock')
const holder = () => {
  try {
    const pid = Number(readFileSync(MARK, 'utf8'))
    process.kill(pid, 0) // throws when no such process
    return pid
  } catch {
    return 0
  }
}
const take = () => {
  if (holder()) return false
  rmSync(MARK, { force: true })
  try {
    writeFileSync(MARK, String(process.pid), { flag: 'wx' })
    return true
  } catch {
    return false // another run took it between the two lines
  }
}
if (!process.env.CI) {
  for (let said = false; !take();) {
    if (!said) console.log(`waiting for the screen checks of process ${holder()} to end`)
    said = true
    await new Promise((r) => setTimeout(r, 5000))
  }
  process.on('exit', () => holder() === process.pid && rmSync(MARK, { force: true }))
}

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
  // vite as one process of ours, not under npx: stopping npx left the vite it had started running, with no parent
  spawn(
    'node',
    [
      'node_modules/vite/bin/vite.js',
      '--config',
      'dev/preview/vite.config.mjs',
      '--port',
      String(vite),
      '--strictPort',
    ],
    { env, stdio: 'ignore' },
  ),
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
// the checks end with this script however it ends, a kill included: left alone they went on driving a browser against
// a preview that was gone, outside the queue (dev/preview/chrome.mjs guard)
const run = guard(spawn('node', [script, ...args.filter((a) => a !== '--sweep')], { env, stdio: 'inherit' }))
kids.push(run)
run.on('exit', (code) => process.exit(code ?? 1))
