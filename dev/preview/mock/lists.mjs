// The lists: pull requests, tickets, their feeds, the domain lens and a run. (dev/preview/mock.mjs serves them.)
import { now } from './base.mjs'

export const repoOf = (i) =>
  process.env.MOCK_ORGS ? ['acme/app', 'acme/api', 'globex/site', 'globex/billing-service'][i % 4] : 'acme/app'
export const LIST = Number(process.env.MOCK_LIST) || 0,
  FEED = Number(process.env.MOCK_FEED) || 300,
  RUN = Number(process.env.MOCK_RUN) || 50,
  FEED_MS = Number(process.env.MOCK_FEED_MS ?? 60)
export const words =
  'the agent read the diff and checked how billing handles a paused seat before it changes the proration path'.split(
    ' ',
  )
// MOCK_READS=1 (the public demo): sentences a person would write, by how many words are asked for. The checks keep the
// words above: they have every length, in one place
const READS = {
  path: ['seats', 'billing', 'invoices', 'members', 'plans', 'emails', 'cycles'],
  short: ['Pausing a seat', 'The invoice total', 'What the admin sees', 'Rounding', 'Two pauses in a cycle'],
  title: [
    'keep a paused seat off the next invoice',
    'show who paused a seat, and since when',
    'charge only the days a seat was in use',
    'send one email when a whole team is paused',
    'resume a seat on the day its member is back',
    'round the invoice once, at the end',
    'let an admin pause ten seats at a time',
    'stop the reminder emails while a seat is paused',
    'count two pauses in one billing cycle',
    'move a paused seat to another plan',
    'explain the credit on the invoice page',
    'log each pause for the monthly report',
    'warn before the last active seat is paused',
  ],
  long: [
    'The days after the first pause were billed as if nothing had been paused, so the invoice was three days too high for every team with a long leave',
    'The total is now worked out once for the whole cycle. Both callers use the same helper, and the rounding stays where it was',
    'The badge reads the date the seat was paused and says it in the time zone of the admin who looks at it, not of the server',
  ],
}
// (28: the one title that is long, for the checks)
const reads = (i, n) => {
  const from = n < 2 ? READS.path : n < 5 ? READS.short : n < 24 || n === 28 ? READS.title : READS.long
  return from[i % from.length]
}
export const say = (i, n) =>
  process.env.MOCK_READS
    ? reads(i, n)
    : Array.from({ length: n }, (_, j) => words[(i * 7 + j) % words.length]).join(' ')
export const feedOf = (seed) =>
  Array.from({ length: FEED }, (_, i) => {
    const at = new Date(now - (FEED - i) * 20e3).toISOString()
    if (i % RUN === 0) return { at, kind: 'section', text: i ? 'Revise' : 'Review' }
    if (i % RUN === RUN - 1)
      return {
        at,
        kind: 'result',
        text: `## Done\n\n- ${say(i, 9)}\n- ${say(i + 1, 11)}\n\n\`\`\`ts\n${process.env.MOCK_READS ? 'expect(prorate(seat, cycle)).toBe(14)' : `const x = ${i}`}\n\`\`\``,
        costUsd: i / 100,
      }
    if (i % 5 === 0)
      return {
        at,
        kind: 'text',
        text: `**${say(i, 4)}**: ${say(i + 2, 24)}. See \`server/billing.ts\` and [the ticket](https://linear.app/x/issue/AC-${i}).`,
      }
    return {
      at,
      kind: 'tool',
      tool: ['Bash', 'Read', 'Grep', 'Edit'][i % 4],
      text: i % 4 === 0 ? `git log --oneline -n ${i} -- server/billing.ts` : `server/${say(i, 1)}/${say(i + 3, 1)}.ts`,
    }
  })
export const STATUSES = ['ready', 'in-review', 'new', 'preparing', 'reviewed', 'new', 'no-checkout']
/** A comment as an agent writes one: longer than a screen of its thread, in Markdown. */
const LONG_COMMENT = `## What I checked

I ran the suite on this head and read every place that calls \`prorate\`. The change holds for a seat that is paused once in a cycle. It does **not** hold for these cases:

${[
  'A seat paused twice in one cycle',
  'A pause that starts in one cycle and ends in the next',
  'A seat moved to another plan while it is paused',
  'A team whose cycle ends on a day the month does not have',
]
  .map(
    (what, i) =>
      `${i + 1}. **${what}.** The window is read once, before the loop, so the days after the first resume are billed as if nothing had been paused. The invoice is ${4 + i * 3} days too high, and the credit note that corrects it is refused because its total no longer matches.`,
  )
  .join('\n')}

### How to see it

\`\`\`ts
const seat = pausedSeat({ from: '2026-03-03', to: '2026-03-09' })
pause(seat, { from: '2026-03-20' })
expect(prorate(seat, cycle('2026-03'))).toBe(14) // is 22
\`\`\`

### What I would do

Sum the pauses of the cycle first, then prorate once. That is one helper beside \`daysBetween\`, and both callers get shorter. I would keep the rounding where it is: rounding per pause is what made the cents drift the last time, and \`invoice.test.ts\` has a case for it already.`
export const listPrs = Array.from({ length: LIST }, (_, i) => {
  const mine = i % 4 === 3,
    status = mine ? ['new', 'ci-failed', 'new', 'approved'][(i >> 2) % 4] : STATUSES[i % STATUSES.length]
  return {
    id: `${repoOf(i)}#${100 + i}`,
    repo: repoOf(i),
    number: 100 + i,
    // (one title as long as a real one gets)
    title: `${['feat', 'fix', 'chore'][i % 3]}(billing): ${say(i, i === 5 ? 28 : 6 + (i % 5))}`,
    url: `https://github.com/acme/app/pull/${100 + i}`,
    author: { login: `dev${i % 6}`, avatar: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' },
    draft: false,
    base: 'main',
    head: `b${i}`,
    headSha: `sha${i}`,
    additions: 10 + i * 3,
    deletions: i,
    changedFiles: 1 + (i % 9),
    createdAt: new Date(now - i * 3600e3).toISOString(),
    updatedAt: new Date(now - i * 600e3).toISOString(),
    firstSeenAt: new Date(now - i * 3600e3).toISOString(),
    ...(i === 1 && { replanning: '2 new comments from the reviewer' }),
    requested: !mine,
    mine,
    ...(mine && {
      unresolved: [3, 0, 2, 0][(i >> 2) % 4],
      awaiting: [2, 0, 2, 0][(i >> 2) % 4],
      verdicts: [[], [], [{ who: 'dev2', state: 'CHANGES_REQUESTED' }], [{ who: 'dev1', state: 'APPROVED' }]][
        (i >> 2) % 4
      ],
    }),
    closed: false,
    dismissed: false,
    hasBody: false,
    background: 0,
    repoPath: '/code/app',
    status,
    missing: [],
    linked: [],
    ...(status === 'ci-failed' && { ci: { sha: `sha${i}`, state: 'failure', failing: ['test (unit)', 'lint'] } }),
    flow: { state: mine ? 'feedback' : 'to-review', step: 0, why: 'Requested from you', next: 'run', also: [] },
  }
})
if (listPrs[2])
  listPrs[2].flow = {
    state: 'asks',
    step: 2,
    why: 'Its review stopped on a decision only you can make.',
    next: 'answer',
    also: ['run'],
  }
// #103 holds fixes for Publish and conflicts with its base: Publish is next, and no direction offers it (its /next)
if (listPrs[3])
  Object.assign(listPrs[3], {
    status: 'to-publish',
    mergeable: 'CONFLICTING',
    fixWaiting: true,
    held: { fixes: 1, replies: 2 },
    flow: {
      state: 'fixed',
      step: 3,
      why: 'The fixes are committed; they wait for Publish.',
      next: 'publish',
      also: [],
    },
  })
// your three PRs #103, #107 and #111 stand on each other as one stack (bottom to top)
// the threads that wait on you, with their place (path, line: newer servers; MOCK_FLAT=1: an older server's, without)
{
  const places = [
    ['server/billing/invoice.ts', 42],
    ['server/billing/invoice.ts', 88],
    ['server/seats.ts', 17],
    ['web/members/MemberRow.tsx', 9],
    [undefined, undefined],
  ]
  for (const p of listPrs)
    if (p.mine) {
      const n = 2 + (p.number % 4)
      p.unresolved = Math.max(p.unresolved ?? 0, n)
      p.awaiting = n
      p.waitingRefs = places.slice(0, n).map(([path, line], i) => ({
        id: `c${p.number}-${i}`,
        db: 9000 + p.number * 10 + i,
        ...(path && { thread: 8000 + p.number * 10 + i }),
        ...(path && !process.env.MOCK_FLAT && { path, line }),
        ...(!process.env.MOCK_FLAT && {
          said: [
            'Why not reuse the proration helper here instead of a new rule?',
            'This rounds twice for a paused seat.',
            'Should the guard also cover meeting_done?',
            'The label reads oddly when the seat is paused.',
            'Can you add a test for the pause date?',
          ][i],
        }),
      }))
    }
}
export const mockDomain = {
  headSha: 'sha7',
  at: new Date(now - 3600e3).toISOString(),
  costUsd: 0.03,
  headline: 'An admin can pause a member instead of removing them',
  outcome: "Teams stop losing a member's history to save money; fewer support tickets about lost drafts",
  contexts: [
    { name: 'Seats', meaning: 'Who takes a seat in a team, and its state', touched: true },
    { name: 'Billing', meaning: 'What a team pays each cycle', touched: true },
    { name: 'Members', meaning: 'The people of a team and what they made', touched: true },
    { name: 'Plans', meaning: 'What a team bought', touched: false },
  ],
  entities: [
    { name: 'Seat', context: 'Seats', change: 'changed', meaning: 'A place in the team, now with a paused state' },
    { name: 'Pause', context: 'Seats', change: 'added', meaning: 'When and by whom a seat was paused' },
    { name: 'Invoice', context: 'Billing', change: 'changed', meaning: 'Counts active seats only' },
    { name: 'Proration', context: 'Billing', change: 'changed', meaning: 'Charges the days left when a seat resumes' },
    {
      name: 'Member',
      context: 'Members',
      change: 'changed',
      meaning: 'Signed out while paused, keeps drafts and history',
    },
    { name: 'Session', context: 'Members', change: 'changed', meaning: 'Ended on pause' },
  ],
  rules: [
    { rule: 'A paused seat is not billed from the next cycle', change: 'added' },
    { rule: 'Proration rounds after summing, to the cent', change: 'changed' },
    { rule: 'A paused owner is refused', change: 'added' },
    { rule: 'A member of a paused seat cannot sign in', change: 'added' },
    {
      rule: "A seat's 'can't prepare / nothing to add' answer is accepted, so the admin is not asked twice",
      change: 'added',
    },
    { rule: 'A seat paused twice keeps its first pause date', change: 'changed' },
    { rule: 'Teams on a trial are never charged, paused or not', change: 'same' },
    { rule: 'Every admin action is logged with its time', change: 'added' },
    { rule: 'Refunds are never automatic: an admin decides', change: 'changed' },
    { rule: 'A cycle that ends on a Sunday closes the Monday morning', change: 'same' },
  ],
  journey: [
    { actor: 'Admin', step: 'Opens the members table', change: 'same' },
    { actor: 'Admin', step: 'Pauses a member', change: 'added' },
    { actor: 'Member', step: 'Is signed out', change: 'added' },
    { actor: 'Billing', step: 'Skips the seat next cycle', change: 'added' },
  ],
  events: [
    { name: 'Seat paused', when: 'An admin pauses a member' },
    { name: 'Seat resumed', when: 'An admin resumes them' },
  ],
  screens: [
    { name: 'Members', change: 'A paused member is greyed, with the date', states: 'active, paused, invited' },
    { name: 'Pause a member', change: 'Says what the member keeps and what stops being billed' },
  ],
  glossary: [
    { term: 'Paused seat', meaning: 'A place kept for a member who is away, not billed' },
    { term: 'Cycle', meaning: 'The month a team pays for, from its first day' },
  ],
  questions: [
    'Can a team pause its last admin?',
    'After how long does a paused seat end on its own?',
    'Is the member told by email, and who signs it?',
  ],
}
// #107: its review asked for changes; 12 threads on 4 files in every state (MOCK_FEW=1: one; MOCK_MANY=1: 24)
{
  const p = listPrs.find((x) => x.number === 107)
  if (p) {
    const ago = (m) => new Date(now - m * 60e3).toISOString(),
      me = p.author.login
    const T = (i, path, line, by, said, o = {}) => ({
      thread: 8700 + i,
      url: `https://github.com/acme/app/pull/107#discussion_r${8700 + i}`,
      path,
      line,
      ...(o.start && { start: o.start }),
      resolved: !!o.resolved,
      ...(o.outdated && { outdated: true }),
      ...(o.plus && { plus: o.plus }),
      by,
      at: ago(600 - i * 20),
      said,
      full: said,
      hunk:
        o.hunk ??
        `   const seat = seats.find((s) => s.id === id)\n-  if (seat.paused) return 0\n+  if (seat.paused && !seat.billable) return 0\n+  return prorate(seat, days)`,
      talk: [
        { by, at: ago(600 - i * 20) },
        // (a reply's own words, whole: the thread pane reads them; the reviewer's second one is long, as an agent's is)
        ...(o.talk ?? []).map(([who, m, words]) => ({
          by: who === 'me' ? me : who,
          at: ago(m),
          ...(who === 'me' && { mine: true }),
          ...(who !== 'me' &&
            !words && {
              gist: 'The window is read once before the loop, so a second pause in the month is billed in full; read it per pause or sum them first.',
            }),
          said:
            words ??
            (who === 'me'
              ? 'Reads the pause window now; the loop no longer resets it.'
              : 'Still off for a pause that starts and ends inside one cycle: the window is read once, before the loop, so the second pause of the month is billed in full.\n\nRepro: pause on the 3rd, resume on the 9th, pause again on the 20th. The invoice shows 11 paused days, it should show 17. Read the window per pause, or sum them first.'),
        })),
      ],
    })
    const all = [
      T(
        0,
        'server/billing/invoice.ts',
        48,
        'dev2',
        'MEDIUM Separate from the missing-history bug: asked = left0 once at the top of the loop, so a pause that ends mid-cycle is counted twice. The proration should read the pause window instead.',
        {
          start: 42,
          plus: ['dev1', 'dev3'],
          talk: [
            ['me', 300],
            ['dev2', 90],
          ],
        },
      ),
      T(
        1,
        'server/billing/invoice.ts',
        88,
        'dev2',
        'Round after summing, not per line: cents drift on long invoices.\n```suggestion\nconst total = round(lines.reduce(add, 0))\n```',
        {
          plus: ['dev3'],
          talk: [
            ['me', 300],
            ['dev2', 120],
          ],
        },
      ),
      T(
        2,
        'server/billing/invoice.ts',
        120,
        'dev1',
        'LOW Small follow-on: name this rate, a bare 0.5 says nothing about the half-month rule.',
      ),
      T(3, 'server/seats.ts', 17, 'dev2', 'Paused seats should still count toward the plan minimum.', {
        start: 12,
        plus: ['dev1', 'dev3', 'dev4', 'dev5'],
      }),
      T(4, 'server/seats.ts', 33, 'dev1', 'Why not reuse the proration helper here?', { talk: [['me', 200]] }),
      T(5, 'server/seats.ts', 61, 'dev2', 'This guard is never reached after the early return.', {
        resolved: true,
        talk: [['me', 400]],
      }),
      T(6, 'web/members/MemberRow.tsx', 9, 'dev1', 'The paused badge needs a tooltip saying until when.'),
      T(7, 'web/members/MemberRow.tsx', 40, 'dev2', 'Use the kit Badge, not a span with classes.', { outdated: true }),
      // (an agent's own review, as long as they come: headings, a list, a block of code)
      T(8, 'server/billing/invoice.test.ts', 12, 'dev2', 'Add a case for a seat paused mid-cycle.', {
        talk: [['dev2', 60, LONG_COMMENT]],
      }),
      T(9, 'server/billing/invoice.test.ts', 30, 'dev1', 'This test name says nothing about the paused case.', {
        resolved: true,
      }),
      T(10, 'server/seats.ts', 75, 'dev2', 'Log when a pause ends by itself, support asks about it.'),
      T(11, 'server/billing/invoice.ts', 140, 'dev1', 'nit: typo in the comment, `prorration`.', {
        talk: [['me', 500]],
      }),
    ]
    const many = Array.from({ length: 24 }, (_, i) => ({
      ...all[i % 12],
      thread: 8800 + i,
      url: `https://github.com/acme/app/pull/107#discussion_r${8800 + i}`,
      line: (all[i % 12].line ?? 1) + Math.floor(i / 12) * 3,
    }))
    p.threads = process.env.MOCK_FEW ? all.slice(0, 1) : process.env.MOCK_MANY ? many : all
    p.avatars = Object.fromEntries(
      ['dev1', 'dev2', 'dev3', 'dev4', 'dev5'].map((d) => [d, `https://github.com/identicons/${d}.png`]),
    )
    p.verdicts = [
      { who: 'dev2', state: 'CHANGES_REQUESTED' },
      { who: 'dev1', state: 'COMMENTED' },
    ]
    p.replied = {
      8700: { state: 'draft', at: ago(30), body: 'Kept the skip in `seats.ts` only; `invoice.ts` now asks it.' },
      8703: { state: 'draft', at: ago(28), body: 'Paused seats now count toward the minimum, with a test.' },
      8710: { state: 'posted', at: ago(20), body: 'Logged, with the date it ended.' },
    }
    Object.assign(p, { fixWaiting: true, held: { fixes: 1, replies: 0 } })
    p.unresolved = p.threads.filter((t) => !t.resolved).length
  }
}
{
  const st = listPrs.filter((p) => p.mine).slice(0, 3)
  const refs = st.map((p, i) => ({
    repo: p.repo,
    number: p.number,
    title: p.title,
    url: p.url,
    head: p.head,
    base: i ? st[i - 1].head : 'main',
    author: 'me',
    draft: false,
  }))
  st.forEach((p, i) => {
    p.stack = refs
    p.base = refs[i].base
  })
  // MOCK_CONFLICT=1: the middle PR is behind the one under it, and a merge would conflict (server/worktree/conflicts.ts);
  // MOCK_CONFLICT=behind: behind only
  if (process.env.MOCK_CONFLICT && st[1]) {
    st[1].behindBase = true
    if (process.env.MOCK_CONFLICT !== 'behind')
      st[1].predictedConflict = ['server/billing/invoice.ts', 'server/seats.ts', 'web/members/MemberRow.tsx']
  }
  // the pipeline's read of the stack (server/pipeline.ts), for the Circuit: the bottom one worked by an agent, the next
  // waits on you, the tip is ready; MOCK_PIPE=off leaves it out (as before the next sync)
  if (process.env.MOCK_PIPE !== 'off' && st.length === 3) {
    const lanes = { [st[0].id]: 'busy', [st[1].id]: 'yours', [st[2].id]: 'ready' }
    const at = (m) => new Date(Date.now() - m * 60_000).toISOString()
    const plan = {
      lanes,
      start: [],
      land: { ids: [st[0].id, st[1].id], post: [], fixes: 1 },
      landing: [],
      counts: { busy: 1, todo: 0, yours: 1, ready: 1, done: 0 },
      goal: 3,
      alignable: false,
      sides: [st[0].id],
      stop: { id: st[1].id, lane: 'yours' },
    }
    st.forEach((p) => {
      p.plan = plan
      p.lane = lanes[p.id]
    })
    st[0].stackHelper = {
      state: 'working',
      what: 'Revise #' + st[0].number,
      at: at(4),
      kids: [{ state: 'working', what: 'pnpm typecheck', at: at(1), kids: [] }],
    }
    st[0].stackRoot = {
      since: at(9),
      branches: [{ state: 'working', what: 'Revise #' + st[0].number, at: at(4), kids: [] }],
    }
  }
}
export const listTickets = Array.from({ length: LIST }, (_, i) => ({
  id: `AC-${200 + i}`,
  title: `${say(i + 3, i === 2 ? 28 : 5 + (i % 6))}`,
  url: `https://linear.app/acme/issue/AC-${200 + i}`,
  description: say(i, 40),
  state: 'Todo',
  stateType: 'unstarted',
  priority: 1 + (i % 4),
  labels: [],
  team: 'AC',
  branch: `ac-${200 + i}`,
  updatedAt: new Date(now - i * 600e3).toISOString(),
  createdAt: new Date(now - i * 3600e3).toISOString(),
  agentWaiting: false,
  prs: [],
  closedPrs: [],
  bucket: ['needs-you', 'tend', 'in-progress', 'todo', 'todo'][i % 5],
  repo: 'acme/app',
  busy: false,
  env: { env: 'unknown', source: 'none', detail: '' },
  linked: [],
  background: 0,
}))
// a task held in Concierge while publishing is off (server/drafts.ts asTicket): on the board as a ticket, last of the
// list, with no page in a tracker
if (LIST)
  listTickets.push({
    ...listTickets[0],
    id: 'DRAFT-1',
    title: 'Fix the flaky login test',
    url: '',
    description: 'fix the flaky login test on CI: it fails about one run in ten, on the session cookie step',
    state: 'Draft',
    team: 'DRAFT',
    branch: 'fix-the-flaky-login-test',
    updatedAt: new Date(now - 86400e3).toISOString(),
    createdAt: new Date(now - 86400e3).toISOString(),
    source: 'draft',
    bucket: 'todo',
  })
// two explained PRs (#100 and #108) so the phone's Read tab has something in it (MOCK_NOREAD=1: none)
if (!process.env.MOCK_NOREAD)
  for (const p of listPrs)
    if (p.number === 100 || p.number === 108)
      p.explain = { state: 'done', headSha: p.headSha, endedAt: new Date(now - 1800e3).toISOString() }
// MOCK_TEAMS=1: tickets over two teams and two repositories, one with a very long title (the phone's chips)
if (process.env.MOCK_TEAMS)
  listTickets.forEach((t, i) => {
    if (i % 3 === 2) Object.assign(t, { team: 'BIL', repo: 'acme/api' })
    if (i === 4)
      t.title =
        'Make the proration path read the paused seat date before it changes the invoice and the reminder emails sent to every member of every team on a leave'.repeat(
          2,
        )
  })
// two tickets with a run, so the page's other states can be looked at: AC-202 at work, AC-207 failed
export const mockRun = (id, more) => ({
  id: `run-${id}`,
  ids: [id],
  repo: 'acme/app',
  sessionId: `mock-${id}`,
  queuedAt: new Date(now - 900e3).toISOString(),
  startedAt: new Date(now - 840e3).toISOString(),
  phases: {},
  outcomes: {},
  ...more,
})
for (const t of listTickets) {
  // the list's words and the page's agree: a ticket that "needs you" was asked on Linear, and one that "needs fixing" has a PR with open threads
  if (t.bucket === 'needs-you')
    Object.assign(t, {
      agentWaiting: true,
      lastComment: {
        at: new Date(now - 1800e3).toISOString(),
        author: 'agent',
        body: 'Should a paused seat keep its add-ons?',
      },
    })
  if (t.bucket === 'tend') {
    const pr = {
      repo: 'acme/app',
      number: 300 + Number(t.id.slice(3)) - 200,
      title: t.title,
      url: `https://github.com/acme/app/pull/${300 + Number(t.id.slice(3)) - 200}`,
      state: 'OPEN',
      merged: false,
      draft: false,
      ci: 'success',
      openThreads: 2,
      actionable: true,
      base: 'main',
      head: t.branch,
    }
    Object.assign(t, { state: 'In Review', stateType: 'started', prs: [pr], pr })
  }
  if (t.id === 'AC-202')
    Object.assign(t, {
      busy: true,
      state: 'In Progress',
      run: mockRun(t.id, { state: 'running', phase: 'implementing' }),
    })
  if (t.id === 'AC-207')
    Object.assign(t, {
      state: 'In Progress',
      run: mockRun(t.id, {
        state: 'failed',
        phase: 'checking',
        endedAt: new Date(now - 300e3).toISOString(),
        error: 'pnpm test failed: 2 tests in server/billing.test.ts',
        outcomes: { [t.id]: { outcome: 'failed', note: 'pnpm test failed: 2 tests in server/billing.test.ts' } },
      }),
    })
}
// MOCK_LIVE: the running PRs' runs. starting: it began a moment ago and has said nothing yet; talking: its newest line
// is something it said, a few seconds ago, and it works on
