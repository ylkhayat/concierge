// The answer to a question of the Board's Domain page, on the real app (server/app/handoff.ts): it starts the pull
// request's agent, so it has the guards of every other act that does, and it does it once.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-notes-routes-'))
process.env.CONCIERGE_PORT = '0'
const { state } = await import('./store.ts')
state.settings.dailyBudgetUsd = 0 // (today's budget is reached: what is queued here never starts)
await import('./app/core.ts')
const { server } = await import('./app/align.ts')
const { app } = await import('./app/works.ts')
const { heldTarget, recentSends, SENDS } = await import('./app/scopeView.ts')
const { fleet } = await import('./fleet.ts')
const { startHandoff } = await import('./app/handoff.ts')
startHandoff()
server.close() // (asked through `app`: nothing needs it, and it would keep the process alive)

const at = new Date().toISOString()
const pr = (n: number, mine: boolean) => {
  state.prs[`acme/app#${n}`] = {
    id: `acme/app#${n}`,
    repo: 'acme/app',
    number: n,
    title: 'Exports',
    url: `https://example.com/${n}`,
    head: 'b1',
    base: 'main',
    headSha: 'a',
    mine,
    job: { kind: 'revise', state: 'done', sessionId: 's', headSha: 'a', queuedAt: at },
  } as never
}
Object.assign(state, { works: {}, workOf: {} })
const q = { box: 'domain/questions/who-approves', title: 'Who approves?', text: 'The owner does.' }
const post = async (path: string, body: unknown) => {
  const r = await app.request(`/api/prs/${encodeURIComponent('acme/app#')}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return [r.status, (await r.json()) as Record<string, unknown>] as const
}
const notes = (n: number) => Object.values(state.notes ?? {}).filter((x) => x.pr === `acme/app#${n}`)
const queued = (n: number) => state.prs[`acme/app#${n}`].job!.queuedAt

test('an answer is kept as the note of its question and sent to the agent, once however often it comes', async () => {
  pr(1, true)
  const [ok, r] = await post('1/notes/answer', q)
  assert.deepEqual([ok, r.ok, r.sent], [200, true, 'started'])
  assert.equal(notes(1).length, 1)
  assert.deepEqual([notes(1)[0].title, notes(1)[0].text, !!notes(1)[0].sentAt], [q.title, q.text, true])
  // the same answer from another tab, a while later: the guard on one click sent twice has forgotten it
  const first = queued(1)
  recentSends.clear()
  state.prs['acme/app#1'].job!.state = 'done'
  const [again, r2] = await post('1/notes/answer', q)
  assert.deepEqual([again, r2.ok, r2.already, r2.id], [200, true, true, r.id])
  assert.deepEqual([notes(1).length, queued(1), state.prs['acme/app#1'].job!.state], [1, first, 'done'])
  // another answer to it, or the same words to another question, is its own
  assert.equal((await post('1/notes/answer', { ...q, text: 'The owner, or an admin.' }))[1].already, undefined)
  assert.equal((await post('1/notes/answer', { ...q, box: 'domain/questions/b', title: 'B?' }))[1].already, undefined)
  assert.equal(notes(1).length, 3)
})
test('an answer that says nothing, and one on someone else’s pull request, start nothing', async () => {
  pr(2, true)
  pr(3, false)
  assert.equal((await post('2/notes/answer', { ...q, text: '  ' }))[0], 400)
  assert.equal((await post('3/notes/answer', q))[0], 400)
  assert.deepEqual([notes(2).length, notes(3).length], [0, 0])
  // (there it is a note, and only that)
  assert.equal((await post('3/notes', q))[0], 200)
  assert.deepEqual([notes(3).length, notes(3)[0].sentAt, state.prs['acme/app#3'].job!.state], [1, undefined, 'done'])
})
test('an answer has the guards of a send: one click sent twice, and an application no machine can work on', async () => {
  const path = `/api/prs/${encodeURIComponent('acme/app#1')}/notes/answer`
  assert.ok(SENDS.test(path))
  const to = (p: string) => heldTarget({ req: { path: p, json: async () => ({}) as never } })
  fleet.machine = 'here'
  assert.match((await to(path)) ?? '', /machine|online|checkout|checked out/)
  assert.equal(await to(path.replace('/answer', '')), undefined) // (a note only saved stays open)
  delete fleet.machine
})
