// The Inbox on its own data (mock/lists.mjs has the pages'): a page opened with
//   ?mock=inbox        thirty pieces of work: some of every heading, a stack, tickets, one title that is long
//   ?mock=inbox-slow   the same, and a write is never answered (what a press looks like while it is sent)
//   ?mock=inbox-fail   the same, and every write is refused with a reason
//   ?mock=inbox-away   the same, with one set aside and one snoozed
//   ?mock=inbox-silent the same, and one agent stopped responding in the middle of its turn
//   ?mock=inbox-broke  the same, and a Publish failed on one PR and a stack's pass broke
//   ?mock=inbox-join   the same, a machine asks to join and a sign-in broke: both under Setup
//   ?mock=inbox-signin nothing of the work needs you, and a sign-in broke
//   ?mock=inbox-back   back after three hours, with what happened meanwhile
//   ?mock=inbox-backnone the same, and nothing happened
//   ?mock=inbox-calm   only what moves without you: nothing needs you
//   ?mock=inbox-none   no work at all, as on a new install
//   ?mock=inbox-late, inbox-calmlate, inbox-nonelate   the first, the calm and the empty one, and the lists arrive late
//                      (what the page holds while it is read, and that nothing moves when they come)
// Setting aside and snoozing do what the server's do, for the page that asked: a page loaded again starts over.
import { setupOf } from '../../../shared/setup.ts'
import { listPrs, listTickets, mockRun } from './lists.mjs'

const ago = (min) => new Date(Date.now() - min * 60e3).toISOString()
const flow = (state, why, more = {}) => ({ state, step: 3, why, also: [], ...more })
const run = (state, kind = 'revise', more = {}) => ({
  kind,
  state,
  sessionId: 's',
  headSha: 'x',
  queuedAt: ago(9),
  startedAt: ago(8),
  ...more,
})
const thread = (n, by, path, line, said, talk = []) => ({
  thread: n,
  path,
  line,
  resolved: false,
  by,
  at: ago(90),
  said,
  talk: [{ by, at: ago(90), said }, ...talk],
})
const THREADS = [
  thread(1, 'dev2', 'server/seats.ts', 48, 'Does this hold when the member is removed while the seat is paused?'),
  thread(2, 'dev3', 'server/billing/invoice.ts', 112, 'The amount is rounded twice here.', [
    { by: 'me', at: ago(60), mine: true, said: 'You are right, it is rounded once per line and once on the total.' },
  ]),
  thread(3, 'dev2', 'server/billing/invoice.ts', 140, 'Name the days, not the rate: nobody can check a rate.'),
]
const publish = { status: 'to-publish', fixWaiting: true, flow: flow('fixed', 'The fixes are committed; they wait for Publish.', { next: 'publish' }) } // prettier-ignore
const threads = (n) => ({
  status: 'new',
  awaiting: n,
  unresolved: n,
  threads: THREADS.slice(0, n),
  flow: flow('feedback', `New feedback: ${n} comment${n === 1 ? '' : 's'} wait on you.`, { next: 'run' }),
})
const ci = (failing) => ({
  status: 'ci-failed',
  ci: { sha: 'x', state: 'failure', failing },
  flow: flow('ci-failed', 'CI fails on its head commit.', { next: 'fix-ci', broken: true }),
})
const working = { status: 'preparing', job: run('running'), flow: flow('working', 'The agent is working.', { next: 'cancel' }) } // prettier-ignore
const waitsCi = { status: 'preparing', flow: flow('working', 'Concierge runs a watch for the agent; it is woken when that ends.', { waits: 'CI' }) } // prettier-ignore
const out = (who) => ({ status: 'in-review', reviewers: [who], verdicts: [{ who, state: 'REQUESTED' }], flow: flow('waiting', `Waits for ${who}.`, { step: 4 }) }) // prettier-ignore
const approved = { status: 'approved', reviewDecision: 'APPROVED', flow: flow('ready-to-merge', 'Approved: ready to merge.', { next: 'merge', step: 4 }) } // prettier-ignore

// [number, title, minutes since it changed, what it is]
const YOURS = [
  [107, 'Pause a seat without losing its history', 6, { ...publish, held: { fixes: 2, replies: 3 } }],
  [121, 'Prorate a paused seat on the next invoice', 24, { ...publish, held: { fixes: 1, replies: 0 } }],
  [98, 'Answer the review of the export format', 71, { ...publish, held: { fixes: 0, replies: 2 } }],
  [
    115,
    'Read the paused date from the seat, not the invoice',
    12,
    { status: 'ready', flow: flow('asks', 'Which date wins when both are set?', { next: 'answer' }) },
  ],
  [
    118,
    'Keep the reminder emails quiet while every seat of the team is paused, and send the one that was missed when the first of them resumes',
    33,
    threads(3),
  ],
  [119, 'Name the paused days on the invoice', 47, threads(1)],
  [126, 'Cover a seat paused twice in one cycle', 9, ci(['test (unit)', 'test (e2e)', 'lint'])],
  [
    127,
    'Drop the old proration table',
    64,
    {
      status: 'failed',
      job: run('failed', 'revise', { error: 'pnpm test failed: 2 tests in server/billing/proration.test.ts' }),
      flow: flow('failed', 'The last run failed.', { next: 'retry', broken: true }),
    },
  ],
]
const MOVING = [
  [130, 'Show who paused a seat, and when', 4, working],
  [131, 'Let an owner resume every seat at once', 11, working],
  [132, 'Backfill the pause dates of last year', 19, waitsCi],
  [133, 'Send the paused seats to the ledger', 27, working],
  [134, 'Warn before the third pause', 41, working],
  [135, 'Limit how long a seat stays paused', 58, { status: 'queued', job: run('queued'), flow: flow('working', 'Queued.', { next: 'cancel' }) }], // prettier-ignore
  [140, 'Rename the seat states in the admin', 200, out('dev2')],
  [141, 'Export the paused seats', 900, out('dev3')],
  [142, 'Undo a pause within a day', 4400, out('dev2')],
  [143, 'Show the price of a paused seat', 1500, out('dev3')],
  [144, 'Pause a whole team', 2100, out('dev2')],
  [145, 'Move the seat list to the new table', 600, out('dev3')],
  [150, 'Count paused seats in the plan limit', 300, approved],
  [151, 'Remove the unused pause flag', 500, approved],
  [152, 'Cache the team plan for a minute', 700, { status: 'clear', flow: flow('waiting', 'Nothing waits on you.', { step: 4 }) }], // prettier-ignore
]
const THEIRS = [
  [
    212,
    'Paginate the member list',
    15,
    { status: 'new', additions: 214, deletions: 61, flow: flow('to-review', 'Requested from you.', { next: 'run', step: 0 }) }, // prettier-ignore
  ],
  [
    213,
    'Validate the seat count on import',
    38,
    { status: 'ready', job: run('done', 'review'), flow: flow('ready-to-post', 'The review is ready: read it, then post it.', { next: 'post' }) }, // prettier-ignore
  ],
]
const STACK = [
  [160, 'Store the pause as a period', 30, working],
  [161, 'Bill the days outside the period', 22, ci(['lint'])],
  [162, 'Show the period in the seat list', 18, waitsCi],
]
const TICKETS = [
  [
    'AC-31',
    'Say why a seat cannot be paused',
    21,
    {
      bucket: 'needs-you',
      state: 'In Progress',
      lastComment: { by: 'Concierge', at: ago(21), body: 'A seat on an annual plan cannot be paused. Do we say so on the button, or hide the button?' }, // prettier-ignore
    },
  ],
  [
    'AC-35',
    'Email the owner when a seat resumes',
    52,
    { bucket: 'in-progress', state: 'In Progress', run: { state: 'failed', phase: 'checking', error: 'pnpm test failed' } }, // prettier-ignore
  ],
]

const pr = (mine, stack) => (row, i) => {
  const [number, title, min, more] = row
  return {
    ...listPrs[0],
    mine,
    requested: !mine,
    id: `acme/app#${number}`,
    repo: 'acme/app',
    number,
    title,
    url: `https://github.com/acme/app/pull/${number}`,
    head: `in${number}`,
    base: stack && i ? `in${stack[i - 1].number}` : 'main',
    headSha: 'x',
    updatedAt: ago(min),
    firstSeenAt: ago(6000 - number),
    explain: undefined,
    awaiting: 0,
    unresolved: 0,
    threads: [],
    ...more,
    stack,
  }
}
const stackOf = STACK.map(([number, title], i) => ({
  repo: 'acme/app',
  number,
  title,
  url: `https://github.com/acme/app/pull/${number}`,
  head: `in${number}`,
  base: i ? `in${STACK[i - 1][0]}` : 'main',
  author: 'me',
  draft: false,
}))
const ticket = ([id, title, min, { run: r, ...more }]) => ({
  ...listTickets[1],
  id,
  title,
  url: `https://linear.app/acme/issue/${id}`,
  repo: 'acme/app',
  updatedAt: ago(min),
  busy: false,
  queued: undefined,
  agentWaiting: false,
  stateType: 'started',
  prs: [],
  pr: undefined,
  run: r && mockRun(id, { ...r, endedAt: ago(min) }),
  ...more,
})
const SIGN_IN = {
  id: 'login-lapsed',
  key: 'login-lapsed',
  at: ago(40),
  title: 'Claude account “Team” is signed out',
  text: 'Its runs use its spare token, without the claude.ai connectors.',
}
const JOIN = { id: 'x1', name: 'harbor-mini', ip: '100.101.102.104', login: 'sam@acme.com', code: '4821', at: ago(2) }
function make(mode) {
  return { holds: [], joins: [], ...setupIn(mode), ...listsIn(mode) }
}
const app = (n) => Array.from({ length: n }, () => ({ repo: 'acme/app' }))
/** What GET /away answers such a page, and what its line counts (server/whileAway.ts). */
export const inboxAway = (mode) => {
  if (!/^inbox-back/.test(mode ?? '') || open.get(mode)?.lists.awayRead) return {}
  const n = mode === 'inbox-back' ? [4, 2, 1, 1] : [0, 0, 0, 0]
  return {
    away: { from: ago(190), to: ago(1) },
    meanwhile: { finished: app(n[0]), merged: app(n[1]), approved: app(n[2]), failed: app(n[3]) },
  }
}
const setupIn = (mode) =>
  mode === 'inbox-join' ? { holds: [SIGN_IN], joins: [JOIN] } : mode === 'inbox-signin' ? { holds: [SIGN_IN] } : {}
/** What GET /conditions answers such a page. */
export const inboxSetup = (mode) => {
  const l = open.get(mode)?.lists ?? make(mode)
  return setupOf(l.holds, l.joins)
}
function listsIn(mode) {
  if (!listPrs.length) return { prs: [], tickets: [] }
  if (/^inbox-none/.test(mode)) return { prs: [], tickets: [] }
  if (/^inbox-(calm|signin)/.test(mode)) return { prs: MOVING.map(pr(true)), tickets: [] }
  const all = {
    prs: [...[...YOURS, ...MOVING].map(pr(true)), ...STACK.map(pr(true, stackOf)), ...THEIRS.map(pr(false))],
    tickets: TICKETS.map(ticket),
  }
  if (mode === 'inbox-away') {
    all.prs.find((p) => p.number === 121).aside = true
    all.prs.find((p) => p.number === 119).snoozed = {}
  }
  if (mode === 'inbox-broke') {
    // a Publish that failed on one ready to publish, and a stack's pass that broke: each on its own row
    const ready = all.prs.find((p) => p.status === 'to-publish')
    if (ready) ready.op = { action: 'publish', state: 'failed', error: 'the push was refused' }
    // (nothing runs on the stack since its pass broke: its PRs are at rest, as the one of YOURS that waits on nobody)
    for (const p of all.prs)
      if (STACK.some((r) => r[0] === p.number))
        Object.assign(p, {
          status: 'clear',
          job: undefined,
          flow: flow('waiting', 'The pass of this stack failed.', { next: 'run' }),
          stackEnded: 'failed',
        })
  }
  if (mode === 'inbox-silent') {
    const p = all.prs.find((p) => p.number === 131)
    p.silent = { key: p.id, since: ago(16), did: 'pnpm test server/seats' }
  }
  return all
}

const held = new Map() // by mode: what lets the lists of its pages go
/** Lists that come late: there once the page's step asks for them (steps.mjs `wait`, a POST of /arrive), or after 20 s
 *  for whoever only looks. By the page's word and not by a time, so a slow machine sees them arrive as a fast one does. */
export const inboxLate = (mode) =>
  /late$/.test(mode ?? '') &&
  new Promise((go) => {
    held.set(mode, [...(held.get(mode) ?? []), go])
    setTimeout(go, 20_000).unref?.()
  })
/** Which of the lists above a request's page is on; none: the pages' own. */
export const inboxMode = (req) => /[?&]mock=(inbox(?:-\w+)?)\b/.exec(req.headers.referer ?? '')?.[1]
const open = new Map() // by mode: the lists as that page has left them, and how it is told
/** The lists for a page that starts to listen: fresh, and `tell` hears them again when it changes one. */
export function inboxLists(mode, tell) {
  const lists = make(mode)
  open.set(mode, { lists, tell })
  return lists
}
/** A write from such a page: { status, body }, a promise that never ends (slow), or nothing (not one of these). */
export function inboxWrite(mode, path, body) {
  if (path === '/arrive') {
    for (const go of held.get(mode) ?? []) go()
    held.delete(mode)
    return { status: 200, body: { ok: true } }
  }
  if (mode === 'inbox-slow') return new Promise(() => {})
  if (mode === 'inbox-fail')
    return { status: 409, body: { error: 'Someone pushed to the branch since: read it again, then publish.' } }
  const at = open.get(mode)
  if ((path === '/aside' || path === '/snooze') && at) {
    for (const x of [...at.lists.prs, ...at.lists.tickets]) {
      const own = x.number ? `pr:${x.id}` : `ticket:${x.id}`,
        stack = x.stack && `stack:${x.repo}#${x.stack[0].number}`
      if (body.key !== own && body.key !== stack) continue
      if (path === '/aside') x.aside = body.on
      else x.snoozed = body.on ? { ...(body.until && { until: body.until }) } : undefined
    }
    at.tell(at.lists)
  }
  if (path === '/away/read' && at) {
    at.lists.awayRead = true
    at.tell(at.lists)
    return { status: 200, body: { ok: true, view: [{ path: '/away', data: {} }] } }
  }
  if (path.startsWith('/machines/joins/') && at) {
    at.lists.joins = []
    at.tell(at.lists)
  }
  return { status: 200, body: { ok: true } }
}

const FIXES = [
  { subject: 'Keep the seat row when its member is paused', files: ['server/seats.ts', 'server/seats.test.ts'], add: 38, del: 6 }, // prettier-ignore
  {
    subject: 'Round the paused days once, on the invoice total',
    files: ['server/billing/invoice.ts'],
    add: 9,
    del: 14,
  },
]
const REPLIES = [
  {
    to: 'dev2',
    at: 'server/seats.ts:48',
    quote: 'Does this hold when the member is removed while the seat is paused?',
    body: 'It does now: removing a member ends the pause first, and a test covers it.',
  },
  {
    to: 'dev3',
    at: 'server/billing/invoice.ts:112',
    quote: 'The amount is rounded twice here.',
    body: 'Fixed: only the total is rounded.',
  },
  { to: 'dev2', body: 'Both points are in. The export keeps the paused rows, as you asked.' },
]
/** What Publish will send from a pull request of any of the lists (GET /prs/:id/held). */
export function heldOf(id, lists) {
  const p = lists.find((x) => x.id === id)
  const all = p?.stack?.length
    ? lists.filter((x) => p.stack.some((s) => `${s.repo}#${s.number}` === x.id))
    : p
      ? [p]
      : []
  return {
    prs: all
      .filter((x) => x.held)
      .map((x) => ({
        id: x.id,
        number: x.number,
        title: x.title,
        fixes: FIXES.slice(0, x.held.fixes),
        replies: REPLIES.slice(0, x.held.replies),
      })),
  }
}
/** The lists of the page a request is from, for what is read about one of them. */
export const inboxPrs = (mode) => open.get(mode)?.lists.prs ?? make(mode).prs
