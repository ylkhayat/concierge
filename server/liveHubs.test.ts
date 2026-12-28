// The live lists (app/stream.ts prsHub, app/ticketBoard.ts execHub) are built for the pages that show them: with none
// open a change builds nothing, and a page that comes back is given what changed while it was away.
import './test-port.ts'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { after, test } from 'node:test'
import type { Ticket } from './linear.ts'
import type { Pr } from './store.ts'

process.env.GITHUB_TOKEN = 'none'
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
const { log, prsHub } = await import('./app/stream.ts')
const { execBoard, execHub } = await import('./app/ticketBoard.ts')
const { bus } = await import('./runner.ts')
const { state } = await import('./store.ts')
server.close()
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref())

const pr = { id: 'o/r#1', repo: 'o/r', number: 1, title: 'one', head: 'h', base: 'main', headSha: 's' }
state.prs['o/r#1'] = pr as unknown as Pr
const ticket = {
  id: 'AB-1',
  title: 'a ticket',
  url: '',
  description: '',
  state: 'In Progress',
  stateType: 'started',
  priority: 2,
  labels: [],
  team: 'AB',
  branch: '',
  updatedAt: '',
  createdAt: '',
  prs: [],
}
execBoard.tickets = [ticket as unknown as Ticket]

const said: string[] = []
const page = (_event: string, data: string) => void said.push(data)
const board = (data: string) => void said.push(data)
const changed = async () => {
  bus.emit('change')
  bus.emit('exec')
  await wait(1300) // longer than either waits for a burst to end
}

test('with no page open a change builds no list; one that comes back is given what it missed', async () => {
  const none = log.last()
  await changed()
  assert.equal(log.last(), none)

  assert.equal(prsHub.join(page)[0].title, 'one')
  assert.equal(execHub.join(board).tickets.length, 1)
  pr.title = 'two'
  ticket.title = 'renamed'
  await changed()
  assert.equal(said.length, 2, 'an open page is sent each change')
  const last = log.last()

  prsHub.leave(page)
  execHub.leave(board)
  pr.title = 'three'
  ticket.title = 'renamed again'
  await changed()
  assert.equal(log.last(), last)

  assert.equal(prsHub.join(page)[0].title, 'three')
  assert.equal(execHub.join(board).tickets[0].title, 'renamed again')
  const missed = log.since(last)
  assert.ok(missed.kind === 'replay')
  assert.deepEqual(
    missed.events.map((e) => [e.event, (JSON.parse(e.data) as { set: { title: string }[] }).set.map((x) => x.title)]),
    [
      ['prs-patch', ['three']],
      ['exec-patch', ['renamed again']],
    ],
  )
})
