import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ciRed, flowOf, viewFlow, type FlowIn } from './flow.ts'

const base: FlowIn = {
  mine: true,
  closed: false,
  hasCheckout: true,
  headSha: 'h1',
  awaiting: 0,
  unresolved: 0,
  reviewers: 1,
  reviewed: false,
}
const job = (kind: string, extra: object = {}) =>
  ({
    kind,
    state: 'done',
    headSha: 'h1',
    reviewDone: true,
    roundAt: '2026-10-19T10:00:00Z',
    asks: false,
    ...extra,
  }) as FlowIn['job']
const at = (f: Partial<FlowIn>) => {
  const r = flowOf({ ...base, ...f })
  return `${r.state}:${r.next ?? '-'}`
}

test('your PR: one state per situation, first rule wins', () => {
  const table: [string, Partial<FlowIn>, string][] = [
    ['closed', { closed: true }, 'closed:-'],
    ['merged, a follow-up runs on it', { closed: true, job: job('reply', { state: 'running' }) }, 'working:cancel'],
    ['merged, the follow-up done', { closed: true, job: job('reply') }, 'closed:-'],
    ['a run is going', { job: job('revise', { state: 'running' }) }, 'working:cancel'],
    ['the last run failed', { job: job('publish', { state: 'failed' }) }, 'failed:retry'],
    ['the agent asks', { awaiting: 2, job: job('revise', { asks: true }) }, 'asks:answer'],
    ['a CI fix committed, not pushed', { toPublish: true, job: job('reply') }, 'fixed:publish'],
    ['CI red on the head', { ciFailed: true, awaiting: 1, job: job('revise') }, 'ci-failed:fix-ci'],
    ['CI red, a fix waits for its push', { ciFailed: true, toPublish: true, job: job('reply') }, 'fixed:publish'],
    ['approved, nothing open', { reviewDecision: 'APPROVED' }, 'ready-to-merge:merge'],
    ['all answered, reviewer to resolve', { unresolved: 2 }, 'answered:rerequest'],
    ['changes asked in the review itself, no thread', { reviewDecision: 'CHANGES_REQUESTED' }, 'feedback:run'],
    [
      'changes requested, every thread answered',
      { reviewDecision: 'CHANGES_REQUESTED', unresolved: 2 },
      'answered:rerequest',
    ],
    ['nothing at all', { reviewers: 0 }, 'waiting:-'],
    ['a review with comments in its body, answered: ask them again', {}, 'answered:rerequest'],
    ['new feedback, never revised', { awaiting: 2, feedbackAt: '2026-10-19T11:00:00Z' }, 'feedback:run'],
    [
      'approved but threads wait',
      { awaiting: 2, reviewDecision: 'APPROVED', feedbackAt: '2026-10-19T11:00:00Z' },
      'feedback:finalize',
    ],
    [
      'feedback newer than the round',
      { awaiting: 2, feedbackAt: '2026-10-19T11:00:00Z', job: job('revise') },
      'feedback:run',
    ],
    [
      'prepared, crit up',
      {
        awaiting: 2,
        feedbackAt: '2026-10-19T09:00:00Z',
        job: job('revise'),
        crit: { live: true, finishes: 0, known: true },
      },
      'in-crit:crit',
    ],
    [
      'prepared, crit down',
      {
        awaiting: 2,
        feedbackAt: '2026-10-19T09:00:00Z',
        job: job('revise'),
        crit: { live: false, finishes: 0, known: true },
      },
      'needs-fix:fix',
    ],
    [
      'a run already saw every waiting comment and found nothing to do: no Fix again',
      { awaiting: 3, feedbackAt: '2026-10-19T09:00:00Z', job: job('publish'), settled: true },
      'answered:read',
    ],
    [
      '…until a new comment arrives',
      { awaiting: 3, feedbackAt: '2026-10-19T09:00:00Z', job: job('publish'), settled: false },
      'needs-fix:fix',
    ],
    [
      'a push that sent nothing',
      { awaiting: 2, feedbackAt: '2026-10-19T09:00:00Z', job: job('publish') },
      'needs-fix:fix',
    ],
    ['fix round done', { awaiting: 2, feedbackAt: '2026-10-19T09:00:00Z', job: job('reply') }, 'fixed:publish'],
    [
      'finished in crit',
      {
        awaiting: 2,
        feedbackAt: '2026-10-19T09:00:00Z',
        job: job('revise'),
        crit: { live: true, finishes: 1, known: true },
      },
      'fixed:publish',
    ],
    // a reply you cancelled fixed nothing: it must not read as fixes committed and ready to publish
    [
      'a reply that was cancelled',
      { awaiting: 2, feedbackAt: '2026-10-19T09:00:00Z', job: job('reply', { state: 'cancelled' }) },
      'needs-fix:fix',
    ],
    // #4317: the agent pushed and replied (head moved), GitHub now shows nothing waiting on you
    [
      'pushed and replied, approved',
      { reviewDecision: 'APPROVED', headSha: 'h2', job: job('reply') },
      'ready-to-merge:merge',
    ],
    ['a smart rebase is running', { op: { label: 'Smart rebase', state: 'running' } }, 'tool-running:-'],
    [
      'a smart rebase failed',
      { op: { label: 'Smart rebase', state: 'failed', result: 'nothing was pushed' } },
      'tool-failed:retry-op',
    ],
    [
      'a tool run that worked changes nothing',
      { op: { label: 'Smart rebase', state: 'done' }, reviewDecision: 'APPROVED' },
      'ready-to-merge:merge',
    ],
  ]
  for (const [name, f, want] of table) assert.equal(at(f), want, name)
})

test('a PR you review', () => {
  const t = (f: Partial<FlowIn>) => at({ mine: false, ...f })
  assert.equal(t({}), 'to-review:run')
  assert.equal(t({ job: job('review', { headSha: 'old' }) }), 'to-review:run') // new push since
  // with crit open the findings are still the decision: post them, approve with or without them, or crit first
  assert.equal(t({ job: job('review'), crit: { live: true, finishes: 0, known: true } }), 'ready-to-post:post')
  const why = (f: Partial<FlowIn>) => flowOf({ ...base, mine: false, job: job('review'), ...f }).why
  // the findings and the three ways to post them; which one is yours (or the review skill's next steps), never Concierge's
  assert.match(
    why({ crit: { live: true, finishes: 0, known: true, findings: 2, open: 3, blocking: 1 } }),
    /left 2 findings, 1 blocking \(3 unresolved\)\. Post them as comments, approve, or approve without them\./,
  )
  assert.match(why({ crit: { live: true, finishes: 0, known: true, findings: 0 } }), /found nothing to flag\./)
  assert.equal(
    'suggest' in
      flowOf({
        ...base,
        mine: false,
        job: job('review'),
        crit: { live: true, finishes: 0, known: true, findings: 3, open: 3, blocking: 1 },
      }),
    false,
  )
  assert.deepEqual(
    flowOf({ ...base, mine: false, job: job('review'), crit: { live: true, finishes: 0, known: true } }).also,
    ['crit'],
  )
  assert.equal(t({ job: job('review') }), 'ready-to-post:post')
  assert.equal(t({ job: job('review'), reviewed: true }), 'reviewed:-')
  assert.equal(t({ job: job('review', { asks: true }), reviewed: true }), 'reviewed:-') // its question is moot once you reviewed
  assert.equal(t({ job: job('review', { asks: true }) }), 'asks:answer')
})

test("a failed tool run keeps the PR's own step and next move one click away", () => {
  const f = flowOf({ ...base, reviewDecision: 'APPROVED', op: { label: 'Smart rebase', state: 'failed', result: 'x' } })
  assert.equal(f.step, 4)
  assert.deepEqual(f.also, ['dismiss-op', 'merge'])
})

test('red CI, every step of its life', () => {
  const T = Date.parse('2026-12-07T20:00:00Z'),
    min = (m: number) => new Date(T + m * 60_000).toISOString()
  const red = { ci: { sha: 'h1', state: 'failure' as const, sig: 'h1|test@t1' }, headSha: 'h1' }
  const taken = { ...red, ciFixedFor: 'h1|test@t1', ciFixAt: min(0) }
  // fresh red: yours
  assert.equal(ciRed(red, T), true)
  // just clicked, the pass not started yet: taken, not red (no flash)
  assert.equal(ciRed(taken, T + 60_000), false)
  // its run is going (a PR's own run, or the stack's pass on it): taken
  assert.equal(ciRed({ ...taken, job: { state: 'running' } as never }, T + 60 * 60_000), false)
  assert.equal(ciRed({ ...taken, byStack: { state: 'working', at: min(1) } as never }, T + 60 * 60_000), false)
  // ended a minute ago: its patch may still be on its way to the ledger
  assert.equal(ciRed({ ...taken, job: { state: 'done', endedAt: min(30) } as never }, T + 31 * 60_000), false)
  // ended long ago and the same red is still there with nothing in the ledger: red again, not hidden for ever
  assert.equal(ciRed({ ...taken, job: { state: 'done', endedAt: min(30) } as never }, T + 41 * 60_000), true)
  // a re-run that failed again: another red, offered at once
  assert.equal(ciRed({ ...taken, ci: { ...red.ci, sig: 'h1|test@t2' } }, T + 60_000), true)
  // a new head (the publish landed): the old mark takes nothing
  assert.equal(
    ciRed({ ...taken, headSha: 'h2', ci: { sha: 'h2', state: 'failure' as const, sig: 'h2|test@t3' } }, T + 60_000),
    true,
  )
  // checks of an older head, or still running: never red
  assert.equal(ciRed({ ...red, headSha: 'h2' }, T), false)
  assert.equal(ciRed({ ...red, ci: { sha: 'h1', state: 'pending' as const } }, T), false)
  // an old mark (a head, before signatures) takes nothing
  assert.equal(ciRed({ ...red, ciFixedFor: 'h1' }, T), true)
})

test("your PR in the list: purple beats red, a question beats red, red beats the stack's quiet word", () => {
  const S = (state: string, status = 'in-review') =>
    ({ status, flow: { state, step: 3, why: state, also: [] } }) as never
  const own = () => S('own', 'clear')
  const at = (o: Partial<Parameters<typeof viewFlow>[0]>) => {
    const r = viewFlow({ red: false, approved: false, own, ...o })
    return `${r.status}:${r.flow.state}`
  }
  // a fix or a draft waits for Publish: purple, red or not, approved or not
  assert.equal(at({ said: S('fixed', 'to-publish'), red: true }), 'to-publish:fixed')
  assert.equal(at({ said: S('fixed', 'to-publish'), approved: true }), 'to-publish:fixed')
  // the stack's agent needs you, or works on it: that stands over red
  assert.equal(at({ said: S('asks', 'ready'), red: true }), 'ready:asks')
  // the stack found nothing (or its fixes are on GitHub) but CI is red: red, Fix CI
  assert.equal(at({ said: S('waiting'), red: true }), 'ci-failed:ci-failed')
  assert.equal(at({ said: S('waiting'), red: true, approved: true }), 'ci-failed:ci-failed') // approved and red: red
  // work its agent left, and red: red (Fix CI first; the pass takes the rest)
  assert.equal(at({ work: S('needs-fix'), red: true }), 'ci-failed:ci-failed')
  // quiet word, green: approved when GitHub approved, else the word
  assert.equal(at({ said: S('waiting'), approved: true }), 'approved:ready-to-merge')
  assert.equal(at({ said: S('waiting') }), 'in-review:waiting')
  // no word from the stack: the PR's own flow decides (and orders red there itself, after a push it owes)
  assert.equal(at({ red: true }), 'clear:own')
  assert.equal(at({ work: S('needs-fix') }), 'in-review:needs-fix')
})

test('what is held for Publish has a status of its own, before the approval and before red', async () => {
  const { stackFlow, statusOfFlow } = await import('./flow.ts')
  const of = (state: string, more = {}) =>
    statusOfFlow({ state, step: 3, why: '', also: [] } as never, { mine: true, ...more } as never, false)
  assert.equal(of('fixed'), 'to-publish')
  assert.equal(of('fixed', { reviewDecision: 'APPROVED' }), 'to-publish')
  assert.equal(of('ci-failed', { reviewDecision: 'APPROVED' }), 'ci-failed')
  assert.equal(of('feedback', { reviewDecision: 'APPROVED' }), 'approved')
  const by = { run: 'r', at: '1', state: 'marked' } as never
  assert.equal(stackFlow(by, true)?.status, 'to-publish')
  assert.equal(stackFlow(by, false)?.status, 'in-review') // nothing of it is held: the reviewers have it
})

test('a conflict is said over "with reviewers", never over what is held for Publish', () => {
  const S = (state: string, status: string) => ({ status, flow: { state, step: 3, why: state, also: [] } }) as never
  const at = (said: never) =>
    viewFlow({ red: false, approved: false, own: () => S('own', 'clear'), said, conflict: true }).status
  assert.equal(at(S('waiting', 'in-review')), 'conflict')
  assert.equal(at(S('fixed', 'to-publish')), 'to-publish')
})

test('a PR whose agent left something running says what it waits for', () => {
  const base = { mine: true, hasCheckout: true, headSha: 'h', awaiting: 0 } as unknown as FlowIn
  assert.equal(flowOf({ ...base, waits: '"pnpm eval"', waitsFor: 'a job' }).waits, 'a job')
  assert.equal(flowOf(base).waits, undefined)
})

// the live case: #5844 merged, the list still said 'Approved · ready to merge' and offered Merge (the stack's last word won)
test('a merged PR shows merged, whatever was said of it before', () => {
  const S = (state: string, status = 'in-review') =>
    ({ status, flow: { state, step: 3, why: state, also: [] } }) as never
  const closed = () => S('closed', 'closed'),
    at = (o: Partial<Parameters<typeof viewFlow>[0]>) => {
      const r = viewFlow({ red: false, approved: false, own: closed, closed: true, ...o })
      return r.flow.state
    }
  assert.equal(at({ said: S('waiting'), approved: true }), 'closed')
  assert.equal(at({ said: S('fixed') }), 'closed')
  assert.equal(at({ said: S('asks', 'ready'), red: true }), 'closed')
  assert.equal(at({ said: S('working') }), 'closed')
  assert.equal(at({ work: S('needs-fix'), red: true }), 'closed')
  // a follow-up running on a merged PR still shows (its own flow says working, not closed)
  assert.equal(at({ own: () => S('working'), said: S('waiting'), approved: true }), 'ready-to-merge')
  // the real flowOf: closed and idle is closed, closed with a run is working
  const base = {
    mine: true,
    closed: true,
    hasCheckout: true,
    headSha: 'h',
    reviewDecision: 'APPROVED',
  } as unknown as FlowIn
  assert.equal(flowOf(base).state, 'closed')
  assert.equal(flowOf({ ...base, job: { state: 'running', kind: 'revise' } } as FlowIn).state, 'working')
})

test('feedback newer than what is held for Publish wins over it', async () => {
  const { feedbackIsNewer } = await import('./flow.ts')
  assert.equal(feedbackIsNewer(undefined, [{ at: '1' }]), false)
  assert.equal(feedbackIsNewer('5', [{ at: '1' }, { at: '2' }]), true) // old drafts, a new review
  assert.equal(feedbackIsNewer('5', [{ at: '1' }, { at: '6' }]), false) // something made since answers it
  assert.equal(feedbackIsNewer('5', [{ at: '1' }], '7'), false) // the stack's agent spoke after it
})

test("what is said about your PR: newer feedback, then what is held, then the stack agent's word", async () => {
  const { saidOf } = await import('./flow.ts')
  const by = (state: string, at = '3') => ({ run: 'r', at, state }) as any
  // held for Publish
  assert.equal(saidOf({ mine: true, held: [{ at: '1' }], wordHolds: false }).said?.flow.state, 'fixed')
  // a review after it: nothing said, the PR's own state (threads waiting) shows
  assert.equal(saidOf({ mine: true, held: [{ at: '1' }], feedbackAt: '5', wordHolds: false }).said, undefined)
  // the stack still works on it, or asks you: that stands over what is held
  assert.equal(saidOf({ mine: true, held: [{ at: '1' }], byStack: by('working'), wordHolds: true }).said, undefined)
  assert.equal(
    saidOf({ mine: true, held: [{ at: '1' }], byStack: by('yours'), wordHolds: true }).said?.flow.state,
    'asks',
  )
  // nothing held: the agent's word; clean means the reviewers have it
  assert.equal(saidOf({ mine: true, held: [], byStack: by('clean'), wordHolds: true }).said?.flow.state, 'waiting')
  // its word is older than new feedback: not said
  assert.equal(
    saidOf({ mine: true, held: [], byStack: by('clean', '3'), feedbackAt: '5', wordHolds: true }).said,
    undefined,
  )
  // not yours: never
  assert.equal(saidOf({ mine: false, held: [{ at: '1' }], wordHolds: false }).said, undefined)
})

test('crit turned off: a session left from before is neither up nor one to restart', async () => {
  const { flowInOf } = await import('./flow.ts')
  const left = { live: true, finishes: 0, port: 4100, sessionKey: 'k' }
  const pr = { mine: true, job: undefined } as any
  assert.deepEqual(
    { live: flowInOf(pr, left, true).crit?.live, known: flowInOf(pr, left, true).crit?.known },
    { live: true, known: true },
  )
  assert.deepEqual(
    {
      live: flowInOf(pr, left, true, undefined, true).crit?.live,
      known: flowInOf(pr, left, true, undefined, true).crit?.known,
    },
    { live: false, known: false },
  )
})
