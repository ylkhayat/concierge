// What the log says when something held the server's one thread: which job it was, by name.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

process.env.GITHUB_TOKEN = 'none'
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
const { driveTick } = await import('./app/drive.ts')
const { replanTick } = await import('./app/drivers.ts')
const { applyRemote, db, keepBeforeReplace, slow, snapshotNow } = await import('./store.ts')
server.close()

/** What the log said while `run` went. */
async function said(run: () => unknown): Promise<string[]> {
  const lines: string[] = []
  const warn = mock.method(console, 'warn', (line: unknown) => lines.push(String(line)))
  try {
    await run()
  } finally {
    warn.mock.restore()
  }
  return lines.filter((l) => l.startsWith('slow: '))
}
/** `run`, on a clock that says every job took 200ms or more. */
const onASlowClock = (run: () => unknown) =>
  said(async () => {
    const from = performance.now()
    let n = 0
    const now = mock.method(performance, 'now', () => from + 200 * ++n)
    try {
      await run()
    } finally {
      now.mock.restore()
    }
  })

for (const [name, run] of [
  ['daily copy of the state', () => snapshotNow()],
  ['copy of the state before it is replaced', keepBeforeReplace],
  ["another machine's whole state, taken", () => applyRemote([], db.all())],
  ['drive tick', driveTick],
  ['re-plan tick', () => replanTick()],
] as [string, () => unknown][])
  test(`a slow run is in the log by its name: ${name}`, async () => {
    const lines = await onASlowClock(run)
    assert.ok(
      lines.some((l) => l.startsWith(`slow: ${name} took `)),
      lines.join('\n'),
    )
  })

test('a blocked thread is said with the longest job timed meanwhile', async () => {
  await wait(1100) // past the look at the thread that is due
  const lines = await said(async () => {
    const hold = (what: string, ms: number) => {
      const t = performance.now()
      while (performance.now() - t < ms);
      slow(what, t)
    }
    hold('a long job', 1800)
    hold('a short job', 5)
    await wait(1100)
  })
  const blocked = lines.filter((l) => l.includes('server thread blocked'))
  assert.match(blocked[0] ?? '', /blocked ~\d+ms \(longest timed job: a long job, \d{4,}ms\)/)
})
