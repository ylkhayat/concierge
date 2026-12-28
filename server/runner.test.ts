import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// importing the runner loads app state: keep it away from the real ~/.local/state
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-runner-'))
const { parseLine, goneNote } = await import('./runner.ts')

test('an empty 0-turn result (stale task notification on resume) adds nothing to the feed', () => {
  assert.deepEqual(
    parseLine(JSON.stringify({ type: 'result', subtype: 'success', num_turns: 0, result: '', is_error: false })),
    [],
  )
})

test('a real result shows its text; an error result shows even without text', () => {
  assert.equal(
    parseLine(JSON.stringify({ type: 'result', num_turns: 3, result: 'Posted: https://x' }))[0].text,
    'Posted: https://x',
  )
  assert.equal(
    parseLine(
      JSON.stringify({ type: 'result', num_turns: 0, result: '', is_error: true, subtype: 'error_max_turns' }),
    )[0].kind,
    'error',
  )
})

test('one session per PR or ticket: a run keeps it, a stack run only fills tickets that had none', async () => {
  const { remember, sessionOf } = await import('./runner.ts')
  const { state } = await import('./store.ts')
  state.sessions = { 'A-1': { id: 's-a', total: 1 } }
  remember(['A-1', 'B-2'], 's-new', 3) // a stack run of A-1 → B-2 in a new session
  assert.equal(sessionOf('A-1')?.id, 's-a') // A-1 keeps its own
  assert.deepEqual(sessionOf('B-2'), { id: 's-new', total: 3 })
  remember(['A-1'], 's-a', 5) // A-1's own session ran on: its cost moves up
  assert.equal(sessionOf('A-1')?.total, 5)
})

test("outside events: someone else's push, new comments waiting on you, a new verdict; your own push is not one", async () => {
  const { changesOf } = await import('./github.ts')
  const base = {
    id: 'a/b#1',
    mine: true,
    headSha: 'aaaaaaa1',
    awaiting: 1,
    unresolved: 2,
    reviewDecision: 'REVIEW_REQUIRED',
    closed: false,
    seenReviews: ['r1'],
  } as never
  const next = { ...(base as object), headSha: 'bbbbbbb2', awaiting: 3, reviewDecision: 'CHANGES_REQUESTED' } as never
  const reviews = [
    { id: 'r1', who: 'lee', state: 'COMMENTED' },
    { id: 'r2', who: 'lee', state: 'CHANGES_REQUESTED' },
    { id: 'r3', who: 'me', state: 'COMMENTED' },
  ]
  assert.deepEqual(changesOf(base, next, 'me', { pusher: 'jonas', commenters: ['lee'], reviews }), [
    { who: 'jonas', text: 'pushed bbbbbbb' },
    { who: 'lee', text: 'left 2 new comments waiting on you' },
    { who: 'lee', text: 'requested changes' }, // r1 seen before, r3 is yours
  ])
  const theirs = {
    id: 'a/b#2',
    mine: false,
    headSha: 'h',
    requested: false,
    myReview: { state: 'COMMENTED', commitId: 'h', submittedAt: '' },
    seenReviews: [],
  } as never
  assert.deepEqual(changesOf(theirs, { ...(theirs as object), requested: true } as never, 'me'), [
    { text: 'asked for your review again' },
  ])
  assert.deepEqual(changesOf({ ...(base as object), seenReviews: undefined } as never, base, 'me', { reviews }), []) // first sight records, says nothing
  assert.deepEqual(changesOf(base, { ...(base as object), headSha: 'ccccccc3' } as never, 'me', { pusher: 'me' }), [])
  assert.deepEqual(changesOf(undefined, next, 'me'), []) // first sight is not news
})

test('a noted line (yours, or from outside) is kept in the log and read back', async () => {
  const { parseLine } = await import('./runner.ts')
  const a = { at: '2026-10-16T10:00:00Z', kind: 'event', who: 'jonas', text: 'pushed bbbbbbb' }
  assert.deepEqual(parseLine(JSON.stringify({ type: 'review-deck', activity: a })), [a])
})

test('a comment waits on you by facts and its verdict, never by its wording', async () => {
  const { waitsOnYou } = await import('./github.ts')
  const { state } = await import('./store.ts')
  const { markNotWaiting } = await import('./judge.ts')
  const c = (who: string, body: string, id?: string) => ({ id, author: { login: who }, body })
  state.judged = { c1: false, c2: true }
  assert.equal(waitsOnYou(c('me', 'done', 'c9'), 'me'), false) // yours
  assert.equal(waitsOnYou(c('lee', '![fixed](https://img.shields.io/badge/fixed-1a7f37) works now', 'c8'), 'me'), false) // the skills' verdict badge
  assert.equal(waitsOnYou(c('lee', "![won't fix](x) fine by me", 'c7'), 'me'), false)
  assert.equal(waitsOnYou(c('pg', '🤖 _Drafted by Claude Code_\n\nVerified at abc1234.', 'c1'), 'me'), false) // judged: a sign-off
  assert.equal(waitsOnYou(c('pg', 'Confirmed, but could it also retry?', 'c2'), 'me'), true) // judged: asks
  assert.equal(waitsOnYou(c('jonas', 'Thanks!', 'c3'), 'me'), true) // not judged yet: waits, nothing hidden by a guess
  markNotWaiting(['c3'])
  assert.equal(waitsOnYou(c('jonas', 'Thanks!', 'c3'), 'me'), false) // you said it needs no answer
})

test('stamper dates each stream line once, across chunk boundaries, and keeps it valid JSON', async () => {
  const { stamper } = await import('./runner.ts')
  const st = stamper()
  const out = st('{"type":"a"}\n{"type":"b","x":{"y":') + st('{"z":1}}}\n{"timestamp":"t","type":"c"}\n')
  const lines = out
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  assert.deepEqual(
    lines.map((l) => l.type),
    ['a', 'b', 'c'],
  )
  assert.ok(lines[0].timestamp && lines[1].timestamp)
  assert.equal(lines[2].timestamp, 't') // already dated: left alone
})

test('a review already seen is never announced again, whichever sync saw it first', async () => {
  const { changesOf } = await import('./github.ts')
  const base = { id: 'o/r#1', mine: true, headSha: 'a', seenReviews: ['r1'] } as never
  const reviews = [{ id: 'r1', who: 'ann', state: 'APPROVED' }]
  assert.deepEqual(changesOf(base, base, 'me', { reviews }), [])
  // an old-format list (GraphQL node ids) records without announcing
  const legacy = { ...(base as object), seenReviews: ['PRR_kwDOOxkpTc8AAAABS_xtGQ'] } as never
  assert.deepEqual(changesOf(legacy, legacy, 'me', { reviews }), [])
})

test('a run that could not sign in is told apart', async () => {
  const { authFailed } = await import('./claudeLogin.ts')
  assert.ok(
    authFailed(
      '{"type":"result","is_error":true,"result":"Failed to authenticate: OAuth session expired and could not be refreshed"}',
    ),
  )
  assert.ok(!authFailed('{"type":"result","result":"Resolved the conflicts in 3 files"}'))
})

test("a provider that can't be paid is told apart from one that only failed", async () => {
  const { cantPay } = await import('./claudeLogin.ts')
  assert.ok(cantPay('Credit balance is too low'))
  assert.ok(cantPay('Your subscription has ended. Renew it to keep using Claude Code.'))
  assert.ok(cantPay('You exceeded your current quota, please check your plan and billing details.'))
  assert.ok(!cantPay('The tests failed: 3 of 40'))
})

test('asking to review again: not those whose latest verdict is an approval', async () => {
  const { approvedNow } = await import('./github.ts')
  const r = (who: string, state: string) => ({ who, state })
  assert.deepEqual(
    [...approvedNow([r('sam', 'CHANGES_REQUESTED'), r('sam', 'APPROVED'), r('sam', 'COMMENTED')])],
    ['sam'],
  ) // approved since: a later comment changes nothing
  const { newApproval, verdictsOf } = await import('./github.ts')
  const v = (...rs: { who: string; state: string }[]) => verdictsOf(rs, new Set(), 'me')
  assert.equal(newApproval(v(r('sam', 'COMMENTED')), v(r('sam', 'APPROVED'))), true)
  assert.equal(newApproval(v(r('sam', 'APPROVED')), v(r('sam', 'APPROVED'), r('lee', 'COMMENTED'))), false)
  assert.deepEqual([...approvedNow([r('lee', 'APPROVED'), r('lee', 'CHANGES_REQUESTED')])], []) // asked for changes after approving
  assert.deepEqual([...approvedNow([r('ann', 'COMMENTED')])], [])
})

test("each reviewer's latest word for the header: a verdict outlasts a later comment, an open request shows, no bots or author", async () => {
  const { verdictsOf } = await import('./github.ts')
  const r = (who: string, state: string) => ({ who, state })
  assert.deepEqual(
    verdictsOf(
      [
        r('sam', 'APPROVED'),
        r('sam', 'COMMENTED'),
        r('ann', 'COMMENTED'),
        r('lee', 'CHANGES_REQUESTED'),
        r('me', 'COMMENTED'),
        r('ci[bot]', 'COMMENTED'),
      ],
      new Set(['bob']),
      'me',
    ),
    [
      { who: 'lee', state: 'CHANGES_REQUESTED' },
      { who: 'bob', state: 'REQUESTED' },
      { who: 'ann', state: 'COMMENTED' },
      { who: 'sam', state: 'APPROVED' },
    ],
  )
  assert.deepEqual(verdictsOf([r('sam', 'APPROVED')], new Set(['sam']), 'me'), [{ who: 'sam', state: 'REQUESTED' }]) // asked again since
})

test("the agent's TodoWrite is kept as its plan: each step's text and where it stands", () => {
  const [a] = parseLine(
    JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            name: 'TodoWrite',
            input: {
              todos: [
                { content: 'Find the root cause', status: 'completed' },
                { content: 'Fix it', status: 'in_progress' },
                { content: 'Open the PR', status: 'pending' },
                { content: 'Odd', status: 'weird' },
              ],
            },
          },
        ],
      },
    }),
  )
  assert.deepEqual(a.todos, [
    { text: 'Find the root cause', state: 'completed' },
    { text: 'Fix it', state: 'in_progress' },
    { text: 'Open the PR', state: 'pending' },
    { text: 'Odd', state: 'pending' },
  ])
  const [b] = parseLine(
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/x' } }] },
    }),
  )
  assert.equal(b.todos, undefined)
})

test('plan windows belong to the sign-in they were reported under: a new sign-in starts clean', async () => {
  const { usageOf } = await import('./runner.ts')
  const { setIdentity, markLimited, limitedUntil } = await import('./providers.ts')
  const { state } = await import('./store.ts')
  const spent = {
    five: { used: 0.95, resetsAt: 9e9 },
    seven: { used: 0.96, resetsAt: 9e9 },
    at: '2026-11-11T15:03:48Z',
  }
  state.usageBy = { person: { ...spent, who: 'login:me@gmail.com|gmail' } }
  setIdentity('person', 'login:me@gmail.com|gmail')
  assert.equal(usageOf('person')?.seven?.used, 0.96)
  markLimited('person', Date.now() + 3600_000)
  setIdentity('person', 'login:me@work.example|Acme') // signed in again, as someone else
  assert.equal(usageOf('person'), undefined) // the Gmail plan's windows aren't this one's
  assert.equal(limitedUntil('person'), undefined) // nor its limit
  state.usageBy = { person: { ...spent } } // from before sign-ins were noted
  assert.equal(usageOf('person'), undefined)
})

test("queued work says why it hasn't started: the PR below it in its stack, a retry, else what holds every run", async () => {
  const { queuedWhy } = await import('./runner.ts')
  const t = { sessionId: 's', resumed: false }
  assert.match(queuedWhy(t, 'review', '#12').why, /after #12, below it in its stack/)
  const later = new Date(Date.now() + 60_000).toISOString()
  const r = queuedWhy({ ...t, notBefore: later }, 'review')
  assert.match(r.why, /tries again shortly/)
  assert.equal(r.until, Date.parse(later))
  assert.ok(queuedWhy(t, 'review').why.length > 0)
})

test("a sign-in's output: a refused code is read through its colours and cursor moves", async () => {
  const { refusedIn } = await import('./claudeLogin.ts')
  assert.equal(
    refusedIn(
      '\x1b[2K\x1b[1G\x1b[31mOAuth error: Request failed with status code 400\x1b[39m\x1b[1C Press Enter to retry.',
    ),
    'OAuth error: Request failed with status code 400',
  )
  assert.equal(refusedIn('Paste code here if prompted > ****'), undefined)
})

test("a stack goes on in its latest run's session (stopped, or moved to a new one), not the first one it kept", async () => {
  const { remember, sessionOf } = await import('./runner.ts')
  const { state } = await import('./store.ts')
  remember(['STACK-x-1'], 's-first', 1)
  const run = (id: string, sessionId: string, queuedAt: string) => ({
    id,
    ids: ['STACK-x-1'],
    repo: 'o/x',
    sessionId,
    state: 'cancelled',
    queuedAt,
    startedAt: queuedAt,
    phases: {},
    outcomes: {},
    prs: [],
    stack: [],
  })
  state.execs = {
    a: run('a', 's-first', '2026-12-01T00:00:00Z'),
    b: run('b', 's-later', '2026-12-02T00:00:00Z'),
  } as never
  assert.equal(sessionOf('STACK-x-1')?.id, 's-later')
  // a run that ended: a new answer starts fresh, never the old session's scope
  state.execs.b.state = 'done'
  assert.equal(sessionOf('STACK-x-1'), undefined)
})

test("a review's moves never run the author's work: a direction that needs an eval goes, the rest stay", async () => {
  const { reviewOnly } = await import('./runner.ts')
  const n: any = {
    steps: [],
    decisions: [],
    actions: [],
    costUsd: 0,
    for: 'x',
    directions: [
      {
        title: 'Rerun the eval',
        steps: [
          { act: 'job', need: 'must', text: 'eval' },
          { act: 'agent', need: 'must', text: 'compare' },
        ],
      },
      {
        title: 'Post as is',
        steps: [
          { act: 'publish', need: 'must', text: 'post' },
          { act: 'watch', need: 'could', text: 'ci' },
        ],
      },
    ],
  }
  assert.deepEqual(
    reviewOnly(n)!.directions!.map((d: any) => [d.title, d.steps.map((m: any) => m.act)]),
    [['Post as is', ['publish']]],
  )
})

test('a reply sent on in a new conversation opens with what the agent said last, and the words follow', () => {
  const n = goneNote(['AB-1'], '  The eval passed; I am waiting on CI.  ') + 'The watch held: CI is green.'
  assert.match(
    n,
    /^\(Your earlier conversation on AB-1 isn't available any more, so this is a new one\. What you said last:\n\nThe eval passed; I am waiting on CI\.\n\n/,
  )
  assert.ok(n.endsWith(')\n\nThe watch held: CI is green.'))
  assert.match(
    goneNote(['AB-1', 'AB-2']),
    /on AB-1, AB-2 isn't available any more, so this is a new one\. Read the current state/,
  )
})

test('Stop ends a run marked running with no process behind it (it said "working" for hours and Stop killed nothing)', async () => {
  const { cancelExec } = await import('./runner.ts'),
    { state } = await import('./store.ts')
  const at = new Date().toISOString()
  state.execs['zombie'] = {
    id: 'zombie',
    ids: ['AB-1'],
    repo: 'a/b',
    state: 'running',
    queuedAt: at,
    startedAt: at,
    prs: [],
  } as unknown as (typeof state.execs)[string]
  cancelExec('zombie')
  assert.equal(state.execs['zombie'].state, 'cancelled')
  assert.ok(state.execs['zombie'].endedAt)
  delete state.execs['zombie']
})
