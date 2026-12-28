// A pass over every pull request reads each of them once (onePass.ts), and finds what reading it anew each time finds.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ticket } from './linear.ts'
import type { Pr } from './store.ts'

process.env.GITHUB_TOKEN = 'none'
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
const { replanTick } = await import('./app/drivers.ts')
const { onePass, perPass } = await import('./onePass.ts')
const { execBoard } = await import('./app/ticketBoard.ts')
const { workEdges, workOfMember } = await import('./app/works.ts')
const { state } = await import('./store.ts')
server.close()

// 40 open PRs of yours in stacks of four, each with a ticket of its own and one that every fourth shares; and closed ones
const N = 40
const read = { bodies: 0 }
const ref = (n: number) => ({
  repo: 'o/r',
  number: n,
  title: `t${n}`,
  head: `h${n}`,
  base: n % 4 ? `h${n - 1}` : 'main',
})
const AT = '2026-01-01T00:00:00Z'
execBoard.tickets = Array.from(
  { length: N + 10 },
  (_, i) =>
    ({
      id: `AB-${i}`,
      title: `t${i}`,
      url: '',
      description: '',
      state: 'In Progress',
      stateType: 'started',
      priority: 2,
      labels: [],
      team: 'AB',
      branch: '',
      updatedAt: AT,
      createdAt: AT,
      prs: [],
    }) as unknown as Ticket,
)
for (let i = 0; i < N + 10; i++) {
  const from = i - (i % 4)
  const p = {
    ...ref(i),
    id: `o/r#${i}`,
    title: `AB-${i} do it`,
    mine: true,
    closed: i >= N,
    headSha: `sha${i}`,
    threads: [],
    stack: [0, 1, 2, 3].map((k) => ref(from + k)),
    job: {
      kind: 'revise',
      state: 'done',
      endedAt: AT,
      next: { steps: [], decisions: [], actions: [], for: 'x', costUsd: 0 },
    },
  }
  Object.defineProperty(p, 'body', { enumerable: true, get: () => (read.bodies++, `Fixes AB-${40 + (i % 4)}`) })
  state.prs[`o/r#${i}`] = p as unknown as Pr
}
Object.assign(state, { works: {}, workOf: {} }) // (startWorks)
const members = [...Object.keys(state.prs).map((id) => `pr:${id}`), ...execBoard.tickets.map((t) => `ticket:${t.id}`)]

test('the re-plan tick reads what each pull request names once, and once more for each offer it checks', async () => {
  read.bodies = 0
  await replanTick() // the first one only notes the facts
  assert.equal(Object.keys(state.replans ?? {}).length, N) // each PR drives itself
  assert.ok(read.bodies <= N + 10, `${read.bodies} reads of ${N + 10} PRs' bodies`)
  read.bodies = 0
  await replanTick()
  assert.ok(read.bodies > N + 10, 'no offer was read')
  assert.ok(read.bodies <= (N + 10) * (N + 1), `${read.bodies} reads of ${N + 10} PRs' bodies, for ${N} offers`)
})

test('in a pass, each member has the links and the fellow members it has outside of one', () => {
  const links = () => members.map((k) => [k, workEdges(k)])
  const works = () => members.map((k) => [k, workOfMember(k).members])
  const [linked, worked] = [links(), works()]
  assert.ok(workEdges('ticket:AB-41').length === N / 4)
  assert.deepEqual(onePass(links), linked)
  assert.deepEqual(onePass(works), worked)
})

test('what a pass kept is gone when it returns, throws, or is waited for', async () => {
  let made = 0
  const make = () => perPass('n', '', () => ++made)
  assert.equal(
    onePass(() => make() + onePass(make)), // one inside another is the same pass
    2,
  )
  assert.equal(make(), 2)
  assert.throws(() =>
    onePass(() => {
      make()
      throw new Error('x')
    }),
  )
  assert.equal(make(), 4)
  await onePass(async () => {
    assert.equal(make(), 5)
    await null
    assert.equal(make(), 6)
  })
})
