// Where each thing that happens is told, on the real app's parts: an entry in the Activity of the work it is about, a
// row of the Inbox, or both. What happens and leaves no trace is what this file is there to refuse.
import './test-port.ts'
import assert from 'node:assert/strict'
import { entriesOf } from '../shared/inbox.ts'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

process.env.GITHUB_TOKEN = 'none'
globalThis.fetch = () => Promise.reject(new Error('nothing is asked of GitHub here'))
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
const { afterSync, views } = await import('./app/core.ts')
const { buildTicketViews, execBoard, silent } = await import('./app/ticketBoard.ts')
const { ciChanges, wakeWatch } = await import('./app/alertsFeed.ts')
const { config } = await import('./config.ts')
const { transition } = await import('./lifecycle.ts')
const { bus, loadActivity } = await import('./runner.ts')
const { state } = await import('./store.ts')
const { ops } = await import('./actions.ts')
const { noticesOf } = await import('./notices.ts')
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
const { keepRuns } = await import('./run/records.ts')
keepRuns() // (each run has its record, as on a started server)
/** What the Inbox lists, from the lists as the pages have them. */
const listed = () => entriesOf(views(), buildTicketViews())
const row = (key: string) => {
  const e = listed().find((x) => x.key === key)
  return e && [e.group, e.why]
}
/** What a change tells outside the page. */
const toldBy = (change: () => void) => {
  const at = () => ({ entries: listed(), setup: [], runs: structuredClone(Object.values(state.runs ?? {})) })
  const was = at()
  change()
  return noticesOf(was, at()).map((n) => `${n.why}: ${n.title}`)
}
config.repos['o/r'] = '/nowhere'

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

test('a run that stopped responding makes its pull request, or its ticket, need you', () => {
  const since = '2026-01-10T12:00:00Z'
  config.repos['o/r'] = '/nowhere'
  pr(4, { job: { kind: 'revise', state: 'running', queuedAt: since } })
  execBoard.tickets = [{ id: 'AB-2', title: 'a ticket', state: 'In Progress', stateType: 'started', prs: [], labels: [], updatedAt: since } as never] // prettier-ignore
  state.execs.s1 = { id: 's1', ids: ['AB-2'], repo: 'o/r', state: 'queued', queuedAt: since, queue: [], outcomes: {}, summary: '' } as never // prettier-ignore
  transition('exec', 'AB-2', 's1', state.execs.s1, 'running', 'start') // (which tickets have a run is read again)
  const groups = () =>
    entriesOf(views().filter((p) => p.number === 4), buildTicketViews()).map((e) => [e.key, e.group]) // prettier-ignore
  assert.deepEqual(groups(), [['pr:o/r#4', 'Working'], ['ticket:AB-2', 'Working']]) // prettier-ignore
  silent.set('o/r#4', { key: 'o/r#4', since })
  silent.set('exec:s1', { key: 'exec:s1', since })
  assert.deepEqual(groups(), [['pr:o/r#4', 'Needs you'], ['ticket:AB-2', 'Needs you']]) // prettier-ignore
  silent.clear()
})

test('a page in front of you says so; back after half an hour, what happened is told until its line is closed', async () => {
  const { startSignals } = await import('./app/signals.ts')
  const { app } = await import('./app/works.ts')
  startSignals()
  const get = async () => (await (await app.request('/api/away')).json()) as { away?: { from: string; to?: string } }
  const post = (path: string) => app.request(`/api${path}`, { method: 'POST', body: '{}' })
  await post('/here')
  assert.equal((await get()).away, undefined)
  const from = new Date(Date.now() - 3 * 3600e3).toISOString()
  state.here = { at: from }
  assert.deepEqual((await get()).away, { from })
  await post('/here')
  assert.equal((await get()).away?.from, from)
  assert.ok((await get()).away?.to)
  await post('/away/read')
  assert.equal((await get()).away, undefined)
})

test('what you set aside is back when its run fails; one that ends well stays aside', async () => {
  state.aside = ['pr:acme/app#1', 'ticket:AC-1']
  bus.emit('finished', 'acme/app#1', { kind: 'reply', state: 'done' })
  assert.deepEqual(state.aside, ['pr:acme/app#1', 'ticket:AC-1'])
  bus.emit('finished', 'acme/app#1', { kind: 'reply', state: 'failed' })
  assert.deepEqual(state.aside, ['ticket:AC-1'])
  delete state.aside
})

test('the list of alerts of before is dropped; what it said of two states that differed is a condition', async () => {
  const { stateDifferences } = await import('./app/alertsFeed.ts')
  const { conditions } = await import('./conditions.ts')
  stateDifferences({
    'system:state-differed': {
      title: 'a and b held different states',
      updates: [{ text: 'kept as before-replace-1' }],
    },
    'pr:acme/app#1': { title: 'one', updates: [{ text: 'its run ended' }] },
  })
  assert.deepEqual(conditions().map((c) => [c.id, c.title, c.text]), [['state-differed', 'a and b held different states', 'kept as before-replace-1']]) // prettier-ignore
})

test('a Publish that failed is on its row and is told, though its fixes still wait; another tool that failed is not told as one', () => {
  pr(5)
  state.fixes = { ...state.fixes, f5: { id: 'f5', pr: 'o/r#5', state: 'pending', at: '2026-01-10T12:00:00Z', files: [], patch: '' } as never } // prettier-ignore
  assert.deepEqual(row('pr:o/r#5'), ['Ready to publish', 'Ready to publish · 1 fix'])
  const op = (action: string) => ops.set('o/r#5', { action, label: 'x', state: 'failed', at: '2026-01-10T12:01:00Z' } as never) // prettier-ignore
  assert.deepEqual(toldBy(() => op('smart-rebase')), []) // prettier-ignore
  assert.deepEqual(row('pr:o/r#5'), ['Ready to publish', 'Ready to publish · a tool run on it failed'])
  assert.deepEqual(toldBy(() => op('publish')), ['failed: #5: Publish failed']) // prettier-ignore
  assert.deepEqual(row('pr:o/r#5'), ['Ready to publish', 'Ready to publish · the last try failed'])
  ops.delete('o/r#5')
})

/** A ticket with one run that ended this way, as a restart or a failure leaves it. */
const ran = (id: string, state0: string, more: object = {}) => {
  const run = `run-${id}`
  execBoard.tickets = [{ id, title: 'a ticket', state: 'In Progress', stateType: 'started', prs: [], labels: [], updatedAt: '2026-01-10T12:00:00Z', ...more } as never] // prettier-ignore
  state.execs[run] = { id: run, ids: [id], repo: 'o/r', state: 'running', queuedAt: '2026-01-10T12:00:00Z', startedAt: '2026-01-10T12:00:00Z', queue: [], outcomes: {}, summary: '' } as never // prettier-ignore
  return () => transition('exec', id, run, state.execs[run], state0 as never, 'test')
}
const { audit } = await import('./audit.ts')
const { auditFacts } = await import('./app/selfCheck.ts')
/** The runs in trouble the self-check finds listed nowhere, and those it looked at. */
const unseen = async () => {
  await wait(520) // (the tickets' views are kept half a second)
  const f = auditFacts()
  return { looked: f.trouble!.map((t) => t.work), found: audit(f).filter((x) => x.rule === 'unseen-trouble').map((x) => x.key) } // prettier-ignore
}

test('a ticket’s run that was cut for good is under Needs you, is told, and the self-check looks at it', async () => {
  const ends = ran('AB-3', 'interrupted')
  assert.deepEqual(toldBy(ends), ['waits: AB-3: Interrupted'])
  assert.deepEqual(row('ticket:AB-3'), ['Needs you', 'Interrupted'])
  assert.ok((await unseen()).looked.includes('AB-3'))
  assert.deepEqual((await unseen()).found, [])
})

test('a stack’s pass that failed, or was cut, is on the stack’s row, is told whoever asked for it, and brings the stack back', async () => {
  const stack = [6, 7].map((number) => ({ repo: 'o/r', number, title: 'one', author: 'me' }))
  for (const number of [6, 7]) pr(number, { stack })
  const id = 'STACK-r-6'
  const passes = (run: string, queuedAt: string, how: string) => {
    state.execs[run] = { id: run, ids: [id], role: 'stack', repo: 'o/r', state: 'queued', queuedAt, queue: [], outcomes: {}, summary: '', said: 'Concierge: comments still without a reply' } as never // prettier-ignore
    transition('exec', id, run, state.execs[run], 'running', 'test') // (its record is opened as it starts)
    return () => {
      state.execs[run].error = 'the provider is down'
      transition('exec', id, run, state.execs[run], how as never, 'test')
    }
  }
  const fails = passes('s6', '2026-01-10T12:00:00Z', 'failed')
  await wait(520) // (the latest pass of each stack is kept half a second)
  assert.deepEqual(toldBy(fails), ['failed: #6: Drive stack failed'])
  assert.deepEqual(row('pr:o/r#6'), ['Failing', 'Failed'])
  assert.deepEqual(row('pr:o/r#7'), ['Failing', 'Failed'])
  assert.ok((await unseen()).looked.includes('#6'))
  assert.deepEqual((await unseen()).found, [])
  state.aside = ['stack:o/r#6', 'pr:o/r#7', 'pr:o/r#1']
  bus.emit('exec-finished', state.execs.s6)
  assert.deepEqual(state.aside, ['pr:o/r#1'])
  delete state.aside
  const cut = passes('s7', '2026-01-10T13:00:00Z', 'interrupted')
  await wait(520)
  cut()
  assert.deepEqual(row('pr:o/r#6'), ['Needs you', 'Interrupted'])
})

test('a run that failed on a ticket in review is under Failing; one whose pull request was merged since is not', async () => {
  const reviewed = (id: string, more: object) => {
    const link = { repo: 'o/r', number: 8, url: '', ...more }
    ran(id, 'failed', { state: 'In Review', prs: [link] })()
  }
  reviewed('AB-4', { state: 'OPEN' })
  assert.deepEqual(row('ticket:AB-4'), ['Failing', 'Failed'])
  assert.ok((await unseen()).looked.includes('AB-4'))
  assert.deepEqual((await unseen()).found, [])
  reviewed('AB-5', { state: 'MERGED', merged: true })
  assert.notEqual(row('ticket:AB-5')?.[0], 'Failing')
  assert.deepEqual((await unseen()).found, [])
})

test('snoozed work is back too when its run fails; a run gone silent brings back its own work only, once', () => {
  const at = '2026-01-10T12:00:00Z',
    until = '2099-01-01T00:00:00Z'
  state.snoozed = { 'pr:o/r#1': { at, until }, 'stack:o/r#6': { at, until }, 'ticket:AB-1': { at, until } }
  bus.emit('finished', 'o/r#1', { kind: 'reply', state: 'failed' })
  bus.emit('exec-finished', state.execs.s6)
  assert.deepEqual(Object.keys(state.snoozed), ['ticket:AB-1'])
  delete state.snoozed
  const quiet = (key: string) => {
    silent.set(key, { key, since: at })
    bus.emit('silent')
  }
  state.aside = ['pr:o/r#1', 'pr:o/r#2']
  quiet('o/r#1')
  assert.deepEqual(state.aside, ['pr:o/r#2'])
  state.aside = ['pr:o/r#1', 'pr:o/r#2'] // (you put it aside again, silent as it is)
  quiet('o/r#3')
  assert.deepEqual(state.aside, ['pr:o/r#1', 'pr:o/r#2'])
  silent.clear()
  delete state.aside
})
