// The runs that ended, for the Agents page's Earlier and the pane one opens in (server/agentHistory.ts Past,
// server/runRecord.ts RunRecord): a pull request run four times with a tour and a picture to look back at, one whose
// conversation is full, one whose conversation is gone, one that failed, one from before records were kept.
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString()
const SEAT = 'fix(billing): handles a paused seat before it changes the proration path'
const rec = (o) => ({ provider: 'claude', machine: 'macbookpro', ended: 'done', ...o })
const records = [
  // one whose answer was a tour that steps onto a card of the Board's Domain page
  rec({
    id: 'job:acme/app#107:1',
    key: 'acme/app#107',
    task: 'Revise',
    work: 'pr:acme/app#107',
    title: 'fix(billing): paused seat before it changes the proration path',
    repo: 'acme/app',
    asked: { text: 'Why can an owner not be paused?', by: 'you' },
    at: ago(204),
    endedAt: ago(200),
    said: 'A team must keep one person who can pay.',
    showed: [
      {
        kind: 'tour',
        title: 'Why an owner cannot be paused',
        at: ago(201),
        steps: [
          {
            at: 'domain/rules/a-paused-owner-is-refused',
            say: 'An owner cannot be paused: a team must keep one person who can pay.',
          },
        ],
      },
    ],
    costUsd: 0.12,
    turns: 6,
  }),
  rec({
    id: 'job:acme/app#104:1',
    key: 'acme/app#104',
    task: 'Revise',
    work: 'pr:acme/app#104',
    title: SEAT,
    repo: 'acme/app',
    asked: { text: 'Revise #104 for the 2 new threads from reviewers.', by: 'you' },
    at: ago(184),
    endedAt: ago(180),
    said: '## What is open for your review\n\n**Both threads are answered.** The proration now reads the paused seat’s date before the invoice is cut.\n\n> Has the mid-cycle case been checked on a real invoice?\n\nIt matters because:\n- a seat paused mid-cycle is billed for the days it was on\n- two replies are drafted for Publish',
    left: { fixes: 1, replies: 2 },
    offered: [
      { title: 'Publish the fix and the two replies', pick: true, took: ago(170) },
      { title: 'Split the rounding change into its own pull request' },
      { title: 'Ask the reviewer about the mid-cycle case first' },
    ],
    showed: [
      {
        kind: 'tour',
        title: 'How a paused seat reaches the invoice',
        at: ago(181),
        steps: [
          { at: 'problem', say: 'It starts here: a seat was removed to stop paying for it.' },
          { at: 'solution', say: 'The seat is paused instead, and keeps its date.' },
          { at: 'outcome', say: 'The invoice counts the days it was on, and nothing else.' },
        ],
      },
      { kind: 'picture', title: 'The invoice, before and after the pause', at: ago(181), ref: 'mock-visual' },
    ],
    jobs: [
      { id: 'j1', cmd: 'pnpm nx affected -t typecheck --base=origin/feat/seat-proration', ended: 'ended', ms: 48_000 },
      { id: 'j2', cmd: 'pnpm test server/billing', ended: 'ended', ms: 192_000 },
      { id: 'j3', cmd: 'pnpm dev --filter web', ended: 'stopped', ms: 200_000 },
    ],
    costUsd: 0.57,
    turns: 41,
    skills: ['revise-pr', 'read-code'],
    steers: 2,
    session: 's-1',
    context: { used: 124_000, of: 200_000 },
  }),
  rec({
    id: 'job:acme/app#104:2',
    key: 'acme/app#104',
    task: 'Fix CI',
    work: 'pr:acme/app#104',
    title: SEAT,
    repo: 'acme/app',
    asked: { text: 'Fix CI', by: 'you' },
    at: ago(303),
    endedAt: ago(300),
    said: 'The failing check read an old snapshot. It is updated, and the suite passes.',
    costUsd: 0.21,
    turns: 9,
    session: 's-1',
    context: { used: 188_000, of: 200_000 },
  }),
  rec({
    id: 'job:acme/app#104:3',
    key: 'acme/app#104',
    task: 'Revise',
    work: 'pr:acme/app#104',
    title: SEAT,
    repo: 'acme/app',
    at: ago(545),
    endedAt: ago(540),
    ended: 'cancelled',
    costUsd: 0.31,
    session: 's-1',
  }),
  rec({
    id: 'exec:AC-207:r7',
    key: 'exec:r7',
    task: 'Ship',
    work: 'ticket:AC-207',
    title: 'Export the invoices as CSV',
    repo: 'acme/app',
    asked: { text: 'Ship AC-207', by: 'you' },
    at: ago(321),
    endedAt: ago(300),
    ended: 'failed',
    error: 'pnpm test failed: 2 tests in server/billing.test.ts',
    said: 'The export works for one currency. Two tests of the totals still fail: they expect a rounding I did not find in the ticket.',
    offered: [{ title: 'Round to cents, as the invoice does', pick: true }, { title: 'Change the two tests' }],
    costUsd: 1.92,
    turns: 58,
    skills: ['ship-ticket'],
    session: 's-gone',
    context: { used: 90_000, of: 200_000 },
  }),
  rec({
    id: 'run:plan1',
    key: 'plan:p1',
    task: 'Plan',
    work: 'plan:p1',
    title: 'Self-service seats',
    asked: { text: 'What is the smallest first version?', by: 'you' },
    at: ago(1500),
    endedAt: ago(1496),
    said: 'Pause and resume, for admins only. Invites can wait for the second ticket.',
    costUsd: 0.18,
    turns: 4,
  }),
  rec({
    id: 'run:talk1',
    task: 'Explain',
    title: 'Mapping apps/web',
    repo: 'acme/app',
    at: ago(1700),
    endedAt: ago(1697),
    costUsd: 0.09,
  }),
]
const ended = (r) => {
  const [, kind, id] = /^(pr|ticket|plan):(.+)$/.exec(r.work ?? '') ?? [undefined, 'other', r.id]
  return {
    key: r.id,
    kind,
    id,
    ref: kind === 'pr' ? `#${id.split('#')[1]}` : kind === 'ticket' ? id : kind === 'plan' ? 'Plan' : '',
    title: r.title,
    task: r.task,
    ended: r.ended,
    at: r.endedAt,
    ms: Date.parse(r.endedAt) - Date.parse(r.at),
    record: true,
    ...(kind === 'pr' && { now: 'publish' }),
    ...Object.fromEntries(
      ['costUsd', 'turns', 'skills', 'steers', 'error', 'left', 'repo'].filter((k) => r[k]).map((k) => [k, r[k]]),
    ),
  }
}
const before = (n, kind, id, title, task, how, min, now) => ({
  key: `${kind === 'pr' ? 'job' : 'exec'}:${id}:old${n}`,
  kind,
  id,
  ref: kind === 'pr' ? `#${id.split('#')[1]}` : id,
  title,
  task,
  ended: how,
  at: ago(min),
  ms: 600_000,
  costUsd: 0.41,
  ...(now && { now }),
})
/** One of them whole, with the way on from it: in its conversation, or a new one (it is full, or it is gone). */
const ON = {
  'job:acme/app#104:1': { how: 'continue', full: 0.62 },
  'job:acme/app#104:2': { how: 'new', why: 'full', full: 0.94 },
  'job:acme/app#104:3': { how: 'continue' },
  'exec:AC-207:r7': { how: 'new', why: 'gone' },
}
export const recordOf = (id) => {
  const r = records.find((x) => x.id === id)
  return r && { ...r, ...(ON[id] && { on: ON[id] }) }
}
export const history = () =>
  [
    {
      key: 'guide:k1',
      kind: 'guide',
      id: 'k1',
      ref: 'guide',
      title: 'Where is `createSeat` defined, and who calls it?',
      task: 'Tour',
      ended: 'done',
      at: ago(40),
      repo: 'acme/app',
      tour: 1,
    },
    ...records.filter((r) => r.key !== 'acme/app#107').map(ended),
    before(
      1,
      'pr',
      'acme/app#100',
      'feat(billing): the agent read the diff and',
      'Review',
      'cancelled',
      1560,
      'approved',
    ),
    before(2, 'ticket', 'AC-203', 'diff and checked how billing handles a paused', 'Ship', 'interrupted', 3000),
    before(3, 'pr', 'acme/app#101', 'chore: a pull request that was merged', 'Revise', 'done', 4500, 'merged'),
  ].sort((a, b) => b.at.localeCompare(a.at))
export const PICTURE = `<!doctype html><body style="margin:0;font:14px system-ui;color:#888">
<div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;padding:16px">
<div><b>Before</b><p>Seat, 30 days: 30.00</p></div><div><b>After</b><p>Seat, 12 days on: 12.00</p><p>Paused: 0.00</p></div></div>
<script>parent.postMessage({visual:'mock-visual',state:'ready',height:160},'*')</script>`
