// The incidents of two days of real use, replayed: each one as the facts stood when it went wrong, asserting what
// SHOULD have happened. Synthetic throughout (o/r, #12, AB-1), and only the pure modules, so a scenario reads as the
// pipeline does: facts ─► changed ─► decide, and facts + the agent's answer ─► offerOf ─► planGo, nowOf.
// A scenario the code still gets wrong is kept and marked `todo` with the line that causes it: that list is the point.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prKey, ticketKey, type Direction, type Facts, type Go, type Move, type Now, type PrFact } from './contract.ts'
import { condEnding, NO_CHECKS_MS, type Cond, type PrFacts } from './conds.ts'
import { classify, retryOrStop } from './errors.ts'
import { changed, prFact, sigOf, type PrEnv } from './facts.ts'
import { fixTip, type Fix } from './fixes.ts'
import { atBoot } from './lifecycle.ts'
import { condOf, directionsOf, planGo, prForStep } from './moves.ts'
import { nowOf } from './now.ts'
import { fitOf, offerOf, rulesOf, type OfferInput } from './offer.ts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateDb } from './db.ts'
import { Jobs } from './jobs.ts'
import { decide, due, replanPrompt, spend } from './replan.ts'
import type { Pr } from './store.ts'
import { driverOf, ordered, twoDrivers } from './work.ts'

// --- fixtures -------------------------------------------------------------------------------------------------------
const pr = (over: Partial<PrFact> = {}): PrFact => {
  const number = over.number ?? 12,
    repo = over.repo ?? 'o/r'
  return {
    key: prKey(repo, number),
    repo,
    number,
    title: `feat: AB-1 change ${number}`,
    mine: true,
    state: 'open',
    draft: false,
    head: 'aaaaaaa1',
    base: 'main',
    baseIsDefault: true,
    behind: false,
    mergeable: 'MERGEABLE',
    ci: 'pending',
    review: 'none',
    waiting: 0,
    fixes: 0,
    drafts: 0,
    stacked: false,
    unlinked: false,
    tree: false,
    checkedOut: true,
    adr: false,
    busy: false,
    ...over,
  }
}
const facts = (...prs: PrFact[]): Facts => ({ prs, tickets: [] })
/** A direction as the agent says it, read the way a deck-next block is (moves.ts directionsOf): the first is recommended. */
const dir = (title: string, ...steps: (Partial<Move> & { act: Move['act']; text: string })[]): Direction => {
  const dropped: string[] = [],
    [d] = directionsOf([{ title, steps }], dropped)
  assert.deepEqual(dropped, [], `fixture "${title}" lost a step`)
  return d
}
const KEY = prKey('o/r', 12)
const idle: Now = { who: 'nobody', state: 'done', line: '', tone: 'idle' }
const offer = (f: Facts, directions: Direction[] = [], over: Partial<OfferInput> = {}) =>
  offerOf({
    facts: f,
    sig: sigOf(f),
    pr: KEY,
    ...(directions.length && { answer: { id: 'turn-1', directions } }),
    now: idle,
    ...over,
  })
const said = (o: ReturnType<typeof offer>) =>
  o.directions.map(
    (d) =>
      `${d.by}:${d.steps.map((s) => s.action ?? (s.act === 'watch' ? `watch:${s.cond ?? 'check'}` : s.act)).join('+')}`,
  )
const steps = (o: ReturnType<typeof offer>) => o.directions.flatMap((d) => d.steps)
const ciWatch = { act: 'watch' as const, text: 'Watch CI go green', cond: 'ci-green' as const }
const T0 = new Date(2026, 0, 5, 10, 0, 0) // local: the re-plan cap's day is yours, not UTC's
const at = (ms: number) => new Date(T0.getTime() + ms)
type Decide = Parameters<typeof decide>[0]
const ask = (over: Partial<Decide> & Pick<Decide, 'changes' | 'facts'>) =>
  decide({
    pr: KEY,
    answered: true,
    directions: 1,
    gone: 0,
    running: false,
    mine: true,
    st: undefined,
    cap: 3,
    cost: 0.5,
    now: T0,
    ...over,
  })

// --- 1 --------------------------------------------------------------------------------------------------------------
const conflict = facts(pr({ mergeable: 'CONFLICTING', ci: 'none', fixes: 1 }))
const pushThenWatch = dir('Push, then watch CI go green', { act: 'publish', text: 'Push the fix' }, ciWatch)

test('1. a PR conflicts with its base and the agent offered "push, then watch CI": the rebase is Concierge\'s, first, and its Go is one step', () => {
  const o = offer(conflict, [pushThenWatch])
  const first = o.directions[0]
  assert.equal(first.by, 'concierge')
  assert.deepEqual(
    first.steps.map((s) => [s.act, s.action, s.pr]),
    [['action', 'smart-rebase', 12]],
  )
  // no CI watch anywhere: GitHub starts no checks on a PR that conflicts, so the watch can only wait
  assert.deepEqual(
    steps(o).filter((s) => s.act === 'watch'),
    [],
  )
  assert.ok(
    o.gone.every((g) => /conflicts with its base/.test(g.why)),
    JSON.stringify(o.gone),
  )
  // the Go for it: exactly one step, Concierge's, and nothing for the agent to be told
  const go = planGo(first, {}, {})
  assert.equal(go.side.length, 1)
  assert.equal(go.side[0].action, 'smart-rebase')
  assert.equal(go.later.length, 0)
  assert.equal(go.waits, 0)
  assert.equal(go.message, undefined)
})

test("1b. that conflict offers the rebase once: the agent's two blocked steps are not two more rebases beside the rule's", () => {
  const o = offer(conflict, [pushThenWatch])
  assert.equal(steps(o).filter((s) => s.action === 'smart-rebase').length, 1, said(o).join(' | '))
  assert.deepEqual(said(o), ['concierge:smart-rebase'])
  assert.equal(o.directions[0].recommended, true) // and the one rebase is the pick, not the agent's copy of it below
})

// --- 2 --------------------------------------------------------------------------------------------------------------
const stackedOn = pr({ base: 'feat/ab-1-base', baseIsDefault: false, ci: 'none', stacked: true })

test("2. a stacked PR on a non-default base with no checks: the agent's CI watch is not offered, and the reason names the base", () => {
  const f = facts(stackedOn),
    watch = dir('Watch CI', ciWatch)
  const fit = fitOf(watch.steps[0], f, { pr: KEY, earlier: [] })
  assert.equal(fit.fit, 'obsolete')
  assert.match((fit as { why: string }).why, /feat\/ab-1-base/)
  const o = offer(f, [watch])
  assert.deepEqual(
    steps(o).filter((s) => s.act === 'watch'),
    [],
  )
  assert.equal(o.gone.length, 1)
  assert.match(o.gone[0].why, /#12 is stacked on feat\/ab-1-base/)
  // a watch already running on it ends, blocked, once the head has shown no checks for the spell (never six hours)
  const cond = condOf(watch.steps[0], 12)!
  assert.deepEqual(cond, { kind: 'ci-green', pr: 12 })
  const live: PrFacts = { state: 'OPEN', mergeable: 'MERGEABLE', head: 'aaaaaaa1' },
    t = T0.getTime()
  assert.equal(condEnding(cond, live, t).end, undefined)
  const end = condEnding(cond, live, t + NO_CHECKS_MS + 60_000)
  assert.equal(end.end, 'blocked')
  assert.match(end.why, /no checks started on #12/)
})

test('2b. that watch ends blocked whatever GitHub says of mergeable: UNKNOWN on a stacked PR is not a reason to wait for ever', () => {
  const cond: Cond = { kind: 'ci-green', pr: 12 },
    live: PrFacts = { state: 'OPEN', mergeable: 'UNKNOWN', head: 'aaaaaaa1' },
    t = T0.getTime()
  condEnding(cond, live, t)
  assert.equal(condEnding(cond, live, t + 6 * 3_600_000).end, 'blocked')
})

// --- 3 --------------------------------------------------------------------------------------------------------------
test('3. new review comments after the agent answered: a re-plan after the quiet spell, later when more arrive, never past the cap', () => {
  const before = facts(pr()),
    after = facts(pr({ waiting: 2, feedbackAt: '2026-01-05T09:59:00Z' }))
  const changes = changed(before, after)
  assert.deepEqual(
    changes.map((c) => [c.key, c.kind, c.text]),
    [[KEY, 'feedback', '#12 got 2 new comments']],
  )
  const first = ask({ changes, facts: after })
  assert.equal(first.action, 'schedule')
  assert.equal(first.dueAt, at(90_000).toISOString())
  assert.match(first.why, /#12 got 2 new comments/)
  assert.equal(due(first.st, at(60_000)), false)
  // the same reading decided again (the next tick) moves nothing
  assert.equal(ask({ changes, facts: after, st: first.st, now: at(30_000) }).dueAt, first.dueAt)
  // a third comment a minute in: one re-plan, later
  const more = facts(pr({ waiting: 3, feedbackAt: '2026-01-05T10:01:00Z' }))
  const second = ask({ changes: changed(after, more), facts: more, st: first.st, now: at(60_000) })
  assert.equal(second.action, 'schedule')
  assert.equal(second.dueAt, at(150_000).toISOString())
  assert.ok(second.dueAt! > first.dueAt!)
  assert.match(second.why, /2 new comments; #12 got 1 new comment/) // both reasons, in the order they happened
  assert.equal(due(second.st, at(91_000)), false) // the first spell's end is no longer the time
  assert.equal(due(second.st, at(151_000)), true)
  // what the run is told: what changed, and that it plans only
  const prompt = replanPrompt(changes, [])
  assert.match(prompt, /- #12 got 2 new comments/)
  assert.match(prompt, /Plan only/)
  // the day's spend is used: nothing starts, the reason is kept for the button
  const used = spend(spend(undefined, 1.5, T0), 1.25, T0)
  assert.equal(used.spent, 2.75)
  assert.equal(used.runs, 2)
  const capped = ask({ changes, facts: after, st: used })
  assert.equal(capped.action, 'capped')
  assert.equal(capped.dueAt, undefined)
  assert.match(capped.why, /\$3 of re-planning/)
  assert.equal(due(capped.st, at(3_600_000)), false)
  assert.match(capped.st.why ?? '', /#12 got 2 new comments/)
})

// --- 4 --------------------------------------------------------------------------------------------------------------
const merged = facts(pr({ state: 'merged', ci: 'green', review: 'approved' }))
const deadPlan = [
  dir('Land it', { act: 'publish', text: 'Push the last fix' }, ciWatch, {
    act: 'action',
    text: 'Mark it ready',
    action: 'ready',
  }),
  dir('Wait for the merge', { act: 'watch', text: 'Wait until it is merged', cond: 'merged' }),
]

test('4. the agent\'s plan is dead (the PR was merged): no direction is offered, every step is listed with "was merged", and the line says Merged', () => {
  const o = offer(merged, deadPlan)
  assert.deepEqual(o.directions, [])
  assert.equal(o.gone.length, 4)
  assert.deepEqual(
    o.gone.map((g) => g.dir),
    ['Land it', 'Land it', 'Land it', 'Wait for the merge'],
  )
  for (const g of o.gone) assert.match(g.why, /#12 was merged/)
  const now = nowOf({ run: { state: 'done' }, facts: merged, pr: KEY, offered: o.directions.length })
  assert.equal(now.line, 'Merged')
  assert.equal(now.who, 'nobody')
  assert.equal(now.state, 'done')
  // and never "Ready for you", even if a caller still counted the dead plan's directions
  assert.equal(
    nowOf({ run: { state: 'done' }, facts: merged, pr: KEY, offered: 2, asks: 'keep the flag?' }).line,
    'Merged',
  )
})

test('4b. a plan the merge killed is not re-planned: there is nothing left to plan on a merged PR', () => {
  const before = facts(pr({ ci: 'green', review: 'approved' })),
    changes = changed(before, merged)
  assert.deepEqual(
    changes.map((c) => c.kind),
    ['merged'],
  )
  const o = offer(merged, deadPlan)
  const d = ask({ changes, facts: merged, directions: o.directions.length, gone: o.gone.length })
  assert.equal(d.action, 'none')
  const now = nowOf({
    run: { state: 'done' },
    facts: merged,
    pr: KEY,
    offered: 0,
    ...(d.dueAt && { replan: { state: 'due' as const, why: d.why, at: d.dueAt } }),
  })
  assert.equal(now.line, 'Merged')
})

// --- 5 --------------------------------------------------------------------------------------------------------------
test('5. a direction that is only "Publish", chosen from a ticket\'s run and from a stack\'s run: a PR is found, and the Go is one step', () => {
  const d = dir('Publish', { act: 'publish', text: 'Publish' })
  const go = planGo(d, {}, {})
  assert.equal(go.side.length, 1) // never "0 steps"
  assert.equal(go.side[0].act, 'publish')
  assert.equal(go.later.length, 0)
  assert.equal(go.message, undefined) // and nothing handed to an agent that may not push
  const step = go.side[0]
  assert.deepEqual(prForStep(step, { prs: [12] }), { pr: 12, scope: 'this' }) // the ticket's run, its one PR
  assert.deepEqual(prForStep(step, { stack: [11, 12, 13] }), { pr: 13, scope: 'stack' }) // the stack's run: the whole stack, from its top
  assert.deepEqual(prForStep(step, { pr: 12 }), { pr: 12, scope: 'this' })
  assert.equal(prForStep(step, {}), undefined) // only a run with no PR at all has none
})

// --- 6 --------------------------------------------------------------------------------------------------------------
test("6. held fixes on a clean PR: Publish is offered by rule with no answer at all, and the agent's own publish is not a second card", () => {
  const f = facts(pr({ ci: 'green', fixes: 2 }))
  const bare = offer(f)
  assert.deepEqual(said(bare), ['concierge:publish'])
  assert.equal(bare.directions[0].title, 'Publish: push 2 fixes on #12')
  assert.equal(bare.directions[0].recommended, true)
  assert.equal(planGo(bare.directions[0], {}, {}).side.length, 1)
  const both = offer(f, [dir('Publish the fixes', { act: 'publish', text: 'Push the two fixes' })])
  assert.deepEqual(said(both), ['concierge:publish'])
  assert.deepEqual(both.gone, []) // shown once is not "no longer applies"
  assert.equal(both.directions[0].recommended, true)
})

// --- 7 --------------------------------------------------------------------------------------------------------------
test('7. the fix mark is gone after a restart and the ledger holds the fix: its commit is read from the ledger; with neither, none', () => {
  const fix = (o: Partial<Fix> = {}): Fix => ({
    id: 'f1',
    pr: 'o/r#12',
    head: 'feat/ab-1',
    base: 'main',
    commits: ['c1', 'c2'],
    subjects: ['fix: a', 'fix: b'],
    patch: '',
    at: '2026-01-05T09:00:00Z',
    state: 'pending',
    ...o,
  })
  assert.deepEqual(fixTip(undefined, [fix()]), { sha: 'c2', from: 'ledger' })
  assert.deepEqual(fixTip(undefined, [fix(), fix({ id: 'f2', commits: ['c3'], at: '2026-01-05T09:30:00Z' })]), {
    sha: 'c3',
    from: 'ledger',
  }) // the newest held
  assert.deepEqual(fixTip('d4', [fix()]), { sha: 'd4', from: 'ref' }) // the mark, when it is there
  assert.deepEqual(fixTip(undefined, []), { from: 'none' })
  assert.deepEqual(fixTip(undefined, [fix({ state: 'landed' })]), { from: 'none' }) // a fix that landed is not held
})

// --- 8 --------------------------------------------------------------------------------------------------------------
test('8. a rebase that fails on ".git/objects" permissions is a permission problem with a side quest, and stops; a real conflict goes again', () => {
  const denied =
    'Rebasing (1/2)\rerror: insufficient permission for adding an object to repository database .git/objects\nerror: could not apply 3f2a9c1... Handle the retry\nhint: Resolve all conflicts manually'
  const c = classify(denied)
  assert.equal(c.kind, 'permission')
  assert.equal(c.remedy?.act, 'side')
  assert.match(c.remedy?.brief ?? '', /writable/)
  assert.match(c.why, /Not a conflict/)
  const stop = retryOrStop(denied)
  assert.equal(stop.retry, false)
  assert.equal(stop.kind, 'permission')
  assert.equal(stop.remedy?.act, 'side')
  const real = retryOrStop(
    'Auto-merging src/a.ts\nCONFLICT (content): Merge conflict in src/a.ts\nerror: could not apply 3f2a9c1... Handle the retry',
  )
  assert.equal(real.kind, 'conflict')
  assert.equal(real.retry, true)
  assert.equal(real.remedy, undefined)
})

// --- 9 --------------------------------------------------------------------------------------------------------------
const adr = (over: Partial<PrFact> = {}) =>
  pr({ number: 12, title: 'docs(adr): ADR-0001 retries', adr: true, review: 'approved', ci: 'green', ...over })
const adrKey = prKey('o/r', 12)

test('9. an approved ADR with nothing built offers "build it"; not once a build exists; and a build left on the merged ADR\'s branch is moved to the default branch', () => {
  const o = offer(facts(adr()), [], { pr: adrKey })
  const rec = o.directions.filter((d) => d.recommended)
  assert.equal(rec.length, 1)
  assert.equal(rec[0].by, 'concierge')
  assert.equal(rec[0].title, 'The ADR is approved: build it')
  assert.deepEqual(
    rec[0].steps.map((s) => [s.act, s.pr]),
    [['agent', 12]],
  )
  assert.match(rec[0].steps[0].text, /stacked on #12's branch/)
  // the build exists (open on the ADR's branch): it is not offered again
  const build = pr({ number: 13, base: 'docs/adr-0001', baseIsDefault: false, stacked: true, ci: 'none' })
  assert.ok(!rulesOf(facts(adr(), build), { pr: adrKey }).some((d) => /build it/.test(d.title)))
  assert.ok(
    !offer(facts(adr(), build), [], { pr: adrKey }).directions.some((d) => d.steps.some((s) => s.act === 'agent')),
  )
  // the ADR merged, the build still sits on its branch and is behind
  const left = facts(adr({ state: 'merged' }), { ...build, behind: true })
  const after = offer(left, [], { pr: prKey('o/r', 13) })
  assert.deepEqual(said(after), ['concierge:smart-rebase'])
  assert.equal(after.directions[0].title, 'The ADR merged: move #13 onto the default branch')
  assert.deepEqual(
    after.directions[0].steps.map((s) => [s.action, s.pr, s.text]),
    [['smart-rebase', 13, 'Rebase #13 onto the default branch']],
  )
  // the order every page lists that Work in: the ticket, the decision, then the build
  assert.deepEqual(
    ordered([
      { key: prKey('o/r', 13), adr: false, base: 'docs/adr-0001', head: 'feat/ab-1' },
      { key: adrKey, adr: true, base: 'main', head: 'docs/adr-0001' },
      { key: ticketKey('AB-1'), adr: false },
    ]),
    [ticketKey('AB-1'), adrKey, prKey('o/r', 13)],
  )
})

test('9b. the approval outranks what the agent said before it: an older "wait for the review" is not the recommendation once the ADR is approved', () => {
  const stale = dir('Wait for the review', { act: 'agent', text: 'Answer the review once it arrives' })
  const o = offer(facts(adr()), [stale], { pr: adrKey })
  assert.deepEqual(
    o.directions.filter((d) => d.recommended).map((d) => d.title),
    ['The ADR is approved: build it'],
  )
})

// --- 10 -------------------------------------------------------------------------------------------------------------
test('10. a Go pressed on an old card: the facts moved, so the epoch did; the same facts and answer give the same epoch', () => {
  const was = facts(pr({ ci: 'pending' })),
    is = facts(pr({ ci: 'red', ciSig: 'unit' }))
  const plan = [dir('Watch CI', ciWatch)]
  assert.notEqual(sigOf(was), sigOf(is))
  assert.notEqual(offer(was, plan).epoch, offer(is, plan).epoch)
  assert.equal(offer(was, plan).epoch, offer(facts(pr({ ci: 'pending' })), plan).epoch)
  // what changes no offer changes no epoch: a title edit, an agent starting, the listing's order
  assert.equal(
    offer(was, plan).epoch,
    offer(facts(pr({ ci: 'pending', title: 'feat: renamed', busy: true })), plan).epoch,
  )
  const two = [pr({ number: 12 }), pr({ number: 13 })]
  assert.equal(sigOf(facts(...two)), sigOf(facts(...[...two].reverse())))
  // the agent answered again: a new card, whatever the facts
  assert.notEqual(offer(was, plan).epoch, offer(was, plan, { answer: { id: 'turn-2', directions: plan } }).epoch)
})

// --- 11 -------------------------------------------------------------------------------------------------------------
test('11. one Work, two pages: the newer PR run drives, a live ticket run drives while it lives, and two live runs are named', () => {
  const T = ticketKey('AB-1')
  const ticket = { key: 't1', member: T, state: 'done' as const, session: 's1', at: '2026-01-05T10:00:00Z' }
  const prRun = { key: 'p1', member: KEY, state: 'done' as const, session: 's2', at: '2026-01-05T11:00:00Z' }
  assert.deepEqual(driverOf([ticket, prRun]), { key: 'p1', member: KEY, session: 's2' })
  assert.deepEqual(driverOf([prRun, ticket]), { key: 'p1', member: KEY, session: 's2' })
  const live = { ...ticket, state: 'running' as const }
  assert.deepEqual(driverOf([live, prRun]), { key: 't1', member: T, session: 's1' })
  assert.deepEqual(twoDrivers([ticket, prRun]), [])
  assert.deepEqual(twoDrivers([live, prRun]), [])
  assert.deepEqual(twoDrivers([live, { ...prRun, state: 'queued' as const }]), [T, KEY])
})

// --- 12 -------------------------------------------------------------------------------------------------------------
test("12. a watch's result arrives when the session is gone: it is kept until taken, once, and for a day", () => {
  const text = 'CI is green on #12',
    ms = Date.parse('2026-01-05T10:00:00.000Z')
  let now = ms
  const store = new StateDb(join(mkdtempSync(join(tmpdir(), 'rd-replay-')), 'state.db'))
  const jobs = new Jobs(
    store,
    () => 'm',
    () => now,
  )
  const owe = () =>
    jobs.enqueue('wake', 'w1', { key: KEY, text }, { ttlMs: 86_400_000, maxAttempts: 100_000, backoffMs: 60_000 })
  const id = owe().job.id
  now = ms + 6.5 * 3_600_000
  assert.equal(jobs.claim({ kinds: ['wake'] }).length, 1) // six and a half hours on, still owed
  assert.equal(jobs.defer(id, 60_000), true) // its ticket is busy: not a failed attempt
  now = ms + 7 * 3_600_000
  const again = owe() // the watch read again after a restart: the same debt
  assert.equal(again.created, false)
  assert.equal(again.job.id, id)
  assert.equal(jobs.claim({ kinds: ['wake'], key: 'other' }).length, 0) // another member is owed nothing
  assert.equal(jobs.claim({ kinds: ['wake'] }).length, 1)
  assert.equal(jobs.complete(id), true) // a session took it
  assert.equal(jobs.claim({ kinds: ['wake'] }).length, 0)
  assert.equal(jobs.complete(id), false) // taken once
  // nobody took it for a day: it is about a state of things long gone
  now = ms + 8 * 3_600_000
  const id2 = owe().job.id
  now = ms + 8 * 3_600_000 + 25 * 3_600_000
  assert.equal(jobs.claim({ kinds: ['wake'] }).length, 0)
  assert.equal(jobs.get(id2)?.state, 'failed')
  store.close()
})

// --- 13 -------------------------------------------------------------------------------------------------------------
test('13. a job that already ended is not put back in the queue at boot', () => {
  const run = { startedAt: '2026-01-05T10:01:00.000Z' },
    later = '2026-01-05T10:20:00.000Z'
  // the log says it ended here; the saved state still says running
  assert.deepEqual(atBoot(run, { to: 'done', at: later, own: true }), {
    how: 'ended',
    to: 'done',
    at: later,
    logged: true,
  })
  // it ended on another machine, whose entry is on its way: this stale copy is left alone, never queued again
  assert.deepEqual(atBoot(run, { to: 'done', at: later, own: false }), { how: 'elsewhere' })
  // an end time on the record itself: ended, whatever the log has
  assert.deepEqual(atBoot({ ...run, endedAt: later, summary: 'Done.' }), {
    how: 'ended',
    to: 'done',
    at: later,
    logged: false,
  })
  assert.equal(atBoot({ ...run, endedAt: later, error: 'exit 1' }).how, 'ended')
  // only a run nobody has said more about is picked up
  assert.deepEqual(atBoot(run), { how: 'pick-up' })
  for (const to of ['done', 'failed', 'cancelled', 'interrupted'] as const)
    for (const own of [true, false]) assert.notEqual(atBoot(run, { to, at: later, own }).how, 'pick-up', `${to} ${own}`)
})

// --- 14 -------------------------------------------------------------------------------------------------------------
test('14. who has the move: Concierge while its watch runs (no Stop), never "all clear" while an action runs, you when a question blocks', () => {
  const f = facts(pr({ ci: 'pending' }))
  const go: Go = {
    id: 'g1',
    dir: 'Watch CI',
    at: '2026-01-05T10:00:00Z',
    steps: [{ i: 0, act: 'watch', text: 'CI on #12', state: 'running' }],
    results: [],
  }
  const watching = nowOf({ run: { state: 'done' }, go, facts: f, pr: KEY, offered: 1 })
  assert.equal(watching.who, 'concierge')
  assert.equal(watching.state, 'running')
  assert.equal(watching.line, 'Concierge watches: CI on #12')
  assert.ok(!watching.stop) // there is no agent run for Stop to end
  assert.doesNotMatch(watching.line, /agent is working/i)
  // an action of Concierge's runs on a PR that is otherwise all done
  const clear = facts(pr({ ci: 'green', review: 'approved' }))
  assert.equal(nowOf({ run: { state: 'none' }, facts: clear, pr: KEY, offered: 0 }).line, 'Nothing waits on you here')
  const op = nowOf({
    run: { state: 'none' },
    op: { label: 'Smart rebase', state: 'running' },
    facts: clear,
    pr: KEY,
    offered: 0,
  })
  assert.equal(op.who, 'concierge')
  assert.equal(op.line, 'Concierge runs: Smart rebase')
  assert.equal(op.tone, 'run')
  assert.ok(!op.stop)
  assert.doesNotMatch(op.line, /all clear|nothing waits/i)
  // a blocking question, with other ways forward beside it
  const asks = nowOf({ run: { state: 'done' }, facts: f, pr: KEY, asks: 'keep the flag?', offered: 2 })
  assert.equal(asks.who, 'you')
  assert.equal(asks.state, 'asks')
  assert.equal(asks.line, 'Waits on you: keep the flag?')
})

// --- 15 -------------------------------------------------------------------------------------------------------------
test('15. CI turns red: with no held fix, Fix CI is offered by rule and no agent run is spent; with fixes held, Publish is offered, not Fix CI', () => {
  const before = facts(pr({ ci: 'pending' })),
    red = facts(pr({ ci: 'red', ciSig: 'unit', ciFailing: ['unit'] }))
  const changes = changed(before, red)
  assert.deepEqual(
    changes.map((c) => [c.kind, c.text]),
    [['ci-red', 'CI turned red on #12: unit']],
  )
  const o = offer(red)
  assert.deepEqual(said(o), ['concierge:fix-ci'])
  assert.equal(o.directions[0].title, 'Fix CI on #12')
  const d = ask({ changes, facts: red })
  assert.equal(d.action, 'none')
  assert.equal(d.why, 'a rule covers it')
  assert.equal(d.dueAt, undefined)
  assert.equal(due(d.st, at(3_600_000)), false)
  // the same red read again is no news at all
  assert.deepEqual(changed(red, facts(pr({ ci: 'red', ciSig: 'unit', ciFailing: ['unit'] }))), [])
  // fixes are held: landing them is the move, and whether the red is about them is the agent's to say
  const held = facts(pr({ ci: 'red', ciSig: 'unit', ciFailing: ['unit'], fixes: 1 }))
  assert.deepEqual(said(offer(held)), ['concierge:publish'])
  assert.equal(ask({ changes: changed(facts(pr({ ci: 'pending', fixes: 1 })), held), facts: held }).action, 'schedule')
})

// --- 16 -------------------------------------------------------------------------------------------------------------
test('16. a CI watch on a PR that is already green, and "mark ready" on a PR that is no draft, are not offered, each with its reason', () => {
  const f = facts(pr({ ci: 'green', draft: false }))
  const o = offer(f, [
    dir('Watch CI', ciWatch),
    dir('Mark it ready', { act: 'action', text: 'Mark #12 ready for review', action: 'ready' }),
  ])
  assert.deepEqual(o.directions, [])
  assert.deepEqual(
    o.gone.map((g) => [g.dir, g.act, g.why]),
    [
      ['Watch CI', 'watch', 'CI is already green on #12'],
      ['Mark it ready', 'action', "#12 isn't a draft"],
    ],
  )
  // the same steps on a PR they do fit are offered: the check is the facts, not the step
  assert.deepEqual(
    said(
      offer(facts(pr({ ci: 'pending', draft: true })), [
        dir('Watch CI', ciWatch),
        dir('Mark it ready', { act: 'action', text: 'Mark #12 ready for review', action: 'ready' }),
      ]),
    ),
    ['agent:ready'],
  ) // (the watch never: nobody waits)
})

// --- the fixtures themselves ----------------------------------------------------------------------------------------
test('the fixture PR is what facts.ts reads from a record: a replay that drifts from the real shape fails here', () => {
  const rec = {
    id: 'o/r#12',
    repo: 'o/r',
    number: 12,
    title: 'feat: AB-1 change 12',
    mine: true,
    headSha: 'aaaaaaa1',
    base: 'main',
    mergeable: 'MERGEABLE',
    ci: { state: 'pending', sha: 'aaaaaaa1' },
  } as unknown as Pr
  const env: PrEnv = {
    fixes: 0,
    drafts: 0,
    checkedOut: true,
    defaultBranch: 'main',
    busy: false,
    isAdr: false,
    tree: false,
  }
  assert.deepEqual(prFact(rec, env), pr())
})
