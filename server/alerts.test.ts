import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-alerts-'))
const { alert, alerts, seeAlerts } = await import('./alerts.ts')

test('one alert per item holds its updates; a repeat is one update; seen marks it', () => {
  const pr = { kind: 'pr' as const, id: 'o/r#1', label: '#1', title: 'Fix' }
  alert(pr, 'Review started')
  alert(pr, 'Review finished', 'ok')
  alert(pr, 'Review finished', 'ok')
  alert({ kind: 'ticket', id: 'AI-1', label: 'AI-1', title: 'T' }, 'Exec failed', 'warn')
  const a = alerts().find((x) => x.key === 'pr:o/r#1')!
  assert.deepEqual(
    a.updates.map((u) => u.text),
    ['Review started', 'Review finished'],
  )
  assert.equal(alerts().length, 2)
  seeAlerts(['pr:o/r#1'])
  assert.ok(alerts().find((x) => x.key === 'pr:o/r#1')!.seen)
  assert.ok(!alerts().find((x) => x.key === 'ticket:AI-1')!.seen)
})

test('a structured update keeps its source, action and detail beside the sentence an old page reads', async () => {
  const { alertAs } = await import('./alerts.ts')
  const t = { kind: 'pr' as const, id: 'o/r#2', label: '#2', title: 'Two' }
  alertAs(t, {
    action: 'review-posted',
    tone: 'info',
    source: { kind: 'person', name: 'lee', avatar: 'https://a/b.png' },
    detail: 'asked for changes',
  })
  alertAs(t, {
    action: 'asks-you',
    tone: 'you',
    needs: true,
    source: { kind: 'agent', name: 'Review' },
    detail: 'keep the paused seat?',
  })
  const u = alerts().find((x) => x.key === 'pr:o/r#2')!.updates
  assert.deepEqual(
    u.map((x) => x.text),
    ['lee asked for changes', 'Review asks you: keep the paused seat?'],
  )
  assert.equal(u[0].source?.avatar, 'https://a/b.png')
  assert.equal(u[1].needs, true)
  assert.equal(u[0].needs, undefined)
  alert(t, 'plain old words') // an update without them is still fine
  assert.equal(
    alerts()
      .find((x) => x.key === 'pr:o/r#2')!
      .updates.at(-1)!.action,
    undefined,
  )
})

test('what each event says: the action to sentence map, the sync words, jobs and watches ending, CI turning', async () => {
  const { ACTIONS, sentence, outsideAction, watchEndOf, ciChange, gistOf, isAction } =
    await import('../shared/alerts.ts')
  assert.equal(sentence('review-requested', { kind: 'person', name: 'lee' }), 'lee asked for your review')
  assert.equal(sentence('run-finished', { kind: 'agent', name: 'Ship' }), 'Ship finished')
  assert.equal(sentence('run-failed', { kind: 'agent', name: 'Revise' }, 'tool refused'), 'Revise failed: tool refused')
  assert.equal(sentence('machine-online', { kind: 'machine', name: 'mini' }), 'mini is online again and takes runs')
  assert.equal(sentence('ci-red'), 'CI turned red')
  for (const a of Object.keys(ACTIONS))
    assert.ok(sentence(a as never, { kind: 'person', name: 'x' }, 'yyyy').length > 3, a)
  assert.ok(isAction('job-failed') && !isAction('nope'))
  assert.equal(ACTIONS['run-started'].notifies, false) // starting is not an end
  assert.deepEqual(outsideAction('approved', 'lee'), { action: 'review-posted', detail: 'approved' })
  assert.deepEqual(outsideAction('left 2 new comments waiting on you'), { action: 'comment', detail: '2 new comments' })
  assert.equal(outsideAction('pushed abc1234').action, 'pushed')
  assert.equal(outsideAction('merged or closed the PR').action, 'closed')
  assert.equal(outsideAction('src/a.ts:4: “why?”').action, 'comment')
  // a job ending, in each way; a watch holding or running out
  const job = { job: { cmd: 'pnpm test:e2e --shard 1/4' }, then: 'rerun the failed jobs' }
  assert.deepEqual(watchEndOf(job, true, 'exit code 0'), {
    action: 'job-finished',
    tone: 'ok',
    source: { kind: 'job', name: 'pnpm test:e2e --shard' },
    detail: 'rerun the failed jobs',
  })
  assert.deepEqual(watchEndOf(job, false, 'exit code 1'), {
    action: 'job-failed',
    tone: 'warn',
    source: { kind: 'job', name: 'pnpm test:e2e --shard' },
    detail: 'exit code 1',
  })
  assert.equal(watchEndOf({ then: 'merge it' }, true, '').action, 'watch-fired')
  assert.equal(watchEndOf({ then: 'merge it' }, false, 'never held').action, 'watch-failed')
  assert.equal(ciChange(undefined, 'failure'), undefined) // the first sight records only
  assert.equal(ciChange('success', 'failure'), 'ci-red')
  assert.equal(ciChange('failure', 'success'), 'ci-green')
  assert.equal(ciChange('failure', 'failure'), undefined)
  assert.equal(ciChange('failure', 'other'), undefined)
  assert.equal(gistOf('First clause here. And a second.'), 'First clause here')
  assert.ok(gistOf('x'.repeat(100) + ' tail', 20)!.length <= 20)
})

test('the disk the state is on: said once when little is left, kept while it stays near the line, resolved when there is room again', async () => {
  const { storageAlert } = await import('./alerts.ts')
  const GB = 1024 ** 3
  const storage = () => alerts().find((x) => x.key === 'system:storage')
  storageAlert(200 * GB)
  storageAlert(undefined) // it could not be read: nothing is said
  assert.equal(storage(), undefined)
  storageAlert(9 * GB)
  assert.equal(storage()!.updates.at(-1)!.tone, 'warn')
  assert.match(storage()!.updates.at(-1)!.text, /^Under 10 GB left on the disk of /)
  assert.ok(!storage()!.seen)
  storageAlert(8 * GB) // less still: the same alert
  storageAlert(11 * GB) // just over the line: not resolved yet, or it would be raised again a minute later
  storageAlert(undefined)
  assert.equal(storage()!.updates.length, 1)
  storageAlert(12 * GB)
  assert.deepEqual(
    storage()!.updates.map((u) => u.tone),
    ['warn', 'ok'],
  )
  assert.ok(storage()!.seen)
  storageAlert(11 * GB) // and from there, that is room enough
  assert.equal(storage()!.updates.length, 2)
})
