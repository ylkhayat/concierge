// One machine for replica.test.ts, in its own process: its own state folder (XDG_STATE_HOME), its own fleet (the
// holder is HOLDER), its worker on DECK_WORKER_PORT. The holder changes its state when told on stdin, and
// keeps a copy of it when asked; every machine prints its replica status, its PRs and its alerts whenever asked.
if (process.env.WHOLE_SECONDS) {
  // a disk that keeps whole seconds (a folder mounted into a container): the rest of a time given to a file is dropped
  const { syncBuiltinESMExports } = await import('node:module')
  const fsp = (await import('node:fs/promises')).default
  const utimes = fsp.utimes
  Object.assign(fsp, {
    utimes: (path: string, atime: Date, mtime: Date) => utimes(path, atime, Math.floor(mtime.getTime() / 1000)),
  })
  syncBuiltinESMExports()
}
const { serve } = await import('../machines.ts')
const { replicaExtras, replicaStatus } = await import('../replica.ts')
const { patchOf, state, save, saveNow, snapshotNow, heldOnCopy } = await import('../store.ts')
serve(
  () => 1,
  async () => ({ cpu: 0, mb: 0 }),
  replicaExtras,
  () => [],
)
// asked to stop: it does, as the server does (app/align.ts). With no listener of its own the signal can be lost: execa
// listens for it while a command runs, and one that comes as the command ends finds nobody
process.on('SIGTERM', () => process.exit(0))
process.stdin.setEncoding('utf8')
let buf = ''
process.stdin.on('data', (c: string) => {
  buf += c
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    const m = JSON.parse(line) as { op: string; key?: string; value?: unknown; map?: 'prs' | 'fixes' }
    if (m.op === 'set') {
      ;((state[m.map ?? 'prs'] ??= {}) as Record<string, unknown>)[m.key!] = m.value
      saveNow()
    }
    if (m.op === 'del') {
      delete (state.prs as Record<string, unknown>)[m.key!]
      saveNow()
    }
    if (m.op === 'copy') void snapshotNow().then((copy) => process.stdout.write(JSON.stringify({ copy }) + '\n'))
    if (m.op === 'status')
      process.stdout.write(
        JSON.stringify({
          status: replicaStatus(),
          prs: state.prs,
          patches: Object.fromEntries(Object.values(state.fixes ?? {}).map((f) => [f.id, patchOf(f)])),
          held: heldOnCopy(),
          alerts: Object.values(state.alerts ?? {}).flatMap((a) => a.updates.map((u) => u.text)),
        }) + '\n',
      )
  }
})
void save
process.stdout.write(JSON.stringify({ ready: true }) + '\n')
