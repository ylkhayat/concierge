// A pass over every pull request reads each of them once (onePass.ts), and finds what reading it anew each time finds.
import './test-port.ts'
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
const { baseViews, feedbackOf, views } = await import('./app/core.ts')
const { driveOf } = await import('./app/handoff.ts')
const { treeChain } = await import('./app/selfCheck.ts')
const { pendingFor } = await import('./worktree/fixes.ts')
const { draftsFor } = await import('./replies.ts')
const { workEdges, workOfMember } = await import('./app/works.ts')
const { state } = await import('./store.ts')
server.close()

// 40 open PRs of yours in stacks of four, each with a ticket of its own and one that every fourth shares; and closed ones
const N = 40
const read = { bodies: 0, closed: 0, ledgers: 0 }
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
  Object.defineProperty(p, 'closed', { enumerable: true, get: () => (read.closed++, i >= N) })
  state.prs[`o/r#${i}`] = p as unknown as Pr
}
for (let i = 0; i < 200; i++) {
  const of = (o: object) => Object.defineProperty(o, 'pr', { get: () => (read.ledgers++, `o/r#${i % N}`) }) as never
  const at = new Date(Date.parse(AT) - (i % 7) * 1000).toISOString() // not in the order they are kept in
  ;(state.replies ??= {})[`r${i}`] = of({ id: `r${i}`, at, comment: i, body: 'x', state: i % 3 ? 'draft' : 'posted' })
  ;(state.fixes ??= {})[`f${i}`] = of({ id: `f${i}`, at, head: 'h', commits: [], state: i % 2 ? 'landed' : 'pending' })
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

test('the list of pull requests reads each stack, reply and fix a few times in all, not once for each pull request', () => {
  baseViews()
  for (const list of [baseViews, views]) {
    Object.assign(read, { closed: 0, ledgers: 0 })
    assert.equal(list().length, N)
    assert.ok(read.ledgers <= 400 * 6, `${read.ledgers} reads of 400 replies and fixes`)
    assert.ok(read.closed <= (N + 10) * 20, `${read.closed} reads of ${N + 10} PRs`)
  }
})

test('in a pass, a pull request has the stack, replies and fixes it has outside of one', () => {
  const all = () =>
    Object.values(state.prs).map((p) => [
      treeChain(p),
      driveOf(`STACK-r-${p.number}`),
      draftsFor(state.replies, p.id).map((r) => r.id),
      pendingFor(state.fixes, p.id).map((f) => f.id),
      feedbackOf(p.id),
    ])
  const [stack, , drafts, fixes] = all()[1] as [{ number: number }[], unknown, string[], string[]]
  assert.deepEqual(
    stack.map((x) => x.number),
    [0, 1, 2, 3],
  )
  assert.ok(drafts.length > 1 && fixes.length === 0)
  assert.deepEqual(onePass(all), all())
})

test('a pull request says how many fixes and replies are held for Publish, and nothing when none are', () => {
  const p = Object.values(state.prs)[1]
  const drafts = draftsFor(state.replies, p.id).length
  assert.deepEqual(feedbackOf(p.id).held, { fixes: 0, replies: drafts })
  state.fixes = {
    a: {
      id: 'a',
      pr: p.id,
      state: 'pending',
      commits: ['1', '2'],
      subjects: ['One', 'Two'],
      at: '2026-12-01T10:00:00Z',
    },
    b: { id: 'b', pr: p.id, state: 'landed', commits: ['3'], subjects: ['Three'], at: '2026-12-01T10:00:00Z' },
  } as never
  assert.deepEqual(feedbackOf(p.id).held, { fixes: 2, replies: drafts })
  assert.equal(feedbackOf('no/such#1').held, undefined)
  state.fixes = {}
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
