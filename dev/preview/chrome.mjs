// The preview scripts' headless Chrome, closed however the script ends. launch() takes what spawn() takes.
// A script that threw, or was stopped by a signal or a timeout, used to leave its Chrome running for days: each one
// holds memory, and enough of them bring the machine to a halt. Here the script's exit kills it, and a small watcher
// outside the script kills it when the script itself was killed outright (SIGKILL), then removes its profile folder.
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'

const live = new Set()
const reap = () => {
  for (const k of live)
    try {
      k.kill('SIGKILL')
    } catch {
      /* gone */
    }
}
process.on('exit', reap) // a normal end, process.exit(), and an error nothing caught
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(s, () => {
    reap()
    process.exit(1)
  })

// guard(child, dir): this child dies with the script; dir (a temporary folder of its own) is removed after it
export function guard(child, dir) {
  if (!child.pid) return child
  live.add(child)
  child.once('exit', () => live.delete(child))
  const own = dir && dir.startsWith(tmpdir()) && dir.length > tmpdir().length + 1 ? dir : ''
  spawn(
    '/bin/sh',
    [
      '-c',
      'while kill -0 "$0" 2>/dev/null; do sleep 2; done; kill -9 "$1" 2>/dev/null; sleep 1; [ -n "$2" ] && rm -rf "$2"',
      String(process.pid),
      String(child.pid),
      own,
    ],
    { detached: true, stdio: 'ignore' },
  ).unref()
  return child
}

export function launch(cmd, args = [], opts = {}) {
  const dir = args.find((a) => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
  return guard(spawn(cmd, args, opts), dir)
}
