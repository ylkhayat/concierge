// A page opened with ?mock=states: lists that hold every state of a piece of work once (shared/workState.ts), so the
// marks, the words and the headings are seen side by side. Pull requests #901 up (yours, then to review) and tickets
// ST-1 up. screens.test.ts reads them with the app's own rules and fails when a state is on none.
import { listPrs, listTickets, mockRun } from './lists.mjs'

const now = Date.now()
const ago = (min) => new Date(now - min * 60e3).toISOString()
const flow = (state, why, more = {}) => ({ state, step: 3, why, also: [], ...more })
const run = (state, kind = 'revise') => ({
  kind,
  state,
  sessionId: 's',
  headSha: 'x',
  queuedAt: ago(4),
  startedAt: ago(3),
})

const MINE = [
  [
    'Hold the seat price while a member is paused',
    {
      status: 'to-publish',
      fixWaiting: true,
      held: { fixes: 2, replies: 3 },
      reviewers: ['dev2'],
      flow: flow('fixed', 'The fixes are committed; they wait for Publish.', { next: 'publish' }),
    },
  ],
  [
    'Read the paused date from the seat, not the invoice',
    { status: 'ready', flow: flow('asks', 'Its run stopped on a decision only you can make.', { next: 'answer' }) },
  ],
  [
    'Name the paused days on the invoice',
    {
      status: 'new',
      awaiting: 3,
      unresolved: 4,
      flow: flow('feedback', 'New feedback: 3 comments wait on you.', { next: 'run' }),
    },
  ],
  [
    'Move the reminder emails behind the pause',
    {
      status: 'conflict',
      flow: flow('feedback', 'It conflicts with its base: nothing can land until it is rebased.', { broken: true }),
    },
  ],
  [
    'Round a paused seat once',
    {
      status: 'interrupted',
      job: run('interrupted'),
      flow: flow('failed', 'The last run was interrupted.', { next: 'retry', broken: true }),
    },
  ],
  [
    'Cover a seat paused twice in one cycle',
    {
      status: 'ci-failed',
      awaiting: 2,
      unresolved: 2,
      ci: { sha: 'x', state: 'failure', failing: ['test (unit)'] },
      flow: flow('ci-failed', 'CI fails on its head commit.', { next: 'fix-ci', broken: true }),
    },
  ],
  [
    'Drop the old proration table',
    {
      status: 'failed',
      job: { ...run('failed'), error: 'pnpm test failed' },
      flow: flow('failed', 'The last run failed.', { next: 'retry', broken: true }),
    },
  ],
  [
    'Show who paused a seat, and when',
    { status: 'preparing', job: run('running'), flow: flow('working', 'The agent is working.', { next: 'cancel' }) },
  ],
  [
    'Count paused seats in the plan limit',
    {
      status: 'posting',
      lane: 'landing',
      job: run('running', 'publish'),
      flow: flow('working', 'The agent is working.', { next: 'cancel' }),
    },
  ],
  [
    'Let an owner resume every seat at once',
    { status: 'queued', job: run('queued'), flow: flow('working', 'The agent is working.', { next: 'cancel' }) },
  ],
  [
    'Backfill the pause dates of last year',
    {
      status: 'preparing',
      flow: flow('working', 'Concierge runs a watch for the agent; it is woken when that ends.', { waits: 'CI' }),
    },
  ],
  [
    'Send the paused seats to the ledger',
    {
      status: 'answered',
      reviewers: ['dev2'],
      flow: flow('answered', 'You answered their review: ask them to look again.', { next: 'rerequest', step: 4 }),
    },
  ],
  [
    'Rename the seat states in the admin',
    {
      status: 'approved',
      reviewDecision: 'APPROVED',
      flow: flow('ready-to-merge', 'Approved: ready to merge.', { next: 'merge', step: 4 }),
    },
  ],
  ['Remove the unused pause flag', { status: 'clear', flow: flow('waiting', 'Nothing waits on you.', { step: 4 }) }],
  [
    'Say when a paused seat is resumed',
    {
      status: 'preparing',
      job: run('running'),
      silent: { key: 'acme/app#915', since: ago(16), did: 'pnpm test server/seats' },
      flow: flow('working', 'The agent is working.', { next: 'cancel' }),
    },
  ],
]
const THEIRS = [
  [
    'Keep the audit log of a removed member',
    {
      status: 'ready',
      job: run('done', 'review'),
      flow: flow('ready-to-post', 'The review is ready: read it, then post it.', { next: 'post' }),
    },
  ],
  [
    'Paginate the member list',
    { status: 'new', flow: flow('to-review', 'Requested from you.', { next: 'run', step: 0 }) },
  ],
  [
    'Cache the team plan for a minute',
    {
      status: 'new',
      job: { ...run('cancelled', 'review'), headSha: 'x' },
      flow: flow('to-review', 'Requested from you.', { next: 'run', step: 0 }),
    },
  ],
  [
    'Validate the seat count on import',
    { status: 'reviewed', flow: flow('reviewed', 'You reviewed it.', { step: 4 }) },
  ],
]
const pr =
  (mine) =>
  ([title, more], i) => {
    const number = (mine ? 901 : 931) + i
    return {
      ...listPrs[0],
      mine,
      requested: !mine,
      id: `acme/app#${number}`,
      repo: 'acme/app',
      number,
      title,
      url: `https://github.com/acme/app/pull/${number}`,
      head: `st${number}`,
      headSha: 'x',
      updatedAt: ago(i * 9 + 2),
      firstSeenAt: ago(600 - i),
      stack: undefined,
      explain: undefined,
      ...more,
    }
  }
// a stack of yours, bottom to top, with the pipeline's plan for it (server/pipeline.ts planStack)
const STACK = [
  {
    title: 'Store the pause as a period',
    status: 'posting',
    lane: 'landing',
    flow: flow('working', 'Publish carries its fixes.'),
  },
  {
    title: 'Bill the days outside the period',
    status: 'preparing',
    lane: 'busy',
    job: run('running'),
    flow: flow('working', 'The agent is working.', { next: 'cancel' }),
  },
  {
    title: 'Show the period in the seat list',
    status: 'to-publish',
    lane: 'ready',
    fixWaiting: true,
    held: { fixes: 1, replies: 2 },
    flow: flow('fixed', 'The fixes are committed; they wait for Publish.', { next: 'publish' }),
  },
  {
    title: 'Let an owner edit the period',
    status: 'ci-failed',
    lane: 'yours',
    ci: { sha: 'x', state: 'failure', failing: ['lint'] },
    flow: flow('ci-failed', 'CI fails on its head commit.', { next: 'fix-ci', broken: true }),
  },
  { title: 'Remove the old pause date', status: 'preparing', lane: 'todo', flow: flow('to-review', 'Up next.') },
]
const stackOf = STACK.map((x, i) => ({
  repo: 'acme/app',
  number: 921 + i,
  title: x.title,
  url: `https://github.com/acme/app/pull/${921 + i}`,
  head: `st${921 + i}`,
  base: i ? `st${920 + i}` : 'main',
  author: 'me',
  draft: false,
}))
const idOf = (i) => `acme/app#${921 + i}`
const PLAN = {
  lanes: Object.fromEntries(STACK.map((x, i) => [idOf(i), x.lane])),
  start: [],
  landing: [idOf(0)],
  counts: { busy: 1, todo: 1, yours: 1, ready: 1, done: 0 },
  goal: 4,
  alignable: false,
  sides: [idOf(2)],
  stop: { id: idOf(1), lane: 'busy' },
}
const stacked = STACK.map(({ title, ...more }, i) => ({
  ...pr(true)([title, more], 20 + i),
  base: i ? `st${920 + i}` : 'main',
  stack: stackOf,
  plan: PLAN,
}))
// another stack of yours, all of it at rest: three are ready to publish and one asks. Its one Publish takes the three
// and restacks the one that asks as it is
const held = (title, fixes, replies) => ({
  title,
  status: 'to-publish',
  lane: 'ready',
  fixWaiting: true,
  held: { fixes, replies },
  flow: flow('fixed', 'The fixes are committed; they wait for Publish.', { next: 'publish' }),
})
const READY = [
  held('Keep the export jobs in their own queue', 2, 3),
  held('Limit an export to one per member', 1, 1),
  {
    title: 'Write the export to a stream',
    status: 'ready',
    lane: 'yours',
    flow: flow('asks', 'Its run stopped on a decision only you can make.', { next: 'answer' }),
  },
  held('Say when an export is ready', 2, 3),
]
const readyId = (i) => `acme/app#${941 + i}`
const readyStack = READY.map((x, i) => ({
  ...stackOf[0],
  number: 941 + i,
  title: x.title,
  url: `https://github.com/acme/app/pull/${941 + i}`,
  head: `st${941 + i}`,
  base: i ? `st${940 + i}` : 'main',
}))
const READY_PLAN = {
  start: [],
  landing: [],
  land: { ids: READY.map((_, i) => readyId(i)), post: [0, 1, 3].map(readyId), fixes: 3 },
  counts: { busy: 0, todo: 0, yours: 1, ready: 3, done: 0 },
  goal: 4,
  alignable: false,
  sides: [0, 1, 3].map(readyId),
}
const ready = READY.map(({ title, ...more }, i) => ({
  ...pr(true)([title, more], 40 + i),
  base: i ? `st${940 + i}` : 'main',
  stack: readyStack,
  plan: READY_PLAN,
}))
export const statePrs = listPrs.length ? [...MINE.map(pr(true)), ...ready, ...stacked, ...THEIRS.map(pr(false))] : []

/** The same lists once Publish was pressed on one of them: `running`, `done` or `failed`, for it or for its whole stack. */
export function published(prs, id, phase) {
  const on = prs.find((p) => p.id === id)
  const ids = on?.plan?.land?.ids ?? [id]
  const label = ids.length > 1 ? `Publish (stack of ${ids.length})` : `Publish (#${on?.number})`
  const op = {
    action: 'publish',
    label,
    at: ago(0),
    ...{
      running: { state: 'running', last: 'git push origin st901' },
      done: { state: 'done', endedAt: new Date().toISOString(), result: 'landed' },
      failed: {
        state: 'failed',
        endedAt: new Date().toISOString(),
        result: `GitHub refused the push: #${on?.number} moved. Nothing was posted.`,
      },
    }[phase],
  }
  return prs.map((p) => {
    if (!ids.includes(p.id)) return p
    const plan = p.plan && { ...p.plan, ...(phase === 'running' && { landing: ids, land: undefined }) }
    if (phase !== 'done') return { ...p, op, plan, ...(phase === 'running' && p.lane && { lane: 'landing' }) }
    const over = p.plan && { ...p.plan, land: undefined, sides: [] }
    if (!p.held) return { ...p, op, plan: over }
    return {
      ...p,
      op,
      plan: over,
      held: undefined,
      fixWaiting: undefined,
      status: 'answered',
      ...(p.lane && { lane: 'done' }),
      flow: flow('answered', 'You answered their review: ask them to look again.', { next: 'rerequest', step: 4 }),
    }
  })
}

const TICKETS = [
  ['Say why a seat cannot be paused', { bucket: 'needs-you', state: 'In Progress' }],
  ['Pause a seat from the member page', { bucket: 'tend', state: 'In Review', ci: 'success', threads: 2 }],
  ['Resume a seat on its date', { bucket: 'tend', state: 'In Review', ci: 'failure', threads: 1 }],
  [
    'Email the owner when a seat resumes',
    {
      bucket: 'in-progress',
      state: 'In Progress',
      run: { state: 'failed', phase: 'checking', error: 'pnpm test failed' },
    },
  ],
  [
    'Export the paused seats',
    { bucket: 'in-progress', state: 'In Progress', busy: true, run: { state: 'running', phase: 'implementing' } },
  ],
  ['Pause a whole team', { bucket: 'todo', state: 'Todo', queued: { why: '2 runs ahead' } }],
  ['Show the price of a paused seat', { bucket: 'shipped', state: 'In Review', ci: 'success', threads: 0 }],
  ['Warn before the third pause', { bucket: 'todo', state: 'Todo', run: { state: 'cancelled' } }],
  ['Undo a pause within a day', { bucket: 'stalled', state: 'In Progress' }],
  ['Limit how long a seat stays paused', { bucket: 'todo', state: 'Todo' }],
]
export const stateTickets = listTickets.length
  ? TICKETS.map(([title, { ci, threads, run: r, ...more }], i) => {
      const id = `ST-${i + 1}`,
        p = ci && {
          repo: 'acme/app',
          number: 951 + i,
          title,
          url: `https://github.com/acme/app/pull/${951 + i}`,
          state: 'OPEN',
          merged: false,
          draft: false,
          ci,
          openThreads: threads,
          actionable: ci === 'failure' || threads > 0,
          base: 'main',
          head: id.toLowerCase(),
        }
      return {
        ...listTickets[1],
        id,
        title,
        url: `https://linear.app/acme/issue/${id}`,
        team: 'ST',
        repo: 'acme/app',
        updatedAt: ago(i * 11 + 3),
        busy: false,
        queued: undefined,
        agentWaiting: false,
        stateType: 'started',
        run: r && mockRun(id, { ...r, ...(r.state !== 'running' && { endedAt: ago(5) }) }),
        prs: p ? [p] : [],
        pr: p,
        ...more,
      }
    })
  : []
