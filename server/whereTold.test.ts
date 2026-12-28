// Where each thing that happens is told, on the real app's parts: an entry in the Activity of the work it is about, a
// row of the Inbox, or both. What happens and leaves no trace is what this file is there to refuse.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

process.env.GITHUB_TOKEN = 'none'
globalThis.fetch = () => Promise.reject(new Error('nothing is asked of GitHub here'))
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
const { afterSync } = await import('./app/core.ts')
const { ciChanges, wakeWatch } = await import('./app/alertsFeed.ts')
const { loadActivity } = await import('./runner.ts')
const { state } = await import('./store.ts')
server.close()
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref())

const said = async (key: string) => {
  await wait(50) // (a line goes to its file a moment after it is said)
  return (await loadActivity(key)).filter((a) => a.kind === 'event').map((a) => a.text)
}
const pr = (number: number, more: object = {}) =>
  (state.prs[`o/r#${number}`] = {
    id: `o/r#${number}`,
    repo: 'o/r',
    number,
    title: 'one',
    head: 'h',
    base: 'main',
    headSha: 's',
    mine: true,
    author: { login: 'me' },
    ...more,
  } as never)
state.seeded = true

test('CI that turns red, then green, on a pull request of yours is in its Activity', async () => {
  const p = pr(1) as { ci?: object }
  ciChanges() // (the first sight only records)
  p.ci = { sha: 's', state: 'failure', failing: ['unit', 'lint'] }
  ciChanges()
  assert.deepEqual(await said('o/r#1'), ['CI failed: unit, lint'])
  p.ci = { sha: 's', state: 'success' }
  ciChanges()
  ciChanges()
  assert.deepEqual(await said('o/r#1'), ['CI failed: unit, lint', 'CI is green'])
})

test('a pull request of yours that was merged, or closed, says so in its Activity', async () => {
  pr(2, { closed: true, merged: true, closedAt: '2026-01-02T10:00:00Z' })
  pr(3, { closed: true, merged: false })
  afterSync([], new Set(['o/r#2', 'o/r#3']))
  assert.deepEqual(await said('o/r#2'), ['Merged into main'])
  assert.deepEqual(await said('o/r#3'), ['Closed without being merged'])
})

test('the end of a watch of a ticket’s run is in its Activity, as a pull request’s is', async () => {
  state.execs.w1 = {
    id: 'w1',
    ids: ['AB-1'],
    repo: 'o/r',
    state: 'done',
    queuedAt: '',
    queue: [],
    summary: '',
  } as never
  const w = { id: 'w', key: 'exec:w1', check: 'gh run watch', then: 'read the results', at: '', until: '' }
  await wakeWatch(w as never, true).catch(() => undefined) // (no agent to wake here)
  assert.deepEqual(await said('exec:w1'), ['The watch held: read the results'])
})
